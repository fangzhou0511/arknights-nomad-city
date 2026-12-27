package cn.nomadcity.fullpreview;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

/** Real Java host and guest, synthetic room responses. Never broadcast on a physical interface. */
public final class TableTest {
    private static final class Event {
        final String type, a, b;
        final int id;
        Event(String type, int id, String a, String b) {
            this.type = type;
            this.id = id;
            this.a = a;
            this.b = b;
        }
    }

    private static final class Endpoint implements Table.Page, Table.Files {
        final Table table;
        final LinkedBlockingQueue<Event> events = new LinkedBlockingQueue<>();

        Endpoint(InetAddress loop, int port) {
            table = new Table(this, this, loop, port);
        }

        @Override
        public String stamp() {
            return "test";
        }

        @Override
        public Table.Opened open(String path) throws IOException {
            if (!"/guest.html".equals(path)) throw new IOException();
            byte[] data = "local guest".getBytes(StandardCharsets.UTF_8);
            return new Table.Opened(new ByteArrayInputStream(data), data.length, "text/html");
        }

        @Override
        public void tell(String type, int id, String a, String b, String c) {
            if (type.equals("ask")) {
                boolean ok = a.equals("POST 127.0.0.1 /api/rooms") && c.equals("{\"name\":\"本机\"}");
                table.send("answer", id, ok ? "201" : "400", ok ? "{\"room\":\"ABC123\"}" : "{}", "");
            } else if (type.equals("data")) {
                table.send("say", id, "echo:" + a, "", "");
            } else {
                events.add(new Event(type, id, a, b));
            }
        }

        Event await(String type) throws InterruptedException {
            long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(8);
            for (Event e; (e = events.poll(end - System.nanoTime(), TimeUnit.NANOSECONDS)) != null; ) {
                if (type.equals(e.type) && !e.a.equals("{\"type\":\"beat\"}")) return e;
            }
            throw new AssertionError("Timeout waiting for " + type);
        }
    }

    private static void check(boolean valid, String label) {
        if (!valid) throw new AssertionError(label);
        System.out.println("PASS " + label);
    }

    public static void main(String[] args) throws Exception {
        InetAddress loop = InetAddress.getByName("127.0.0.1");
        int port;
        try (DatagramSocket socket = new DatagramSocket(0, loop)) {
            port = socket.getLocalPort();
        }
        Endpoint host = new Endpoint(loop, port), guest = new Endpoint(loop, port);
        try {
            host.table.send("card", 0, "{\"room\":\"ABC123\"}", "", "");
            host.table.send("host", 0, "0", "", "");
            Event started = host.await("hosting");
            check(started.a.equals("127.0.0.1") && started.id > 0, "loopback host");
            String base = "http://127.0.0.1:" + started.id;
            guest.table.send("look", 0, "", "", "");
            Event found = guest.await("found");
            check(found.a.equals(base) && found.b.contains("ABC123"), "nearby room over loopback UDP");

            HttpClient client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();
            HttpResponse<String> home = client.send(HttpRequest.newBuilder(URI.create(base + "/"))
                    .timeout(Duration.ofSeconds(4)).GET().build(), HttpResponse.BodyHandlers.ofString());
            check(home.statusCode() == 302 && home.headers().firstValue("Location").orElse("").equals("/room/ABC123"),
                    "room landing redirect");
            HttpResponse<String> page = client.send(HttpRequest.newBuilder(URI.create(base + "/room/ABC123"))
                    .timeout(Duration.ofSeconds(4)).GET().build(), HttpResponse.BodyHandlers.ofString());
            check(page.statusCode() == 200 && page.body().equals("local guest"), "browser guest entry");

            guest.table.send("fetch", 8, "POST " + base + "/api/rooms", "", "{\"name\":\"本机\"}");
            Event posted = guest.await("fetched");
            check(posted.id == 8 && posted.a.equals("201") && posted.b.contains("ABC123"), "native HTTP relay");
            String ws = "ws://127.0.0.1:" + started.id + "/ws";
            guest.table.send("dial", 9, ws, "", "");
            host.await("open");
            check(guest.await("dialed").id == 9 && host.table.guestCount() == 1, "native WebSocket guest");
            guest.table.send("tell", 9, "对局同步", "", "");
            check(guest.await("heard").a.equals("echo:对局同步"), "two-way game message");
            guest.table.send("drop", 9, "", "", "");
            guest.await("lost");
            host.await("gone");
            guest.table.send("dial", 10, ws, "", "");
            host.await("open");
            check(guest.await("dialed").id == 10, "reconnect");
            host.table.stop(true);
            check(guest.await("lost").a.equals("4010") && !host.table.hosting(), "host close");
        } finally {
            guest.table.stop(false);
            host.table.stop(false);
        }
    }
}

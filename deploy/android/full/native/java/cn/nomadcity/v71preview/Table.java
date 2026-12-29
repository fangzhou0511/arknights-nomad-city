package cn.nomadcity.v71preview;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.DataInputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * 联机的网络部分，不碰安卓的东西，电脑上也能跑（tests/联机回归.mjs）。
 * 房主：开一个小服务器，把网页文件发给浏览器，把 /api 和 /ws 转给网页里的游戏服务端。
 * 客人：替网页去连别人的服务器，网页自己在 https 页面里连不了 http 地址。
 * 和网页之间只有两个口子：网页叫 send，这边叫 Page.tell。
 */
final class Table {
    interface Page {
        void tell(String what, int id, String a, String b, String c);
    }

    static final class Opened {
        final InputStream in;
        final long length;
        final String type;

        Opened(InputStream in, long length, String type) {
            this.in = in;
            this.length = length;
            this.type = type;
        }
    }

    interface Files {
        /** 没有这个文件就抛 IOException。 */
        Opened open(String path) throws IOException;

        /** 安装包换了，它就变。 */
        String stamp();
    }

    /** V71 增强版独立端口，找房间的广播也用这个号。 */
    static final int PORT = 18105;
    /** 隔多久说一声「我还在」。 */
    private static final int BEAT = 2500;
    /** 这么久一点动静都没有，就当断了。 */
    private static final int SILENCE = 9000;
    private static final int MOST_CONNECTIONS = 96;
    private static final int LONGEST_MESSAGE = 1 << 22;
    /** 一次取回来的最多这么长：带图的卡包能到 8 MB。 */
    private static final int LONGEST_ANSWER = 1 << 24;
    private static final String CALL = "nomad-city?1";
    private static final String REPLY = "nomad-city!1\n";

    private final Page page;
    private final Files files;
    private final InetAddress bindAddress;
    private final int discoveryPort;
    private final AtomicInteger numbers = new AtomicInteger();
    private final AtomicInteger connections = new AtomicInteger();
    /** 房主这边的客人。 */
    private final Map<Integer, Link> guests = new ConcurrentHashMap<>();
    /** 等网页回话的请求。 */
    private final Map<Integer, BlockingQueue<String[]>> asked = new ConcurrentHashMap<>();
    /** 客人这边连出去的线，编号由网页定。 */
    private final Map<Integer, Link> dialed = new ConcurrentHashMap<>();
    private final Set<Integer> dropped = Collections.newSetFromMap(new ConcurrentHashMap<>());
    private volatile ServerSocket server;
    private volatile DatagramSocket caller;
    private volatile String card = "{}";

    Table(Page page, Files files) {
        this(page, files, null, PORT);
    }

    /** JVM 回归只绑定回环接口，收发发现包也限定在本机。 */
    Table(Page page, Files files, InetAddress bindAddress, int discoveryPort) {
        this.page = page;
        this.files = files;
        this.bindAddress = bindAddress;
        this.discoveryPort = discoveryPort;
    }

    private static void run(String name, Runnable work) {
        Thread thread = new Thread(work, "table-" + name);
        thread.setDaemon(true);
        thread.start();
    }

    private static void close(Closeable what) {
        try {
            if (what != null) what.close();
        } catch (IOException already) {
            // 本来就要丢的。
        }
    }

    void send(String what, int id, String a, String b, String c) {
        switch (what) {
            case "host": host(Integer.parseInt(a)); break;
            case "card": card = a; break;
            case "where": tellWhere(); break;
            case "unhost": stop(true); break;
            case "answer": {
                BlockingQueue<String[]> waiting = asked.remove(id);
                if (waiting != null) waiting.offer(new String[] {a, b});
                break;
            }
            case "say": say(guests.get(id), a); break;
            case "hang": hang(guests.get(id), Integer.parseInt(a), b); break;
            case "dial": run("dial", () -> dial(id, a)); break;
            case "tell": say(dialed.get(id), a); break;
            case "drop":
                dropped.add(id);
                hang(dialed.get(id), 1000, "");
                break;
            case "fetch": run("fetch", () -> fetch(id, a, b, c)); break;
            case "look": run("look", this::look); break;
            default: throw new IllegalArgumentException(what);
        }
    }

    private static void say(Link link, String text) {
        if (link != null) link.say(text);
    }

    private static void hang(Link link, int code, String reason) {
        if (link != null) link.hang(code, reason);
    }

    // ---- 房主 ----

    boolean hosting() {
        return server != null;
    }

    int guestCount() {
        return guests.size();
    }

    private synchronized void host(int wanted) {
        // 网页重开过：旧的线它都不认识了，让客人重新连。
        for (Link guest : guests.values()) guest.cut();
        ServerSocket now = server;
        if (now == null || now.isClosed()) {
            now = null;
            for (int i = 0; now == null && i < 10; i++) now = bind(wanted + i);
            if (now == null) now = bind(0);
            if (now == null) {
                page.tell("host-failed", 0, "这台手机没让开房间", "", "");
                return;
            }
            server = now;
            ServerSocket listening = now;
            run("accept", () -> accept(listening));
            run("beat", () -> beat(listening));
            run("reply", () -> reply(listening));
        }
        tellWhere();
    }

    private ServerSocket bind(int port) {
        ServerSocket socket = null;
        try {
            socket = new ServerSocket();
            // App 刚被关掉又打开时，原来的端口马上就能再用。
            socket.setReuseAddress(true);
            socket.bind(new InetSocketAddress(bindAddress, port), 64);
            return socket;
        } catch (IOException taken) {
            close(socket);
            return null;
        }
    }

    /** goodbye：房主自己关的房间；不然就是走开了，客人会一直等着接回来。 */
    synchronized void stop(boolean goodbye) {
        ServerSocket old = server;
        server = null;
        close(old);
        DatagramSocket ear = caller;
        caller = null;
        if (ear != null) ear.close();
        for (Link guest : guests.values()) {
            if (goodbye) guest.hang(4010, "Host closed the table");
            else guest.cut();
        }
        page.tell("unhosted", 0, "", "", "");
    }

    private void tellWhere() {
        ServerSocket now = server;
        if (now != null) page.tell("hosting", now.getLocalPort(),
                bindAddress == null ? String.join(",", addresses()) : bindAddress.getHostAddress(), "", "");
    }

    /** 朋友能连的地址，最可能对的在前面。手机流量的地址别人连不进来，不算。 */
    static List<String> addresses() {
        List<String> home = new ArrayList<>(), other = new ArrayList<>();
        try {
            for (NetworkInterface one : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!usable(one)) continue;
                for (InetAddress address : Collections.list(one.getInetAddresses())) {
                    if (!(address instanceof Inet4Address) || address.isLinkLocalAddress()) continue;
                    String text = address.getHostAddress();
                    (text.startsWith("192.168.") ? home : other).add(text);
                }
            }
        } catch (SocketException none) {
            // 没有网络。
        }
        home.addAll(other);
        return home;
    }

    private static boolean usable(NetworkInterface one) throws SocketException {
        return one.isUp() && !one.isLoopback() && !one.isPointToPoint()
                && !one.getName().matches("(rmnet|ccmni|tun|ppp|dummy|clat|v4-|r_rmnet|seth|pdp).*");
    }

    private void accept(ServerSocket from) {
        while (server == from) {
            Socket socket;
            try {
                socket = from.accept();
            } catch (IOException closed) {
                if (server == from && !from.isClosed()) {
                    pause(200);
                    continue;
                }
                break;
            }
            if (connections.incrementAndGet() > MOST_CONNECTIONS) {
                connections.decrementAndGet();
                close(socket);
                continue;
            }
            run("guest", () -> {
                try {
                    socket.setTcpNoDelay(true);
                    serve(socket);
                } catch (IOException | RuntimeException gone) {
                    // 对方走了，或者发来的东西看不懂。
                } finally {
                    close(socket);
                    connections.decrementAndGet();
                }
            });
        }
        // 系统自己关掉了监听（切后台久了会这样）：告诉网页，由它重开。
        if (server == from) {
            server = null;
            page.tell("host-lost", 0, "", "", "");
        }
    }

    private void beat(ServerSocket from) {
        while (server == from) {
            for (Link guest : guests.values()) {
                guest.ping();
                // 浏览器里的网页看不到 ping，另说一句它听得到的。
                guest.say("{\"type\":\"beat\"}");
            }
            pause(BEAT);
        }
    }

    private static void pause(int ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException never) {
            Thread.currentThread().interrupt();
        }
    }

    private static final class Request {
        String method, path, body = "";
        final Map<String, String> headers = new HashMap<>();

        String header(String name) {
            String value = headers.get(name);
            return value == null ? "" : value;
        }
    }

    private static String line(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (int b; (b = in.read()) != '\n'; ) {
            if (b < 0) {
                if (out.size() == 0) return null;
                throw new EOFException();
            }
            if (b != '\r') out.write(b);
            if (out.size() > 8192) throw new IOException("line too long");
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    private static Request request(InputStream in) throws IOException {
        String first = line(in);
        if (first == null) return null;
        String[] parts = first.split(" ");
        if (parts.length != 3) throw new IOException("bad request");
        Request request = new Request();
        request.method = parts[0];
        request.path = parts[1];
        for (int i = 0; ; i++) {
            String header = line(in);
            if (header == null || i > 64) throw new IOException("bad headers");
            if (header.isEmpty()) break;
            int at = header.indexOf(':');
            if (at > 0) request.headers.put(header.substring(0, at).trim().toLowerCase(Locale.ROOT), header.substring(at + 1).trim());
        }
        String length = request.header("content-length");
        if (!length.isEmpty()) {
            int size = Integer.parseInt(length);
            if (size < 0 || size > 65536) throw new IOException("body too large");
            byte[] body = new byte[size];
            new DataInputStream(in).readFully(body);
            request.body = new String(body, StandardCharsets.UTF_8);
        } else if (!request.header("transfer-encoding").isEmpty()) throw new IOException("chunked");
        return request;
    }

    private void serve(Socket socket) throws IOException {
        socket.setSoTimeout(20000);
        InputStream in = new BufferedInputStream(socket.getInputStream());
        OutputStream out = socket.getOutputStream();
        for (Request request; (request = request(in)) != null; ) {
            String path = request.path.split("\\?")[0];
            // 别的网站的网页不许借客人的浏览器来操作。
            String origin = request.header("origin");
            boolean foreign = !origin.isEmpty() && !origin.equals("http://" + request.header("host"));
            if (path.equals("/ws")) {
                if (foreign || request.header("sec-websocket-key").isEmpty()) {
                    write(out, 403, "text/plain", "", "", false);
                    return;
                }
                out.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                        + "Sec-WebSocket-Accept: " + accepted(request.header("sec-websocket-key")) + "\r\n\r\n")
                        .getBytes(StandardCharsets.US_ASCII));
                int id = numbers.incrementAndGet();
                Link link = new Link(socket, in, out, false);
                guests.put(id, link);
                page.tell("open", id, socket.getInetAddress().getHostAddress(), "", "");
                String[] end = link.listen(text -> page.tell("data", id, text, "", ""));
                guests.remove(id);
                page.tell("gone", id, end[0], "", "");
                return;
            }
            boolean keep = !request.header("connection").equalsIgnoreCase("close");
            if (path.startsWith("/api/")) {
                if (foreign) write(out, 403, "application/json", "", "{\"error\":\"请求来源不受信任\"}", keep);
                else {
                    String[] answer = ask(request, socket.getInetAddress().getHostAddress());
                    write(out, Integer.parseInt(answer[0]), "application/json; charset=utf-8", "Cache-Control: no-store\r\n", answer[1], keep);
                }
            } else if (request.method.equals("GET") || request.method.equals("HEAD")) file(out, request, path, keep);
            else write(out, 405, "text/plain", "", "", keep);
            if (!keep) return;
        }
    }

    private String[] ask(Request request, String ip) {
        int id = numbers.incrementAndGet();
        BlockingQueue<String[]> answer = new ArrayBlockingQueue<>(1);
        asked.put(id, answer);
        page.tell("ask", id, request.method + " " + ip + " " + request.path, request.header("authorization"), request.body);
        String[] got = null;
        try {
            got = answer.poll(12, TimeUnit.SECONDS);
        } catch (InterruptedException never) {
            Thread.currentThread().interrupt();
        }
        asked.remove(id);
        return got != null ? got : new String[] {"503", "{\"error\":\"房主那边没有回应，请稍后再试\"}"};
    }

    private static final Map<Integer, String> REASONS = new HashMap<>();
    static {
        REASONS.put(200, "OK");
        REASONS.put(206, "Partial Content");
        REASONS.put(302, "Found");
        REASONS.put(304, "Not Modified");
        REASONS.put(404, "Not Found");
    }

    private static void head(OutputStream out, int status, String type, String extra, long length, boolean keep) throws IOException {
        String reason = REASONS.get(status);
        out.write(("HTTP/1.1 " + status + " " + (reason == null ? "Status" : reason) + "\r\nContent-Type: " + type
                + "\r\nContent-Length: " + length + "\r\nX-Content-Type-Options: nosniff\r\n" + extra
                + "Connection: " + (keep ? "keep-alive" : "close") + "\r\n\r\n").getBytes(StandardCharsets.UTF_8));
    }

    private static void write(OutputStream out, int status, String type, String extra, String body, boolean keep) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        head(out, status, type, extra, bytes.length, keep);
        out.write(bytes);
        out.flush();
    }

    private void file(OutputStream out, Request request, String path, boolean keep) throws IOException {
        java.util.regex.Matcher open = java.util.regex.Pattern.compile("\"room\":\"([A-Z0-9]{6})\"").matcher(card);
        if (path.equals("/") && open.find()) {
            // 只输了地址没带房间码：直接领到开着的那间。
            write(out, 302, "text/plain", "Cache-Control: no-store\r\nLocation: /room/" + open.group(1) + "\r\n", "", keep);
            return;
        }
        boolean site = path.equals("/") || path.startsWith("/room/");
        String name = site ? "/guest.html" : path;
        String tag = "\"" + files.stamp() + "\"";
        // 主机名是对方发来的，只收看得懂的写法。
        String host = request.header("host").matches("[\\w.\\-:\\[\\]]{1,80}") ? request.header("host") : "";
        String extra = "ETag: " + tag + "\r\nCache-Control: " + (site ? "no-cache" : "max-age=600") + "\r\n"
                + (site ? "Content-Security-Policy: default-src 'self'; connect-src 'self' ws://" + host
                        + "; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; "
                        + "object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'\r\n" : "");
        if (tag.equals(request.header("if-none-match"))) {
            write(out, 304, "text/plain", extra, "", keep);
            return;
        }
        Opened file;
        try {
            String local = java.net.URLDecoder.decode(name, "UTF-8");
            if (!local.startsWith("/") || local.startsWith("//") || local.contains("..")
                    || local.contains("\\") || local.indexOf('\0') >= 0) throw new IOException();
            file = files.open(local);
        } catch (IOException | IllegalArgumentException missing) {
            write(out, 404, "text/plain", "", "", keep);
            return;
        }
        try (InputStream in = file.in) {
            long first = 0, last = file.length - 1;
            int status = 200;
            java.util.regex.Matcher range = java.util.regex.Pattern.compile("bytes=(\\d{1,15})-(\\d{0,15})").matcher(request.header("range"));
            if (range.matches() && Long.parseLong(range.group(1)) <= last) {
                first = Long.parseLong(range.group(1));
                if (!range.group(2).isEmpty()) last = Math.max(first, Math.min(last, Long.parseLong(range.group(2))));
                status = 206;
                extra += "Content-Range: bytes " + first + "-" + last + "/" + file.length + "\r\n";
            }
            for (long left = first; left > 0; ) {
                long skipped = in.skip(left);
                if (skipped <= 0) throw new EOFException();
                left -= skipped;
            }
            head(out, status, file.type, "Accept-Ranges: bytes\r\n" + extra, last - first + 1, keep);
            if (request.method.equals("HEAD")) return;
            byte[] buffer = new byte[65536];
            for (long left = last - first + 1; left > 0; ) {
                int count = in.read(buffer, 0, (int) Math.min(buffer.length, left));
                if (count < 0) throw new EOFException();
                out.write(buffer, 0, count);
                left -= count;
            }
            out.flush();
        }
    }

    static String accepted(String key) {
        try {
            return Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-1")
                    .digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII)));
        } catch (GeneralSecurityException never) {
            throw new IllegalStateException(never);
        }
    }

    // ---- 一条 WebSocket，两头都用 ----

    interface Heard {
        void text(String text);
    }

    private static final class Link {
        private static final byte[] END = {};
        private final Socket socket;
        private final InputStream in;
        private final OutputStream out;
        /** 连出去的那头要给内容加掩码。 */
        private final boolean mask;
        private final BlockingQueue<byte[]> queue = new LinkedBlockingQueue<>();
        private final AtomicInteger waiting = new AtomicInteger();
        private volatile boolean over;
        private volatile String[] end;

        Link(Socket socket, InputStream in, OutputStream out, boolean mask) {
            this.socket = socket;
            this.in = in;
            this.out = out;
            this.mask = mask;
            run("write", this::write);
        }

        private void write() {
            try {
                for (byte[] frame; (frame = queue.take()) != END; ) {
                    out.write(frame);
                    if (waiting.addAndGet(-frame.length) == 0) out.flush();
                }
                out.flush();
                // 给对方一点时间收下最后一句。
                pause(300);
            } catch (IOException | InterruptedException broken) {
                // 读的那一头会发现。
            }
            Table.close(socket);
        }

        private void put(int kind, byte[] data) {
            if (over) return;
            int n = data.length;
            ByteArrayOutputStream frame = new ByteArrayOutputStream(n + 14);
            frame.write(0x80 | kind);
            int flag = mask ? 0x80 : 0;
            if (n < 126) frame.write(flag | n);
            else if (n < 65536) {
                frame.write(flag | 126);
                frame.write(n >> 8);
                frame.write(n);
            } else {
                frame.write(flag | 127);
                for (int i = 56; i >= 0; i -= 8) frame.write((int) ((long) n >> i));
            }
            if (mask) {
                byte[] key = new byte[4];
                RANDOM.nextBytes(key);
                frame.write(key, 0, 4);
                data = data.clone();
                for (int i = 0; i < n; i++) data[i] ^= key[i & 3];
            }
            frame.write(data, 0, n);
            byte[] all = frame.toByteArray();
            // 对方收不动了：断开重来，比攒着强。
            if (waiting.addAndGet(all.length) > LONGEST_MESSAGE) cut();
            else queue.add(all);
        }

        void say(String text) {
            put(1, text.getBytes(StandardCharsets.UTF_8));
        }

        void ping() {
            put(9, new byte[0]);
        }

        void hang(int code, String reason) {
            byte[] words = reason.getBytes(StandardCharsets.UTF_8);
            byte[] data = new byte[2 + Math.min(120, words.length)];
            data[0] = (byte) (code >> 8);
            data[1] = (byte) code;
            System.arraycopy(words, 0, data, 2, data.length - 2);
            put(8, data);
            over = true;
            queue.add(END);
        }

        void cut() {
            over = true;
            queue.add(END);
            Table.close(socket);
        }

        /** 一直听到断开，返回断开的编号和原因。 */
        String[] listen(Heard heard) {
            end = new String[] {"1006", ""};
            try {
                socket.setSoTimeout(SILENCE);
                DataInputStream data = new DataInputStream(in);
                ByteArrayOutputStream message = new ByteArrayOutputStream();
                while (true) {
                    int first = data.readUnsignedByte(), second = data.readUnsignedByte(), kind = first & 15;
                    long length = second & 127;
                    if (length == 126) length = data.readUnsignedShort();
                    else if (length == 127) length = data.readLong();
                    if (length < 0 || length + message.size() > LONGEST_MESSAGE) throw new IOException("message too long");
                    byte[] key = new byte[4];
                    if ((second & 128) != 0) data.readFully(key);
                    byte[] body = new byte[(int) length];
                    data.readFully(body);
                    if ((second & 128) != 0) for (int i = 0; i < body.length; i++) body[i] ^= key[i & 3];
                    if (kind == 8) {
                        if (body.length >= 2) end = new String[] {
                            String.valueOf((body[0] & 255) << 8 | body[1] & 255),
                            new String(body, 2, body.length - 2, StandardCharsets.UTF_8)};
                        if (!over) hang(1000, "");
                        break;
                    }
                    if (kind == 9) put(10, body);
                    if (kind > 2) continue;
                    message.write(body, 0, body.length);
                    if ((first & 128) == 0) continue;
                    String text = new String(message.toByteArray(), StandardCharsets.UTF_8);
                    message.reset();
                    if (!over) heard.text(text);
                }
            } catch (IOException | RuntimeException broken) {
                // 断了，或者太久没动静。
            }
            if (!over) cut();
            return end;
        }
    }

    // ---- 客人 ----

    private static final SecureRandom RANDOM = new SecureRandom();

    private void dial(int id, String address) {
        String[] end = {"1006", ""};
        Socket socket = null;
        try {
            URI url = URI.create(address);
            boolean safe = "wss".equals(url.getScheme());
            int port = url.getPort() > 0 ? url.getPort() : safe ? 443 : 80;
            socket = new Socket();
            socket.connect(new InetSocketAddress(url.getHost(), port), 4000);
            socket.setSoTimeout(6000);
            socket.setTcpNoDelay(true);
            if (safe) {
                SSLSocket inside = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault())
                        .createSocket(socket, url.getHost(), port, true);
                socket = inside;
                inside.startHandshake();
                if (!HttpsURLConnection.getDefaultHostnameVerifier().verify(url.getHost(), inside.getSession()))
                    throw new IOException("certificate");
            }
            byte[] raw = new byte[16];
            RANDOM.nextBytes(raw);
            String key = Base64.getEncoder().encodeToString(raw);
            OutputStream out = socket.getOutputStream();
            out.write(("GET " + url.getRawPath() + (url.getRawQuery() == null ? "" : "?" + url.getRawQuery())
                    + " HTTP/1.1\r\nHost: " + url.getRawAuthority()
                    + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: "
                    + key + "\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            out.flush();
            InputStream in = new BufferedInputStream(socket.getInputStream());
            String status = line(in);
            String accept = "";
            for (String header; (header = line(in)) != null && !header.isEmpty(); )
                if (header.toLowerCase(Locale.ROOT).startsWith("sec-websocket-accept:")) accept = header.split(":", 2)[1].trim();
            if (status == null || !status.contains(" 101") || !accept.equals(accepted(key))) throw new IOException("refused");
            Link link = new Link(socket, in, out, true);
            dialed.put(id, link);
            if (dropped.contains(id)) link.cut();
            else {
                page.tell("dialed", id, "", "", "");
                run("ping", () -> {
                    while (dialed.get(id) == link) {
                        link.ping();
                        pause(BEAT);
                    }
                });
                end = link.listen(text -> page.tell("heard", id, text, "", ""));
            }
        } catch (IOException | RuntimeException failed) {
            // 地址不对、房主不在，或者没连同一个网络。
        }
        dialed.remove(id);
        dropped.remove(id);
        close(socket);
        page.tell("lost", id, end[0], end[1], "");
    }

    private void fetch(int id, String request, String authorization, String body) {
        HttpURLConnection connection = null;
        try {
            String[] parts = request.split(" ", 2);
            connection = (HttpURLConnection) new URL(parts[1]).openConnection();
            connection.setConnectTimeout(4000);
            connection.setReadTimeout(14000);
            connection.setUseCaches(false);
            connection.setRequestMethod(parts[0]);
            if (!authorization.isEmpty()) connection.setRequestProperty("Authorization", authorization);
            if (!body.isEmpty()) {
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setDoOutput(true);
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(body.getBytes(StandardCharsets.UTF_8));
                }
            }
            int status = connection.getResponseCode();
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            try (InputStream in = status < 400 ? connection.getInputStream() : connection.getErrorStream()) {
                byte[] buffer = new byte[16384];
                for (int count; in != null && (count = in.read(buffer)) > 0; ) {
                    all.write(buffer, 0, count);
                    if (all.size() > LONGEST_ANSWER) throw new IOException("too long");
                }
            }
            page.tell("fetched", id, String.valueOf(status), new String(all.toByteArray(), StandardCharsets.UTF_8), "");
        } catch (IOException | RuntimeException failed) {
            page.tell("fetched", id, "0", String.valueOf(failed.getMessage()), "");
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    // ---- 附近的房间：客人在同一个 Wi-Fi 里喊一声，房主回一张名片 ----

    private void reply(ServerSocket from) {
        try (DatagramSocket ear = new DatagramSocket(null)) {
            ear.setReuseAddress(true);
            ear.bind(new InetSocketAddress(bindAddress, discoveryPort));
            caller = ear;
            byte[] buffer = new byte[256];
            while (server == from) {
                DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
                ear.receive(packet);
                if (!new String(buffer, 0, packet.getLength(), StandardCharsets.UTF_8).equals(CALL)) continue;
                byte[] words = (REPLY + from.getLocalPort() + "\n" + card).getBytes(StandardCharsets.UTF_8);
                ear.send(new DatagramPacket(words, words.length, packet.getSocketAddress()));
            }
        } catch (IOException closed) {
            // 不开房了；或者这台手机不让收广播，那就只能扫码和填地址。
        }
    }

    private void look() {
        Set<String> seen = new LinkedHashSet<>();
        try (DatagramSocket mouth = new DatagramSocket(0, bindAddress)) {
            mouth.setBroadcast(bindAddress == null);
            mouth.setSoTimeout(250);
            byte[] call = CALL.getBytes(StandardCharsets.UTF_8), buffer = new byte[4096];
            for (int turn = 0; turn < 8; turn++) {
                // 广播会丢，多喊几声。
                if (turn < 5) for (InetAddress to : bindAddress == null ? everywhere() : Collections.singleton(bindAddress)) {
                    try {
                        mouth.send(new DatagramPacket(call, call.length, to, discoveryPort));
                    } catch (IOException unreachable) {
                        // 这个网卡喊不出去，试下一个。
                    }
                }
                try {
                    while (true) {
                        DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
                        mouth.receive(packet);
                        String text = new String(buffer, 0, packet.getLength(), StandardCharsets.UTF_8);
                        if (!text.startsWith(REPLY)) continue;
                        String[] parts = text.substring(REPLY.length()).split("\n", 2);
                        String base = "http://" + packet.getAddress().getHostAddress() + ":" + Integer.parseInt(parts[0]);
                        if (seen.add(base)) page.tell("found", 0, base, parts[1], "");
                    }
                } catch (SocketTimeoutException quiet) {
                    // 再喊一轮。
                }
            }
        } catch (IOException | RuntimeException offline) {
            // 没有网络。
        }
        page.tell("looked", 0, "", "", "");
    }

    private static Set<InetAddress> everywhere() throws IOException {
        Set<InetAddress> all = new LinkedHashSet<>();
        for (NetworkInterface one : Collections.list(NetworkInterface.getNetworkInterfaces()))
            if (usable(one)) for (InterfaceAddress address : one.getInterfaceAddresses())
                if (address.getBroadcast() != null) all.add(address.getBroadcast());
        all.add(InetAddress.getByName("255.255.255.255"));
        return all;
    }
}

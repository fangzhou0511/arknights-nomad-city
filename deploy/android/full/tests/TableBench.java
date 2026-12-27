package cn.nomadcity.fullpreview;

import java.io.BufferedReader;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Base64;

/** 在电脑上跑手机里的联机代码（Table.java）：标准输入收命令，标准输出说结果。由 联机台.mjs 启动。 */
final class TableBench {
    private static String pack(String text) {
        return Base64.getEncoder().encodeToString(text.getBytes(StandardCharsets.UTF_8));
    }

    private static String open(String text) {
        return new String(Base64.getDecoder().decode(text), StandardCharsets.UTF_8);
    }

    public static void main(String[] args) throws IOException {
        Path www = Paths.get(args[0]).toRealPath();
        PrintStream out = new PrintStream(new java.io.FileOutputStream(java.io.FileDescriptor.out), true, "UTF-8");
        Table table = new Table((what, id, a, b, c) -> {
            synchronized (out) {
                out.println(what + " " + id + " " + pack(a) + " " + pack(b) + " " + pack(c));
            }
        }, new Table.Files() {
            @Override
            public String stamp() {
                return "bench";
            }

            @Override
            public Table.Opened open(String path) throws IOException {
                Path file = www.resolve(path.substring(1)).toRealPath();
                if (!file.startsWith(www) || !Files.isRegularFile(file)) throw new IOException();
                String type = Files.probeContentType(file);
                if (path.endsWith(".js")) type = "text/javascript; charset=utf-8";
                if (path.endsWith(".html")) type = "text/html; charset=utf-8";
                if (path.endsWith(".mp3")) type = "audio/mpeg";
                return new Table.Opened(new FileInputStream(file.toFile()), Files.size(file), type == null ? "application/octet-stream" : type);
            }
        }, java.net.InetAddress.getByName("127.0.0.1"), Integer.parseInt(args[1]));
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        for (String line; (line = in.readLine()) != null; ) {
            String[] parts = line.split(" ", -1);
            table.send(parts[0], Integer.parseInt(parts[1]), open(parts[2]), open(parts[3]), open(parts[4]));
        }
        System.exit(0);
    }
}

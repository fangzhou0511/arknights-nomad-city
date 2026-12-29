package cn.nomadcity.preview;

import java.util.Objects;

public final class LocalAssetsTest {
    private static void expect(String actual, String expected) {
        if (!Objects.equals(actual, expected)) {
            throw new AssertionError("Expected " + expected + ", got " + actual);
        }
    }

    public static void main(String[] args) {
        String root = LocalAssets.HOME;
        for (String route : new String[] {"", "?view=lobby", "index.html#maker", "room/A1B2C3?view=lobby"}) {
            expect(LocalAssets.path(root + route), "index.html");
        }
        for (String script : new String[] {"page", "server", "bot"}) {
            String path = "offline/" + script + ".js";
            expect(LocalAssets.path(root + path + "?v=1"), path);
            expect(LocalAssets.mime(path), "text/javascript");
        }
        expect(LocalAssets.path(root + "assets/%E8%BD%A6.webp"), "assets/车.webp");
        expect(LocalAssets.mime("worker.mjs"), "text/javascript");
        expect(LocalAssets.mime("table.woff2"), "font/woff2");
        expect(LocalAssets.mime("style.css"), "text/css");
        expect(LocalAssets.path(root + "room/short"), "room/short");
        for (String url : new String[] {
                "https://example.org/", "http://appassets.androidplatform.net/",
                "https://appassets.androidplatform.net.example.org/",
                "https://appassets.androidplatform.net@example.org/",
                "https://appassets.androidplatform.net:8080/", "file:///android_asset/www/index.html",
                "content://local/file", "intent://external", "javascript:void(0)", "data:text/html,x",
                root + "../outside", root + "%2e%2E%2foutside", root + "%5coutside",
                root + "/outside", root + "bad%00file", root + "%zz"
        }) {
            expect(LocalAssets.path(url), null);
        }
        System.out.println("Local origin, app routes, asset MIME and blocked URLs passed.");
    }
}

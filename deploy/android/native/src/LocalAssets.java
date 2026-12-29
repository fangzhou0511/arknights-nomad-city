package cn.nomadcity.preview;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/** Shared by WebView navigation and resource loading. Never resolve network URLs. */
final class LocalAssets {
    private static final String HOST = "appassets.androidplatform.net";
    static final String HOME = "https://" + HOST + "/";
    static final String CSP = "default-src 'none'; script-src 'self'; worker-src 'self'; "
            + "connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
            + "font-src 'self' data:; media-src 'self' blob:; base-uri 'none'; "
            + "frame-ancestors 'none'; form-action 'none'";

    static String path(String url) {
        try {
            URI uri = new URI(url);
            if (!"https".equals(uri.getScheme()) || !HOST.equals(uri.getRawAuthority())) return null;
            String path = uri.getPath();
            if (path.isEmpty() || path.equals("/") || path.matches("/room/[A-Za-z0-9]{6}/?")) {
                return "index.html";
            }
            if (!path.startsWith("/") || path.contains("\\") || path.indexOf('\0') >= 0) return null;
            for (String segment : path.substring(1).split("/", -1)) {
                if (segment.isEmpty() || segment.equals(".") || segment.equals("..")) return null;
            }
            return path.substring(1);
        } catch (URISyntaxException e) {
            return null;
        }
    }

    static String mime(String path) {
        switch (path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT)) {
            case "html": return "text/html";
            case "mjs":
            case "js": return "text/javascript";
            case "json": return "application/json";
            case "txt": return "text/plain";
            case "zip": return "application/zip";
            case "css": return "text/css";
            case "wasm": return "application/wasm";
            case "webp": return "image/webp";
            case "avif": return "image/avif";
            case "jpg":
            case "jpeg": return "image/jpeg";
            case "gif": return "image/gif";
            case "png": return "image/png";
            case "ico": return "image/x-icon";
            case "svg": return "image/svg+xml";
            case "mp3": return "audio/mpeg";
            case "m4a": return "audio/mp4";
            case "ogg": return "audio/ogg";
            case "wav": return "audio/wav";
            case "mp4": return "video/mp4";
            case "webm": return "video/webm";
            case "woff": return "font/woff";
            case "woff2": return "font/woff2";
            case "otf": return "font/otf";
            case "ttf": return "font/ttf";
            default: return "application/octet-stream";
        }
    }
}

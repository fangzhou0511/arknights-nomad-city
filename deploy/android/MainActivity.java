package cn.nomadcity.pioneer;

import android.app.Activity;
import android.content.Intent;
import android.content.res.AssetManager;
import android.content.ActivityNotFoundException;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.*;
import java.io.*;
import java.util.*;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private WebView web;
    private ValueCallback<Uri[]> picker;

    private static boolean local(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getAuthority());
    }

    private static String mime(String path) {
        String suffix = path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        switch (suffix) {
            case "js": case "mjs": return "text/javascript";
            case "json": return "application/json";
            case "svg": return "image/svg+xml";
            case "woff2": return "font/woff2";
            case "webp": return "image/webp";
            case "ogg": return "audio/ogg";
            case "m4a": return "audio/mp4";
            default:
                String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(suffix);
                return type == null ? "application/octet-stream" : type;
        }
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
            Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private WebResourceResponse asset(WebResourceRequest request) {
        Uri url = request.getUrl();
        if (!local(url) || !"GET".equals(request.getMethod())) return missing();
        String path = url.getPath();
        if (path == null || !path.startsWith("/") || path.contains("..") || path.contains("\\")) return missing();
        String file = path.substring(1);
        if (file.isEmpty() || file.matches("room/[0-9A-F]{6}")) file = "index.html";
        try {
            InputStream data = getAssets().open("web/" + file, AssetManager.ACCESS_RANDOM);
            String type = mime(file);
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-store");
            headers.put("X-Content-Type-Options", "nosniff");
            // WebView may reopen a music asset at an offset after resuming.
            if (type.startsWith("audio/")) {
                int size = data.available();
                headers.put("Accept-Ranges", "bytes");
                String range = request.getRequestHeaders().get("Range");
                if (range != null && range.matches("bytes=[0-9]{1,9}-")) {
                    int offset = Integer.parseInt(range.substring(6, range.length() - 1));
                    if (offset >= size || (offset > 0 && data.skip(offset) != offset)) {
                        data.close();
                        return missing();
                    }
                    headers.put("Content-Range", "bytes " + offset + "-" + (size - 1) + "/" + size);
                    headers.put("Content-Length", String.valueOf(size - offset));
                    return new WebResourceResponse(type, null, 206, "Partial Content", headers, data);
                }
            }
            String encoding = type.startsWith("text/") || type.equals("application/json") ? "utf-8" : null;
            return new WebResourceResponse(type, encoding, 200, "OK", headers, data);
        } catch (IOException e) {
            return missing();
        }
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xff242321);
        setContentView(web);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return asset(request);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (local(url)) return false;
                if (request.isForMainFrame() && request.hasGesture() && "https".equals(url.getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, url)); }
                    catch (ActivityNotFoundException ignored) { }
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = callback;
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(pick, 105); }
                catch (ActivityNotFoundException e) { picker = null; callback.onReceiveValue(null); }
                return true;
            }
        });
        web.loadUrl("https://" + HOST + "/");
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != 105 || picker == null) return;
        Uri[] uris = WebChromeClient.FileChooserParams.parseResult(result, data);
        if (uris != null) {
            for (Uri uri : uris) {
                if (!"content".equals(uri.getScheme())) { uris = null; break; }
            }
        }
        picker.onReceiveValue(uris);
        picker = null;
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (!focused) return;
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController bars = getWindow().getInsetsController();
            if (bars != null) {
                bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                bars.hide(WindowInsets.Type.systemBars());
            }
        } else {
            web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    @Override protected void onPause() { web.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onDestroy() {
        if (picker != null) picker.onReceiveValue(null);
        web.destroy();
        super.onDestroy();
    }
}

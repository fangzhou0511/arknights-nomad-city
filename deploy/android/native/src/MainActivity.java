package cn.nomadcity.preview;

import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

public final class MainActivity extends Activity {
    private WebView web;
    private FrameLayout screen;
    private View fullscreen;
    private WebChromeClient.CustomViewCallback callback;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        screen = new FrameLayout(this);
        setContentView(screen);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        web = new WebView(this);
        web.setBackgroundColor(0xff242321);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(true);
        settings.setTextZoom(100);
        web.setWebViewClient(new LocalClient());
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback done) {
                if (fullscreen != null) {
                    done.onCustomViewHidden();
                    return;
                }
                fullscreen = view;
                callback = done;
                screen.addView(view, -1, -1);
                web.setVisibility(View.GONE);
                immersive();
            }

            @Override
            public void onHideCustomView() {
                exitFullscreen();
            }
        });
        screen.addView(web, -1, -1);
        web.loadUrl(LocalAssets.HOME);
    }

    private final class LocalClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return LocalAssets.path(request.getUrl().toString()) == null;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            String path = LocalAssets.path(request.getUrl().toString());
            if (path == null || !"GET".equals(request.getMethod())) {
                return error(403, "Forbidden");
            }
            try {
                String mime = LocalAssets.mime(path);
                Map<String, String> headers = new HashMap<>();
                headers.put("Content-Security-Policy", LocalAssets.CSP);
                headers.put("X-Content-Type-Options", "nosniff");
                headers.put("Cache-Control", "no-store");
                InputStream data = getAssets().open("www/" + path);
                return new WebResourceResponse(mime, mime.startsWith("text/") ? "UTF-8" : null,
                        200, "OK", headers, data);
            } catch (IOException e) {
                return error(404, "Not Found");
            }
        }

        private WebResourceResponse error(int status, String reason) {
            return new WebResourceResponse("text/plain", "UTF-8", status, reason, null,
                    new ByteArrayInputStream(new byte[0]));
        }
    }

    @SuppressWarnings("deprecation") // Android 8–10 need the legacy system UI flags.
    private void immersive() {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controller.hide(WindowInsets.Type.systemBars());
            }
            return;
        }
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) immersive();
    }

    private void exitFullscreen() {
        if (fullscreen == null) return;
        screen.removeView(fullscreen);
        fullscreen = null;
        web.setVisibility(View.VISIBLE);
        WebChromeClient.CustomViewCallback done = callback;
        callback = null;
        done.onCustomViewHidden();
        immersive();
    }

    @Override
    @SuppressWarnings("deprecation") // The manifest selects the compatibility back callback.
    public void onBackPressed() {
        if (fullscreen != null) exitFullscreen();
        else if (web.canGoBack()) web.goBack();
        else moveTaskToBack(true);
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onDestroy() {
        exitFullscreen();
        screen.removeView(web);
        web.destroy();
        super.onDestroy();
    }
}

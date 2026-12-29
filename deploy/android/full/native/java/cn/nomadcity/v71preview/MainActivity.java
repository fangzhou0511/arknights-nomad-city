package cn.nomadcity.v71preview;

import android.annotation.TargetApi;
import android.app.Activity;
import android.app.ActivityManager;
import android.app.AlertDialog;
import android.app.ApplicationExitInfo;
import android.content.ClipData;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.graphics.Insets;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.os.PowerManager;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.DisplayCutout;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** 一个全屏网页窗口，所有文件都从安装包里读。 */
public class MainActivity extends Activity {
    /** 谷歌保留给 App 内置网页的域名，不对应任何真实网站。 */
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/";
    /** 与V71 增强版网页的兼容层一致。 */
    private static final int OLDEST_CHROME = 101;
    private static final String CSP =
            "default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; "
                    + "media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; "
                    + "worker-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'self'; form-action 'self'";
    private static boolean local(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getEncodedAuthority());
    }
    private WebView web;
    private Sounds sounds;
    private Table table;
    private final Handler main = new Handler(Looper.getMainLooper());
    /** 从「用 App 打开」进来的邀请，等网页来取。 */
    private volatile String invited = "";
    /** 刘海占的宽度，网页像素：左,上,右,下。网页在另一条线程里读。 */
    private volatile String cutout = "0,0,0,0";
    /** 网页要选文件（导入对局）时等着的回话。 */
    private ValueCallback<Uri[]> picking;
    /** 这次打开以来，网页进程被系统收走过几次。 */
    private volatile int lostPages;
    /** 键盘占的高度，网页像素。 */
    private int keyboard;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0)
            WebView.setWebContentsDebuggingEnabled(true);
        // 键盘弹出时网页不跟着变矮，只告诉它键盘多高（host/keyboard.ts）。
        // 安卓 11 以前系统不报键盘高度，仍按老办法由系统压矮窗口。
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        openGame();
        checkBrowser();
    }

    private void openGame() {
        // 网页刚打开时以为屏幕是常亮的，重新打开也要对得上。
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        web.setBackgroundColor(0xFF242321);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(true);
        // 系统大字体会撑破棋桌。
        settings.setTextZoom(100);
        web.setWebViewClient(new LocalFiles());
        web.setWebChromeClient(new Links());
        web.addJavascriptInterface(new Shell(), "nomadShell");
        if (sounds == null) sounds = new Sounds(this);
        sounds.attach(web);
        web.addJavascriptInterface(sounds, "nomadSounds");
        if (table == null) table = new Table(this::tellPage, new Packed());
        web.addJavascriptInterface(new Wire(), "nomadWire");
        // 开着房间切到后台时，别先收走网页进程。
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        web.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 28) readCutout(insets.getDisplayCutout());
            return view.onApplyWindowInsets(Build.VERSION.SDK_INT >= 30 ? readKeyboard(insets) : insets);
        });
        setContentView(web);
        // 网页有了焦点，浏览器内核才肯处理相机请求；没碰过屏幕时默认没有。
        web.requestFocus();
        web.loadUrl(HOME);
        hideBars();
        pretendCutout(getIntent());
        readInvitation(getIntent());
    }

    /** 网络线程说的话，按先后交给网页。 */
    private void tellPage(String what, int id, String a, String b, String c) {
        String call = "window.nomadHeard&&nomadHeard(" + JSONObject.quote(what) + "," + id + "," + JSONObject.quote(a)
                + "," + JSONObject.quote(b) + "," + JSONObject.quote(c) + ")";
        main.post(() -> {
            if (!isDestroyed()) web.evaluateJavascript(call, null);
        });
    }

    /** nomadcitypreview://join?at=192.168.1.5:18105&room=ABC123。只填进「加入」窗口，点了才会连。 */
    private final java.util.concurrent.ConcurrentLinkedQueue<String> files67=new java.util.concurrent.ConcurrentLinkedQueue<>();
    private void readInvitation(Intent intent) {
        boolean send=Intent.ACTION_SEND.equals(intent.getAction());
        String type67=intent.getType();
        if(type67==null&&Intent.ACTION_VIEW.equals(intent.getAction())&&"content".equals(intent.getScheme()))try{type67=intent.resolveType(this);}catch(Exception ignored){}
        if((send||Intent.ACTION_VIEW.equals(intent.getAction()))&&
                ("application/octet-stream".equals(type67)||"application/gzip".equals(type67)||"application/x-gzip".equals(type67))) {
            Object raw=send?intent.getParcelableExtra(Intent.EXTRA_STREAM):intent.getData();
            if(!(raw instanceof Uri)||!"content".equals(((Uri)raw).getScheme()))return;
            intent.removeExtra(Intent.EXTRA_STREAM);intent.setData(null);
            new Thread(()->{
                String result="!";
                try(InputStream in=getContentResolver().openInputStream((Uri)raw);
                    java.io.ByteArrayOutputStream bytes=new java.io.ByteArrayOutputStream()){
                    int n;byte[] buf=new byte[32768];
                    while((n=in.read(buf))!=-1){
                        if(bytes.size()+n>30000000)throw new IOException();
                        bytes.write(buf,0,n);
                    }
                    if(bytes.size()>0)result=Base64.encodeToString(bytes.toByteArray(),Base64.NO_WRAP);
                }catch(Exception ignored){}
                final String data=result;
                runOnUiThread(()->{if(!isDestroyed()){
                    if(files67.size()<2)files67.add(data);
                    web.evaluateJavascript("window.dispatchEvent(new Event('file67'))",null);
                }});
            },"incoming-record").start();
            return;
        }
        if (Intent.ACTION_SEND.equals(intent.getAction()) && intent.getType()!=null && intent.getType().startsWith("image/")) {
            Object source=intent.getParcelableExtra(Intent.EXTRA_STREAM);
            intent.removeExtra(Intent.EXTRA_STREAM);
            if (!(source instanceof Uri) || !"content".equals(((Uri)source).getScheme())) return;
            new Thread(() -> {
                String picture="";
                try (InputStream input=getContentResolver().openInputStream((Uri)source);
                     java.io.ByteArrayOutputStream bytes=new java.io.ByteArrayOutputStream()) {
                    byte[] buf=new byte[16384]; int n;
                    while ((n=input.read(buf))!=-1) {
                        if(bytes.size()+n>12*1024*1024) throw new java.io.IOException();
                        bytes.write(buf,0,n);
                    }
                    picture=Base64.encodeToString(bytes.toByteArray(),Base64.NO_WRAP);
                } catch(Exception ignored) {}
                final String result="image64:"+picture;
                runOnUiThread(()->{if(!isDestroyed()){invited=result;web.evaluateJavascript("window.nomadInvited&&nomadInvited()",null);}});
            },"room-image").start();
            return;
        }
        Uri link = intent.getData();
        if (link == null || !("cn.nomadcity.expedition".equals(getPackageName())?"nomadcity105":"nomadcitypreview").equals(link.getScheme()) || !"join".equals(link.getHost())) return;
        invited = link.toString();
        intent.setData(null);
        web.evaluateJavascript("window.nomadInvited&&nomadInvited()", null);
    }

    /** 网页叫网络做事，见 Table。 */
    private volatile boolean liveGuest;
    private boolean background;
    private void turnNote(String text) {
        android.app.NotificationManager manager = getSystemService(android.app.NotificationManager.class);
        if (manager == null) return;
        if (!background || text == null || text.isEmpty()) {
            manager.cancel(6101);
            return;
        }
        if (!manager.areNotificationsEnabled()) return;
        String channel = "nomad-actions";
        manager.createNotificationChannel(new android.app.NotificationChannel(channel, "联机待办",
                android.app.NotificationManager.IMPORTANCE_DEFAULT));
        android.app.PendingIntent resume = android.app.PendingIntent.getActivity(this, 61,
                new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP),
                android.app.PendingIntent.FLAG_IMMUTABLE | android.app.PendingIntent.FLAG_UPDATE_CURRENT);
        try {
            manager.notify(6101, new android.app.Notification.Builder(this, channel)
                    .setSmallIcon(getResources().getIdentifier("table","drawable",getPackageName()))
                    .setContentTitle("游城拓荒 · 联机").setContentText(text)
                    .setContentIntent(resume).setAutoCancel(true).setTimeoutAfter(120000)
                    .setVisibility(android.app.Notification.VISIBILITY_PRIVATE).build());
        } catch (SecurityException denied) { manager.cancel(6101); }
    }

    private class Wire {
        @JavascriptInterface
        public void send(String what, int id, String a, String b, String c) {
            if (what.equals("buzz66")) {
                runOnUiThread(() -> {
                    if (!background) {
                        android.os.Vibrator motor = (android.os.Vibrator)getSystemService(VIBRATOR_SERVICE);
                        if (motor != null && motor.hasVibrator()) motor.vibrate(android.os.VibrationEffect.createOneShot(100, android.os.VibrationEffect.DEFAULT_AMPLITUDE));
                    }
                });
                return;
            }
            if (what.equals("live-guest")) { liveGuest = "1".equals(b); return; }
            if (what.equals("turn-note")) {
                runOnUiThread(() -> turnNote(b));
                return;
            }
            // host 和 note 的 b 是通知上写的字。
            if (what.equals("host") || what.equals("note")) HostService.start(MainActivity.this, b);
            if (what.equals("unhost")) HostService.stop(MainActivity.this);
            if (!what.equals("note")) table.send(what, id, a, b, c);
        }

        @JavascriptInterface
        public String invited() {
            String now = invited;
            invited = "";
            return now;
        }

        /** 系统会不会在后台停掉它：true 是已经允许一直运行。 */
        @JavascriptInterface
        public boolean trusted() {
            return ((PowerManager) getSystemService(POWER_SERVICE)).isIgnoringBatteryOptimizations(getPackageName());
        }

        /** 请玩家点一下系统的「允许在后台运行」。 */
        @JavascriptInterface
        public void askTrust() {
            runOnUiThread(() -> {
                Uri me = Uri.parse("package:" + getPackageName());
                for (String page : new String[] {Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS})
                    try {
                        startActivity(new Intent(page, me));
                        return;
                    } catch (ActivityNotFoundException | SecurityException absent) {
                        // 有的系统没有这一页，改开应用详情。
                    }
            });
        }

        /** 相机被拒绝过，系统不再问了：打开应用详情让玩家自己开。 */
        @JavascriptInterface
        public void askCamera() {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.parse("package:" + getPackageName())));
                } catch (ActivityNotFoundException absent) {
                    // 没有这一页就只能自己去系统设置里找。
                }
            });
        }

        /** 安卓 13 起，开房那条通知要玩家同意才看得见；不同意也能开房。 */
        @JavascriptInterface
        public void askNote() {
            if (Build.VERSION.SDK_INT >= 33) runOnUiThread(() ->
                    requestPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, 8));
        }

        /** 发给朋友：系统的分享菜单。 */
        @JavascriptInterface
        public void share(String text) {
            runOnUiThread(() -> startActivity(Intent.createChooser(
                    new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), "邀请朋友")));
        }

        /** 用手机浏览器打开，下载房主那边的安装包时用。 */
        @JavascriptInterface
        public void browse(String url) {
            runOnUiThread(() -> openOutside(Uri.parse(url)));
        }
    }

    /** 浏览器里的朋友要的文件，和 App 自己用的是同一份。 */
    private class Packed implements Table.Files {
        private String stamp;

        @Override
        public synchronized String stamp() {
            if (stamp == null) stamp = Long.toString(new File(getApplicationInfo().sourceDir).lastModified(), 36);
            return stamp;
        }

        @Override
        public Table.Opened open(String path) throws IOException {
            if (path.equals("/app.apk")) {
                File apk = new File(getApplicationInfo().sourceDir);
                return new Table.Opened(new FileInputStream(apk), apk.length(), "application/vnd.android.package-archive");
            }
            AssetFileDescriptor file = getAssets().openFd("www" + path);
            String type = mime(path);
            return new Table.Opened(file.createInputStream(), file.getLength(), text(type) ? type + "; charset=utf-8" : type);
        }
    }

    /** 记下键盘多高，再把它从边距里去掉，免得网页组件自己又压矮一次。 */
    @TargetApi(30)
    private WindowInsets readKeyboard(WindowInsets insets) {
        int now = Math.round(insets.getInsets(WindowInsets.Type.ime()).bottom
                / getResources().getDisplayMetrics().density);
        if (now != keyboard) {
            keyboard = now;
            web.evaluateJavascript("window.nomadKeyboard && nomadKeyboard(" + now + ")", null);
        }
        return new WindowInsets.Builder(insets)
                .setInsets(WindowInsets.Type.ime(), Insets.NONE)
                .setVisible(WindowInsets.Type.ime(), false)
                .build();
    }

    @TargetApi(28)
    private void readCutout(DisplayCutout hole) {
        float dp = getResources().getDisplayMetrics().density;
        String now = hole == null ? "0,0,0,0"
                : Math.round(hole.getSafeInsetLeft() / dp) + "," + Math.round(hole.getSafeInsetTop() / dp) + ","
                        + Math.round(hole.getSafeInsetRight() / dp) + "," + Math.round(hole.getSafeInsetBottom() / dp);
        if (now.equals(cutout)) return;
        cutout = now;
        web.evaluateJavascript("window.nomadCutout && nomadCutout('" + now + "')", null);
    }

    /** 只有调试包：am start 带 --ei cutLeft 48 或 cutRight 48，假装屏幕那边有刘海。 */
    private void pretendCutout(Intent intent) {
        if (Build.VERSION.SDK_INT < 30 || (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0) return;
        // am start 带 --ei ime 300：假装弹出 300 网页像素高的键盘，0 是收起。
        if (intent.hasExtra("ime")) {
            int tall = Math.round(intent.getIntExtra("ime", 0) * getResources().getDisplayMetrics().density);
            web.post(() -> web.dispatchApplyWindowInsets(new WindowInsets.Builder()
                    .setInsets(WindowInsets.Type.ime(), Insets.of(0, 0, 0, tall)).build()));
            return;
        }
        if (!intent.hasExtra("cutLeft") && !intent.hasExtra("cutRight")) return;
        float dp = getResources().getDisplayMetrics().density;
        int left = Math.round(intent.getIntExtra("cutLeft", 0) * dp);
        int right = Math.round(intent.getIntExtra("cutRight", 0) * dp);
        web.post(() -> {
            int w = web.getWidth(), h = web.getHeight();
            web.dispatchApplyWindowInsets(new WindowInsets.Builder()
                    .setDisplayCutout(new DisplayCutout(Insets.of(left, 0, right, 0),
                            left > 0 ? new Rect(0, h / 2 - 60, left, h / 2 + 60) : null, null,
                            right > 0 ? new Rect(w - right, h / 2 - 60, w, h / 2 + 60) : null, null))
                    .build());
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        pretendCutout(intent);
        readInvitation(intent);
    }

    /** 网页能叫外壳做的事，只有这几件。 */
    private class Shell {
        @JavascriptInterface public String takeFile67(){return files67.poll();}
        /** 网页里问过「退出游城拓荒？」，玩家点了退出。 */
        @JavascriptInterface
        public void quit() {
            runOnUiThread(MainActivity.this::finish);
        }

        @JavascriptInterface
        public String cutout() {
            return cutout;
        }

        /** 有的系统弹了键盘却不报高度，网页会来问：看窗口底下被盖住多少。 */
        @JavascriptInterface
        public int covered() {
            if (Build.VERSION.SDK_INT < 30) return 0;
            Rect seen = new Rect();
            View all = getWindow().getDecorView();
            all.getWindowVisibleDisplayFrame(seen);
            int hidden = all.getHeight() - seen.bottom;
            // 太矮的不是键盘，是导航条。
            return seen.height() <= 0 || hidden < all.getHeight() / 5 ? 0
                    : Math.round(hidden / getResources().getDisplayMetrics().density);
        }

        /** 「导出记录」里写的手机情况，不含任何编号。 */
        @JavascriptInterface
        public String device() {
            JSONObject all = new JSONObject();
            try {
                all.put("model", Build.MANUFACTURER + " " + Build.MODEL);
                all.put("android", Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")");
                PackageInfo view = WebView.getCurrentWebViewPackage();
                all.put("webview", view == null ? null : view.packageName + " " + view.versionName);
                all.put("lostPages", lostPages);
                ActivityManager manager = (ActivityManager) getSystemService(ACTIVITY_SERVICE);
                ActivityManager.MemoryInfo memory = new ActivityManager.MemoryInfo();
                manager.getMemoryInfo(memory);
                all.put("memoryMB", memory.totalMem >> 20);
                all.put("freeMB", memory.availMem >> 20);
                if (Build.VERSION.SDK_INT >= 30) all.put("exits", exits(manager));
            } catch (JSONException | RuntimeException unknown) {
                // 问不到的就不写。
            }
            return all.toString();
        }

        /** 系统前几次为什么关掉这个 App：原因的编号见 ApplicationExitInfo。 */
        @TargetApi(30)
        private JSONArray exits(ActivityManager manager) throws JSONException {
            JSONArray all = new JSONArray();
            for (ApplicationExitInfo one : manager.getHistoricalProcessExitReasons(getPackageName(), 0, 8))
                all.put(new JSONObject().put("at", one.getTimestamp()).put("reason", one.getReason())
                        .put("status", one.getStatus()).put("importance", one.getImportance())
                        .put("process", one.getProcessName()).put("text", one.getDescription()));
            return all;
        }

        /** 打开系统的分享菜单。返回空字是成功，否则是原因。 */
        @JavascriptInterface
        public String shareFile(String name, String base64) {
            try {
                Uri file = RecordFile.keep(MainActivity.this, name, Base64.decode(base64, Base64.DEFAULT));
                Intent send = new Intent(Intent.ACTION_SEND).setType(RecordFile.typeOf(name))
                        .putExtra(Intent.EXTRA_STREAM, file)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                send.setClipData(ClipData.newRawUri(name, file));
                runOnUiThread(() -> startActivity(Intent.createChooser(send, name.contains("公共棋盘")?"分享公共棋盘":name.contains("换机")?"分享换机备份":name.endsWith(".png")?"分享战报":"分享对局记录")));
                return "";
            } catch (IOException | RuntimeException failed) {
                return "没能分享：" + failed.getMessage();
            }
        }

        /** 存进「下载/游城拓荒V71」。安卓 10 起不用权限；更旧的请用分享。 */
        @JavascriptInterface
        public String saveFile(String name, String base64) {
            if (Build.VERSION.SDK_INT < 29) return "这台手机的系统较旧，请用「分享」";
            Uri file = null;
            try {
                ContentValues about = new ContentValues();
                about.put(MediaStore.Downloads.DISPLAY_NAME, name);
                about.put(MediaStore.Downloads.MIME_TYPE, RecordFile.typeOf(name));
                about.put(MediaStore.Downloads.RELATIVE_PATH, "Download/游城拓荒V71");
                file = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, about);
                if (file == null) return "手机没让存";
                try (OutputStream out = getContentResolver().openOutputStream(file)) {
                    out.write(Base64.decode(base64, Base64.DEFAULT));
                }
                return "";
            } catch (IOException | RuntimeException failed) {
                if (file != null) getContentResolver().delete(file, null, null);
                return "没能存下：" + failed.getMessage();
            }
        }

        /** 屏幕要不要一直亮着；不要时按系统自己的熄屏时间算。 */
        @JavascriptInterface
        public void keepAwake(boolean on) {
            runOnUiThread(() -> {
                int flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
                if (on) getWindow().addFlags(flag);
                else getWindow().clearFlags(flag);
            });
        }

        /** 拖地图时，屏幕两边的这一段不当成「侧滑返回」；两个数一样就是还给系统。 */
        @JavascriptInterface
        public void keepEdges(int top, int bottom) {
            if (Build.VERSION.SDK_INT < 29) return;
            web.post(() -> {
                float dp = getResources().getDisplayMetrics().density;
                int strip = Math.round(40 * dp), from = Math.round(top * dp), to = Math.round(bottom * dp);
                web.setSystemGestureExclusionRects(to <= from ? Collections.emptyList()
                        : Arrays.asList(new Rect(0, from, strip, to),
                                new Rect(web.getWidth() - strip, from, web.getWidth(), to)));
                // 系统不提供查询，调试时用 adb logcat -s nomad 看。
                android.util.Log.d("nomad", "两边不收侧滑 " + web.getSystemGestureExclusionRects());
            });
        }
    }

    private void checkBrowser() {
        PackageInfo info = WebView.getCurrentWebViewPackage();
        if (info == null || info.versionName == null) return;
        try {
            int major = Integer.parseInt(info.versionName.split("\\.")[0]);
            if (major >= OLDEST_CHROME) return;
        } catch (NumberFormatException unknownVersion) {
            return;
        }
        // 同一个版本只提醒一次。
        SharedPreferences seen = getPreferences(MODE_PRIVATE);
        if (info.versionName.equals(seen.getString("webview", null))) return;
        seen.edit().putString("webview", info.versionName).apply();
        new AlertDialog.Builder(this)
                .setTitle("系统网页组件较旧")
                .setMessage("这台手机的 Android System WebView 是 " + info.versionName
                        + "，游戏需要 " + OLDEST_CHROME
                        + " 以上。如果画面不正常，请在应用商店更新“Android System WebView”。")
                .setPositiveButton("知道了", null)
                .show();
    }

    @SuppressWarnings("deprecation")
    private void hideBars() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) hideBars();
    }

    @Override
    protected void onPause() {
        background = true;
        sounds.leave();
        // 开着房间就让网页照常运行，朋友还在玩。
        if (!table.hosting() && !liveGuest) web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        background = false;
        turnNote("");
        web.onResume();
        sounds.back();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // 先关网页里最上面的窗口，没有窗口时才问要不要退出。
        web.evaluateJavascript("window.nomadBack ? nomadBack() : false", closed -> {
            if (!"true".equals(closed) && !isFinishing()) askToQuit();
        });
    }

    private void askToQuit() {
        // 用游戏自己的窗口问，见 host/back.ts；网页没起来时才用系统的。
        web.evaluateJavascript("window.nomadQuit ? nomadQuit(" + table.hosting() + ") : false", asked -> {
            if (!"true".equals(asked) && !isFinishing()) askPlainly();
        });
    }

    private void askPlainly() {
        new AlertDialog.Builder(this)
                .setMessage(table.hosting() ? "退出后朋友会先断开。你重新打开游戏，房间会自动开起来，大家接着打。"
                        : "退出游城拓荒？对局已自动保存，下次从首页继续。")
                .setPositiveButton("退出", (dialog, which) -> finish())
                .setNegativeButton("继续玩", null)
                .show();
    }

    @Override
    protected void onDestroy() {
        turnNote("");
        sounds.clear();
        table.stop(false);
        HostService.stop(this);
        web.destroy();
        super.onDestroy();
    }

    private static final int PICK = 7;
    private static final int CAMERA = 9;
    /** 网页在等相机权限的答复。 */
    private PermissionRequest filming;

    /** 只给画面，不给声音。 */
    private void film(PermissionRequest request, boolean allowed) {
        if (allowed) request.grant(new String[] {PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        else request.deny();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] answers) {
        super.onRequestPermissionsResult(code, names, answers);
        if (code != CAMERA || filming == null) return;
        film(filming, answers.length > 0 && answers[0] == PackageManager.PERMISSION_GRANTED);
        filming = null;
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK || picking == null) return;
        Uri[] files = null;
        if (result == RESULT_OK && data != null) {
            // 选了好几个时放在 ClipData 里，只选一个时两处都可能有。
            ClipData many = data.getClipData();
            if (many != null && many.getItemCount() > 0) {
                files = new Uri[many.getItemCount()];
                for (int i = 0; i < files.length; i++) files[i] = many.getItemAt(i).getUri();
            } else if (data.getData() != null) files = new Uri[] {data.getData()};
        }
        picking.onReceiveValue(files);
        picking = null;
    }

    private void openOutside(Uri uri) {
        String scheme = uri.getScheme();
        if (!"https".equals(scheme) && !"http".equals(scheme)) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException noBrowser) {
            // 没有浏览器就不打开。
        }
    }

    /** 网页里的外部链接交给手机浏览器。 */
    private class Links extends WebChromeClient {
        /** 扫码要用相机；只答应自己的网页。 */
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            if (!local(request.getOrigin())
                    || !Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) {
                request.deny();
                return;
            }
            if (checkSelfPermission("android.permission.CAMERA") == PackageManager.PERMISSION_GRANTED) {
                film(request, true);
                return;
            }
            if (filming != null) filming.deny();
            filming = request;
            requestPermissions(new String[] {"android.permission.CAMERA"}, CAMERA);
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (filming == request) filming = null;
        }

        /** 「导入对局」、创作台打开卡包和图片：用系统的文件选择。 */
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> answer, FileChooserParams wanted) {
            if (picking != null) picking.onReceiveValue(null);
            picking = answer;
            // 创作台选图片、音效时只列图片、音频。
            String[] types = wanted.getAcceptTypes();
            boolean picture = types != null && types.length == 1
                    && (types[0].startsWith("image/") || types[0].startsWith("audio/"));
            try {
                startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType(picture ? types[0] : "*/*")
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE,
                                wanted.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE)
                        // 直接打开「存到手机」的那个文件夹；没有就由系统决定。
                        .putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(
                                "com.android.externalstorage.documents", "primary:Download/游城拓荒V71")), PICK);
                return true;
            } catch (ActivityNotFoundException noPicker) {
                picking = null;
                return false;
            }
        }

        @Override
        public boolean onCreateWindow(WebView view, boolean dialog, boolean gesture, Message result) {
            if (!gesture) return false;
            WebView probe = new WebView(MainActivity.this);
            probe.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                    openOutside(request.getUrl());
                    v.post(v::destroy);
                    return true;
                }
            });
            ((WebView.WebViewTransport) result.obj).setWebView(probe);
            result.sendToTarget();
            return true;
        }
    }

    private class LocalFiles extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (local(request.getUrl())) return false;
            if (request.isForMainFrame() && request.hasGesture()) openOutside(request.getUrl());
            return true;
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // 内存不足时系统会收掉网页进程；重新打开，对局从存档继续。
            lostPages++;
            web.destroy();
            openGame();
            return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!local(url)) return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", null,
                    new ByteArrayInputStream(new byte[0]));
            String path = url.getPath();
            if (path == null || path.equals("/") || path.matches("/room/[A-Za-z0-9]{6}/?")) path = "/index.html";
            if (path.contains("..") || path.contains("\\") || path.indexOf('\0') >= 0) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null,
                        new ByteArrayInputStream(new byte[0]));
            }
            String file = "www" + path;
            Map<String, String> headers = new HashMap<>();
            headers.put("Content-Security-Policy", CSP);
            headers.put("X-Content-Type-Options", "nosniff");
            headers.put("Cache-Control", "no-cache");
            String type = mime(path);
            try {
                String range = request.getRequestHeaders().get("Range");
                if (type.startsWith("audio/")) {
                    headers.put("Accept-Ranges", "bytes");
                    if (range != null) return part(file, type, range, headers);
                }
                return new WebResourceResponse(
                        type, text(type) ? "utf-8" : null, 200, "OK", headers, getAssets().open(file));
            } catch (IOException missing) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", headers,
                        new ByteArrayInputStream(new byte[0]));
            }
        }

        /** 音乐跳转播放时只取其中一段。 */
        private WebResourceResponse part(String file, String type, String range,
                Map<String, String> headers) throws IOException {
            long size;
            try (AssetFileDescriptor fd = getAssets().openFd(file)) {
                size = fd.getLength();
            }
            String[] ends = range.replace("bytes=", "").split(",")[0].split("-", 2);
            long first;
            long last;
            try {
                if (ends[0].isEmpty()) {
                    first = Math.max(0, size - Long.parseLong(ends[1]));
                    last = size - 1;
                } else {
                    first = Long.parseLong(ends[0]);
                    last = ends[1].isEmpty() ? size - 1 : Math.min(size - 1, Long.parseLong(ends[1]));
                }
            } catch (RuntimeException invalid) {
                first = 0;
                last = size - 1;
            }
            if (first > last) {
                headers.put("Content-Range", "bytes */" + size);
                return new WebResourceResponse(type, null, 416, "Range Not Satisfiable", headers,
                        new ByteArrayInputStream(new byte[0]));
            }
            InputStream in = getAssets().open(file);
            for (long left = first; left > 0; ) {
                long skipped = in.skip(left);
                if (skipped <= 0) break;
                left -= skipped;
            }
            headers.put("Content-Range", "bytes " + first + "-" + last + "/" + size);
            headers.put("Content-Length", String.valueOf(last - first + 1));
            return new WebResourceResponse(
                    type, null, 206, "Partial Content", headers, new Limited(in, last - first + 1));
        }
    }

    private static final class Limited extends FilterInputStream {
        private long left;

        Limited(InputStream in, long length) {
            super(in);
            left = length;
        }

        @Override
        public int read() throws IOException {
            if (left <= 0) return -1;
            int value = super.read();
            if (value >= 0) left--;
            return value;
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            if (left <= 0) return -1;
            int count = super.read(buffer, offset, (int) Math.min(length, left));
            if (count > 0) left -= count;
            return count;
        }
    }

    private static boolean text(String type) {
        return type.startsWith("text/") || type.equals("application/json") || type.equals("image/svg+xml");
    }

    private static String mime(String path) {
        switch (path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT)) {
            case "html": return "text/html";
            case "mjs":
            case "js": return "text/javascript";
            case "css": return "text/css";
            case "json": return "application/json";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            case "jpg": return "image/jpeg";
            case "webp": return "image/webp";
            case "woff2": return "font/woff2";
            case "mp3": return "audio/mpeg";
            case "txt": return "text/plain";
            default: return "application/octet-stream";
        }
    }
}

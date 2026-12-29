package cn.nomadcity.v71preview;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/**
 * 开房期间挂一条通知，让系统知道 App 在后台也有事做：房主切出去、锁屏，朋友还能接着玩。
 * 有的手机省电很严，还是会停掉它。那就靠下次打开时把房间照原样开起来（host/table.ts）。
 */
public class HostService extends Service {
    private static final String CHANNEL = "table";
    private static final int NOTE = 105;
    private PowerManager.WakeLock awake;
    private WifiManager.WifiLock wifi;
    private WifiManager.MulticastLock calls;

    static void start(Context context, String text) {
        Intent intent = new Intent(context, HostService.class).putExtra("text", text);
        try {
            context.startForegroundService(intent);
        } catch (RuntimeException background) {
            // 不在前台时系统不让起；回到前台时网页会再叫一次。
        }
    }

    static void stop(Context context) {
        context.stopService(new Intent(context, HostService.class));
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    @SuppressWarnings("deprecation")
    public int onStartCommand(Intent intent, int flags, int id) {
        String text = intent == null ? null : intent.getStringExtra("text");
        Notification note = notification(text == null ? "朋友可以连进来" : text);
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
        else startForeground(NOTE, note);
        if (awake == null) {
            // 锁屏后处理器和 Wi-Fi 都不睡，朋友的操作才有人接。最多六小时，忘了关也不会一直耗电。
            long most = 6 * 3600_000L;
            awake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "nomad:table");
            awake.acquire(most);
            WifiManager manager = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
            if (manager != null) {
                wifi = manager.createWifiLock(Build.VERSION.SDK_INT >= 29
                        ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF, "nomad:table");
                wifi.acquire();
                calls = manager.createMulticastLock("nomad:table");
                calls.acquire();
            }
        }
        return START_NOT_STICKY;
    }

    private Notification notification(String text) {
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        NotificationChannel channel = new NotificationChannel(CHANNEL, "开房", NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
        return new Notification.Builder(this, CHANNEL)
                .setSmallIcon(Icon.createWithResource(this, icon(this)))
                .setContentTitle("游城拓荒 · V71 · 正在开房")
                .setContentText(text)
                .setOngoing(true)
                .setContentIntent(PendingIntent.getActivity(this, 0,
                        new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                        PendingIntent.FLAG_IMMUTABLE))
                .build();
    }

    /** 打包时没有生成 R 类，按名字找。 */
    private static int icon(Context context) {
        return context.getResources().getIdentifier("table", "drawable", context.getPackageName());
    }

    @Override
    public void onTaskRemoved(Intent root) {
        // 从最近任务里划掉了：游戏页已经没了，留着通知只会骗人。
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (awake != null && awake.isHeld()) awake.release();
        if (wifi != null && wifi.isHeld()) wifi.release();
        if (calls != null && calls.isHeld()) calls.release();
        super.onDestroy();
    }
}

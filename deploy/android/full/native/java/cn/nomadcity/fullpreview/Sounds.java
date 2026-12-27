package cn.nomadcity.fullpreview;

import android.content.res.AssetFileDescriptor;
import android.app.Activity;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.io.IOException;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * 音乐和角色语音用系统的播放器放。网页自己的播放组件在切后台回来后会一直停在「正在载入」，
 * 从网页里救不回来。网页那头见 shell-audio.ts；按钮音效仍由网页放。
 */
final class Sounds implements AudioManager.OnAudioFocusChangeListener {
    private static final int TICK = 400;
    private final Activity app;
    private final AudioManager system;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<Integer, Voice> all = new HashMap<>();
    private WebView web;
    private boolean ducked;
    /** 人不在 App 里：什么都不放。 */
    private boolean away;

    private final class Voice {
        final int id;
        final boolean music;
        MediaPlayer player;
        boolean ready;
        /** 网页要它响着。被系统打断时仍是 true，声音还回来就接着放。 */
        boolean wanted;
        boolean loop;
        float volume;
        int from;

        Voice(int id, boolean music) {
            this.id = id;
            this.music = music;
        }

        void open(String file) {
            player = new MediaPlayer();
            player.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_GAME)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());
            player.setOnPreparedListener(p -> {
                ready = true;
                p.setLooping(loop);
                if (from > 0) p.seekTo(from);
                start();
            });
            player.setOnCompletionListener(p -> {
                wanted = false;
                tell("ended");
            });
            player.setOnErrorListener((p, what, extra) -> {
                failed(what + "/" + extra);
                return true;
            });
            try (AssetFileDescriptor fd = app.getAssets().openFd(file)) {
                player.setDataSource(fd.getFileDescriptor(), fd.getStartOffset(), fd.getLength());
                player.prepareAsync();
            } catch (IOException | RuntimeException broken) {
                failed(String.valueOf(broken.getMessage()));
            }
        }

        void start() {
            if (!ready || !wanted || away) return;
            // 正在响铃或通话：不抢，等系统把声音还回来。
            if (system.getMode() != AudioManager.MODE_NORMAL) {
                tell("pause");
                return;
            }
            if (music) {
                system.requestAudioFocus(Sounds.this, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
                ducked = false;
            }
            try {
                loud();
                player.start();
                tell("playing");
                main.removeCallbacks(tick);
                main.postDelayed(tick, TICK);
            } catch (IllegalStateException broken) {
                failed("start");
            }
        }

        final Runnable tick = new Runnable() {
            @Override
            public void run() {
                if (player == null || !ready || !player.isPlaying()) return;
                tell("at");
                main.postDelayed(this, TICK);
            }
        };

        void hold() {
            main.removeCallbacks(tick);
            if (player != null && ready && player.isPlaying()) player.pause();
        }

        void loud() {
            float v = volume * (ducked && music ? 0.3f : 1f);
            if (player != null) player.setVolume(v, v);
        }

        void failed(String why) {
            wanted = false;
            android.util.Log.w("nomad", "放不出声音 " + id + " " + why);
            close();
            tell("error");
        }

        void close() {
            main.removeCallbacks(tick);
            ready = false;
            if (player != null) player.release();
            player = null;
        }

        void tell(String what) {
            if (web == null) return;
            double at = player != null && ready ? player.getCurrentPosition() / 1000.0 : 0;
            web.evaluateJavascript(String.format(Locale.ROOT,
                    "window.nomadSound&&nomadSound(%d,\"%s\",%.3f)", id, what, at), null);
        }
    }

    Sounds(Activity app) {
        this.app = app;
        system = (AudioManager) app.getSystemService(Activity.AUDIO_SERVICE);
    }

    /** 网页重新打开了：旧的声音全部放掉。 */
    void attach(WebView web) {
        clear();
        this.web = web;
    }

    void clear() {
        for (Voice v : all.values()) v.close();
        all.clear();
        system.abandonAudioFocus(this);
    }

    /** 离开 App 马上静音，不等网页反应；回来由网页决定放不放。 */
    void leave() {
        away = true;
        for (Voice v : all.values()) {
            boolean was = v.wanted;
            v.wanted = false;
            v.hold();
            if (was) v.tell("pause");
        }
        system.abandonAudioFocus(this);
    }

    void back() {
        away = false;
        for (Voice v : all.values()) v.start();
    }

    @Override
    public void onAudioFocusChange(int change) {
        ducked = change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK;
        for (Voice v : all.values()) {
            if (!v.music) continue;
            v.loud();
            if (change == AudioManager.AUDIOFOCUS_GAIN) {
                if (v.wanted && v.ready && !v.player.isPlaying()) v.start();
            } else if (!ducked && v.wanted) {
                v.hold();
                v.tell("pause");
            }
        }
    }

    @JavascriptInterface
    public void play(int id, String path, double at, double volume, boolean loop, boolean music) {
        main.post(() -> {
            Voice v = all.get(id);
            if (v == null || v.player == null) {
                if (!path.startsWith("/audio/") || path.contains("..")) return;
                v = new Voice(id, music);
                all.put(id, v);
                v.wanted = true;
                v.loop = loop;
                v.volume = (float) volume;
                v.from = (int) (at * 1000);
                v.open("www" + path);
                return;
            }
            v.wanted = true;
            v.start();
        });
    }

    @JavascriptInterface
    public void pause(int id) {
        main.post(() -> {
            Voice v = all.get(id);
            if (v == null) return;
            v.wanted = false;
            v.hold();
        });
    }

    @JavascriptInterface
    public void seek(int id, double at) {
        main.post(() -> {
            Voice v = all.get(id);
            if (v != null && v.ready) v.player.seekTo((int) (at * 1000));
            else if (v != null) v.from = (int) (at * 1000);
        });
    }

    @JavascriptInterface
    public void set(int id, double volume, boolean loop) {
        main.post(() -> {
            Voice v = all.get(id);
            if (v == null) return;
            v.volume = (float) volume;
            v.loop = loop;
            v.loud();
            if (v.ready) v.player.setLooping(loop);
        });
    }

    @JavascriptInterface
    public void close(int id) {
        main.post(() -> {
            Voice v = all.remove(id);
            if (v != null) v.close();
        });
    }
}

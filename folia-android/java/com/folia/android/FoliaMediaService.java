// ============================================================
// FoliaMediaService —— 前台服务 / 通知栏 / MediaSession 播放控制
// 导航（按方法名搜索）：
//   onCreate 建会话绑回调 · buildNotification/publishNotification 通知栏UI
//   dispatch 控制动作转网页(__foliaMediaDispatch)
//   host 静态入口: updateMetadata/updatePlayback/updatePosition/stop
// 详细模块地图见本目录 README.md
// ============================================================
package com.folia.android;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.WebView;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 原生 MediaSession 前台服务。
 *
 * 网页的 MediaSession API 在 WebView 里不会接到系统锁屏/通知控件上，这里用
 * android.media.MediaSession 自己实现一份：网页侧的 navigator.mediaSession shim
 * （壳注入的脚本）把元数据与播放状态推给 FoliaNativeHost，再转到这里；用户从
 * 通知/锁屏/耳机按下的操作经 MediaSession.Callback 回推到网页。
 */
public class FoliaMediaService extends Service {

    private static final String TAG = "FoliaMedia";
    private static final String CHANNEL_ID = "folia_media";
    private static final int NOTIFICATION_ID = 20260725;

    private static FoliaMediaService instance;

    private MediaSession mediaSession;
    private String title = "";
    private String artist = "";
    private String album = "";
    private String artworkUrl = "";
    private double durationSeconds = 0;
    private boolean playing = false;
    private double positionSeconds = 0;
    private long playbackStateUpdateTime = 0;
    private Bitmap artwork;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService artworkExecutor = Executors.newSingleThreadExecutor();

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        mediaSession = new MediaSession(this, "Folia");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() { dispatch("play"); }

            @Override
            public void onPause() { dispatch("pause"); }

            @Override
            public void onSkipToNext() { dispatch("nexttrack"); }

            @Override
            public void onSkipToPrevious() { dispatch("previoustrack"); }

            @Override
            public void onSeekTo(long pos) { dispatch("seek:" + pos); }
        });
        mediaSession.setActive(true);
        createChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // 通知栏 / 锁屏的「上一首 / 播放 / 下一首」按钮走 getService PendingIntent 到这里：
        // intent 的 action extra 就是动作名。之前这里没接，按钮全是摆设。
        if (intent != null) {
            String action = intent.getStringExtra("action");
            if (action != null && !action.isEmpty()) dispatch(action);
        }
        // 前台态升级包一层：个别 ROM 在后台拉起服务时会拦 startForeground，别让通知按钮把应用炸了。
        try {
            startAsForeground();
            publishNotification();
        } catch (Exception e) {
            Log.w(TAG, "startForeground failed", e);
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        if (mediaSession != null) {
            try {
                mediaSession.setActive(false);
                mediaSession.release();
            } catch (Exception ignored) { }
            mediaSession = null;
        }
        instance = null;
        super.onDestroy();
    }

    @Override
    public android.os.IBinder onBind(Intent intent) {
        return null;
    }

    private void createChannel() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Folia 播放", NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        nm.createNotificationChannel(channel);
    }

    private void startAsForeground() {
        Notification notification = buildNotification();
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        PendingIntent openPi = PendingIntent.getActivity(this, 1, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = new Notification.Builder(this, CHANNEL_ID)
                .setContentTitle(title.isEmpty() ? "Folia" : title)
                .setContentText(artist)
                .setSubText(album)
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setContentIntent(openPi)
                .setOnlyAlertOnce(true)
                .setOngoing(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .addAction(action("上一首", "previoustrack", 2))
                .addAction(playing
                        ? action("暂停", "pause", 3)
                        : action("播放", "play", 3))
                .addAction(action("下一首", "nexttrack", 4));
        if (artwork != null) {
            builder.setLargeIcon(artwork);
        }
        if (mediaSession != null) {
            builder.setStyle(new Notification.MediaStyle()
                .setMediaSession(mediaSession.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2));
        }
        return builder.build();
    }

    private Notification.Action action(String label, String action, int requestCode) {
        int icon = "pause".equals(action) ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play;
        if ("previoustrack".equals(action)) icon = android.R.drawable.ic_media_previous;
        if ("nexttrack".equals(action)) icon = android.R.drawable.ic_media_next;
        Intent intent = new Intent(this, FoliaMediaService.class);
        intent.putExtra("action", action);
        PendingIntent pi = PendingIntent.getService(this, requestCode, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Action.Builder(null, label, pi).build();
    }

    private void publishNotification() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        try {
            nm.notify(NOTIFICATION_ID, buildNotification());
        } catch (Exception e) {
            Log.w(TAG, "notify failed", e);
        }
    }

    private void publishSessionState() {
        if (mediaSession == null) return;
        playbackStateUpdateTime = System.currentTimeMillis();
        PlaybackState.Builder state = new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                        | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT
                        | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO)
                .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                        (long) (positionSeconds * 1000.0), playing ? 1.0f : 0.0f);
        mediaSession.setPlaybackState(state.build());
        MediaMetadata.Builder meta = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, album)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, (long) (durationSeconds * 1000.0));
        if (artwork != null) {
            meta.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, artwork);
        }
        mediaSession.setMetadata(meta.build());
    }

    private void dispatch(String action) {
        final WebView webView = MainActivity.getInstance() == null ? null : MainActivity.getInstance().getWebView();
        if (webView == null) return;
        handler.post(new Runnable() {
            @Override
            public void run() {
                // 片段套 try/catch：真机上「Script error.」这类无细节报错就靠它落到
                // 控制台（应用内日志面板可见），不然按钮坏了查无对证。
                // base64 必须带引号注入，否则它被当成裸标识符 → "is not defined"。
                webView.evaluateJavascript(
                        "try { window.__foliaMediaDispatch && window.__foliaMediaDispatch(\""
                                + android.util.Base64.encodeToString(action.getBytes(java.nio.charset.StandardCharsets.UTF_8), android.util.Base64.NO_WRAP)
                                + "\"); } catch (e) { console.error('[FoliaMediaDispatch] dispatch failed: ' + (e && (e.stack || e.message) || e)); }",
                        null);
            }
        });
    }

    // ---- 静态入口：FoliaNativeHost 调 ----

    private static void ensureStarted(Context context) {
        if (instance != null) return;
        Intent intent = new Intent(context, FoliaMediaService.class);
        try {
            context.startService(intent);
        } catch (Exception e) {
            Log.w(TAG, "startService failed", e);
        }
    }

    public static void updateMetadata(Context context, String t, String a, String al, String art, double dur) {
        ensureStarted(context);
        FoliaMediaService svc = instance;
        if (svc == null) return;
        svc.title = t == null ? "" : t;
        svc.artist = a == null ? "" : a;
        svc.album = al == null ? "" : al;
        svc.artworkUrl = art == null ? "" : art;
        svc.durationSeconds = dur;
        svc.handler.post(svc::publishSessionState);
        svc.publishNotification();
        svc.loadArtworkIfNeeded();
    }

    public static void updatePlayback(Context context, boolean isPlaying, double position) {
        ensureStarted(context);
        FoliaMediaService svc = instance;
        if (svc == null) return;
        svc.playing = isPlaying;
        svc.positionSeconds = position;
        svc.handler.post(svc::publishSessionState);
        svc.publishNotification();
    }

    public static void updatePosition(Context context, double position, double dur) {
        FoliaMediaService svc = instance;
        if (svc == null) return;
        svc.positionSeconds = position;
        if (dur > 0) svc.durationSeconds = dur;
        svc.handler.post(svc::publishSessionState);
    }

    public static void stop(Context context) {
        FoliaMediaService svc = instance;
        if (svc == null) return;
        if (svc.mediaSession != null) {
            try {
                svc.mediaSession.setActive(false);
            } catch (Exception ignored) { }
        }
        svc.stopSelf();
        instance = null;
    }

    private void loadArtworkIfNeeded() {
        final String url = artworkUrl;
        if (url == null || url.isEmpty()) return;
        artworkExecutor.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
                    conn.setConnectTimeout(8000);
                    conn.setReadTimeout(8000);
                    conn.getInputStream().getClass(); // 触发
                    InputStream is = conn.getInputStream();
                    Bitmap bmp = BitmapFactory.decodeStream(is);
                    is.close();
                    if (bmp != null) {
                        handler.post(() -> {
                            artwork = bmp;
                            publishSessionState();
                            publishNotification();
                        });
                    }
                } catch (Exception ignored) { }
            }
        });
    }
}

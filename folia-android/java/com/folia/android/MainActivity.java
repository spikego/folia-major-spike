// ============================================================
// MainActivity —— App 入口 / WebView 装载 / 窗口与系统栏 / 回传
// 导航（按方法名搜索即可定位）：
//   installCrashRecovery 崩溃恢复 · onCreate 建WebView加载www
//   onRenderProcessGone 渲染崩溃 · applyWindowChrome 边到边+insets
//   reapplyWindowChrome 转屏重贴 · onBackPressed 返回键
//   onActivityResult / onRequestPermissionsResult 转给 host
// 详细模块地图见本目录 README.md
// ============================================================
package com.folia.android;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.Toast;
import android.webkit.MimeTypeMap;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.ValueCallback;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * Folia Android 壳：用 WebView 加载打包进 APK 的 Web 版应用。
 *
 * 页面挂在 https://appassets.androidplatform.net 这个受信任的本地域上，
 * 让浏览器特性（localStorage、IndexedDB、fetch 跨域）都按正常网站的规则工作。
 * 网页版原本由服务器承接的 /api/lyric-proxy 在这里由原生代码直接实现。
 */
public class MainActivity extends Activity {

    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/index.html";
    private static final int FILE_CHOOSER_REQUEST = 7001;
    private static final int NOTIFICATION_PERMISSION_REQUEST = 8001;
    public static final int MEDIA_PERMISSION_REQUEST = 8002;
    public static final int ALL_FILES_ACCESS_REQUEST = 8003;
    public static final int MEDIA_PICK_REQUEST = 7100;
    /** 手电筒（闪光灯律动）：setTorchMode 需要 CAMERA 运行时权限。 */
    public static final int TORCH_PERMISSION_REQUEST = 8301;

    /** 崩溃自恢复（学 folia-sonnet 的 FoliaCrashHandler）：异常先落盘，再重启主界面。 */
    private static void installCrashRecovery() {
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, throwable) -> {
            try {
                File crashDir = new File("/data/data/com.folia.android/files");
                //noinspection ResultOfMethodCallIgnored
                crashDir.mkdirs();
                java.io.PrintWriter writer = new java.io.PrintWriter(new java.io.File(crashDir, "last_crash.txt"));
                writer.println("at " + java.lang.System.currentTimeMillis());
                writer.println(throwable);
                writer.println();
                throwable.printStackTrace(writer);
                writer.close();
            } catch (Throwable ignored) { }
            // 自己拉起主界面再退进程：用户看到的是应用重启，而不是系统崩溃弹窗。
            try {
                android.content.Context context = getInstance();
                if (context != null) {
                    android.content.Intent restart = new android.content.Intent(context, MainActivity.class);
                    restart.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK
                            | android.content.Intent.FLAG_ACTIVITY_CLEAR_TASK);
                    context.startActivity(restart);
                }
            } catch (Throwable ignored) { }
            android.os.Process.killProcess(android.os.Process.myPid());
        });
    }

    private static MainActivity instance;

    private WebView webView;
    private ValueCallback<Uri[]> fileChooserCallback;
    /** Spotify 登录用的临时 WebView（应用内登录页，登录成功后读 sp_dc cookie）。 */
    private AlertDialog spotifyDialog;
    /** Suno 登录用的临时 WebView（登录成功后读 Clerk 的 __client cookie）。 */
    private AlertDialog sunoDialog;
    private String injectedShellHtml;
    /** 系统栏状态：歌词页 / 横屏 / 平板的常驻隐藏策略，与网页上报的图标深浅一起合成一次应用。 */
    private boolean immersiveHidden = false;
    private boolean systemBarsAlwaysHidden = false;
    private boolean systemBarLight = false;

    public static MainActivity getInstance() {
        return instance;
    }

    public WebView getWebView() {
        return webView;
    }

    private static final int POST_NOTIFICATIONS_REQUEST = 9100;

    /** Android 13+ 通知是运行时权限：媒体通知（锁屏/通知栏的播放控制）没它会被整个压掉。 */
    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT < 33) return;
        if (checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                == android.content.pm.PackageManager.PERMISSION_GRANTED) return;
        requestPermissions(new String[]{ android.Manifest.permission.POST_NOTIFICATIONS },
                POST_NOTIFICATIONS_REQUEST);
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        instance = this;
        installCrashRecovery();
        requestNotificationPermissionIfNeeded();
        // 本地音频服务：开机即起，端口等网页来问。
        LocalAudioServer.get().start();
        applyWindowChrome();

        webView = new WebView(this);
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " Folia-Android/0.7.28");
        // 深浅色跟随：关掉 WebView 的算法深色（force dark）——它按自己的猜测给网页涂色，
        // 网页层的深浅色改由注入的 __foliaSystemLight + folia_shell.js 的 matchMedia shim 控制。
        if (Build.VERSION.SDK_INT >= 29) {
            if (Build.VERSION.SDK_INT >= 33) {
                s.setAlgorithmicDarkeningAllowed(false);
            } else {
                s.setForceDark(WebSettings.FORCE_DARK_OFF);
            }
        }

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(webView, true);

        // 页面本身是 file://，本地音频/封面走 http://127.0.0.1 回环代理，必须放行这类
        // 「混合内容」，否则 <audio> 与封面图会被 WebView 静默拦掉。
        s.setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        webView.setWebViewClient(new ShellClient() {
            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                // 渲染进程没了（显存 / GPU 驱动 / 系统杀后台）：安卓会把整个应用跟着杀掉，
                // 表现就是「点一下某个按钮，应用闪退」。这里改成自己把 WebView 重建一遍，
                // 页面重新加载，播放状态丢一帧但应用活着。detail.didCrash() 为 true 时
                // 是真的崩了，同样走重建。返回 true 表示我们自己处理了，系统不再杀应用。
                android.util.Log.e("FoliaShell", "render process gone, rebuilding webview");
                recreate();
                return true;
            }
        });
        webView.setWebChromeClient(new ShellChromeClient(this));
        // sonnet 网页层的原生插件入口（cookie / 跨域请求 / MediaSession / 本地音乐）。
        nativeHost = new FoliaNativeHost(this);
        webView.addJavascriptInterface(nativeHost, "FoliaNativeHost");

        // 通知权限（Android 13+）：锁屏/通知栏的媒体控制要用。
        if (Build.VERSION.SDK_INT >= 33) {
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, NOTIFICATION_PERMISSION_REQUEST);
        }

        if (savedInstanceState == null) {
            webView.loadUrl(START_URL);
        }
    }

    /**
     * 全屏铺满 + 网页层让位方案（异形屏适配，参考小米《刘海、水滴、挖孔屏安卓9/10适配》）：
     *
     * 网页保持 edge-to-edge 全屏（内容画到状态栏、手势条和挖孔底下，背景色铺满整块屏，
     * 状态栏/挖孔区透出的是网页自己的背景，视觉上无缝）；避让不在原生垫 padding——
     * 那会形成黑边——而是原生把真实避让量（系统栏高度与挖孔安全区取大者，px 换算成
     * 网页 CSS px）推给网页，应用布局按 --folia-safe-area-* 变量整体让位：
     * 顶部控件永远落在挖孔/状态栏之下，不会被遮挡。
     *
     * 依据文档：①耳朵区必须主动声明 SHORT_EDGES/ALWAYS 才允许绘制（默认模式竖屏全屏
     * 会禁用耳朵区）；②状态栏高度不许写死，按系统 insets 实时读取；③挖孔位置用
     * WindowInsets.getDisplayCutout() 的安全区偏移。
     */
    private void applyWindowChrome() {
        Window window = getWindow();
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        // 系统在导航栏上自动盖的半透明对比层（手势条 / 三键）也不留。
        if (Build.VERSION.SDK_INT >= 29) {
            window.setNavigationBarContrastEnforced(false);
            window.setStatusBarContrastEnforced(false);
        }
        // 挖孔区允许画进去（耳朵区主动声明）：P+ 用 SHORT_EDGES，34+ 按 OPPO 兼容要求用 ALWAYS。
        if (Build.VERSION.SDK_INT >= 34) {
            window.getAttributes().layoutInDisplayCutoutMode =
                    android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
        } else if (Build.VERSION.SDK_INT >= 28) {
            window.getAttributes().layoutInDisplayCutoutMode =
                    android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        // 网页全屏铺满：30+ 关掉 decor fitting；旧系统用布局旗标让内容铺到系统栏之下。
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
        }
        // 图标深浅跟系统明暗先对齐一版，网页上报后（setWindowBackdrop）再按实际背景修正。
        systemBarLight = (getResources().getConfiguration().uiMode
                & android.content.res.Configuration.UI_MODE_NIGHT_MASK)
                != android.content.res.Configuration.UI_MODE_NIGHT_YES;
        updateSystemBars();
        // 关键一步：监听 inset 派发。厂商 ROM / 默认 decor fitting 会把系统栏高度垫成
        // 内容视图的 padding（黑边的直接来源），这里一律清零，并把真实避让量推给网页。
        final View decor = window.getDecorView();
        decor.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public android.view.WindowInsets onApplyWindowInsets(View v, android.view.WindowInsets insets) {
                View content = findViewById(android.R.id.content);
                if (content != null) content.setPadding(0, 0, 0, 0);
                pushInsetsToJs(insets);
                // 子视图（WebView）拿到清零后的 inset，谁都不会再垫边；网页按推送的量自行让位。
                return insets.replaceSystemWindowInsets(0, 0, 0, 0);
            }
        });
        // 启动首帧按系统明暗预设窗口背景，避免网页上报前白/黑闪一下；网页加载完成后这个
        // 背景就永远躲在 WebView 后面，不再参与「状态栏是什么颜色」。
        window.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(
                systemBarLight ? 0xFFFFFFFF : 0xFF09090B));
    }

    /**
     * 系统栏统一应用：edge-to-edge（状态栏/导航栏透明）+ 图标深浅 + 可选的隐藏策略。
     *
     * 这是「大厂式沉浸式」的核心：状态栏区域始终透出网页自己画的背景（主题色/封面氛围），
     * 原生不再用页面颜色去刷窗口背景（那会得到一块死板的纯色），只负责图标对比度。
     */
    void updateSystemBars() {
        final Window window = getWindow();
        final View decor = window.getDecorView();
        final boolean hide = immersiveHidden || systemBarsAlwaysHidden;
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                int bars = WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars();
                if (hide) controller.hide(bars); else controller.show(bars);
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(systemBarLight ? mask : 0, mask);
            }
        } else {
            int vis = decor.getSystemUiVisibility();
            vis &= ~(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION);
            vis |= View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
            if (hide) vis |= View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION;
            if (systemBarLight) {
                vis |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (Build.VERSION.SDK_INT >= 26) vis |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            } else {
                vis &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (Build.VERSION.SDK_INT >= 26) vis &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            decor.setSystemUiVisibility(vis);
        }
        // 隐藏系统栏后重新量一次，让 WebView 拿到新的全屏尺寸，避让量也会重新推给网页。
        decor.postDelayed(new Runnable() {
            @Override
            public void run() {
                if (webView != null) {
                    webView.requestLayout();
                    pushInsetsToJs(webView.getRootWindowInsets());
                }
            }
        }, 80);
    }

    /** 网页上报顶部实际背景亮度后调用：只改图标深浅，绝不改窗口背景色。 */
    void setSystemBarLight(final boolean light) {
        systemBarLight = light;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                updateSystemBars();
            }
        });
    }

    /** 歌词页等需要临时隐藏系统栏的页面。 */
    void setImmersiveMode(boolean immersive) {
        immersiveHidden = immersive;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                updateSystemBars();
            }
        });
    }

    /** 平板 / 手机横屏的常驻隐藏策略（与歌词页的临时隐藏取「或」）。 */
    void setSystemBarsAlwaysHidden(boolean alwaysHidden) {
        systemBarsAlwaysHidden = alwaysHidden;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                updateSystemBars();
            }
        });
    }

    /**
     * 把真实避让量推给网页：顶部取系统栏高度与挖孔安全区的较大者（挖孔可能比状态栏高，
     * 状态栏也可能比挖孔高），底部取导航栏/手势条高度（键盘弹出时并入键盘高度，网页侧
     * 用同一变量把输入框顶到键盘上面）。物理 px 换算成网页 CSS px（除以屏幕密度）。
     */
    void pushInsetsToJs(android.view.WindowInsets insets) {
        if (webView == null || insets == null) return;
        int top, bottom;
        if (Build.VERSION.SDK_INT >= 30) {
            android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars());
            android.graphics.Insets cut = insets.getInsets(WindowInsets.Type.displayCutout());
            top = Math.max(bars.top, cut.top);
            int ime = insets.getInsets(WindowInsets.Type.ime()).bottom;
            bottom = Math.max(bars.bottom, ime);
        } else {
            top = insets.getSystemWindowInsetTop();
            bottom = insets.getSystemWindowInsetBottom();
            if (Build.VERSION.SDK_INT >= 28) {
                android.view.DisplayCutout cutout = insets.getDisplayCutout();
                if (cutout != null) {
                    top = Math.max(top, cutout.getSafeInsetTop());
                    bottom = Math.max(bottom, cutout.getSafeInsetBottom());
                }
            }
        }
        // WebView 的 CSS px 是设备无关像素：物理 px 除以密度。
        float density = getResources().getDisplayMetrics().density;
        if (density <= 0f) density = 1f;
        int cssTop = Math.round(top / density);
        int cssBottom = Math.round(bottom / density);
        final String payload = "{\"top\":" + cssTop + ",\"bottom\":" + cssBottom + "}";
        android.util.Log.d("FoliaShell", "pushInsets top=" + cssTop + " bottom=" + cssBottom);
        webView.evaluateJavascript(
                "window.__foliaSetPhoneInsets && window.__foliaSetPhoneInsets(" + payload + ")", null);
    }

    /** 窗口避让重推：转屏 / 回前台 / 获焦后系统会重排，全部重走一遍并补推 0/0。 */
    private void reapplyWindowChrome() {
        applyWindowChrome();
        if (webView != null) {
            webView.postDelayed(new Runnable() {
                @Override
                public void run() {
                    if (webView != null) {
                        webView.requestLayout();
                        pushInsetsToJs(webView.getRootWindowInsets());
                    }
                }
            }, 200);
        }
    }

    /** 当前系统是否浅色模式，供深浅色跟随的注入与推送共用。 */
    boolean isSystemLight() {
        return (getResources().getConfiguration().uiMode
                & android.content.res.Configuration.UI_MODE_NIGHT_MASK)
                != android.content.res.Configuration.UI_MODE_NIGHT_YES;
    }

    /** 把系统明暗状态推给网页（folia_shell.js 的 matchMedia shim 据此回答 prefers-color-scheme）。 */
    void pushSystemLightToJs() {
        if (webView == null) return;
        webView.evaluateJavascript("window.__foliaSetSystemLight && window.__foliaSetSystemLight("
                + isSystemLight() + ")", null);
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        pushSystemLightToJs();
        // 转屏 / 分屏后系统会把 inset 重新写回来：窗口避让重推，200ms 后再补一次
        //（WebView 也要重新量尺寸，否则顶部留一条与内容无关的黑带）。
        reapplyWindowChrome();
        window_delayed_reapply.removeCallbacks(window_reapply_runnable);
        window_delayed_reapply.postDelayed(window_reapply_runnable, 400);
    }

    private final android.os.Handler window_delayed_reapply = new android.os.Handler();
    private final Runnable window_reapply_runnable = new Runnable() {
        @Override
        public void run() {
            reapplyWindowChrome();
        }
    };

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQUEST && fileChooserCallback != null) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                // 多选：部分 ROM 只回 ClipData，单选才回 getData()，两条都要收。
                android.content.ClipData clip = data.getClipData();
                if (clip != null && clip.getItemCount() > 0) {
                    results = new Uri[clip.getItemCount()];
                    for (int i = 0; i < clip.getItemCount(); i++) {
                        results[i] = clip.getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{ data.getData() };
                }
            }
            fileChooserCallback.onReceiveValue(results);
            fileChooserCallback = null;
            return;
        }
        if (requestCode == MEDIA_PICK_REQUEST) {
            host().completePick(resultCode, data);
            return;
        }
        if (requestCode == ALL_FILES_ACCESS_REQUEST) {
            boolean granted = resultCode == RESULT_OK
                    && Build.VERSION.SDK_INT >= 30
                    && android.os.Environment.isExternalStorageManager();
            host().completeAllFilesAccess(granted);
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == MEDIA_PERMISSION_REQUEST) {
            boolean granted = grantResults.length > 0 && grantResults[0] == android.content.pm.PackageManager.PERMISSION_GRANTED;
            host().completePermissionScan(granted);
            return;
        }
        if (requestCode == TORCH_PERMISSION_REQUEST) {
            boolean granted = grantResults.length > 0 && grantResults[0] == android.content.pm.PackageManager.PERMISSION_GRANTED;
            host().completeTorchPermission(granted);
            return;
        }
    }

    private FoliaNativeHost nativeHost;

    private FoliaNativeHost host() {
        if (nativeHost == null) {
            // WebView 在 onCreate 注册的那个实例：挂起回调必须落在同一个对象上。
            nativeHost = new FoliaNativeHost(this);
        }
        return nativeHost;
    }

    /** 系统 MimeTypeMap 没收录的常见扩展名，补一份最小映射。 */
    private static String fallbackMimeOf(String ext) {
        switch (ext) {
            case "m3u":
                return "audio/x-mpegurl";
            case "m3u8":
                return "application/vnd.apple.mpegurl";
            case "lrc":
            case "txt":
                return "text/plain";
            case "json":
                return "application/json";
            case "jpg":
            case "jpeg":
                return "image/jpeg";
            case "png":
                return "image/png";
            case "webp":
                return "image/webp";
            case "gif":
                return "image/gif";
            case "opus":
                return "audio/ogg";
            default:
                return null;
        }
    }

    /**
     * Spotify 登录（应用内 WebView）。
     *
     * 壳里没有 Spotify 的 client_id，也不该把一个私人 client_id 写进 APK：这里直接加载
     * Spotify 自己的登录页，用户扫码 / 账号密码登录后，sp_dc 会话 cookie 落在 WebView 的
     * CookieManager 里。登录完成（页面回到 open.spotify.com）就把整串 cookie 交给原生桥，
     * 由它去 Web Player 的换票口换 access token。全程不经过外部浏览器，也不要求用户注册应用。
     */
    void beginSpotifySignIn(final FoliaNativeHost host) {
        final AlertDialog dialog = new AlertDialog.Builder(this).setTitle("登录 Spotify").create();
        spotifyDialog = dialog;

        final WebView view = new WebView(this);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setUserAgentString("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 "
                + "(KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36");
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, true);

        final boolean[] finished = {false};
        view.setWebViewClient(new SpotifyLoginClient(dialog, host, finished));

        dialog.setView(view);
        dialog.setOnDismissListener(d -> {
            if (spotifyDialog == dialog) spotifyDialog = null;
            if (!finished[0]) {
                finished[0] = true;
                host.completeSpotifySignIn(null, "Spotify 登录已取消");
            }
            view.destroy();
        });
        dialog.show();
        view.loadUrl("https://accounts.spotify.com/en/login?continue=https%3A%2F%2Fopen.spotify.com%2F");
    }

    /**
     * Spotify 登录页的 WebViewClient。
     *
     * 登录成功（页面回到 open.spotify.com 且 sp_dc 会话 cookie 已落）就把整串 cookie 交给
     * 原生桥换 access token。抽成命名内部类而不是匿名类：匿名类里带私有方法的写法会让
     * d8 8.x 解析失败（NPE: String.length() because parameter is null）。
     */
    private static final class SpotifyLoginClient extends WebViewClient {
        private final AlertDialog dialog;
        private final FoliaNativeHost host;
        private final boolean[] finished;

        SpotifyLoginClient(AlertDialog dialog, FoliaNativeHost host, boolean[] finished) {
            this.dialog = dialog;
            this.host = host;
            this.finished = finished;
        }

        private boolean tryComplete(String url) {
            if (finished[0] || url == null || !url.contains("open.spotify.com")) return false;
            String cookie = CookieManager.getInstance().getCookie("https://open.spotify.com");
            if (cookie == null || !cookie.contains("sp_dc=")) return false;
            finished[0] = true;
            dialog.dismiss();
            host.completeSpotifySignIn(cookie, null);
            return true;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return tryComplete(request.getUrl().toString());
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (tryComplete(url)) return;
            // CookieManager 落 cookie 是异步的：页面已经回到 open.spotify.com，sp_dc 可能
            // 还差一拍才写进去。稍后再查一次，避免用户停在首页什么也不发生。
            view.postDelayed(new Runnable() {
                @Override
                public void run() {
                    tryComplete(url);
                }
            }, 900);
        }
    }

    /**
     * Suno 登录（应用内 WebView）。
     *
     * Suno 用 Clerk 做登录：登录成功后会写 __client 会话 cookie，网页版之后拿它换短命 JWT。
     * 这里加载 Suno 自己的登录页，cookie 落在同一个 CookieManager 里，原生桥的 httpRequest
     * 之后会自动带上它。完成判定不只看 URL（Suno 登录是页面内弹层，不一定换 URL），
     * 还会在页面里问一次 Clerk 的 session 状态。
     */
    void beginSunoSignIn(final FoliaNativeHost host) {
        if (sunoDialog != null) {
            try { sunoDialog.dismiss(); } catch (Exception ignored) { }
        }
        final AlertDialog dialog = new AlertDialog.Builder(this).setTitle("登录 Suno").create();
        sunoDialog = dialog;

        final WebView view = new WebView(this);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setUserAgentString("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 "
                + "(KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36");
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, true);

        final boolean[] finished = {false};
        view.setWebViewClient(new SunoLoginClient(dialog, host, finished));

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.addView(view, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));
        Button done = new Button(this);
        done.setText("完成登录");
        root.addView(done);
        done.setOnClickListener(v -> {
            String cookie = sunoCookies();
            if (cookie.contains("__client=")) {
                finished[0] = true;
                dialog.dismiss();
                host.completeSunoSignIn(cookie, null);
            } else {
                Toast.makeText(this, "还没检测到登录，请先在页面里完成登录", Toast.LENGTH_SHORT).show();
            }
        });

        dialog.setView(root);
        dialog.setOnDismissListener(d -> {
            if (sunoDialog == dialog) sunoDialog = null;
            if (!finished[0]) {
                finished[0] = true;
                host.completeSunoSignIn(null, "Suno 登录已取消");
            }
            view.destroy();
        });
        dialog.show();
        view.loadUrl("https://suno.com/sign-in");
    }

    void cancelSunoSignIn() {
        if (sunoDialog != null) sunoDialog.dismiss();
    }

    /** suno.com 与 Clerk 的 auth.suno.com 下能看到的 cookie 合在一起（__client 可能只在前者/后者）。 */
    static String sunoCookies() {
        CookieManager manager = CookieManager.getInstance();
        String primary = manager.getCookie("https://suno.com");
        String auth = manager.getCookie("https://auth.suno.com");
        StringBuilder bundle = new StringBuilder();
        if (primary != null) bundle.append(primary);
        if (auth != null) {
            if (bundle.length() > 0) bundle.append("; ");
            bundle.append(auth);
        }
        return bundle.toString();
    }

    /**
     * Suno 登录页的 WebViewClient。
     *
     * 命名静态内部类（匿名类+私有方法会让 d8 解析崩溃，和 Spotify 那边同样的原因）。
     * 每秒向页面问一次 Clerk session 是否 active；拿到 __client cookie 且会话 active 才完成。
     */
    private static final class SunoLoginClient extends WebViewClient {
        private final AlertDialog dialog;
        private final FoliaNativeHost host;
        private final boolean[] finished;
        private int probes;

        SunoLoginClient(AlertDialog dialog, FoliaNativeHost host, boolean[] finished) {
            this.dialog = dialog;
            this.host = host;
            this.finished = finished;
        }

        private boolean completeWith(String cookie) {
            if (finished[0]) return true;
            if (cookie == null || !cookie.contains("__client=")) return false;
            finished[0] = true;
            dialog.dismiss();
            host.completeSunoSignIn(cookie, null);
            return true;
        }

        private void probe(final WebView view, final String url) {
            if (finished[0]) return;
            if (url == null || !url.contains("suno.com")) {
                schedule(view, url);
                return;
            }
            view.evaluateJavascript(
                    "(function(){try{if(window.Clerk&&window.Clerk.session&&window.Clerk.session.status==='active')"
                            + "{return '1';}if(!window.Clerk){return 'noclerk';}return '';}catch(e){return '';}})()",
                    new ValueCallback<String>() {
                        @Override
                        public void onReceiveValue(String value) {
                            if (finished[0]) return;
                            String result = value == null ? "" : value.replace("\"", "");
                            String cookie = sunoCookies();
                            boolean hasClient = cookie.contains("__client=");
                            boolean onSignIn = url.contains("/sign-in") || url.contains("/signin")
                                    || url.contains("/sign-up") || url.contains("auth.suno.com");
                            boolean active = "1".equals(result) || ("noclerk".equals(result) && !onSignIn);
                            if (active && hasClient && completeWith(cookie)) return;
                            schedule(view, url);
                        }
                    });
        }

        private void schedule(final WebView view, final String url) {
            if (finished[0] || probes > 240) return;
            probes += 1;
            view.postDelayed(new Runnable() {
                @Override
                public void run() {
                    probe(view, url);
                }
            }, 1000);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            probe(view, request.getUrl().toString());
            return false;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            view.postDelayed(new Runnable() {
                @Override
                public void run() {
                    probe(view, url);
                }
            }, 800);
        }
    }

    /** 驾驶模式：进入时锁横屏，退出时把方向交回系统。 */
    void setLandscape(final boolean enabled) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                setRequestedOrientation(enabled
                        ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                        : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            }
        });
    }


    /**
     * 网页 <input type="file"> 的系统选择器。
     *
     * 以前这里写死 audio/*，导致导入 .m3u 歌单、封面图、主题 JSON 这些非音频文件全被
     * 系统选择器灰掉。现在按网页传来的 accept 决定 MIME：音频、图片、视频、文本都放行，
     * 网页没给 accept 时退回通配 MIME，这才算把「本地文件上传」这条安卓 API 打通。
     */
    void beginFileChooser(ValueCallback<Uri[]> callback,
                          android.webkit.WebChromeClient.FileChooserParams params) {
        fileChooserCallback = callback;
        Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);

        String[] accepts = params != null ? params.getAcceptTypes() : null;
        java.util.List<String> mimeTypes = new java.util.ArrayList<>();
        boolean allowAny = accepts == null || accepts.length == 0;
        if (accepts != null) {
            for (String raw : accepts) {
                if (raw == null) continue;
                String accept = raw.trim().toLowerCase(java.util.Locale.ROOT);
                if (accept.isEmpty()) continue;
                if (accept.contains("/")) {
                    if ("*/*".equals(accept)) allowAny = true;
                    else mimeTypes.add(accept);
                } else if (accept.startsWith(".")) {
                    String ext = accept.substring(1);
                    String mapped = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                    if (mapped == null) mapped = fallbackMimeOf(ext);
                    // 有些扩展名系统表里没有（.lrc、.m3u 在部分机型上就是这样）。此时不能只用
                    // EXTRA_MIME_TYPES 过滤，否则文件会被灰掉；退回任意类型，交给网页自己校验。
                    if (mapped == null) allowAny = true;
                    else mimeTypes.add(mapped);
                }
            }
        }
        // 统一用 */* + EXTRA_MIME_TYPES：部分文件选择器会忽略单一 type 之外的扩展名过滤，
        // 这样至少不会把用户想导入的文件挡在外面。
        intent.setType("*/*");
        if (!allowAny && !mimeTypes.isEmpty()) {
            intent.putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes.toArray(new String[0]));
        }
        boolean multiple = params == null
                || params.getMode() == android.webkit.WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE;
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
        try {
            startActivityForResult(Intent.createChooser(intent, "选择文件"), FILE_CHOOSER_REQUEST);
        } catch (android.content.ActivityNotFoundException e) {
            fileChooserCallback = null;
            callback.onReceiveValue(null);
        }
    }

    private class ShellClient extends WebViewClient {

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!HOST.equals(url.getHost())) return null;

            String path = url.getPath() == null ? "/" : url.getPath();
            try {
                if (path.equals("/api/lyric-proxy")) {
                    return handleLyricProxy(url, request);
                }
                if (path.startsWith("/api/")) {
                    return jsonResponse(501, "{\"error\":\"Not implemented on Android shell\"}");
                }
                // 其余路径全部映射进打包资源：/assets/* 与根目录文件（manifest、SW 等）。
                return serveAsset(path);
            } catch (IOException e) {
                // 未命中的路径回退到入口页，兼容前端路由。
                try {
                    return serveAsset("/index.html");
                } catch (IOException ignored) { }
                return jsonResponse(404, "{\"error\":\"Not found\"}");
            }
            // return null;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            // 站内地址留在壳里，外部链接交给系统浏览器。
            if (HOST.equals(url.getHost())) return false;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, url));
            } catch (Exception ignored) { }
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            // 深浅色跟随：页面就绪后再推一次系统明暗（onConfigurationChanged 可能在加载中发生）。
            pushSystemLightToJs();
            // 安全区避让量：页面就绪后再推一次（首帧派发时网页还没监听上）。
            pushInsetsToJs(view.getRootWindowInsets());
        }
    }

    /** 把 /assets/<file> 映射到 APK assets 里的 www/<file>。index.html 会注入壳脚本。 */
    private WebResourceResponse serveAsset(String assetPath) throws IOException {
        String clean = assetPath.startsWith("/") ? assetPath.substring(1) : assetPath;
        if (clean.equals("index.html")) {
            return new WebResourceResponse("text/html", "utf-8",
                    new ByteArrayInputStream(injectShellScript().getBytes(StandardCharsets.UTF_8)));
        }
        InputStream is = getAssets().open("www/" + clean);
        return new WebResourceResponse(guessMime(clean), null, is);
    }

    /**
     * 把壳脚本（assets/folia_shell.js）内联进 index.html 的 &lt;head&gt; 最前面，
     * 保证它先于页面任何模块脚本执行：音源桥与 MediaSession shim 都靠它铺路。
     */
    private String injectShellScript() throws IOException {
        if (injectedShellHtml != null) return injectedShellHtml;
        StringBuilder html = new StringBuilder();
        InputStream is = getAssets().open("www/index.html");
        byte[] chunk = new byte[16384];
        int n;
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        while ((n = is.read(chunk)) > 0) buffer.write(chunk, 0, n);
        is.close();
        html.append(new String(buffer.toByteArray(), StandardCharsets.UTF_8));

        StringBuilder shim = new StringBuilder();
        shim.append("<script>");
        // 系统明暗的初始值要在页面脚本之前就位：网页层的深浅色「跟随系统」靠它回答 matchMedia，
        // 避免 WebView 自身深色检测错误导致的深浅误判。
        shim.append("window.__foliaSystemLight=").append(isSystemLight()).append(";");
        InputStream shimIs = getAssets().open("folia_shell.js");
        ByteArrayOutputStream shimBuffer = new ByteArrayOutputStream();
        while ((n = shimIs.read(chunk)) > 0) shimBuffer.write(chunk, 0, n);
        shimIs.close();
        String shimJs = new String(shimBuffer.toByteArray(), StandardCharsets.UTF_8);
        // 保险：绝不让脚本内容里出现 </script> 截断页面。
        shimJs = shimJs.replace("</script", "<\\/script");
        shim.append(shimJs).append("</script>");

        int headEnd = html.indexOf("<head>");
        if (headEnd >= 0) {
            html.insert(headEnd + "<head>".length(), shim);
        } else {
            html.insert(0, shim);
        }
        injectedShellHtml = html.toString();
        return injectedShellHtml;
    }

    private static final Map<String, String> MIME;
    static {
        MIME = new HashMap<>();
        MIME.put("html", "text/html");
        MIME.put("js", "text/javascript");
        MIME.put("mjs", "text/javascript");
        MIME.put("css", "text/css");
        MIME.put("json", "application/json");
        MIME.put("png", "image/png");
        MIME.put("jpg", "image/jpeg");
        MIME.put("jpeg", "image/jpeg");
        MIME.put("webp", "image/webp");
        MIME.put("gif", "image/gif");
        MIME.put("svg", "image/svg+xml");
        MIME.put("ico", "image/x-icon");
        MIME.put("woff", "font/woff");
        MIME.put("woff2", "font/woff2");
        MIME.put("ttf", "font/ttf");
        MIME.put("otf", "font/otf");
        MIME.put("wasm", "application/wasm");
        MIME.put("txt", "text/plain");
        MIME.put("map", "application/json");
        MIME.put("mp3", "audio/mpeg");
        MIME.put("flac", "audio/flac");
        MIME.put("ogg", "audio/ogg");
        MIME.put("wav", "audio/wav");
        MIME.put("lrc", "text/plain");
    }

    private static String guessMime(String path) {
        int dot = path.lastIndexOf('.');
        String ext = dot >= 0 ? path.substring(dot + 1).toLowerCase() : "";
        String mime = MIME.get(ext);
        return mime != null ? mime : "application/octet-stream";
    }

    /**
     * 复刻网页部署里的 /api/lyric-proxy：带白名单地把请求转发给外部歌词/封面服务，
     * 避开浏览器跨域限制。白名单与 api-ts/lyric-proxy.ts 保持一致。
     */
    private WebResourceResponse handleLyricProxy(Uri uri, WebResourceRequest request) {
        String target = uri.getQueryParameter("url");
        if (target == null || target.isEmpty()) {
            return jsonResponse(400, "{\"error\":\"Missing url parameter\"}");
        }
        Uri targetUri = Uri.parse(target);
        String host = targetUri.getHost() == null ? "" : targetUri.getHost();
        boolean allowed = host.equals("qq.com") || host.endsWith(".qq.com")
                || host.equals("y.gtimg.cn")
                || host.equals("kugou.com") || host.endsWith(".kugou.com");
        if (!allowed) {
            return jsonResponse(403, "{\"error\":\"Forbidden: Domain not allowed\"}");
        }

        try {
            HttpURLConnection conn = (HttpURLConnection) new URL(target).openConnection();
            conn.setRequestMethod(request.getMethod());
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(20000);
            if (host.equals("u.y.qq.com")) {
                conn.setRequestProperty("Cookie", "tmeLoginType=-1;");
                conn.setRequestProperty("User-Agent", "okhttp/3.14.9");
            } else {
                conn.setRequestProperty("User-Agent",
                        "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Folia/0.7.25");
            }
            int status = conn.getResponseCode();
            String contentType = conn.getContentType() == null ? "application/octet-stream" : conn.getContentType();
            InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            if (is == null) is = new ByteArrayInputStream(new byte[0]);
            Map<String, String> headers = new HashMap<>();
            headers.put("Access-Control-Allow-Origin", "*");
            WebResourceResponse resp = new WebResourceResponse(
                    contentType.split(";")[0].trim(), null, status, null, headers, is);
            return resp;
        } catch (Exception e) {
            return jsonResponse(502, "{\"error\":\"Proxy request failed\"}");
        }
    }

    private static WebResourceResponse jsonResponse(int status, String body) {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        return new WebResourceResponse("application/json", "utf-8", status, null,
                headers, new ByteArrayInputStream(bytes));
    }
}

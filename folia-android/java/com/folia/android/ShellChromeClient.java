package com.folia.android;

import android.Manifest;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.ValueCallback;

/**
 * ChromeClient：承接网页的文件选择（导入本地歌曲）与权限申请。
 */
public class ShellChromeClient extends WebChromeClient {

    private final MainActivity activity;

    public ShellChromeClient(MainActivity activity) {
        this.activity = activity;
    }

    @Override
    public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback,
                                     FileChooserParams fileChooserParams) {
        activity.beginFileChooser(filePathCallback, fileChooserParams);
        return true;
    }

    @Override
    public void onPermissionRequest(final PermissionRequest request) {
        // 网页请求麦克风/通知等能力时按需授予；本地音乐播放器通常只需要媒体相关权限。
        activity.runOnUiThread(() -> {
            boolean allGranted = true;
            for (String res : request.getResources()) {
                if (Manifest.permission.RECORD_AUDIO.equals(res)) {
                    if (activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                            != PackageManager.PERMISSION_GRANTED) {
                        allGranted = false;
                    }
                }
            }
            if (allGranted) {
                request.grant(request.getResources());
            } else {
                request.deny();
            }
        });
    }
}

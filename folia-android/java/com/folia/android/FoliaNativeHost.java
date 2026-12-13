// ============================================================
// FoliaNativeHost —— JS↔原生桥总枢纽（改功能最常来这里）
// 导航：call 入口 → dispatch 全部方法分发（按 method 名搜索）：
//   Cookie/网络: cookiesGetAll/Get/Set/Remove/RemoveBatch, httpRequest
//   媒体: mediaSetMetadata/Playback/Position, mediaStop, registerRemoteAudio
//   窗口: setWindowBackdrop/Immersive/SystemBarsPolicy/Landscape/ScreenAwake
//   本地音乐: localAudioServerPort, pickAudioFiles/Folder, scanLocalAudio,
//            requestAllFilesAccess, deleteImportedAudio, copyLocalAudio
//   传感器: enableShakeDetection, vibrateLevel, setTorch
//   机型: deviceProfile, openBackgroundSettings, requestBatteryExemption
//   登录(DEFERRED): spotifySignIn→completeSpotifySignIn,
//            sunoSignIn/logout/cancel→completeSunoSignIn
//   多步操作返回 DEFERRED，记得在 completeXxx 里 resolve
// 详细方法表见本目录 README.md
// ============================================================
package com.folia.android;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.reflect.Method;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * 原生桥：网页侧的 FoliaNative 插件等价物。
 *
 * sonnet 的网页层（nativeAndroidBridge.ts）把 cookie 读写与跨域请求交给 Capacitor 的
 * FoliaNative 插件；我们的壳不是 Capacitor，这里用 addJavascriptInterface 提供同一组方法：
 *   - cookiesGetAll / cookiesGet / cookiesSet / cookiesRemove / cookiesRemoveBatch
 *   - httpRequest（音乐平台直连请求，绕开 WebView 的 CORS）
 *   - mediaSetMetadata / mediaSetPlayback / mediaSetPosition / mediaStop（原生 MediaSession）
 *
 * 协议：JS 调 call(id, method, optionsJson)，完成后在 UI 线程 evaluateJavascript
 * 回调 window.__foliaResolve(id, errorJson, dataJson)。
 */
public class FoliaNativeHost {

    private final Activity activity;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newCachedThreadPool();

    public FoliaNativeHost(Activity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public String call(final String id, final String method, final String optionsJson) {
        final JSONObject options;
        try {
            options = (optionsJson == null || optionsJson.isEmpty())
                    ? new JSONObject()
                    : new JSONObject(optionsJson);
        } catch (Exception e) {
            resolve(id, "Bad options JSON", null);
            return "ok";
        }
        executor.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    JSONObject data = dispatch(method, options, id);
                    // DEFERRED：结果要等系统对话框 / 权限回包才能给，到时候由
                    // completeXxx 挂起回调自己 resolve，这里先不动。
                    if (data != DEFERRED) resolve(id, null, data);
                } catch (Throwable t) {
                    resolve(id, t.getMessage() == null ? t.toString() : t.getMessage(), null);
                }
            }
        });
        return "ok";
    }

    /** 多步操作的占位返回：见 call()。 */
    private static final JSONObject DEFERRED = new JSONObject();

    // 挂起中的回调 id（挑选 / 扫描 / 全文件授权 / 手电筒授权）。
    private String pendingPickId;
    private boolean pendingPickFolder;
    private String pendingScanId;
    private String pendingAllFilesId;
    /** 手电筒授权期间挂起的回调 id 与目标状态。 */
    private String pendingTorchId;
    private boolean pendingTorchOn;
    /** Spotify 登录 WebView 期间挂起的回调 id。 */
    private String pendingSpotifyId;
    /** Suno 登录 WebView 期间挂起的回调 id。 */
    private String pendingSunoId;

    private JSONObject dispatch(String method, JSONObject o, final String id) throws Exception {
        if ("cookiesGetAll".equals(method)) return cookiesGetAll(o);
        if ("cookiesGet".equals(method)) return cookiesGet(o);
        if ("cookiesSet".equals(method)) return cookiesSet(o);
        if ("cookiesRemove".equals(method)) return cookiesRemove(o);
        if ("cookiesRemoveBatch".equals(method)) return cookiesRemoveBatch(o);
        if ("httpRequest".equals(method)) return httpRequest(o);
        if ("mediaSetMetadata".equals(method)) return mediaSetMetadata(o);
        if ("mediaSetPlayback".equals(method)) return mediaSetPlayback(o);
        if ("mediaSetPosition".equals(method)) return mediaSetPosition(o);
        if ("mediaStop".equals(method)) return mediaStop(o);
        if ("setWindowBackdrop".equals(method)) return setWindowBackdrop(o);
        if ("setImmersive".equals(method)) return setImmersive(o);
        if ("setSystemBarsPolicy".equals(method)) return setSystemBarsPolicy(o);
        if ("setLandscape".equals(method)) return setLandscape(o);
        if ("setScreenAwake".equals(method)) return setScreenAwake(o);
        if ("showToast".equals(method)) return showToast(o);
        if ("moveToBackground".equals(method)) return moveToBackground();
        if ("exitApp".equals(method)) return exitApp();
        if ("registerRemoteAudio".equals(method)
                || "registerScopedRemoteAudio".equals(method)) return registerRemoteAudio(method, o);
        if ("unregisterRemoteAudio".equals(method)) return unregisterRemoteAudio(o);
        // ---- 本地音乐（v11）----
        if ("localAudioServerPort".equals(method)) return localAudioServerPort();
        if ("pickAudioFiles".equals(method)) return pickAudioFiles(id);
        if ("pickAudioFolder".equals(method)) return pickAudioFolder(id);
        if ("scanLocalAudio".equals(method)) return scanLocalAudio(id);
        if ("requestAllFilesAccess".equals(method)) return requestAllFilesAccess(id);
        if ("deleteImportedAudio".equals(method)) return deleteImportedAudio(o);
        if ("copyLocalAudio".equals(method)) return copyLocalAudio(o);
        // ---- 摇一摇 / 马达 / 手电筒（v11）----
        if ("enableShakeDetection".equals(method)) return enableShakeDetection(o);
        if ("vibrateLevel".equals(method)) return vibrateLevel(o);
        if ("setTorch".equals(method)) return setTorch(o, id);
        // ---- Spotify 登录（无 client_id 路线：应用内登录页 + Web Player token）----
        if ("spotifySignIn".equals(method)) return spotifySignIn(id);
        if ("spotifyRefresh".equals(method)) return spotifyRefresh(o);
        if ("spotifyStatus".equals(method)) return spotifyStatus();
        // ---- Suno 登录（应用内 WebView + Clerk 会话 cookie）----
        if ("sunoSignIn".equals(method)) return sunoSignIn(id);
        if ("sunoStatus".equals(method)) return sunoStatus();
        if ("sunoLogout".equals(method)) return sunoLogout();
        if ("sunoCancel".equals(method)) return sunoCancel();
        // ---- 机型功能：HyperOS / ColorOS ----
        if ("deviceProfile".equals(method)) return deviceProfile();
        if ("openBackgroundSettings".equals(method)) return openBackgroundSettings();
        if ("requestBatteryExemption".equals(method)) return requestBatteryExemption();
        // 未知方法：回一个空对象而不是错误，网页侧有各自的兜底。
        return new JSONObject();
    }

    // ---- 本地音乐（v11）----

    private JSONObject localAudioServerPort() throws Exception {
        JSONObject result = new JSONObject();
        result.put("port", LocalAudioServer.get().start());
        return result;
    }

    private boolean hasAudioReadPermission() {
        if (Build.VERSION.SDK_INT >= 33) {
            return activity.checkSelfPermission("android.permission.READ_MEDIA_AUDIO")
                    == android.content.pm.PackageManager.PERMISSION_GRANTED;
        }
        return activity.checkSelfPermission("android.permission.READ_EXTERNAL_STORAGE")
                == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    /** 挑音频文件（多选）。用户在系统选择器里点完，结果走 completePick。 */
    private JSONObject pickAudioFiles(final String cbId) {
        pendingPickId = cbId;
        pendingPickFolder = false;
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                android.content.Intent intent = new android.content.Intent(android.content.Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(android.content.Intent.CATEGORY_OPENABLE);
                intent.setType("audio/*");
                intent.putExtra(android.content.Intent.EXTRA_ALLOW_MULTIPLE, true);
                MainActivity main = activity instanceof MainActivity ? (MainActivity) activity : null;
                if (main == null) {
                    resolvePendingPick(null, "activity unavailable");
                    return;
                }
                try {
                    main.startActivityForResult(intent, MainActivity.MEDIA_PICK_REQUEST);
                } catch (Exception e) {
                    resolvePendingPick(null, e.getMessage());
                }
            }
        });
        return DEFERRED;
    }

    /** 挑文件夹（SAF 树）。递归扫音频，副本进私有目录，结果走 completePick。 */
    private JSONObject pickAudioFolder(final String cbId) {
        pendingPickId = cbId;
        pendingPickFolder = true;
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                android.content.Intent intent = new android.content.Intent(android.content.Intent.ACTION_OPEN_DOCUMENT_TREE);
                MainActivity main = activity instanceof MainActivity ? (MainActivity) activity : null;
                if (main == null) {
                    resolvePendingPick(null, "activity unavailable");
                    return;
                }
                try {
                    main.startActivityForResult(intent, MainActivity.MEDIA_PICK_REQUEST);
                } catch (Exception e) {
                    resolvePendingPick(null, e.getMessage());
                }
            }
        });
        return DEFERRED;
    }

    /** 扫描设备曲库（MediaStore）。没权限先申请，授权回包走 completePermissionScan。 */
    private JSONObject scanLocalAudio(final String cbId) throws Exception {
        if (!hasAudioReadPermission()) {
            pendingScanId = cbId;
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    String permission = Build.VERSION.SDK_INT >= 33
                            ? "android.permission.READ_MEDIA_AUDIO"
                            : "android.permission.READ_EXTERNAL_STORAGE";
                    activity.requestPermissions(new String[]{permission}, MainActivity.MEDIA_PERMISSION_REQUEST);
                }
            });
            return DEFERRED;
        }
        return runDeviceScan();
    }

    /** MediaStore 扫描本体（已确保权限）。 */
    private JSONObject runDeviceScan() throws Exception {
        JSONObject result = new JSONObject();
        JSONArray tracks = new JSONArray();
        try {
            String[] projection = {
                    android.provider.MediaStore.Audio.Media._ID,
                    android.provider.MediaStore.Audio.Media.DISPLAY_NAME,
                    android.provider.MediaStore.Audio.Media.DURATION,
                    android.provider.MediaStore.Audio.Media.SIZE,
                    android.provider.MediaStore.Audio.Media.MIME_TYPE,
                    android.provider.MediaStore.Audio.Media.ARTIST,
                    android.provider.MediaStore.Audio.Media.ALBUM,
            };
            android.database.Cursor cursor = activity.getContentResolver().query(
                    android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                    projection, null, null,
                    android.provider.MediaStore.Audio.Media.DISPLAY_NAME + " COLLATE NOCASE ASC");
            if (cursor != null) {
                while (cursor.moveToNext()) {
                    JSONObject track = new JSONObject();
                    track.put("id", "m_" + cursor.getLong(0));
                    String name = cursor.getString(1);
                    track.put("fileName", name == null ? "" : name);
                    track.put("duration", cursor.isNull(2) ? 0 : cursor.getLong(2));
                    track.put("fileSize", cursor.isNull(3) ? 0 : cursor.getLong(3));
                    String mime = cursor.getString(4);
                    track.put("mimeType", mime == null || mime.isEmpty() ? "audio/*" : mime);
                    String artist = cursor.getString(5);
                    track.put("artist", artist == null ? "" : artist);
                    String album = cursor.getString(6);
                    track.put("album", album == null ? "" : album);
                    tracks.put(track);
                }
                cursor.close();
            }
            result.put("needsAllFilesAccess", false);
        } catch (Exception e) {
            // ROM 管得严、连查询都被拒：交给网页侧引导用户给「所有文件」权限。
            result.put("needsAllFilesAccess", true);
        }
        result.put("tracks", tracks);
        return result;
    }

    /** 「所有文件」授权：已授权直接 true；否则拉系统页，结果走 completeAllFilesAccess。 */
    private JSONObject requestAllFilesAccess(final String cbId) throws Exception {
        JSONObject result = new JSONObject();
        if (android.os.Build.VERSION.SDK_INT >= 30
                && android.os.Environment.isExternalStorageManager()) {
            result.put("granted", true);
            return result;
        }
        pendingAllFilesId = cbId;
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                try {
                    android.content.Intent intent = new android.content.Intent(
                            android.provider.Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION,
                            android.net.Uri.parse("package:" + activity.getPackageName()));
                    MainActivity main = activity instanceof MainActivity ? (MainActivity) activity : null;
                    if (main == null) throw new IllegalStateException("activity unavailable");
                    main.startActivityForResult(intent, MainActivity.ALL_FILES_ACCESS_REQUEST);
                } catch (Exception e) {
                    // 没有这个系统页（少见 ROM）：直接告诉网页侧没成，走普通权限即可。
                    try {
                        resolve(cbId, null, new JSONObject().put("granted", false));
                    } catch (Exception ignored) { }
                }
            }
        });
        return DEFERRED;
    }

    private JSONObject deleteImportedAudio(JSONObject o) throws Exception {
        String ref = o.optString("ref", "");
        JSONObject result = new JSONObject();
        result.put("deleted", LocalAudioServer.get().deleteImported(ref));
        return result;
    }

    private JSONObject copyLocalAudio(JSONObject o) throws Exception {
        String ref = o.optString("ref", "");
        String newRef = LocalAudioServer.get().copyToPrivate(ref);
        JSONObject result = new JSONObject();
        if (newRef == null) {
            result.put("ref", JSONObject.NULL);
        } else {
            result.put("ref", newRef);
        }
        return result;
    }

    // ---- 摇一摇 / 马达 / 手电筒（v11）----

    /** 摇一摇检测的加速度计监听；只在网页侧明确开启时才注册。 */
    private android.hardware.SensorManager shakeSensorManager;
    private android.hardware.SensorEventListener shakeListener;
    private long lastShakeAt = 0;

    private JSONObject enableShakeDetection(JSONObject o) throws Exception {
        boolean enabled = o.optBoolean("enabled", false);
        JSONObject result = new JSONObject();
        if (shakeSensorManager == null) {
            shakeSensorManager = (android.hardware.SensorManager) activity.getSystemService(android.content.Context.SENSOR_SERVICE);
        }
        if (!enabled) {
            if (shakeListener != null) {
                shakeSensorManager.unregisterListener(shakeListener);
                shakeListener = null;
            }
            result.put("enabled", false);
            return result;
        }
        if (shakeListener != null) {
            result.put("enabled", true); // 已经在听
            return result;
        }
        android.hardware.Sensor sensor = shakeSensorManager.getDefaultSensor(android.hardware.Sensor.TYPE_ACCELEROMETER);
        if (sensor == null) {
            result.put("enabled", false);
            result.put("reason", "no-sensor");
            return result;
        }
        shakeListener = new android.hardware.SensorEventListener() {
            @Override
            public void onSensorChanged(android.hardware.SensorEvent event) {
                float x = event.values[0];
                float y = event.values[1];
                float z = event.values[2];
                float gForce = (float) Math.sqrt(x * x + y * y + z * z) / android.hardware.SensorManager.GRAVITY_EARTH;
                // 2.2g 以上才算「摇」：拿手机走两步不会误触；700ms 内只算一次。
                if (gForce < 2.2f) return;
                long now = System.currentTimeMillis();
                synchronized (this) {
                    if (now - lastShakeAt < 700) return;
                    lastShakeAt = now;
                }
                android.util.Log.i("FoliaShell", "shake detected, g=" + gForce);
                mainHandler.post(new Runnable() {
                    @Override
                    public void run() {
                        WebView webView = activity instanceof MainActivity ? ((MainActivity) activity).getWebView() : null;
                        if (webView == null) return;
                        webView.evaluateJavascript(
                                "window.dispatchEvent(new CustomEvent('folia-native-shake'))", null);
                    }
                });
            }

            @Override
            public void onAccuracyChanged(android.hardware.Sensor sensor, int accuracy) { }
        };
        shakeSensorManager.registerListener(shakeListener, sensor, android.hardware.SensorManager.SENSOR_DELAY_GAME);
        result.put("enabled", true);
        return result;
    }

    /** 跟着音乐响度震一下：level 0-1，网页侧按 ~20Hz 泵过来。 */
    private JSONObject vibrateLevel(JSONObject o) throws Exception {
        float level = (float) o.optDouble("level", 0);
        if (level < 0) level = 0;
        if (level > 1) level = 1;
        JSONObject result = new JSONObject();
        try {
            android.os.Vibrator vibrator = (android.os.Vibrator) activity.getSystemService(android.content.Context.VIBRATOR_SERVICE);
            if (vibrator == null || !vibrator.hasVibrator()) {
                result.put("ok", false);
                return result;
            }
            if (level <= 0.02f) {
                vibrator.cancel();
                result.put("ok", true);
                return result;
            }
            // 一次 45ms 的短震，幅度跟响度走；下一个泵周期没跟上来它也就自然停了。
            if (Build.VERSION.SDK_INT >= 26) {
                int amplitude = Math.max(1, Math.round(level * 255f));
                vibrator.vibrate(android.os.VibrationEffect.createOneShot(45, amplitude));
            } else {
                vibrator.vibrate(20);
            }
            result.put("ok", true);
        } catch (Exception e) {
            result.put("ok", false);
        }
        return result;
    }

    /**
     * 手电筒开关（闪光灯律动）。失败一律回 ok:false，网页侧静默。
     *
     * CameraManager.setTorchMode 自 API 23 起要求 CAMERA 运行时权限（Manifest 里的
     * FLASHLIGHT 不够），没授权直接调会抛 SecurityException。这里首次开灯先弹系统
     * 授权框，授权回包（completeTorchPermission）后再真正开灯；拒绝则回 ok:false。
     */
    private JSONObject setTorch(JSONObject o, final String id) throws Exception {
        boolean on = o.optBoolean("on", false);
        if (!on) {
            // 关灯不需要权限：没权限时灯本来就没开，直接回成功，避免白弹授权框。
            if (Build.VERSION.SDK_INT >= 23 && !hasCameraPermission()) {
                JSONObject result = new JSONObject();
                result.put("ok", true);
                return result;
            }
            return applyTorch(false);
        }
        if (Build.VERSION.SDK_INT >= 23 && !hasCameraPermission()) {
            // 上一次授权请求还挂着：只更新目标状态，等授权回来一起处理（防止泵重入）。
            if (pendingTorchId != null) {
                pendingTorchOn = true;
                return DEFERRED;
            }
            pendingTorchId = id;
            pendingTorchOn = true;
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        activity.requestPermissions(
                                new String[]{"android.permission.CAMERA"},
                                MainActivity.TORCH_PERMISSION_REQUEST);
                    } catch (Exception e) {
                        String cbId = pendingTorchId;
                        pendingTorchId = null;
                        if (cbId != null) {
                            try {
                                resolve(cbId, null,
                                        new JSONObject().put("ok", false).put("reason", "camera-permission-failed"));
                            } catch (Exception ignored) { }
                        }
                    }
                }
            });
            return DEFERRED;
        }
        return applyTorch(true);
    }

    private boolean hasCameraPermission() {
        return activity.checkSelfPermission("android.permission.CAMERA")
                == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    /** 手电筒开关本体（已确保权限）。 */
    private JSONObject applyTorch(boolean on) throws Exception {
        JSONObject result = new JSONObject();
        try {
            android.hardware.camera2.CameraManager cameraManager =
                    (android.hardware.camera2.CameraManager) activity.getSystemService(android.content.Context.CAMERA_SERVICE);
            String cameraId = findFlashCamera(cameraManager);
            if (cameraId == null) {
                result.put("ok", false);
                result.put("reason", "no-flash");
                return result;
            }
            cameraManager.setTorchMode(cameraId, on);
            result.put("ok", true);
        } catch (Exception e) {
            // 失败别吞：真机排障就靠这条（ROM 拦手电 / 相机被占用都能看出来）。
            android.util.Log.w("FoliaShell", "setTorch(" + on + ") failed", e);
            result.put("ok", false);
        }
        return result;
    }

    /** 手电筒的 CAMERA 授权回包：授权了把挂起的开灯补上，拒绝回 ok:false。 */
    public void completeTorchPermission(boolean granted) {
        final String cbId = pendingTorchId;
        pendingTorchId = null;
        if (cbId == null) return;
        if (!granted) {
            try {
                resolve(cbId, null,
                        new JSONObject().put("ok", false).put("reason", "camera-permission-denied"));
            } catch (Exception ignored) { }
            return;
        }
        executor.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    resolve(cbId, null, applyTorch(pendingTorchOn));
                } catch (Throwable t) {
                    resolve(cbId, t.getMessage() == null ? t.toString() : t.getMessage(), null);
                }
            }
        });
    }

    private static String findFlashCamera(android.hardware.camera2.CameraManager cameraManager) throws Exception {
        for (String id : cameraManager.getCameraIdList()) {
            Boolean hasFlash = cameraManager.getCameraCharacteristics(id)
                    .get(android.hardware.camera2.CameraCharacteristics.FLASH_INFO_AVAILABLE);
            if (hasFlash != null && hasFlash) return id;
        }
        return null;
    }

    // ---- 挂起回调（MainActivity 的 onActivityResult / onRequestPermissionsResult 进来）----

    /** 系统选择器 / 授权页回来：把选择结果复制成私有副本并 resolve。 */
    public void completePick(final int resultCode, final android.content.Intent data) {
        final String cbId = pendingPickId;
        pendingPickId = null;
        final boolean folder = pendingPickFolder;
        pendingPickFolder = false;
        if (cbId == null) return;
        if (resultCode != android.app.Activity.RESULT_OK || data == null) {
            resolve(cbId, null, new JSONObject()); // 用户取消：空对象，网页侧按 0 首处理
            return;
        }
        executor.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    JSONArray tracks = new JSONArray();
                    if (folder) {
                        collectFolderTracks(data.getData(), tracks);
                    } else if (data.getClipData() != null) {
                        android.content.ClipData clip = data.getClipData();
                        for (int i = 0; i < clip.getItemCount(); i++) {
                            Uri uri = clip.getItemAt(i).getUri();
                            JSONObject track = materializeUri(uri);
                            if (track != null) tracks.put(track);
                        }
                    } else if (data.getData() != null) {
                        JSONObject track = materializeUri(data.getData());
                        if (track != null) tracks.put(track);
                    }
                    JSONObject result = new JSONObject();
                    result.put("port", LocalAudioServer.get().start());
                    result.put("tracks", tracks);
                    resolve(cbId, null, result);
                } catch (Throwable t) {
                    resolve(cbId, t.getMessage() == null ? t.toString() : t.getMessage(), null);
                }
            }
        });
    }

    private void resolvePendingPick(String message, String errorTextUnused) {
        // 罕见错误路径：起不来系统选择器，直接回空。
        String cbId = pendingPickId;
        pendingPickId = null;
        if (cbId != null) resolve(cbId, message, null);
    }

    private JSONObject materializeUri(Uri uri) {
        try {
            InputStream in = activity.getContentResolver().openInputStream(uri);
            if (in == null) return null;
            String name = queryUriDisplayName(uri);
            LocalAudioServer.ImportedTrack track = LocalAudioServer.get().materialize(in, name);
            JSONObject json = new JSONObject();
            json.put("id", track.ref);
            json.put("fileName", track.fileName);
            json.put("fileSize", track.fileSize);
            json.put("duration", track.durationMs);
            json.put("mimeType", track.mimeType);
            return json;
        } catch (Throwable t) {
            return null;
        }
    }

    private String queryUriDisplayName(Uri uri) {
        Cursor cursor = activity.getContentResolver().query(uri, null, null, null, null);
        String name = null;
        if (cursor != null) {
            try {
                int index = cursor.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME);
                if (cursor.moveToFirst() && index >= 0) name = cursor.getString(index);
            } finally {
                cursor.close();
            }
        }
        if (name == null) name = "imported-" + Long.toString(System.currentTimeMillis(), 36) + ".audio";
        return name;
    }

    /** SAF 文件树递归收音频（副本全部进私有目录）。 */
    private void collectFolderTracks(Uri treeUri, JSONArray tracks) throws Exception {
        Uri root = android.provider.DocumentsContract.buildDocumentUriUsingTree(treeUri,
                android.provider.DocumentsContract.getTreeDocumentId(treeUri));
        int[] counter = new int[1];
        collectDocumentChildren(root, tracks, counter, 0);
    }

    private static final int FOLDER_SCAN_LIMIT = 3000;

    private void collectDocumentChildren(Uri documentUri, JSONArray tracks, int[] counter, int depth) throws Exception {
        if (depth > 8 || counter[0] >= FOLDER_SCAN_LIMIT) return;
        Uri childrenUri = android.provider.DocumentsContract.buildChildDocumentsUriUsingTree(
                documentUri, android.provider.DocumentsContract.getDocumentId(documentUri));
        Cursor cursor = activity.getContentResolver().query(childrenUri, null, null, null, null);
        if (cursor == null) return;
        try {
            while (cursor.moveToNext() && counter[0] < FOLDER_SCAN_LIMIT) {
                String docId = cursor.getString(cursor.getColumnIndexOrThrow(android.provider.DocumentsContract.Document.COLUMN_DOCUMENT_ID));
                String mime = cursor.getString(cursor.getColumnIndexOrThrow(android.provider.DocumentsContract.Document.COLUMN_MIME_TYPE));
                String name = cursor.getString(cursor.getColumnIndexOrThrow(android.provider.DocumentsContract.Document.COLUMN_DISPLAY_NAME));
                Uri child = android.provider.DocumentsContract.buildDocumentUriUsingTree(documentUri, docId);
                if (android.provider.DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    collectDocumentChildren(child, tracks, counter, depth + 1);
                } else if (mime != null && mime.startsWith("audio/")) {
                    JSONObject track = materializeUri(child);
                    if (track != null) {
                        tracks.put(track);
                        counter[0]++;
                    }
                }
            }
        } finally {
            cursor.close();
        }
    }

    /** 权限回包：授权了接着扫，拒绝则回「需要所有文件权限」让网页侧引导。 */
    public void completePermissionScan(boolean granted) {
        final String cbId = pendingScanId;
        pendingScanId = null;
        if (cbId == null) return;
        if (!granted) {
            try {
                resolve(cbId, null, new JSONObject().put("needsAllFilesAccess", true).put("tracks", new JSONArray()));
            } catch (Exception ignored) { }
            return;
        }
        executor.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    resolve(cbId, null, runDeviceScan());
                } catch (Throwable t) {
                    resolve(cbId, t.getMessage() == null ? t.toString() : t.getMessage(), null);
                }
            }
        });
    }

    /** 「所有文件」授权页回来。 */
    public void completeAllFilesAccess(boolean granted) {
        String cbId = pendingAllFilesId;
        pendingAllFilesId = null;
        if (cbId == null) return;
        try {
            resolve(cbId, null, new JSONObject().put("granted", granted));
        } catch (Exception ignored) { }
    }

    // ---- 回包 ----

    private void resolve(final String id, final String error, final JSONObject data) {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                WebView webView = activity instanceof MainActivity ? ((MainActivity) activity).getWebView() : null;
                if (webView == null) return;
                StringBuilder js = new StringBuilder("window.__foliaResolve && window.__foliaResolve(")
                        .append(JSONObject.quote(id)).append(",");
                if (error != null) {
                    js.append("{\"message\":").append(JSONObject.quote(error)).append("}, null");
                } else {
                    js.append("null, ").append(data == null ? "{}" : data.toString());
                }
                js.append(")");
                webView.evaluateJavascript(js.toString(), null);
            }
        });
    }

    // ---- cookies ----

    private JSONObject cookiesGetAll(JSONObject o) throws Exception {
        String url = o.optString("url", "");
        String domain = o.optString("domain", "");
        if (url.isEmpty()) {
            url = domain.isEmpty() ? "https://localhost/" : (domain.startsWith("http") ? domain : "https://" + domain);
        }
        JSONArray cookies = parseCookieHeader(CookieManager.getInstance().getCookie(url), domain);
        JSONObject result = new JSONObject();
        result.put("cookies", cookies);
        return result;
    }

    private JSONObject cookiesGet(JSONObject o) throws Exception {
        String url = o.optString("url", "https://localhost/");
        String name = o.optString("name", "");
        if (name.isEmpty()) throw new Exception("Missing cookie name");
        JSONArray cookies = parseCookieHeader(CookieManager.getInstance().getCookie(url), "");
        for (int i = 0; i < cookies.length(); i++) {
            JSONObject c = cookies.getJSONObject(i);
            if (name.equals(c.optString("name"))) {
                JSONObject result = new JSONObject();
                result.put("cookie", c);
                return result;
            }
        }
        JSONObject result = new JSONObject();
        result.put("cookie", JSONObject.NULL);
        return result;
    }

    private JSONObject cookiesSet(JSONObject o) throws Exception {
        String url = o.optString("url", "");
        String name = o.optString("name", "");
        if (url.isEmpty() || name.isEmpty()) throw new Exception("Cookie url and name are required");
        StringBuilder cookie = new StringBuilder();
        cookie.append(name).append('=').append(o.optString("value", ""));
        String domain = o.optString("domain", "");
        String path = o.optString("path", "/");
        if (!domain.isEmpty()) cookie.append("; domain=").append(domain);
        if (!path.isEmpty()) cookie.append("; path=").append(path);
        if (o.optBoolean("secure", false)) cookie.append("; Secure");
        if (o.has("expirationDate") && !o.isNull("expirationDate")) {
            long maxAge = (long) Math.max(0.0, o.getDouble("expirationDate") - System.currentTimeMillis() / 1000.0);
            cookie.append("; Max-Age=").append(maxAge);
        }
        CookieManager cm = CookieManager.getInstance();
        cm.setCookie(url, cookie.toString());
        cm.flush();
        JSONObject result = new JSONObject();
        result.put("ok", true);
        return result;
    }

    private JSONObject cookiesRemove(JSONObject o) throws Exception {
        String url = o.optString("url", "");
        String name = o.optString("name", "");
        if (url.isEmpty() || name.isEmpty()) throw new Exception("Cookie url and name are required");
        CookieManager cm = CookieManager.getInstance();
        cm.setCookie(url, name + "=; Max-Age=0; path=/");
        cm.flush();
        JSONObject result = new JSONObject();
        result.put("ok", true);
        return result;
    }

    private JSONObject cookiesRemoveBatch(JSONObject o) throws Exception {
        JSONArray entries = o.optJSONArray("entries");
        int removed = 0;
        CookieManager cm = CookieManager.getInstance();
        if (entries != null) {
            for (int i = 0; i < entries.length(); i++) {
                JSONObject entry = entries.optJSONObject(i);
                if (entry == null) continue;
                String url = entry.optString("url", "");
                String name = entry.optString("name", "");
                if (url.isEmpty() || name.isEmpty()) continue;
                cm.setCookie(url, name + "=; Max-Age=0; path=/");
                removed++;
            }
        }
        if (removed > 0) cm.flush();
        JSONObject result = new JSONObject();
        result.put("ok", true);
        result.put("removed", removed);
        return result;
    }

    private static JSONArray parseCookieHeader(String header, String domain) throws Exception {
        JSONArray cookies = new JSONArray();
        if (header == null || header.isEmpty()) return cookies;
        for (String pair : header.split(";")) {
            int sep = pair.indexOf('=');
            if (sep <= 0) continue;
            String name = pair.substring(0, sep).trim();
            String value = pair.substring(sep + 1).trim();
            if (name.isEmpty()) continue;
            JSONObject c = new JSONObject();
            c.put("name", name);
            c.put("value", value);
            c.put("domain", domain == null ? "" : domain);
            c.put("path", "/");
            c.put("secure", true);
            c.put("httpOnly", false);
            cookies.put(c);
        }
        return cookies;
    }

    // ---- httpRequest ----

    private static String optHeaderIgnoreCase(JSONObject headers, String name) {
        if (headers == null) return null;
        String direct = headers.optString(name, null);
        if (direct != null) return direct.isEmpty() ? null : direct;
        java.util.Iterator<String> keys = headers.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            if (key != null && key.equalsIgnoreCase(name)) {
                String value = headers.optString(key, null);
                return (value == null || value.isEmpty()) ? null : value;
            }
        }
        return null;
    }

    private static String sanitizeHeaderValue(String value) {
        if (value == null || value.isEmpty()) return value;
        StringBuilder out = null;
        int i = 0;
        int length = value.length();
        while (i < length) {
            int codePoint = value.codePointAt(i);
            int width = Character.charCount(codePoint);
            if (codePoint >= 0x20 && codePoint <= 0x7E) {
                if (out != null) out.appendCodePoint(codePoint);
            } else {
                if (out == null) {
                    out = new StringBuilder(length + 16);
                    out.append(value, 0, i);
                }
                byte[] bytes = String.valueOf(Character.toChars(codePoint)).getBytes(StandardCharsets.UTF_8);
                for (byte raw : bytes) {
                    out.append('%').append(String.format("%02X", raw));
                }
            }
            i += width;
        }
        return out == null ? value : out.toString();
    }

    private JSONObject httpRequest(JSONObject o) throws Exception {
        final String url = o.optString("url", "");
        final String method = o.optString("method", "GET");
        final String bodyText = o.optString("bodyText", "");
        final String bodyBase64 = o.optString("bodyBase64", "");
        final String redirect = o.optString("redirect", "follow");
        if (url.isEmpty()) throw new Exception("Missing request url");

        JSONObject headers = o.optJSONObject("headers");
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setConnectTimeout(15000);
        int timeoutMs = o.optInt("timeoutMs", 0);
        conn.setReadTimeout(timeoutMs > 0 ? timeoutMs : 45000);
        conn.setInstanceFollowRedirects("manual".equals(redirect));

        if (headers != null) {
            java.util.Iterator<String> keys = headers.keys();
            while (keys.hasNext()) {
                String name = keys.next();
                if (name == null) continue;
                String safe = sanitizeHeaderValue(headers.optString(name, null));
                if (safe != null) conn.setRequestProperty(name, safe);
            }
        }
        // OkHttp 版本会自己带 WebView 的 cookie 库，除非调用方显式给了 Cookie 头。
        if (optHeaderIgnoreCase(headers, "cookie") == null) {
            String stored = CookieManager.getInstance().getCookie(url);
            if (stored != null && !stored.isEmpty()) {
                String safe = sanitizeHeaderValue(stored);
                if (safe != null) conn.setRequestProperty("Cookie", safe);
            }
        }

        byte[] body = null;
        if (!bodyBase64.isEmpty()) {
            body = Base64.decode(bodyBase64, Base64.DEFAULT);
        } else if (!bodyText.isEmpty()) {
            String contentType = optHeaderIgnoreCase(headers, "content-type");
            if (contentType == null || contentType.isEmpty()) contentType = "text/plain;charset=UTF-8";
            body = bodyText.getBytes(StandardCharsets.UTF_8);
            conn.setRequestProperty("Content-Type", contentType);
        }
        boolean isGet = "GET".equalsIgnoreCase(method);
        conn.setRequestMethod(isGet ? "GET" : method);
        // GET 带 body 的接口极少（网易某处取流地址），HttpURLConnection 不支持，这里省略。
        if (!isGet && body != null) {
            conn.setDoOutput(true);
            OutputStream os = conn.getOutputStream();
            os.write(body);
            os.flush();
            os.close();
        }

        int status = conn.getResponseCode();
        // Set-Cookie 存回 WebView 的 cookie 库，登录态靠它保持。
        Map<String, List<String>> respHeaders = conn.getHeaderFields();
        CookieManager cm = CookieManager.getInstance();
        List<String> setCookies = respHeaders.get("Set-Cookie");
        boolean cookieChanged = false;
        if (setCookies != null) {
            for (String raw : setCookies) {
                if (raw == null || raw.isEmpty()) continue;
                String normalized = raw.toLowerCase().contains("path=") ? raw : (raw + "; Path=/");
                cm.setCookie(url, normalized);
                cookieChanged = true;
            }
        }
        if (cookieChanged) cm.flush();

        JSONArray responseHeaders = new JSONArray();
        for (Map.Entry<String, List<String>> entry : respHeaders.entrySet()) {
            if (entry.getKey() == null) continue; // 状态行
            for (String value : entry.getValue()) {
                JSONObject h = new JSONObject();
                h.put("name", entry.getKey());
                h.put("value", value == null ? "" : value);
                responseHeaders.put(h);
            }
        }
        InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        if (is != null) {
            byte[] chunk = new byte[16384];
            int n;
            while ((n = is.read(chunk)) > 0) buffer.write(chunk, 0, n);
            is.close();
        }
        JSONObject result = new JSONObject();
        result.put("status", status);
        result.put("headers", responseHeaders);
        result.put("bodyBase64", Base64.encodeToString(buffer.toByteArray(), Base64.NO_WRAP));
        return result;
    }

    // ---- MediaSession ----

    private JSONObject mediaSetMetadata(JSONObject o) throws Exception {
        FoliaMediaService.updateMetadata(activity,
                o.optString("title", ""),
                o.optString("artist", ""),
                o.optString("album", ""),
                o.optString("artworkUrl", ""),
                o.optDouble("duration", 0.0));
        return new JSONObject();
    }

    private JSONObject mediaSetPlayback(JSONObject o) throws Exception {
        FoliaMediaService.updatePlayback(activity, o.optBoolean("playing", false), o.optDouble("position", 0.0));
        return new JSONObject();
    }

    private JSONObject mediaSetPosition(JSONObject o) throws Exception {
        FoliaMediaService.updatePosition(activity, o.optDouble("position", 0.0), o.optDouble("duration", 0.0));
        return new JSONObject();
    }

    private JSONObject mediaStop(JSONObject o) throws Exception {
        FoliaMediaService.stop(activity);
        return new JSONObject();
    }

    // ---- 系统栏融色：窗口背景 ----

    /**
     * 网页上报顶部实际背景色。只用来决定状态栏/导航栏图标深浅，绝不再拿它刷窗口背景：
     * 之前那种做法会让状态栏永远是一块死板的纯色（页面顶部碰到白色按钮就刷白），
     * 现在状态栏透出网页自己的背景，图标对比度由亮度单独控制。
     * o.color: "#rrggbb" / "#aarrggbb" / "rgb(...)" / "rgba(...)"；非法值忽略。
     */
    private JSONObject setWindowBackdrop(final JSONObject o) throws Exception {
        final String color = o.optString("color", "");
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                try {
                    int parsed = parseColor(color);
                    // 亮度 0.5 阈值（相对亮度近似）：背景亮时状态栏图标用深色。
                    boolean light = ((Color.red(parsed) * 299 + Color.green(parsed) * 587 + Color.blue(parsed) * 114) / 1000) >= 128;
                    if (activity instanceof MainActivity) {
                        ((MainActivity) activity).setSystemBarLight(light);
                    }
                } catch (IllegalArgumentException ignored) { }
            }
        });
        JSONObject result = new JSONObject();
        result.put("ok", true);
        return result;
    }

    /** 歌词页等需要临时全屏的页面：隐藏状态栏与导航栏。 */
    private JSONObject setImmersive(JSONObject o) throws Exception {
        if (activity instanceof MainActivity) {
            ((MainActivity) activity).setImmersiveMode(o.optBoolean("immersive", false));
        }
        JSONObject result = new JSONObject();
        result.put("ok", true);
        return result;
    }

    /** 驾驶模式：进入时锁横屏，退出时交回系统。 */
    private JSONObject setLandscape(JSONObject o) throws Exception {
        if (activity instanceof MainActivity) {
            ((MainActivity) activity).setLandscape(o.optBoolean("enabled", false));
        }
        JSONObject result = new JSONObject();
        result.put("ok", true);
        return result;
    }

    /** 手机横屏 / 平板的常驻沉浸策略；与歌词页的临时沉浸取「或」。 */
    private JSONObject setSystemBarsPolicy(JSONObject o) throws Exception {
        if (activity instanceof MainActivity) {
            ((MainActivity) activity).setSystemBarsAlwaysHidden(o.optBoolean("alwaysHidden", false));
        }
        JSONObject result = new JSONObject();
        result.put("ok", true);
        return result;
    }

    private JSONObject showToast(JSONObject o) throws Exception {
        final String text = o.optString("text", "");
        final boolean longDuration = o.optBoolean("long", false);
        if (!text.isEmpty()) {
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    android.widget.Toast.makeText(activity, text,
                            longDuration ? android.widget.Toast.LENGTH_LONG : android.widget.Toast.LENGTH_SHORT).show();
                }
            });
        }
        JSONObject result = new JSONObject();
        result.put("ok", true);
        return result;
    }

    private JSONObject moveToBackground() throws Exception {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                activity.moveTaskToBack(true);
            }
        });
        JSONObject result = new JSONObject();
        result.put("ok", true);
        return result;
    }

    private JSONObject exitApp() throws Exception {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                activity.finish();
            }
        });
        JSONObject result = new JSONObject();
        result.put("ok", true);
        return result;
    }

    /**
     * 远端音频（Suno / 汽水音乐直链等）通过本机 127.0.0.1 回环代理播放：
     * 绕开 WebView 的 CORS / 混合内容限制，Web Audio 分析器也能拿到真实采样。
     * o.url: 远端音频地址；o.headers: 可选的请求头；o.credentialOrigin: 作用域校验。
     */
    private JSONObject registerRemoteAudio(String method, JSONObject o) throws Exception {
        JSONObject result = new JSONObject();
        String url = o.optString("url", "");
        boolean allowAnyHost = o.optBoolean("allowAnyHost", false);
        if (!isAllowedRemoteUrl(url, allowAnyHost)) {
            result.put("proxied", false);
            return result;
        }
        if ("registerScopedRemoteAudio".equals(method)) {
            String origin = o.optString("credentialOrigin", "");
            if (!sameOrigin(url, origin)) {
                result.put("proxied", false);
                return result;
            }
        }
        java.util.Map<String, String> headers = new java.util.LinkedHashMap<>();
        JSONObject given = o.optJSONObject("headers");
        if (given != null) {
            java.util.Iterator<String> keys = given.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                String value = given.optString(key, "");
                if (!key.isEmpty() && !value.isEmpty()) headers.put(key, value);
            }
        }
        String proxyUrl = LocalAudioServer.get().registerRemote(url, headers);
        result.put("proxied", true);
        result.put("url", proxyUrl);
        result.put("port", LocalAudioServer.get().start());
        return result;
    }

    private JSONObject unregisterRemoteAudio(JSONObject o) throws Exception {
        LocalAudioServer.get().unregisterRemote(o.optString("url", ""));
        JSONObject result = new JSONObject();
        result.put("ok", true);
        return result;
    }

    private static boolean sameOrigin(String a, String b) {
        try {
            java.net.URI ua = java.net.URI.create(a);
            java.net.URI ub = java.net.URI.create(b);
            return ua.getScheme() != null && ua.getScheme().equalsIgnoreCase(ub.getScheme())
                    && ua.getHost() != null && ua.getHost().equalsIgnoreCase(ub.getHost())
                    && effectivePort(ua) == effectivePort(ub);
        } catch (Exception e) {
            return false;
        }
    }

    private static int effectivePort(java.net.URI uri) {
        if (uri.getPort() != -1) return uri.getPort();
        return "https".equalsIgnoreCase(uri.getScheme()) ? 443 : 80;
    }

    /** 只代理 http(s)，默认禁止内网/环回地址，避免网页把本机服务当跳板。 */
    private static boolean isAllowedRemoteUrl(String raw, boolean allowAnyHost) {
        try {
            java.net.URI uri = java.net.URI.create(raw);
            String scheme = uri.getScheme();
            if (scheme == null || !(scheme.equalsIgnoreCase("http") || scheme.equalsIgnoreCase("https"))) return false;
            String host = uri.getHost();
            if (host == null || host.isEmpty() || uri.getUserInfo() != null) return false;
            if (allowAnyHost) return true;
            String lower = host.toLowerCase(java.util.Locale.ROOT);
            if ("localhost".equals(lower) || "::1".equals(lower) || lower.startsWith("127.")) return false;
            if (lower.startsWith("10.") || lower.startsWith("192.168.") || lower.startsWith("169.254.")) return false;
            if (lower.startsWith("172.")) {
                try {
                    int second = Integer.parseInt(lower.split("\\.")[1]);
                    if (second >= 16 && second <= 31) return false;
                } catch (Exception ignored) { }
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * 屏幕常亮（v9）：给窗口挂 / 摘 FLAG_KEEP_SCREEN_ON。旗子只作用于本窗口前台，
     * 退后台 / 锁屏由系统接管，不用额外权限。
     * o.enabled: true 挂旗子（保持常亮），false 摘掉（交还系统熄屏）。
     * 开关的取舍（常驻/播放中/时长到期）由网页侧算好再过桥，原生只认一个布尔。
     */
    private JSONObject setScreenAwake(final JSONObject o) throws Exception {
        final boolean enabled = o.optBoolean("enabled", false);
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                Window window = activity.getWindow();
                if (enabled) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            }
        });
        JSONObject result = new JSONObject();
        result.put("ok", true);
        return result;
    }

    // ---- 机型识别与机型专属入口 ----
    // HyperOS 与 ColorOS 都把「自启动 / 后台运行」藏在自家安全中心里，通用设置页进不去；
    // 这里按 ROM 挑各自的 intent，失败再退回应用详情页。Web 侧只拿结果，不认识具体组件。

    private JSONObject deviceProfile() throws Exception {
        String manufacturer = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER;
        String brand = Build.BRAND == null ? "" : Build.BRAND;
        String model = Build.MODEL == null ? "" : Build.MODEL;
        String miuiVersion = prop("ro.miui.ui.version.name");
        String hyperVersion = prop("ro.mi.os.version.name");
        String oplusVersion = prop("ro.build.version.oplusrom");
        String oppoVersion = prop("ro.build.version.opporom");

        String rom = "other";
        String version = "";
        String lowerBrand = (brand + " " + manufacturer).toLowerCase();
        if (!hyperVersion.isEmpty() || !miuiVersion.isEmpty()
                || lowerBrand.contains("xiaomi") || lowerBrand.contains("redmi") || lowerBrand.contains("poco")) {
            // MIUI 与 HyperOS 用的是同一套安全中心入口，通知也都能走焦点通知。
            rom = "hyperos";
            version = hyperVersion.isEmpty() ? miuiVersion : hyperVersion;
        } else if (!oplusVersion.isEmpty() || !oppoVersion.isEmpty()
                || lowerBrand.contains("oppo") || lowerBrand.contains("oneplus") || lowerBrand.contains("realme")) {
            rom = "coloros";
            version = oplusVersion.isEmpty() ? oppoVersion : oplusVersion;
        }

        JSONObject result = new JSONObject();
        result.put("manufacturer", manufacturer);
        result.put("brand", brand);
        result.put("model", model);
        result.put("rom", rom);
        result.put("romVersion", version);
        result.put("sdk", Build.VERSION.SDK_INT);
        return result;
    }

    private JSONObject openBackgroundSettings() throws Exception {
        final JSONObject profile = deviceProfile();
        final String rom = profile.optString("rom", "other");
        final JSONObject result = new JSONObject();
        result.put("opened", "settings");

        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                Intent intent = null;
                String opened = "settings";
                try {
                    if ("hyperos".equals(rom)) {
                        intent = new Intent();
                        intent.setComponent(new ComponentName(
                                "com.miui.securitycenter",
                                "com.miui.permcenter.autostart.AutoStartManagementActivity"));
                        opened = "miui";
                    } else if ("coloros".equals(rom)) {
                        String[][] candidates = {
                                {"com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"},
                                {"com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"},
                                {"com.oplus.safecenter", "com.oplus.safecenter.permission.startup.StartupAppListActivity"},
                        };
                        for (String[] candidate : candidates) {
                            try {
                                Intent probe = new Intent();
                                probe.setComponent(new ComponentName(candidate[0], candidate[1]));
                                probe.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                                activity.startActivity(probe);
                                opened = "coloros";
                                intent = null;
                                break;
                            } catch (Throwable ignored) {
                                intent = null;
                            }
                        }
                    }
                    if (intent != null) {
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        activity.startActivity(intent);
                    }
                    if (!"settings".equals(opened)) {
                        result.put("opened", opened);
                        return;
                    }
                } catch (Throwable ignored) {
                    // 厂商入口不存在：走下面的通用设置页。
                }
                try {
                    Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.fromParts("package", activity.getPackageName(), null));
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(fallback);
                } catch (Throwable ignored) {
                    // 连应用详情页都打不开就只能放弃，调用方看到 opened=settings。
                }
            }
        });
        return result;
    }

    /**
     * 电池优化白名单。
     *
     * HyperOS / ColorOS 在用户没把应用加入白名单时，会在锁屏或省电模式下直接杀掉
     * 后台进程（MediaSession 也跟着消失）。这里读当前状态；没豁免就拉起系统的
     * 申请对话框，用户拒绝也能自己再去系统的「电池优化」页里改。
     */
    private JSONObject requestBatteryExemption() throws Exception {
        final JSONObject result = new JSONObject();
        android.os.PowerManager power = (android.os.PowerManager)
                activity.getSystemService(android.content.Context.POWER_SERVICE);
        boolean ignoring = power != null && power.isIgnoringBatteryOptimizations(activity.getPackageName());
        result.put("ignoring", ignoring);
        result.put("requested", false);
        if (ignoring) return result;

        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                try {
                    Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                            Uri.parse("package:" + activity.getPackageName()));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(intent);
                } catch (Throwable ignored) {
                    try {
                        Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        activity.startActivity(fallback);
                    } catch (Throwable ignoredFallback) { }
                }
            }
        });
        result.put("requested", true);
        return result;
    }

    private static String prop(String key) {
        try {
            Class<?> systemProperties = Class.forName("android.os.SystemProperties");
            Method get = systemProperties.getMethod("get", String.class);
            Object value = get.invoke(null, key);
            return value instanceof String ? (String) value : "";
        } catch (Throwable ignored) {
            return "";
        }
    }

    // ---- Spotify 登录 ----
    // 不走 OAuth client_id（壳里没有、也不该带一个私人 client_id）：在应用内开 Spotify
    // 自己的登录页，登录完成后拿 WebView 的 sp_dc 会话 cookie 去换 Web Player token。
    // token 一小时左右过期，refresh 时用同一份 cookie 再换一次，不需要 refresh_token。

    private JSONObject spotifySignIn(final String cbId) throws Exception {
        if (pendingSpotifyId != null) resolve(pendingSpotifyId, "Spotify 登录已被新的请求替换", null);
        pendingSpotifyId = cbId;
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                ((MainActivity) activity).beginSpotifySignIn(FoliaNativeHost.this);
            }
        });
        return DEFERRED;
    }

    /** MainActivity 的登录 WebView 关闭时回调：cookie 为 sp_dc 会话，error 为取消原因。 */
    void completeSpotifySignIn(String cookie, String error) {
        final String cbId = pendingSpotifyId;
        pendingSpotifyId = null;
        if (cbId == null) return;
        if (error != null) {
            resolve(cbId, error, null);
            return;
        }
        executor.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    JSONObject session = fetchSpotifySession(cookie);
                    activity.getSharedPreferences("folia", Activity.MODE_PRIVATE)
                            .edit().putString("spotify_cookie", cookie).apply();
                    JSONObject result = new JSONObject();
                    result.put("ok", true);
                    result.put("session", session);
                    resolve(cbId, null, result);
                } catch (Throwable t) {
                    resolve(cbId, t.getMessage() == null ? t.toString() : t.getMessage(), null);
                }
            }
        });
    }

    private JSONObject spotifyRefresh(JSONObject o) throws Exception {
        String cookie = o.optString("refreshToken", "");
        if (cookie.isEmpty()) {
            cookie = activity.getSharedPreferences("folia", Activity.MODE_PRIVATE)
                    .getString("spotify_cookie", "");
        }
        if (cookie == null || !cookie.contains("sp_dc=")) throw new Exception("Spotify 会话已失效，请重新登录");
        JSONObject result = new JSONObject();
        result.put("ok", true);
        result.put("session", fetchSpotifySession(cookie));
        return result;
    }

    private JSONObject spotifyStatus() throws Exception {
        String cookie = activity.getSharedPreferences("folia", Activity.MODE_PRIVATE)
                .getString("spotify_cookie", "");
        JSONObject result = new JSONObject();
        result.put("ready", cookie != null && cookie.contains("sp_dc="));
        return result;
    }

    // ---- Suno 登录 ----

    private JSONObject sunoSignIn(final String cbId) throws Exception {
        if (pendingSunoId != null) resolve(pendingSunoId, "Suno 登录已被新的请求替换", null);
        pendingSunoId = cbId;
        activity.getSharedPreferences("folia", Activity.MODE_PRIVATE)
                .edit().remove("suno_error").apply();
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                ((MainActivity) activity).beginSunoSignIn(FoliaNativeHost.this);
            }
        });
        return DEFERRED;
    }

    /** MainActivity 的 Suno 登录 WebView 完成时回调；cookie 里要有 Clerk 的 __client 会话。 */
    void completeSunoSignIn(String cookie, String error) {
        final String cbId = pendingSunoId;
        pendingSunoId = null;
        if (cbId == null) return;
        if (error != null) {
            activity.getSharedPreferences("folia", Activity.MODE_PRIVATE)
                    .edit().putString("suno_error", error).apply();
            resolve(cbId, error, null);
            return;
        }
        if (cookie == null || !cookie.contains("__client=")) {
            String message = "Suno 登录未完成，请重新登录";
            activity.getSharedPreferences("folia", Activity.MODE_PRIVATE)
                    .edit().putString("suno_error", message).apply();
            resolve(cbId, message, null);
            return;
        }
        activity.getSharedPreferences("folia", Activity.MODE_PRIVATE)
                .edit().putString("suno_cookie", cookie).remove("suno_error").apply();
        JSONObject result = new JSONObject();
        try {
            result.put("ok", true);
        } catch (Exception ignored) { }
        resolve(cbId, null, result);
    }

    private JSONObject sunoStatus() throws Exception {
        String cookie = activity.getSharedPreferences("folia", Activity.MODE_PRIVATE)
                .getString("suno_cookie", "");
        String error = activity.getSharedPreferences("folia", Activity.MODE_PRIVATE)
                .getString("suno_error", "");
        JSONObject result = new JSONObject();
        result.put("ready", cookie != null && cookie.contains("__client="));
        result.put("pending", pendingSunoId != null);
        if (error != null && !error.isEmpty()) result.put("error", error);
        return result;
    }

    private JSONObject sunoCancel() throws Exception {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                ((MainActivity) activity).cancelSunoSignIn();
            }
        });
        return new JSONObject();
    }

    private JSONObject sunoLogout() throws Exception {
        activity.getSharedPreferences("folia", Activity.MODE_PRIVATE)
                .edit().remove("suno_cookie").remove("suno_error").apply();
        clearCookiesFor("https://suno.com");
        clearCookiesFor("https://auth.suno.com");
        clearCookiesFor("https://studio-api.prod.suno.com");
        return new JSONObject();
    }

    /** 按 URL 把该域下能看到的 cookie 逐个过期；带 .suno.com 的共享 cookie 也要删一遍。 */
    private static void clearCookiesFor(String url) {
        CookieManager manager = CookieManager.getInstance();
        String header = manager.getCookie(url);
        if (header == null || header.isEmpty()) return;
        for (String pair : header.split(";")) {
            int sep = pair.indexOf('=');
            if (sep <= 0) continue;
            String name = pair.substring(0, sep).trim();
            if (name.isEmpty()) continue;
            manager.setCookie(url, name + "=; Max-Age=0; path=/");
            manager.setCookie(url, name + "=; Max-Age=0; path=/; domain=.suno.com");
        }
        manager.flush();
    }

    /**
     * 用 Web Player 自己的换票口拿 access token。这是 Spotify 网页版登录后的既有行为，
     * 不依赖任何第三方 client_id；cookie 只在本机保存，不会发到别处。
     */
    private JSONObject fetchSpotifySession(String cookie) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(
                "https://open.spotify.com/get_access_token?reason=transport&productType=web_player")
                .openConnection();
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(15000);
        conn.setRequestProperty("Cookie", cookie);
        conn.setRequestProperty("Accept", "application/json");
        conn.setRequestProperty("app-platform", "WebPlayer");
        conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 "
                + "(KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36");
        int code = conn.getResponseCode();
        InputStream stream = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
        String body = readAll(stream);
        if (code < 200 || code >= 300) throw new Exception("Spotify token HTTP " + code);
        JSONObject json = new JSONObject(body);
        String token = json.optString("accessToken", "");
        if (token.isEmpty()) throw new Exception("Spotify 未返回 accessToken");
        long expiresAt = json.optLong("accessTokenExpirationTimestampMs", 0);
        long expiresIn = expiresAt > 0
                ? Math.max(60_000L, expiresAt - System.currentTimeMillis())
                : 3_600_000L;
        JSONObject session = new JSONObject();
        session.put("accessToken", token);
        session.put("refreshToken", cookie);
        session.put("expiresInMs", expiresIn);
        return session;
    }

    private static String readAll(InputStream stream) throws Exception {
        if (stream == null) return "";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int read;
        while ((read = stream.read(buffer)) > 0) out.write(buffer, 0, read);
        stream.close();
        return out.toString("UTF-8");
    }

    /** 支持 #hex 与 CSS rgb()/rgba() 字符串（folia_shell.js 直接转发 getComputedStyle 的值）。 */
    private static int parseColor(String value) {
        if (value == null) throw new IllegalArgumentException("null color");
        String v = value.trim();
        if (v.startsWith("rgb")) {
            int l = v.indexOf('('), r = v.lastIndexOf(')');
            if (l < 0 || r < l) throw new IllegalArgumentException("bad rgb: " + v);
            String[] parts = v.substring(l + 1, r).split("[,\\s/]+");
            int[] c = new int[4];
            int channels = 0;
            for (String p : parts) {
                if (p.isEmpty()) continue;
                if (channels >= 4) break;
                if (p.endsWith("%")) {
                    double pct = Double.parseDouble(p.substring(0, p.length() - 1));
                    c[channels++] = (int) Math.round(255.0 * pct / 100.0);
                } else {
                    c[channels++] = Integer.parseInt(p.trim());
                }
            }
            if (channels < 3) throw new IllegalArgumentException("bad rgb: " + v);
            int a = channels >= 4 ? c[3] : 255;
            return Color.argb(a, c[0], c[1], c[2]);
        }
        return Color.parseColor(v);
    }
}

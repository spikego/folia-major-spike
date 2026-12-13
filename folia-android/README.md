# Folia 安卓壳（SPIKE ED.）· 模块地图

> WebView 装载平台无关的 Web 核心（`folia-merge/dist`），并提供网页拿不到的原生能力。
> **改任何功能前先在这里查"去哪改"**；整体分层见仓库根 `docs/ARCHITECTURE.md`。

## 它提供什么

- **原生媒体会话**：锁屏 / 通知栏播放控制、歌名封面（`FoliaMediaService`）
- **设备特效**：摇一摇、振动、闪光律动（`FoliaNativeHost`，网页经 `useDeviceFxBridge` 调用）
- **本地音乐导入**：回环 HTTP 音频服务 + 系统文件选择 + 媒体库扫描（`LocalAudioServer`）
- **登录**：Spotify / Suno 应用内 WebView 登录（`FoliaNativeHost`）
- **壳适配**：edge-to-edge 全屏、异形屏安全区（`__foliaSetPhoneInsets` → CSS 变量）、深浅色跟随、常亮、崩溃自恢复

> **SPIKE ED.** 与配套网页层共同构成 Folia 的 Spike Edition 安卓定制版。上游原版：[chthollyphile/folia-major](https://github.com/chthollyphile/folia-major)。

---

## 一、文件 → 职责 → 何时改

| 文件 | 规模 | 管什么 | 什么时候改它 |
|---|---|---|---|
| `MainActivity.java` | — | App 入口、WebView 生命周期、窗口/系统栏、权限与结果回传、崩溃恢复 | 启动、显示、横竖屏、状态栏、返回键、权限回调 |
| `FoliaNativeHost.java` | — | **JS↔原生桥总枢纽**：`dispatch()` 分发全部方法 | 加/改任何网页调用的原生能力（见下方方法表）|
| `FoliaMediaService.java` | — | 前台服务 + 通知栏 + MediaSession 控制 | 通知栏播放控制、媒体会话、后台播放 |
| `LocalAudioServer.java` | — | 本机 HTTP 服务，代理本地/远端音频 | 本地音乐播放、远端直链、导入/删除音频 |
| `ShellChromeClient.java` | — | WebView ChromeClient：权限请求等 | 网页申请摄像头/麦克风等权限 |
| `assets/folia_shell.js` | — | 注入脚本：Capacitor 替身、安全区、深浅色、MediaSession shim、看门狗 | 网页侧原生接口、系统栏避让、主题跟随 |
| `AndroidManifest.xml` | — | 权限、组件注册、版本 | 加权限、加组件、改版本 |
| `res/values/strings.xml` | — | 应用名等字符串 | 改 App 名称 |
| `res/xml/network_security_config.xml` | — | 网络策略（仅本机回环放行明文） | 网络安全配置 |
| `res/mipmap-*/ic_launcher.png` | — | 启动图标五档密度 | 换图标 |
| `build_apk.sh` | — | 打包链 + 签名 | 构建/版本/签名 |

```
AndroidManifest.xml
java/com/folia/android/   5 个 Java 文件（见上表）
assets/folia_shell.js     注入脚本
assets/www/               网页层【构建产物】，由 scripts/sync-web.sh 同步，勿手改
res/                      图标、字符串、网络配置
ecj.jar / folia.keystore  编译器 / 签名密钥
build_apk.sh              打包脚本（无 Gradle，手工链）
build/                    构建产物（不入源码包）
```

---

## 二、MainActivity.java —— 入口与显示

| 方法 定位 | 职责 |
|---|---|---|
| `installCrashRecovery()` | — | 崩溃后恢复，避免反复闪退卡在启动 |
| `onCreate()` | — | 建 WebView、加载 `assets/www/index.html`、注册原生桥 |
| `onRenderProcessGone` | — | 渲染进程崩溃处理 |
| `applyWindowChrome()` | — | 窗口装饰：edge-to-edge、状态栏、`onApplyWindowInsets` |
| `reapplyWindowChrome()` | — | 配置变化后重贴窗口（转屏/栏变化）|
| `onConfigurationChanged()` | — | 横竖屏切换 |
| `onBackPressed()` | — | 返回键 |
| `onActivityResult()` | — | 文件选择/权限回包 → 转给 host |
| `onRequestPermissionsResult()` | — | 权限结果 → 转给 host |
| `host()` | — | 拿到 onCreate 注册的桥实例（挂起回调必须用同一个）|

## 三、FoliaNativeHost.java —— 原生桥（最常改）

网页调用统一走 `call(id, method, optionsJson)` → `dispatch()`。**加/改方法就改 `dispatch()` 加分支 + 写实现**：

| 分类 | method |
|---|---|
| Cookie | `cookiesGetAll` / `cookiesGet` / `cookiesSet` / `cookiesRemove` / `cookiesRemoveBatch` |
| 网络 | `httpRequest` |
| 媒体 | `mediaSetMetadata` / `mediaSetPlayback` / `mediaSetPosition` / `mediaStop` / `registerRemoteAudio` / `registerScopedRemoteAudio` / `unregisterRemoteAudio` |
| 窗口显示 | `setWindowBackdrop` / `setImmersive` / `setSystemBarsPolicy` / `setLandscape` / `setScreenAwake` / `showToast` / `moveToBackground` / `exitApp` |
| 本地音乐 | `localAudioServerPort` / `pickAudioFiles` / `pickAudioFolder` / `scanLocalAudio` / `requestAllFilesAccess` / `deleteImportedAudio` / `copyLocalAudio` |
| 传感器机型 | `enableShakeDetection` / `vibrateLevel` / `setTorch` / `deviceProfile` / `openBackgroundSettings` / `requestBatteryExemption` |
| Spotify 登录 | `spotifySignIn` / `spotifyRefresh` / `spotifyStatus` → 回调 `completeSpotifySignIn` |
| Suno 登录 | `sunoSignIn` / `sunoStatus` / `sunoLogout` / `sunoCancel` → 回调 `completeSunoSignIn` |

> 登录类为 **DEFERRED**：多步操作返回占位 `DEFERRED`，等 WebView 回包后由 `completeXxx()` 收尾。挂起 id 字段：`pendingPickId` / `pendingScanId` / `pendingAllFilesId` / `pendingTorchId` / `pendingSpotifyId` / `pendingSunoId`。

## 四、FoliaMediaService.java —— 通知栏 / 后台播放

- `onCreate()` ：建 MediaSession，绑定播放/暂停/上下曲/拖动
- `buildNotification()`  / `publishNotification()` ：通知栏 UI
- `dispatch()` ：把控制动作转给网页（`__foliaMediaDispatch`）
- 静态入口（host 调用）：`updateMetadata()`  / `updatePlayback()`  / `updatePosition()`  / `stop()`

## 五、LocalAudioServer.java —— 本机音频代理

- `start()` ：启动 HTTP 服务返回端口
- `registerRemote()`  / `unregisterRemote()` ：远端直链代理 token
- `handle()` ：请求处理（本地文件 / 远端代理）
- `copyToPrivate()`  / `deleteImported()` ：导入/删除

## 六、assets/folia_shell.js —— 网页侧注入

| 区块 定位 | 作用 |
|---|---|---|
| Capacitor 替身 + `nativeCall` |—| 网页用 `window.Capacitor.Plugins.FoliaNative` 调原生 |
| 系统栏避让 |—| 写 `--folia-safe-area-top/bottom`；`__foliaSetPhoneInsets` 接收原生值 |
| 系统栏图标对比度 |—| `reportBackdrop()` → `setWindowBackdrop` |
| 深浅色跟随 shim |—| `prefers-color-scheme` / `__foliaSetSystemLight` |
| 自修复 + 看门狗 |—| 错误记录、开屏卡死自愈 |
| MediaSession shim |—| `navigator.mediaSession` 替身 → `mediaSetXxx` |

---

## 常见改动速查

| 我想… | 去哪 |
|---|---|
| 加一个新的网页→原生方法 | `FoliaNativeHost.dispatch()` 加分支 + 实现方法 |
| 改登录（Spotify/Suno）| `FoliaNativeHost` 的 `xxxSignIn` / `completeXxxSignIn` |
| 改通知栏样式/按钮 | `FoliaMediaService.buildNotification()` |
| 改启动页/状态栏/横竖屏 | `MainActivity.applyWindowChrome()` / `onConfigurationChanged()` |
| 改安全区/主题跟随 | `assets/folia_shell.js` 对应区块 |
| 改本地音乐播放/导入 | `LocalAudioServer` + `FoliaNativeHost` 本地音乐段 |
| 换图标 | `res/mipmap-*/ic_launcher.png`（源 SVG 在仓库根 `github-upload/logo.svg`）|
| 改应用名 | `res/values/strings.xml` |
| 加权限 / 改版本 | `AndroidManifest.xml` / 仓库根 `VERSION`（跑 `scripts/sync-version.sh`）|
| 改网页界面逻辑 | 不在本壳，改 `folia-merge` 后 `scripts/sync-web.sh android` |

---

## 构建环境

| 工具 | 用途 |
|---|---|
| `java`（JDK 8+）| 跑 ECJ 编译、apksigner |
| Android SDK `build-tools;34.0.0` | aapt2 / d8 / zipalign / apksigner |
| Android SDK `platforms;android-34` | 编译用的 `android.jar` |
| `zip` | 打包 assets |

不需要 Gradle / Android Studio。从仓库根构建：`scripts/build.sh android`（完整）或 `--web`（无 SDK 时只构建+同步）。壳内直接打包：`./build_apk.sh`。

```bash
export ANDROID_SDK_ROOT=/path/to/android-sdk   # 或 ANDROID_HOME / FOLIA_SDK
bash build_apk.sh    # 产物 build/Folia-*.apk，打印 BUILD OK 即成功
```

本包自带一份构建好的 `assets/www` 快照，拿到手不改东西直接 `bash build_apk.sh` 也能出 APK。

### 版本号

统一在仓库根 `VERSION` 维护，跑 `scripts/sync-version.sh` 派生到 `AndroidManifest.xml` 与 `build_apk.sh`。产物文件名由 `VERSION_NAME` 推导，不用手改。

### 签名

包内附带 `folia.keystore`，口令 `folia-android`（见 `build_apk.sh`）。删掉重建会生成新钥匙——**新签名包无法覆盖安装旧包，请保留**。分发源码时注意 keystore 是私钥，给别人构建不要带它。

### 踩过的坑

- 版本号曾在两处硬编码不同步——现统一收敛到 `VERSION` + 同步脚本。
- ECJ 报 `WindowInsets cannot be resolved`：文件头缺 `import android.view.WindowInsets;`。
- `aapt2` 的 `--version-code` 与清单不一致时会以清单为准，别只改一边。
- 产物固定输出 `build/`，每次构建先清空重建。

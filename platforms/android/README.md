# Android 平台壳

**状态：✅ 已实装（active）**

## 定位

Android 壳负责把平台无关的 Web 核心（`folia-merge/dist`）装进原生 WebView，并提供 Web 层拿不到的原生能力：

- **原生桥接**（`java/com/folia/android/FoliaNativeHost.java`）：JS ↔ 原生通信，登录、媒体控制、安全区等
- **媒体服务**（`FoliaMediaService.java` / `LocalAudioServer.java`）：后台播放、本地音频
- **安全区注入**（`assets/folia_shell.js`）：状态栏安全区 `--folia-safe-top` 等壳行为
- **启动图标**（`res/mipmap-*`）：SPIKE+ 品牌图标，五档密度

## 目录

```
folia-android/                 ← 实际壳工程（shell）
├── java/                      # 原生类
├── assets/
│   ├── www/                   # Web 产物（由 scripts/sync-web.sh 从 dist 同步，勿手改）
│   └── folia_shell.js         # 运行时注入脚本
├── res/                       # 图标、字符串、网络配置
├── AndroidManifest.xml
└── build_apk.sh               # 命令行打包链
```

## 构建

```bash
# 从仓库根执行（自动构建核心 + 同步 www + 打包 APK）
scripts/build.sh android

# 无 Android SDK 时，只构建 Web 并同步（不打包）
scripts/build.sh android --web
```

版本号从仓库根 `VERSION` 派生，当前与 `AndroidManifest.xml` / `build_apk.sh` 保持一致。

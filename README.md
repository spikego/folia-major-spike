<div align="center">
  <img src="github-upload/social-preview.png" alt="Folia SPIKE+" width="100%" />
</div>

<div align="center">

# Folia · SPIKE+

**专注于绚丽歌词动画的本地音乐 / Navidrome / 第三方多平台在线音乐播放器**
A multi-platform music player for local files, Navidrome, and online streaming services, featuring stunning animated lyrics.

> 本项目 **fork 自 [chthollyphile/folia-major](https://github.com/chthollyphile/folia-major)**，是其 Android 移植修改版（SPIKE+），合并官方 v0.8.2 新功能并加入专属定制。

[![Android](https://img.shields.io/badge/Platform-Android-3DDC84?logo=android&logoColor=white)](https://www.android.com/)
[![Base](https://img.shields.io/badge/base-folia--major%20v0.8.2-7C5CFC)](https://github.com/chthollyphile/folia-major)
[![Windows](https://img.shields.io/badge/Windows-reserved-lightgrey)](platforms/windows/README.md)
[![License](https://img.shields.io/github/license/chthollyphile/folia-major)](https://github.com/chthollyphile/folia-major/blob/main/LICENSE)

</div>

---

## 多平台架构

**一份平台无关的 Web 核心 + 多个薄壳**。核心只写一次，各平台只负责把 Web 装进原生容器、提供原生能力。

```
folia-major-spike/
├── folia-merge/          平台无关 Web 核心（唯一源码真相，官方 v0.8.2 + 定制）
│   └── dist/             构建产物
├── platforms/            平台壳层
│   ├── registry.json     平台注册表（单一配置源）
│   ├── android/          ✅ Android 壳（实装）
│   └── windows/          ⏳ Windows 占位（预留）
├── scripts/              统一构建 / 同步 / 版本脚本
├── docs/                 架构与移植文档
├── VERSION               统一版本源（single source of truth）
├── PORTING.md            跟随上游更新的移植指南
└── 移植说明.md            本次移植的详细记录
```

| 平台 | 状态 | 壳工程 | 说明 |
|---|---|---|---|
| **Web / Electron** | ✅ | `folia-merge` | 核心自带，浏览器与桌面端可直跑 |
| **Android** | ✅ | `folia-android` | WebView + 原生桥接，完整实装 |
| **Windows** | ⏳ 预留 | — | 目录占位，待接入（推荐 Electron） |

新增平台只需加一个壳 + 改注册表，**不动核心代码**。详见 [platforms/README.md](platforms/README.md)。

---

## ✨ SPIKE+ 相对原版的改动

| 改动 | 说明 |
|---|---|
| **AI 接口配置（手机端）** | 设置新增「AI」栏，可填 OpenAI 兼容接口（Base URL + Key + 模型），支持 DeepSeek / Qwen / Kimi / GLM / MiMo / 腾讯云 / Anthropic；默认空，**关掉本地化又没填接口时明确提示、不再崩溃** |
| **音源真实品牌图标** | 网易云 / QQ 音乐 / Spotify / Apple Music / YouTube Music / Suno / 波点音乐换成官方品牌图，离线可用，显示开关逻辑与原版一致 |
| **Suno 登录优化** | 修正 cookie 读取顺序、强制刷新 token、网络错误容错重试 |
| **顶部栏适配** | 安卓壳下页头加随主题变化的渐变底板，让开系统状态栏安全区，桌面/网页版布局不变 |
| **SPIKE+ 图标** | 基于官网 SVG：青紫渐变 + 白色叶片 F 标 + 四芒星 + 底部 SPIKE+ 标签，五档密度 |

官方 v0.8.2 已移植功能：影厅场景、Folium 2.0 音源模组化与模组市场、分轨调音台、界面缩放、透明视频导出、本地文件夹授权修复等。

---

## 🔨 构建

统一入口是 `scripts/build.sh`，所有路径基于脚本自身位置推导，可从任意目录调用。

```bash
# 仅构建平台无关的 Web 核心
scripts/build.sh web

# Android：构建核心 + 同步 www + 打包 APK
scripts/build.sh android

# 无 Android SDK 时：只构建 Web 并同步，不打包
scripts/build.sh android --web

# 同步版本源到各平台壳（VERSION → Manifest / build_apk.sh）
scripts/sync-version.sh
```

版本号统一在根目录 [`VERSION`](VERSION) 维护，通过 `scripts/sync-version.sh` 派生到各平台，避免多处手写漂移。

> `npm run typecheck` 有类型报错（旧音源与官方新类型的架构差异），但 **Vite 构建不依赖类型检查**，打包运行不受影响。

---

## 🔄 跟随上游更新

本项目基于官方 `chthollyphile/folia-major`。完整移植策略见 [PORTING.md](PORTING.md) 与 [移植说明.md](移植说明.md)。要点：

1. 以官方新版为上游，三方合并（共同祖先 = 上一官方基线）；
2. 冲突处理：**保留 Android/平台定制 + 吸收官方新功能**；
3. 只重新合并核心层 `folia-merge`，各平台壳天然继承；
4. 跑 `scripts/build.sh android --web` 验证，再打包 APK。

---

## ⚠️ 已知事项

- `npm run typecheck`（tsc）存在类型报错，集中在旧音源与官方新类型之间，属架构差异；构建与运行正常。
- 音源采用双轨共存：旧 `src/services/onlineMusic/`（Android 运行时用）与新 `sources/`（Folium 2.0，完整保留）并存。
- 本项目为社区定制分支，非官方客户端。

---

## 🙏 致谢与许可证

- [chthollyphile/folia-major](https://github.com/chthollyphile/folia-major) —— 原版项目，一切的基础
- 图标基于官网 `folia-site.cielaniska.top` 的 SVG 修改；字体 Roboto（Google Fonts）、Noto Sans CJK

遵循上游 [folia-major 的许可证](https://github.com/chthollyphile/folia-major/blob/main/LICENSE)。

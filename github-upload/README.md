<div align="center">
  <img src="social-preview.png" alt="Folia SPIKE+" width="100%" />
</div>

<div align="center">

# Folia · SPIKE+

**Lyrics Reimagined // 辞曲新境**

一个基于 [folia-major](https://github.com/chthollyphile/folia-major) 的 **Android 移植修改版**，把官方 v0.8.2 的新功能完整合并进 v0.7.28 Android 移植版，并加入 SPIKE+ 专属定制。

> **本项目 fork 自 [chthollyphile/folia-major](https://github.com/chthollyphile/folia-major)**，在原版基础上做 Android 适配与功能增强，保留原版全部核心体验。

[![Android](https://img.shields.io/badge/Platform-Android-3DDC84?logo=android&logoColor=white)](https://www.android.com/)
[![Base](https://img.shields.io/badge/base-folia--major%20v0.8.2-7C5CFC)](https://github.com/chthollyphile/folia-major)
[![Build](https://img.shields.io/badge/build-passing-brightgreen)](https://github.com/chthollyphile/folia-major)
[![License](https://img.shields.io/github/license/chthollyphile/folia-major)](https://github.com/chthollyphile/folia-major/blob/main/LICENSE)

</div>

---

## 这是什么

Folia 是一款「歌词重新想象」的音乐播放器。**SPIKE+ 版**是它的 Android 定制分支，专注两件事：

1. **跟上官方**：把官方 v0.7.29 → v0.8.2 的新功能移植到 Android 移植版上；
2. **更好用**：针对手机端补齐 API 配置、品牌图标、登录稳定性、视觉细节。

---

## ✨ 本分支相对原版的改动

### 功能与稳定性

| 改动 | 说明 |
|---|---|
| **AI 接口配置（手机端）** | 设置新增「AI」栏，可填 OpenAI 兼容接口（Base URL + Key + 模型），支持 DeepSeek / Qwen / Kimi / GLM / MiMo / 腾讯云 / Anthropic 等；默认空，**关掉本地化又没填接口时会明确提示，不再崩溃** |
| **音源真实品牌图标** | 网易云 / QQ 音乐 / Spotify / Apple Music / YouTube Music / Suno / 波点音乐换成官方品牌图，离线可用；显示开关逻辑与原版一致 |
| **Suno 登录优化** | 修正 cookie 读取顺序、强制刷新 token、网络错误容错重试，换账号不再误判 |
| **顶部栏适配** | 安卓壳下页头加随主题变化的渐变底板，让开系统状态栏安全区，桌面/网页版布局不变 |

### 官方 v0.8.2 新功能（已移植）

- 场景（影厅）、歌词/字幕多项改进
- 音源模组化 **Folium 2.0**、模组市场、新音源
- 分轨调音台（WebGPU）、界面缩放、透明视频导出
- 本地文件夹重新授权修复、模组系统增强

### 品牌

- **启动图标重做**：基于官网 SVG，保留青紫渐变 + 白色叶片 F 标，加四芒星细节与底部白底黑字 **SPIKE+** 标签，五档密度齐全

---

## 📁 目录结构

```
.
├── folia-merge/     # Web/Electron 主体源码（官方 v0.8.2 + Android 定制合并）
│   ├── src/         # 前端主体（components / services / library / hooks / i18n ...）
│   ├── sources/     # 官方 Folium 2.0 新架构音源（mod 形式）
│   ├── packages/    # folium-source-kit 等内部包
│   └── dist/        # 构建产物（build 生成）
└── folia-android/   # Android 原生壳
    ├── java/        # 原生桥接、媒体服务、音频服务
    ├── assets/www/  # Web 构建产物（由 dist 同步而来，WebView 加载）
    ├── res/         # 图标（mipmap-*）、字符串、网络配置
    └── build_apk.sh # 命令行打包脚本
```

> **架构说明**：音源采用**双轨共存**——旧的 `src/services/onlineMusic/`（Android 运行时使用）与官方新的 `sources/`（Folium 2.0，完整保留）并存。这是为了在吸收官方新功能的同时不破坏 Android 现有功能。

---

## 🔨 构建

### 前端

```bash
cd folia-merge
npm install          # 需要网络
npm run build        # 已验证通过，输出到 dist/
```

### Android APK

```bash
# 先把前端产物同步到壳
rm -rf folia-android/assets/www && cp -r folia-merge/dist folia-android/assets/www

# 再用原有脚本打包
cd folia-android && ./build_apk.sh
```

> `npm run typecheck` 仍有类型报错（旧音源与官方新类型的架构差异），但 **Vite 构建不依赖类型检查**，实际打包运行不受影响。

---

## 🔄 跟随上游更新（移植指南）

本项目基于官方 `chthollyphile/folia-major`。当官方发布新版本时：

1. 以官方对应版本为上游（`git remote add upstream https://github.com/chthollyphile/folia-major`）；
2. 用三方合并：共同祖先 = 上一个官方基线，ours = 本分支定制，theirs = 官方新版；
3. 冲突处理原则：**保留 Android 定制 + 吸收官方新功能**；删除类冲突按「基线是否存在」判定；
4. 合并后跑 `npm run build` 验证，再同步 `dist → www` 重新打包 APK。

详细移植记录见仓库内的 `移植说明.md`。

---

## ⚠️ 已知事项

- `npm run typecheck`（tsc）存在类型报错，集中在旧音源与官方新类型之间，属架构差异；构建与运行正常。
- 构建时若某个 GitHub 依赖下载失败，重跑 `npm install` 即可（网络间歇性问题）。
- 本项目为社区定制分支，非官方客户端。

---

## 🙏 致谢

- [chthollyphile/folia-major](https://github.com/chthollyphile/folia-major) —— 原版项目，一切的基础
- 官网 SVG 图标来源：`folia-site.cielaniska.top`
- 图标字体：Roboto（Google Fonts）、Noto Sans CJK

---

## 📄 许可证

遵循上游 [folia-major 的许可证](https://github.com/chthollyphile/folia-major/blob/main/LICENSE)。SPIKE+ 分支的定制部分同样开源，欢迎反馈与贡献。

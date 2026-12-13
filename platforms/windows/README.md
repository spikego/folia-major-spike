# Windows 平台壳

**状态：⏳ 预留（reserved）—— 目录已占位，尚未接入**

## 规划

Windows 端复用同一个 Web 核心（`folia-merge`），只需要一个能加载 `dist` 并提供桌面能力的壳。候选方案：

| 方案 | 优点 | 代价 |
|---|---|---|
| **Electron** | 核心本身就带 Electron 支持（`dev:electron`、wallpaper、windowtolayer 等脚本齐全），接入最快 | 包体较大 |
| **WebView2** | 系统自带、包体小、和 Android 壳同属 WebView 思路 | 原生胶水代码需新写 |
| **Tauri** | 包体最小、Rust 后端 | 生态与现有 Electron 代码不复用 |

> 推荐先走 **Electron**：官方核心已有完整桌面端实现，几乎是零成本接入。

## 接入步骤（未来）

1. 在本目录建立壳工程（如 `electron-shell/` 或 `tauri-src/`）；
2. 在 `platforms/registry.json` 把本平台 `status` 改为 `active`，填 `shell` / `webRoot` / `buildCommand`；
3. 在 `scripts/build.sh` 增加 `build_windows()` 实际逻辑；
4. 用 `scripts/sync-web.sh windows` 验证 Web 产物同步。

在此之前，本目录仅作占位，不参与构建。

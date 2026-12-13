# 架构说明

## 分层模型

```
┌─────────────────────────────────────────────┐
│  上游 folia-major v0.8.2                     │
│  （功能来源）                                 │
└──────────────────┬──────────────────────────┘
                   │ 三方合并（见 PORTING.md）
                   ▼
┌─────────────────────────────────────────────┐
│  核心层 folia-merge/（平台无关）              │
│  · src/       前端主体                        │
│  · sources/ + packages/   Folium 2.0 音源     │
│  · electron/ + api/       桌面端/后端          │
│  · dist/      构建产物                        │
└──────────────────┬──────────────────────────┘
                   │ scripts/sync-web.sh
                   ▼
┌──────────────────┴──────────────────────────┐
│  平台壳层 platforms/                          │
│  ┌─────────────┐   ┌─────────────┐           │
│  │ Android ✅   │   │ Windows ⏳  │           │
│  │ WebView     │   │ 预留占位     │           │
│  │ + 原生桥     │   │             │           │
│  └─────────────┘   └─────────────┘           │
└─────────────────────────────────────────────┘
```

## 数据流（Android）

1. **构建**：`npm run build` → `folia-merge/dist/`
2. **同步**：`scripts/sync-web.sh android` → `folia-android/assets/www/`
3. **注入**：App 启动时原生通过 `folia_shell.js` 注入安全区变量等壳行为
4. **运行**：WebView 加载 `assets/www/index.html`，JS 通过 `FoliaNativeHost` 调用原生能力

## 关键设计决策

- **核心不进 platforms/**：`folia-merge` 有 5.7 万文件与完整 git 历史，物理搬移会破坏路径与构建。采用 `registry.json` 逻辑归属，核心保持原位，零改动、可回退。
- **双轨音源**：`src/services/onlineMusic/`（Android 运行时）与 `sources/`（Folium 2.0，官方新架构）并存，是"吸收官方新功能但不破坏现有功能"的必然结果。
- **版本单一源**：根目录 `VERSION` → `scripts/sync-version.sh` 派生到 Manifest / build_apk.sh，杜绝多处手写漂移。

# PORTING.md —— 跟随上游更新指南

本项目 fork 自 [chthollyphile/folia-major](https://github.com/chthollyphile/folia-major)。本文档说明**当官方发布新版本时，如何把新功能移植到 SPIKE+ 分支**，同时保住我们自己的定制。

## 一、版本基线

| 项 | 值 |
|---|---|
| 上游仓库 | `https://github.com/chthollyphile/folia-major` |
| 当前上游基线 | v0.8.2 |
| 分支定制起点 | v0.7.28 Android 移植版 |
| 我们的分支 | `android-custom`（合并）、`upstream-v082`（上游基线） |

版本号统一在根目录 `VERSION`，改动后运行 `scripts/sync-version.sh` 派生到各平台壳。

## 二、核心原则

1. **核心层与壳层分离**：所有功能代码在 `folia-merge`（核心）；平台壳（`folia-android` 等）只含原生胶水。上游更新只需重新合并核心，壳天然继承。
2. **三方合并**：共同祖先 = 上一个官方基线版本；ours = 本分支定制；theirs = 官方新版。
3. **冲突判定口诀**：
   - **删除类冲突**：基线存在 + 我们删了 = 保持删除（我们的定制）；基线不存在 + 官方新增 = 采用官方。
   - **内容类冲突**：保留 Android/平台定制 + 吸收官方新功能（并集，不二选一）。
4. **双轨音源共存**：旧 `src/services/onlineMusic/`（Android 运行时依赖）不动；官方新的 `sources/` + `packages/`（Folium 2.0）完整保留。不要试图删掉任一边。

## 三、移植步骤

```bash
# 1. 拉取官方新版本（在核心仓库内）
cd folia-merge
git remote add upstream https://github.com/chthollyphile/folia-major  # 首次
git fetch upstream --tags

# 2. 以官方新版为 theirs 做三方合并
git merge <官方新tag>            # 例：v0.8.3
# 逐个解决冲突，遵循上面的判定口诀

# 3. 校验构建
npm install
npm run build                    # Vite 构建不依赖 tsc，通过即可

# 4. 回到仓库根，同步 Web 产物到各 active 平台
cd ..
scripts/build.sh android --web   # 构建核心 + 同步 www

# 5. 有 SDK 时打包 APK
scripts/build.sh android

# 6. 更新版本与文档
# 编辑 VERSION → scripts/sync-version.sh → 更新 PORTING.md 基线表
```

## 四、易踩的坑（来自上次 v0.8.2 移植实录）

- **音源迁移陷阱**：官方 v0.8.2 把音源从 `src/services/onlineMusic/` 迁到 `sources/`。盲目全盘替换会打断 Android 运行时——必须双轨共存。
- **类型符号变化**：官方新增 `ForeignSongQuery` / `ProviderItemKind` / `ProviderPlaybackRoute` 等类型，旧代码可能引用旧名（如 `isLocalSongLiked`→`isFoliaSongLiked`），需加兼容导出/桩（`playsSongOnSurface` 等）。
- **i18n 去重**：块级合并而非行级，避免误删嵌套 key；四语言（en / zh-CN / in / vi）都要同步。
- **UI 组件 API 漂移**：如 `Select<number>` 改字符串选项、常量更名（`BRAVAIS_POSTER_TILT_*`→`BRAVAIS_TILT_*`），按新签名适配。
- **构建期缺文件**：官方新增的 dev/i18n 文件、用户原有的 `src/utils/lyrics/` 等都要补齐，否则 Vite 报模块缺失。

## 五、平台壳接入

新增平台（Windows / iOS / macOS）时：

1. `platforms/<id>/` 建目录 + `README.md`；
2. `platforms/registry.json` 追加条目，`status` 从 `reserved` 改 `active`，填 `shell` / `webRoot` / `buildCommand`；
3. `scripts/build.sh` 增加 `build_<id>()`；
4. WebView 类壳用 `scripts/sync-web.sh <id>` 同步产物。

核心代码全程不动。详见 [platforms/README.md](platforms/README.md)。

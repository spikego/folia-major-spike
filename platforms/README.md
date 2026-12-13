# 平台层（Platforms）

本目录是多平台框架的壳层。架构核心思想：**一份平台无关的 Web 核心 + 多个薄壳**。

```
folia-major-spike/
├── folia-merge/          ← 平台无关 Web 核心（唯一源码真相）
│   └── dist/             ← 构建产物
├── platforms/            ← 平台壳层（本目录）
│   ├── registry.json     ← 平台注册表（单一配置源）
│   ├── android/          ← Android 壳说明（实装）
│   └── windows/          ← Windows 占位（预留）
└── scripts/              ← 统一构建脚本
```

## 为什么核心不放进 platforms/

`folia-merge` 有 5.7 万文件与完整 git 历史，且本身可独立跑浏览器/桌面端。把它整体搬进 `platforms/` 会破坏路径引用与构建脚本，收益却只是"目录更好看"。所以采用**逻辑归属**：核心保持原位，由 `registry.json` 声明它与各平台壳的关系。这样：

- 核心代码零改动，随时可回退；
- 新增平台 = 加一个壳目录 + 改注册表，不动核心；
- 上游 folia-major 更新时，只需重新合并核心层，各壳天然继承。

## 新增平台清单

1. 在 `platforms/` 下建目录并写 `README.md`；
2. 在 `registry.json` 追加平台条目（id / status / shell / webRoot / buildCommand）；
3. 在 `scripts/build.sh` 增加对应构建函数；
4. 若平台用 WebView 类壳，webRoot 指向其 www，用 `sync-web.sh <id>` 同步。

`status` 取 `active`（参与构建）或 `reserved`（占位不构建）。

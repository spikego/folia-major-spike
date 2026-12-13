#!/usr/bin/env bash
# 公共函数：定位仓库根、读取统一版本源。被其他脚本 source，不单独执行。
# 关键：所有路径基于脚本自身位置推导，可从任意工作目录调用。

FOLIA_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION_FILE="$FOLIA_ROOT/VERSION"
REGISTRY_FILE="$FOLIA_ROOT/platforms/registry.json"

# 读取 VERSION 中的 KEY=VALUE（忽略注释/空行）
version_get() {
  local key="$1"
  grep -E "^${key}=" "$VERSION_FILE" | head -n1 | cut -d= -f2-
}

# 从 registry.json 读取某平台字段（依赖 python3，避免 jq 依赖）
registry_get() {
  local platform="$1" field="$2"
  python3 - "$REGISTRY_FILE" "$platform" "$field" <<'PY'
import json, sys
data = json.load(open(sys.argv[1], encoding='utf-8'))
p = next((x for x in data['platforms'] if x['id'] == sys.argv[2]), None)
if p is None:
    sys.exit(1)
print(p.get(sys.argv[3]) or '')
PY
}

log()  { printf '\033[1;36m[Folia]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[Warn]\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m[Error]\033[0m %s\n' "$*" >&2; exit 1; }

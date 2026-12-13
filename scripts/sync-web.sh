#!/usr/bin/env bash
# 把 Web 核心的构建产物 (folia-merge/dist) 同步到指定平台的 webRoot。
# 用法: scripts/sync-web.sh [platform-id]    默认 android
# 设计要点：目标目录整个替换，避免残留旧文件；同步后校验入口文件存在。
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

PLATFORM="${1:-android}"
CORE_DIR="$FOLIA_ROOT/$(python3 -c "import json;print(json.load(open('$REGISTRY_FILE'))['core']['path'])")"
DIST="$CORE_DIR/dist"

[ -f "$DIST/index.html" ] || die "找不到 $DIST/index.html，请先运行 scripts/build.sh web"

WEB_ROOT_REL="$(registry_get "$PLATFORM" webRoot)"
[ -n "$WEB_ROOT_REL" ] || die "平台 '$PLATFORM' 未配置 webRoot（预留平台无 Web 根）"
WEB_ROOT="$FOLIA_ROOT/$WEB_ROOT_REL"

log "同步 Web 产物: $DIST -> $WEB_ROOT"
rm -rf "$WEB_ROOT"
mkdir -p "$(dirname "$WEB_ROOT")"
cp -r "$DIST" "$WEB_ROOT"

[ -f "$WEB_ROOT/index.html" ] || die "同步后 $WEB_ROOT/index.html 不存在"
log "同步完成，文件数: $(find "$WEB_ROOT" -type f | wc -l)"

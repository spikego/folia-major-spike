#!/usr/bin/env bash
# 统一构建入口：按平台分发。
#   scripts/build.sh web             仅构建平台无关的 Web 核心
#   scripts/build.sh android         构建 Web 核心 + 同步 www + 打包 APK
#   scripts/build.sh android --web   构建 Web + 同步 www，但不打 APK（无 SDK 时用）
#   scripts/build.sh windows         预留平台，给出提示
#   scripts/build.sh all             构建所有 active 平台
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

CORE_DIR="$FOLIA_ROOT/$(python3 -c "import json;print(json.load(open('$REGISTRY_FILE'))['core']['path'])")"
TARGET="${1:-web}"
FLAG="${2:-}"

build_web() {
  log "构建 Web 核心 ($CORE_DIR)"
  (cd "$CORE_DIR" && npm run build)
  [ -f "$CORE_DIR/dist/index.html" ] || die "构建完成后 dist/index.html 不存在"
  log "Web 核心构建完成 ✓"
}

build_android() {
  build_web
  log "同步 Web 产物到 Android 壳"
  "$FOLIA_ROOT/scripts/sync-web.sh" android
  if [ "$FLAG" = "--web" ]; then
    warn "跳过 APK 打包（--web）"
    return 0
  fi
  SHELL_DIR="$FOLIA_ROOT/$(registry_get android shell)"
  log "打包 APK ($SHELL_DIR/build_apk.sh)"
  if [ ! -x "$SHELL_DIR/build_apk.sh" ]; then
    die "找不到或不可执行 $SHELL_DIR/build_apk.sh"
  fi
  (cd "$SHELL_DIR" && ./build_apk.sh)
}

build_windows() {
  warn "Windows 平台为预留状态（reserved），尚未接入壳工程。"
  log "接入指引见 platforms/windows/README.md"
}

case "$TARGET" in
  web)      build_web ;;
  android)  build_android ;;
  windows)  build_windows ;;
  all)
    build_web
    for pid in $(python3 -c "import json;[print(p['id']) for p in json.load(open('$REGISTRY_FILE'))['platforms'] if p['status']=='active']"); do
      [ "$pid" = "web" ] && continue
      [ "$pid" = "android" ] && { "$FOLIA_ROOT/scripts/sync-web.sh" android; }
    done
    log "所有 active 平台的 Web 产物已就绪；APK 打包请单独运行 scripts/build.sh android"
    ;;
  *) die "未知平台: $TARGET（可选: web / android / windows / all）" ;;
esac

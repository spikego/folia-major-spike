#!/usr/bin/env bash
# 把统一版本源 VERSION 同步到各平台壳的版本声明处。
# 目前同步 AndroidManifest.xml（versionCode / versionName）。
# 注意：build_apk.sh 里的 VERSION_CODE/NAME 也需一致；本脚本会一并更新。
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

VC="$(version_get ANDROID_VERSION_CODE)"
VN="$(version_get ANDROID_VERSION_NAME)"
SHELL_DIR="$FOLIA_ROOT/$(registry_get android shell)"

log "同步版本: versionCode=$VC versionName=$VN"

# AndroidManifest.xml
MANIFEST="$SHELL_DIR/AndroidManifest.xml"
python3 - "$MANIFEST" "$VC" "$VN" <<'PY'
import re, sys
path, vc, vn = sys.argv[1], sys.argv[2], sys.argv[3]
s = open(path, encoding='utf-8').read()
s = re.sub(r'android:versionCode="[^"]*"', f'android:versionCode="{vc}"', s, count=1)
s = re.sub(r'android:versionName="[^"]*"', f'android:versionName="{vn}"', s, count=1)
open(path, 'w', encoding='utf-8').write(s)
PY

# build_apk.sh
APK_SH="$SHELL_DIR/build_apk.sh"
python3 - "$APK_SH" "$VC" "$VN" <<'PY'
import re, sys
path, vc, vn = sys.argv[1], sys.argv[2], sys.argv[3]
s = open(path, encoding='utf-8').read()
s = re.sub(r'^VERSION_CODE=.*$', f'VERSION_CODE={vc}', s, flags=re.M, count=1)
s = re.sub(r'^VERSION_NAME=.*$', f'VERSION_NAME="{vn}"', s, flags=re.M, count=1)
open(path, 'w', encoding='utf-8').write(s)
PY

log "版本已同步到 AndroidManifest.xml 与 build_apk.sh ✓"

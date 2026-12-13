#!/bin/bash
# Folia Android 壳：手工 APK 构建链（aapt2 → ECJ → d8 → 打包资源 → zipalign → 签名）
#
# SDK 位置按以下顺序解析：
#   1. 环境变量 FOLIA_SDK
#   2. 环境变量 ANDROID_SDK_ROOT
#   3. 环境变量 ANDROID_HOME
#   4. 默认路径（本沙箱）：/root/workspace/.local/android-sdk
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="$SRC/build"
KEYSTORE="$SRC/folia.keystore"

# 版本号（与 AndroidManifest.xml 的 versionCode / versionName 保持一致）
VERSION_CODE=27
VERSION_NAME="0.7.28-android.27"
# 产物名由 VERSION_NAME 推导：0.7.25-android.17 → Folia-0.7.25-android17.apk
PRODUCT="Folia-${VERSION_NAME/android\./android}.apk"

SDK="${FOLIA_SDK:-${ANDROID_SDK_ROOT:-${ANDROID_HOME:-/root/workspace/.local/android-sdk}}}"
BT="$SDK/build-tools/34.0.0"
AJAR="$SDK/platforms/android-34/android.jar"

rm -rf "$OUT"; mkdir -p "$OUT/classes" "$OUT/dex"

echo "== aapt2 compile & link =="
"$BT/aapt2" compile --dir "$SRC/res" -o "$OUT/res.zip"
"$BT/aapt2" link -o "$OUT/base.apk" \
  -I "$AJAR" \
  --manifest "$SRC/AndroidManifest.xml" \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" \
  "$OUT/res.zip"

echo "== compile (ECJ) =="
find "$SRC/java" -name '*.java' > "$OUT/sources.txt"
java -jar "$SRC/ecj.jar" -source 8 -target 8 -nowarn \
  -classpath "$AJAR" -d "$OUT/classes" @"$OUT/sources.txt" || exit 1

echo "== d8 =="
"$BT/d8" --release --min-api 24 --lib "$AJAR" \
  --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')

echo "== package =="
cp "$OUT/base.apk" "$OUT/unsigned.apk"
cd "$OUT/dex" && zip -q -j "$OUT/unsigned.apk" classes.dex && cd -
# 资源目录：assets/www 由 Web 构建产物填充（保留 assets/ 前缀才能被打进包内）
mkdir -p "$SRC/assets/www"
cd "$SRC" && zip -q -r "$OUT/unsigned.apk" assets && cd -

echo "== zipalign =="
"$BT/zipalign" -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

echo "== sign =="
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -keystore "$KEYSTORE" -alias folia \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass folia-android -keypass folia-android \
    -dname "CN=Folia Android, OU=Shell, O=Folia" >/dev/null 2>&1
fi
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-pass pass:folia-android \
  --key-pass pass:folia-android --out "$OUT/$PRODUCT" "$OUT/aligned.apk"

"$BT/apksigner" verify "$OUT/$PRODUCT" && echo "BUILD OK: $OUT/$PRODUCT"

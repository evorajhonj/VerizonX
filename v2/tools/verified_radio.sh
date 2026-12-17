#!/usr/bin/env bash
# Run inside the pinned, extracted ImageBuilder. Trust only its release key.
set -euo pipefail
apk="$PWD/staging_dir/host/bin/apk"
stage=$(mktemp -d "$PWD/vx-radio.XXXXXXXX")
mkdir "$stage"/{keys,cache,root}
install -m644 keys/openwrt-25.12.pem "$stage/keys/"
grep -E '^https://downloads\.openwrt\.org/releases/25\.12\.6/(targets/x86/(64|generic)/(packages|kmods/[^/]+)|packages/(x86_64|i386_pentium4)/base)/packages\.adb$' repositories >"$stage/feeds"
test "$(wc -l < "$stage/feeds")" = 3
grep -qx 'CONFIG_SIGNATURE_CHECK=y' .config
run(){
    "$apk" --keys-dir "$stage/keys" --repositories-file "$stage/feeds" --arch "$1" --cache-dir "$stage/cache" --root "$stage/root" --check-certificate add --initdb --usermode --no-scripts --cache-predownload "${@:2}"
}
if [ "${VX_VERIFIED_OFFLINE:-0}" = 1 ]; then
    # Ask apk to check the already downloaded snapshot again, without a network.
    cp dl/*.apk dl/APKINDEX.* "$stage/cache/"
    for idx in "$stage"/cache/APKINDEX.*;do "$apk" --keys-dir "$stage/keys" verify "$idx";done
    "$apk" --keys-dir "$stage/keys" --repositories-file "$stage/feeds" --arch "$1" --cache-dir "$stage/cache" --root "$stage/root" --no-network add --initdb --usermode --no-scripts "${@:2}"
else
run "$1"
for idx in "$stage"/cache/APKINDEX.*; do "$apk" --keys-dir "$stage/keys" verify "$idx";done
test "$(find "$stage/cache" -name 'APKINDEX.*' | wc -l)" = 3
run "$@"
fi
test -x "$stage/root/usr/sbin/wpad"
test -L "$stage/root/usr/sbin/hostapd"
test -L "$stage/root/usr/sbin/wpa_supplicant"
# Move the verified index and matching payloads together. A package can be
# rebuilt under the same version with a different signed identity.
cp "$stage"/cache/*.apk "$stage"/cache/APKINDEX.* dl/
for idx in dl/APKINDEX.*; do "$apk" --keys-dir "$stage/keys" verify "$idx"; done
touch dl/APKINDEX.*
# Newer metadata can place multiple tags on one line. Only read the ABI token.
sed -i 's/grep openwrt:abiversion |/grep -o "openwrt:abiversion=[^[:space:]]*" |/' Makefile

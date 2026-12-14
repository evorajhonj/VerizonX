#!/bin/sh
set -eu
umask 077
PATH=/usr/sbin:/usr/bin:/sbin:/bin
export PATH
unset http_proxy HTTP_PROXY https_proxy HTTPS_PROXY
fail() { echo "[!] $*" >&2; exit 1; }
cd "$(dirname "$0")"
app=/opt/veritonfi
svc=/etc/init.d/veritonfi
live=$app/veritonfi
lock=/tmp/verizonx-update.lock
[ "$(id -u)" = 0 ] && [ -x "$svc" ] && [ -x "$live" ] && [ -s "$app/VerizonX.db" ] || fail "Expected an initialized VerizonX appliance."
[ -s /etc/veritonfi/admin.json ] || fail "Complete admin setup first."
case "$(uname -m):$(cat ARCH)" in
    x86_64:amd64|i?86:386) ;;
    *) fail "Package does not match the running kernel." ;;
esac
[ "${1:-}" = "--apply" ] 2>/dev/null || fail "Finish coin collection and disconnect customers before running sh update.sh --apply."
mkdir "$lock" || fail "Another update is in progress."
stopped=no
swapped=no
finish() {
    rc=$?
    trap - EXIT HUP INT TERM
    if [ "$swapped" = yes ]; then
        echo "[!] Startup failed. Reverting application." >&2
        "$svc" stop || :
        mv -f "$save/previous" "$live" || fail "Manual recovery required: $save"
        sync
    fi
    if [ "$stopped" = yes ]; then "$svc" start || echo "[!] Check the service." >&2; fi
    if [ -n "${stage:-}" ]; then rm -f "$stage"; fi
    rmdir "$lock"
    exit "$rc"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM
hash() { sha256sum "$1" | awk '{print $1}'; }
expected=$(cat SHA256)
[ -n "$expected" ] && [ "$(hash veritonfi)" = "$expected" ] || fail "Invalid package checksum."
[ "$(hash "$live")" != "$expected" ] || fail "Already installed."
stage=$(mktemp "$app/.update.XXXXXX")
cp veritonfi "$stage"
chmod 755 "$stage"
[ "$(hash "$stage")" = "$expected" ] && [ "$("$stage" --version)" = "$(cat VERSION)" ] || fail "Staged executable failed verification."
save=$(mktemp -d "$app/backup.XXXXXX")
echo "Recovery directory: $save"
cp "$live" "$save/previous"
chmod 755 "$save/previous"
[ "$(hash "$save/previous")" = "$(hash "$live")" ] || fail "Could not preserve previous binary."
stopped=yes
"$svc" stop
n=0
while pidof veritonfi >/dev/null; do
    n=$((n+1))
    [ "$n" -le 20 ] || fail "Service did not stop."
    sleep 1
done
cp -R "$app/configs" /etc/veritonfi "$save/"
for file in "$app/VerizonX.db" "$app/VerizonX.db-wal" "$app/VerizonX.db-journal"; do
    if [ -f "$file" ]; then cp "$file" "$save/"; fi
done
"$stage" --check-backup "$save/VerizonX.db"
sync
swapped=yes
mv -f "$stage" "$live"
sync
"$svc" start
n=0
while [ "$n" -lt 45 ]; do
    sleep 1
    n=$((n+1))
    if wget -q -T 3 -O - http://127.0.0.1:100/admin | grep -q 'action="/admin/login"'; then
        if wget -q -T 3 -O - http://127.0.0.1:100/ | grep -q 'id="ratesGrid"'; then
            stopped=no
            swapped=no
            echo "VerizonX $(cat VERSION) installed. Sign in again."
            exit 0
        fi
    fi
done
fail "Admin or portal health check failed."

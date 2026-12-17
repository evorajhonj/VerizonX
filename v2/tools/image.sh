#!/usr/bin/env bash
# Isolated x86 VM images. Never writes to block devices.
set -euo pipefail
umask 022
tools=$(cd "$(dirname "$0")" && pwd)
source "$tools/drivers.sh"
target=${1:?use 64 or generic}
archive=$(realpath "${2:?imagebuilder archive}")
cache=$(realpath "${3:?apk cache directory}")
case $target in
  64) arch=x86_64; hash=a792e29bd2233cda67a0823030bfb53c0b61fbb3836b2063e88adf89730d563b;;
  generic) arch=i686; hash=39594039b9ad3e0f14e9ddd8928b2831f4e73add2556ee6dbca7cccd52ca25cb;;
  *) exit 2;;
esac
echo "$hash  $archive" | sha256sum -c -
app="${CARGO_TARGET_DIR:-$HOME/.cache/verizonx-v2-target}/$arch-unknown-linux-musl/release/verizonx-vm"
size=128
if [ "${VX_APPLIANCE:-}" = eee ]; then
    [ "$target" = generic ] || exit 2
    app="${app%-vm}-gateway"
    size=512
fi
file "$app" | grep 'statically linked'
root=$(mktemp -d "$HOME/.cache/vx2-$target.XXXXXXXX")
echo "Working directory: $root"
tar --zstd -xf "$archive" -C "$root"
cd "$root"/openwrt-imagebuilder-*
mkdir -p dl
cp -a "$cache"/. dl/
# Reuse the matching signed repository snapshot with the cached packages.
if [ "${VX_PIN_CACHE:-0}" = 1 ]; then
    for idx in dl/APKINDEX.*; do
        staging_dir/host/bin/apk --keys-dir "$PWD/keys" verify "$idx" || exit 1
    done
    touch dl/APKINDEX.*
fi
radio=(iw wpad-mbedtls kmod-mac80211-hwsim)
radio_arch=x86_64
[ "$target" = 64 ] || radio_arch=i386_pentium4
bash "$tools/verified_radio.sh" "$radio_arch" "${radio[@]}"
overlay="$root/overlay"
install -D -m755 "$app" "$overlay/usr/bin/verizonx-gateway"
mkdir -p "$overlay/etc/init.d"
if [ "${VX_APPLIANCE:-}" = eee ]; then
    radio=()
    touch "$overlay/etc/vx-appliance"
    install -m755 "$tools/eee-init" "$overlay/etc/init.d/verizonx"
install -m755 "$tools/eee-status" "$overlay/etc/init.d/vxstatus"
mkdir -p "$overlay/etc/rc.d"
ln -sfn ../init.d/vxstatus "$overlay/etc/rc.d/S94vxstatus"
    install -m755 "$tools/eee-wan" "$overlay/etc/vx-wan"
    install -m755 "$tools/eee-display" "$overlay/etc/vx-display"
    sed -e '/ether saddr !=/d' -e 's/vxmgmt0/vxlan0/g' "$tools/lab.nft" "$tools/vm-input.nft" >"$overlay/etc/vx.nft"
    printf '%s\n' '::sysinit:/etc/init.d/rcS S boot' '::shutdown:/etc/init.d/rcS K shutdown' >"$overlay/etc/inittab"
else
install -m755 "$tools/vm-log-snapshot" "$overlay/etc/vx-log-snapshot"
install -m755 "$tools/vm-init" "$overlay/etc/init.d/verizonx"
install -m755 "$tools/vm-rc.local" "$overlay/etc/rc.local"
touch "$overlay/etc/vx-guest"
if [ -n "${VX_READER_PUBLIC:-}" ];then
    [ "$(wc -c < "$VX_READER_PUBLIC")" = 32 ] || exit 1
    install -m644 "$VX_READER_PUBLIC" "$overlay/etc/vx-reader.pub"
fi
install -m644 "${VX_UPDATE_PUBLIC:?raw Ed25519 public key required}" "$overlay/etc/vx-update.pub"
[ "$(wc -c < "$overlay/etc/vx-update.pub")" = 32 ]
install -m755 "$tools/vm-carrier" "$overlay/etc/vx-carrier"
install -m755 "$tools/vm-tag-lease" "$overlay/etc/vx-tag-lease"
install -m644 "$tools/vm-segments" "$overlay/etc/vx-segments"
install -m755 "$tools/vm-balance" "$overlay/etc/vx-balance"
install -m644 "$tools/vm-fabric" "$overlay/etc/vx-fabric"
mkdir -p "$overlay/etc/modules.d"
echo 'mac80211_hwsim radios=4' >"$overlay/etc/modules.d/99-vx-hwsim"
install -m755 "$tools/vm-wan" "$overlay/etc/vx-wan"
install -D -m644 "$tools/78_vx_grow" "$overlay/lib/preinit/78_vx_grow"
awk '1' "$tools/lab.nft" "$tools/vm-input.nft" >"$overlay/etc/vx.nft"
cp "$tools/dnsmasq.lab.conf" "$overlay/etc/vx-dns.conf"
cat >"$overlay/etc/vx-lease" <<'EOF'
#!/bin/sh
[ "$1" = bound ] || exit 0
case "$ip" in 192.0.2.*|10.*|192.168.*|172.*) ;; *) exit 1;; esac
gw="${router%% *}"
[ -n "$gw" ] || exit 1
ip addr add "$ip/24" dev eth0
ip route add default via "$gw"
echo nameserver "$gw" >/etc/resolv.conf
EOF
chmod 755 "$overlay/etc/vx-lease"
fi
export PATH=/usr/local/bin:/usr/bin:/bin
make image CONFIG_TARGET_ROOTFS_EXT4FS= CONFIG_GRUB_EFI_IMAGES=y PROFILE=generic FILES="$overlay" ROOTFS_PARTSIZE="$size" \
 DISABLED_SERVICES="network dnsmasq firewall odhcpd dropbear uhttpd" \
 PACKAGES="${drivers[*]} ${radio[*]} tc-full ip-full -ip-tiny nftables-json dnsmasq-full -dnsmasq -ppp -ppp-mod-pppoe" >"$root/build.log" 2>&1 || { tail -24 "$root/build.log";exit 1; }
python3 -B "$tools/verify_drivers.py" bin/targets/x86/"$target"/*generic-rootfs.tar.gz >"$root/driver-report.txt"
tail -1 "$root/driver-report.txt"
[ "${VX_APPLIANCE:-}" = eee ] || python3 -B "$tools/verify_radio.py" bin/targets/x86/"$target"/*generic-rootfs.tar.gz
find bin -name '*squashfs-combined*.img.gz'

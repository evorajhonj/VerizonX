#!/bin/bash
set -euo pipefail
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
SRC_DIR="$(cd -- "$(dirname -- "$0")" && pwd)"
cd -- "$SRC_DIR"

OPENWRT_VER="25.12.6"
arch="${1:-x86-64}"
DIST_DIR="$SRC_DIR/dist/lite"
case "$arch" in
    x86-64)
        target=64
        binary=veritonfi
        elf=02013e00
        IB_SHA=a792e29bd2233cda67a0823030bfb53c0b61fbb3836b2063e88adf89730d563b
        ;;
    x86-32)
        target=generic
        binary=veritonfi-386
        elf=01010300
        IB_SHA=39594039b9ad3e0f14e9ddd8928b2831f4e73add2556ee6dbca7cccd52ca25cb
        DIST_DIR="$DIST_DIR/$arch"
        ;;
    *) echo "Usage: $0 [x86-64|x86-32]" >&2; exit 2 ;;
esac

header="$(od -An -tx1 -N20 "$binary" | tr -d ' \n')"
if [[ "${header:0:8}" != 7f454c46 || "${header:8:4}${header:36:4}" != "$elf" ]]; then
    echo "Expected a Linux $arch executable at $SRC_DIR/$binary" >&2
    exit 1
fi

IB_DIR="openwrt-imagebuilder-${OPENWRT_VER}-x86-${target}.Linux-x86_64"
IB_URL="https://downloads.openwrt.org/releases/${OPENWRT_VER}/targets/x86/${target}/${IB_DIR}.tar.zst"
WORK_ROOT="${VERITONFI_WORK_ROOT:-$HOME/.cache/veritonfi-imagebuilder}"

mkdir -p "$WORK_ROOT" "$DIST_DIR"
command -v sgdisk >/dev/null || { echo "Install gdisk to verify UEFI images." >&2; exit 1; }

STAGE="$(mktemp -d "${WORK_ROOT}/stage.XXXXXX")"
trap 'rm -rf -- "$STAGE"' EXIT
mkdir -p "$STAGE/opt/veritonfi/configs" "$STAGE/etc/veritonfi" "$STAGE/usr/bin"
cp -R "$SRC_DIR/openwrt_overlay/etc/." "$STAGE/etc/"
cp -R "$SRC_DIR/openwrt_overlay/usr/." "$STAGE/usr/"
install -d "$STAGE/usr/share/licenses/VerizonX"
install -m 644 "$SRC_DIR"/{LICENSE,THIRD_PARTY.md} "$SRC_DIR/portal/assets/OFL.txt" "$STAGE/usr/share/licenses/VerizonX/"
install -m 755 "$SRC_DIR/$binary" "$STAGE/opt/veritonfi/veritonfi"
cp "$SRC_DIR"/defaults/{sqm_settings,port_priority}.json "$STAGE/opt/veritonfi/configs/"
cat <<EOF > "$STAGE/etc/veritonfi/build.json"
{
  "x86_drivers": 1,
  "veritonfi": "v1.0.0",
  "target": "x86/${target}",
  "profile": "generic"
}
EOF
chmod 755 "$STAGE/etc/init.d/veritonfi" "$STAGE/etc/uci-defaults/99-veritonfi-setup" "$STAGE/usr/bin/veritonfi-console"

cd -- "$WORK_ROOT"
if [ ! -d "$IB_DIR" ]; then
    curl -fL --retry 3 -O "$IB_URL"
    echo "$IB_SHA  ${IB_DIR}.tar.zst" | sha256sum -c -
    tar --zstd -xf "${IB_DIR}.tar.zst"
fi

cat <<'EOF' > "$IB_DIR/target/linux/x86/image/grub-efi.cfg"
terminal_input console; terminal_output console

set default="0"
set timeout="2"
set color_normal=light-gray/black
set menu_color_normal=cyan/black
set menu_color_highlight=black/cyan
set gfxmode=1024x768x32,1024x768,auto
set gfxpayload=keep
search -l kernel -s root

menuentry "VerizonX Hotspot OS v1.0" {
	linux /boot/vmlinuz @GPT_ROOTPART@ rootwait quiet loglevel=3 vga=791 video=1024x768 console=tty1 noinitrd
}
menuentry "VerizonX Hotspot OS (Recovery / Failsafe)" {
	linux /boot/vmlinuz failsafe=true @GPT_ROOTPART@ rootwait vga=791 video=1024x768 console=tty1 noinitrd
}
EOF

cat <<'EOF' > "$IB_DIR/target/linux/x86/image/grub-pc.cfg"
terminal_input console; terminal_output console

set default="0"
set timeout="2"
set color_normal=light-gray/black
set menu_color_normal=cyan/black
set menu_color_highlight=black/cyan
set gfxmode=1024x768x32,1024x768,auto
set gfxpayload=keep
set root='(hd0,msdos1)'

menuentry "VerizonX Hotspot OS v1.0" {
	linux /boot/vmlinuz @ROOTPART@ rootwait quiet loglevel=3 vga=791 video=1024x768 console=tty1 noinitrd
}
menuentry "VerizonX Hotspot OS (Recovery / Failsafe)" {
	linux /boot/vmlinuz failsafe=true @ROOTPART@ rootwait vga=791 video=1024x768 console=tty1 noinitrd
}
EOF

make -C "$IB_DIR" image \
    CONFIG_TARGET_ROOTFS_EXT4FS= \
    PROFILE="generic" \
    PACKAGES="kmod-e1000 kmod-e1000e kmod-igb kmod-igc kmod-r8169 kmod-r8125 kmod-r8126 kmod-usb-net kmod-usb-net-rtl8152 kmod-usb-net-asix kmod-usb-net-asix-ax88179 kmod-usb-net-cdc-ether kmod-usb-net-aqc111 kmod-usb-serial kmod-usb-serial-cp210x kmod-usb-serial-ch341 kmod-sched-cake kmod-sched-core kmod-sched-flower kmod-sched-act-police tc-full ip-full -ip-tiny nftables-json dnsmasq-full -dnsmasq -ppp -ppp-mod-pppoe" \
    FILES="$STAGE" \
    ROOTFS_PARTSIZE="256"

OUT_BIN="$IB_DIR/bin/targets/x86/${target}"
IMAGE="$OUT_BIN/openwrt-${OPENWRT_VER}-x86-${target}-generic-squashfs-combined"
gzip -t "$IMAGE-efi.img.gz" "$IMAGE.img.gz"
UEFI_RAW="$(mktemp "$WORK_ROOT/uefi.XXXXXXXX")"
trap 'rm -f -- "$UEFI_RAW"; rm -rf -- "$STAGE"' EXIT
gzip -dc "$IMAGE-efi.img.gz" > "$UEFI_RAW"
[[ -f "$UEFI_RAW" && ! -L "$UEFI_RAW" ]] || exit 1
sgdisk -e -t 1:ef00 "$UEFI_RAW"
sgdisk -v "$UEFI_RAW"
gzip -n -9 -c "$UEFI_RAW" > "$DIST_DIR/VerizonX-Lite-${arch}-UEFI.img.gz"
cp -f "$IMAGE.img.gz" "$DIST_DIR/VerizonX-Lite-${arch}-BIOS.img.gz"
gzip -t "$DIST_DIR"/VerizonX-Lite-${arch}-{UEFI,BIOS}.img.gz
(cd "$DIST_DIR" && sha256sum VerizonX-Lite-${arch}-{UEFI,BIOS}.img.gz > SHA256SUMS)
echo "[VerizonX] Hotspot OS $arch images exported to ${DIST_DIR}/"

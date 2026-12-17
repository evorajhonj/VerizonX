#!/usr/bin/env bash
set -eu
export TMPDIR=/tmp
out=$PWD/artifacts/eee
r=$(grep "Working directory:" "$out/image.log"|cut -d" " -f3)
src=$(echo "$r"/openwrt-*/build_dir/target-*/root-x86)
img=$(echo "$r"/openwrt-*/bin/targets/x86/generic/*-squashfs-combined.img.gz)
work=$(mktemp -d)
cp -a "$src" "$work/root"
test "$(wc -c <"$out/ota.pub")" = 32
install -m644 "$out/ota.pub" "$work/root/etc/vx-update.pub"
install -m755 tools/eee-init "$work/root/etc/init.d/verizonx"
install -m755 "tools/eee-status" "$work/root/etc/init.d/vxstatus"
mkdir -p "$work/root/etc/rc.d"
ln -sfn ../init.d/vxstatus "$work/root/etc/rc.d/S94vxstatus"
install -m755 tools/eee-display "$work/root/etc/vx-display"
install -m755 tools/eee-wan "$work/root/etc/vx-wan"
install -m755 "$out/build/i686-unknown-linux-musl/release/verizonx-gateway" "$work/root/usr/bin/verizonx-gateway"
mksquashfs "$work/root" "$work/root.sq" -noappend -all-root -no-xattrs -b 262144 -comp xz -Xbcj x86 -p "dev/console c 600 0 0 5 1" -no-progress -processors 4 >"$out/sq.log"
python3 - "$img" "$work/root.sq" "$out" <<'PY'
import gzip,struct,sys
from pathlib import Path
img,sq,out=map(Path,sys.argv[1:])
with gzip.open(img) as f:
    hdr=f.read(33792*512)
    assert hdr[510:512]==b"\x55\xaa" and struct.unpack_from("<II",hdr,470)==(33792,1048576)
    assert f.read(4)==b"hsqs"
root=sq.read_bytes()
assert root.startswith(b"hsqs") and len(root)<32*1024**2
dst=out/"VerizonX-eee-i686-bios-ota-rc.img.gz"
with gzip.open(dst.with_suffix(".tmp"),"wb",compresslevel=3) as z:
    z.write(hdr)
    z.write(root)
    todo=512*1024**2-len(root)
    while todo:
        size=min(todo,1024**2)
        z.write(bytes(size))
        todo-=size
dst.with_suffix(".tmp").replace(dst)
PY

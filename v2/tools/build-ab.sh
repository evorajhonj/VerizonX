#!/usr/bin/env bash
# From v2 root. Only ordinary files in a fresh temporary build directory.
set -euo pipefail
export TMPDIR=/tmp
top=$PWD
tools=$top/tools
out=$top/artifacts/eee
r=$(grep 'Working directory:' "$out/image.log"|cut -d' ' -f3)
if [ "${VX_OLD_KERNEL:-}" = 1 ];then
    [ "${1:-}" = lab-base ] || exit 2
    r="$HOME/.cache/vx-eee-94"
fi
ib=$(echo "$r"/openwrt-*)
src=$(echo "$ib"/build_dir/target-*/root-x86)
b=$(echo "$ib"/build_dir/target-*/linux-x86_generic/tmp/*-squashfs-combined.img.gz.boot)
g=$ib/staging_dir/host/bin
cache=$HOME/.cache/vx-grub-eee/cache/usr
mods=$cache/lib/grub/i386-pc
tmp=$(mktemp -d)
cd "$tmp"
echo "Workspace $tmp"
mkdir -p tree/boot/grub data/live
cp -a "$src" root
install -m755 "$out/build/i686-unknown-linux-musl/release/verizonx-gateway" root/usr/bin/verizonx-gateway
install -m755 "$tools/eee-init" root/etc/init.d/verizonx
install -m755 "$tools/eee-status" "root/etc/init.d/vxstatus"
mkdir -p "root/etc/rc.d"
ln -sfn ../init.d/vxstatus "root/etc/rc.d/S94vxstatus"
for file in wan display ab ab-watch;do install -m755 "$tools/eee-$file" root/etc/vx-$file;done
mv root/etc/vx-ab root/etc/vx-mount-ab
echo VX-EEE-AB1 |tee data/layout >tree/layout
echo 61 >tree/floor
echo 61 >root/etc/vx-ab
name=VerizonX-eee-ab-monitor
mode=${1:-base}
case "$mode" in
 prerelease|live|lab-base)
    if [ "$mode" = lab-base ];then name=VerizonX-eee-ab-monitor-test;fi
    if [ "${VX_OLD_KERNEL:-}" = 1 ];then
        name=VerizonX-eee-ab-94-lab
        test -d root/lib/modules/6.12.94
    fi
    install -m644 "$out/ab-lab.pub" root/etc/vx-update.pub
    touch root/etc/vx-test-feed
    if [ "$mode" = live ];then
        mkdir -p data/live/.verizonx-v2-lab
        echo "preserve-this-record" >data/live/test-marker
        cp "$out/test-data/lab-v2.sqlite3" data/live/.verizonx-v2-lab/
        cp "$out/downloaded.vxb" data/live/pending.vxb
    fi ;;
 candidate)
    name=VerizonX-eee-i686-portal65
    echo 65 >tree/floor
    echo 65 >root/etc/vx-ab
    test ! -e root/etc/vx-test-feed
    install -m644 "$out/ota.pub" root/etc/vx-update.pub ;;
 base) install -m644 "$out/ota.pub" root/etc/vx-update.pub ;;
 test|failure|interrupt)
    name=fixture-$mode
    openssl genpkey -algorithm Ed25519 -out test.key
    openssl pkey -in test.key -pubout -outform DER|tail -c32 >root/etc/vx-update.pub
    mkdir -p data/live/.verizonx-v2-lab
    cp "$out/test-data/lab-v2.sqlite3" data/live/.verizonx-v2-lab/
    echo "preserve-this-record" >data/live/test-marker
    ;;
 *) exit 2;;
esac
test "$(wc -c <root/etc/vx-update.pub)" = 32
cp "$b/boot/vmlinuz" tree/kernel2
cp "$tools/eee-grub.cfg" tree/boot/grub/grub.cfg
$g/grub-script-check tree/boot/grub/grub.cfg
for env in active trial; do $g/grub-editenv tree/$env.env create;done
$g/grub-editenv tree/active.env set active=2
$g/grub-editenv tree/trial.env set trial=0
python3 - <<'PY'
from pathlib import Path
for k,v in [('active',2),('trial',0)]:
    Path(f'tree/{k}.env').write_bytes(f'# GRUB Environment Block\n{k}={v}\n'.encode().ljust(1024,b'#'))
PY
cp "$mods/boot.img" tree/boot/grub/
"$cache/bin/grub-mkimage" -d "$mods" -O i386-pc -o tree/boot/grub/core.img -p "(hd0,msdos1)/boot/grub" biosdisk part_msdos ext2 normal linux loadenv test echo halt sleep serial terminal reboot gzio
squash(){
    mksquashfs root "$1" -noappend -all-root -no-xattrs -b 262144 -comp xz -Xbcj x86 -p "dev/console c 600 0 0 5 1" -no-progress -processors 4 >sq.log
}
if [[ "$mode" = prerelease || "$mode" = candidate ]];then
    if [ "$mode" = prerelease ];then echo 62 >root/etc/vx-ab;fi
    test ! -e root/etc/verizonx
    python3 - <<'PY'
from pathlib import Path
for p in Path("root").rglob("*"):
    if p.is_symlink() or not p.is_file():continue
    b=p.read_bytes()
    if p.name.endswith((".key",".sqlite3",".db",".vxu",".vxb")) or __import__("re").search(rb"-----BEGIN [A-Z ]*PRIVATE KEY-----[\r\n]+[A-Za-z0-9+/=]{24}",b) or b"preserve-this-record" in b or b"bench-voucher" in b:
        raise SystemExit(f"Unexpected private or fixture file {p}")
PY
    if [ "$mode" = candidate ]; then
        squash base.sq
        mkdir -p "$out/portal65"
        python3 -B "$tools/sign_ab.py" 65 tree/kernel2 base.sq "$HOME/.local/share/verizonx-signing/eee-ota-ed25519.pem" "$out/portal65/VerizonX-v2-eee-i686.vxb"
    else
    squash next.sq
    mkdir -p "$out/prerelease"
    python3 -B "$tools/sign_ab.py" 62 tree/kernel2 next.sq "$HOME/.local/share/verizonx-signing/ab-lab.pem" "$out/prerelease/VerizonX-v2-eee-i686.vxb"
    (cd "$out/prerelease";sha256sum VerizonX-v2-eee-i686.vxb >SHA256SUMS)
    exit 0
    fi
else
    squash base.sq
fi
if [[ "$mode" =~ ^(test|failure|interrupt)$ ]];then
    echo 62 >root/etc/vx-ab
    if [ "$mode" = failure ];then
        sed -i 's|if /usr/bin/verizonx-gateway ab-commit|if false|' root/etc/vx-ab-watch
    fi
    squash next.sq
    python3 -B "$tools/sign_ab.py" 62 tree/kernel2 next.sq test.key data/live/pending.vxb
fi
truncate -s 753M disk
sfdisk disk >table.log <<EOF
label: dos
label-id: 0x7645ab12
start=2048,size=98304,type=83,bootable
start=100352,size=196608,type=83
start=296960,size=196608,type=83
start=493568,size=1048576,type=83
EOF
mkfs.ext4 -q -b 4096 -d tree -E offset=1048576,lazy_itable_init=0,lazy_journal_init=0 disk 12288
mkfs.ext4 -q -b 4096 -d data -E offset=252706816,lazy_itable_init=0,lazy_journal_init=0 disk 131072
if [[ "$mode" != candidate && "$mode" != base && "$mode" != lab-base ]];then
    dd if=disk of=seed.ext4 bs=1M skip=241 count=512 status=none
    debugfs -w -R 'set_inode_field /live/.verizonx-v2-lab/lab-v2.sqlite3 uid 65534' seed.ext4
    dd if=seed.ext4 of=disk bs=1M seek=241 conv=notrunc status=none
fi
dd if=base.sq of=disk bs=1M seek=49 conv=notrunc status=none
echo "(hd0) $tmp/disk" >map
$g/grub-bios-setup -m "$tmp/map" -d "$tmp/tree/boot/grub" -r "hd0,msdos1" "$tmp/disk"
if [[ "$mode" = candidate || "$mode" = base || "$mode" = lab-base ]];then
    gzip -1c disk >"$out/$name.img.gz"
    (cd "$out";sha256sum "$name.img.gz" >"$name.sha256")
else
    python3 -B "$tools/ab_smoke.py" "$tmp/disk" "$mode" "$out"
fi

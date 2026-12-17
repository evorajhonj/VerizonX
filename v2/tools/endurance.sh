#!/usr/bin/env bash
# One isolated updated-app trial. No install, network bridge or physical device.
set -euo pipefail
cd "$(dirname "$0")/.."
d=artifacts/dev.29
v=$HOME/.cache/verizonx-v2-vm/usr
export QEMU=$v/bin/qemu-system-x86_64 SEABIOS=$v/share/seabios
export LD_LIBRARY_PATH=$v/lib/x86_64-linux-gnu QEMU_MODULE_DIR=$v/lib/x86_64-linux-gnu/qemu
export VX_ACCESS=1 VX_POWER_API=1 PYTHONPATH=tools
exec 9>"$d/soak.lock"
flock -n 9 || exit 1
exec >>"$d/soak.log" 2>&1
echo "START $(date -u +%FT%TZ)"
trap 'echo "EXIT $? $(date -u +%FT%TZ)"' EXIT
(cd artifacts/dev.27; sha256sum -c SHA256SUMS-lab)
(cd "$d"; sha256sum -c SHA256SUMS-lab)
cmp artifacts/dev.27/x86_64-bios.img.gz "$d/x86_64-bios.img.gz"
timeout --kill-after=60 26h python3 -uB -c 'from pathlib import Path;import qualify_vm as q;q.trial(Path("artifacts/dev.29").resolve(),"x86_64",True)'

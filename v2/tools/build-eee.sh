#!/usr/bin/env bash
# Run in v2 with the matched ImageBuilder archive and package cache.
set -euo pipefail
archive=$(realpath "${1:?ImageBuilder archive}")
cache=$(realpath "${2:?package cache}")
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/.cache/verizonx-v2-target}"
out=$PWD/artifacts/eee
mkdir -p "$out"
cargo zigbuild --locked --release --features appliance --target i686-unknown-linux-musl
install -Dm755 "$CARGO_TARGET_DIR/i686-unknown-linux-musl/release/verizonx-gateway" "$out/build/i686-unknown-linux-musl/release/verizonx-gateway"
VX_APPLIANCE=eee VX_PIN_CACHE=1 VX_VERIFIED_OFFLINE=1 CARGO_TARGET_DIR="$out/build" bash tools/image.sh generic "$archive" "$cache" | tee "$out/image.log"
bash tools/eee-repack.sh
(cd "$out" && sha256sum VerizonX-eee-i686-bios-ota-rc.img.gz > SHA256SUMS-OTA)

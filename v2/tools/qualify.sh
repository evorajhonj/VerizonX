#!/usr/bin/env bash
# Build separate Linux VM gateways, never install onto a machine.
set -euo pipefail
cd "$(dirname "$0")/.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/.cache/verizonx-v2-target}"
cargo clippy --all-features --all-targets --locked -- -D warnings
cargo test --locked --all-features
cargo zigbuild --locked --features vm-router --release --target i686-unknown-linux-musl --target x86_64-unknown-linux-musl
for arch in i686 x86_64; do
    dir="$CARGO_TARGET_DIR/$arch-unknown-linux-musl/release"
    install -m755 "$dir/verizonx-gateway" "$dir/verizonx-vm"
done
VX_SMOKE=1 bash tools/check.sh
for arch in i686 x86_64; do
    python3 -B tools/slots.py "$CARGO_TARGET_DIR/$arch-unknown-linux-musl/release/verizonx-gateway" "$arch"
done
cargo build --locked --features net-lab
python3 -B tools/net_lab.py "$CARGO_TARGET_DIR/debug/verizonx-gateway"
echo "Guest images and BIOS boot tests are separate; see docs/phase-7-12.md."

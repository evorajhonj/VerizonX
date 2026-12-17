#!/usr/bin/env bash
# Run in Linux or WSL after the admin production build.
set -euo pipefail
cd "$(dirname "$0")/.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/.cache/verizonx-v2-target}"
cargo fmt --all -- --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo zigbuild --locked --release --target i686-unknown-linux-musl --target x86_64-unknown-linux-musl
for cpu in i686 x86_64; do
  bin="$CARGO_TARGET_DIR/$cpu-unknown-linux-musl/release/verizonx-gateway"
  info=$(file "$bin")
  echo "$info"
  grep -q "statically linked" <<<"$info"
  case "$cpu" in
    i686) grep -q 'ELF 32-bit.*80386' <<<"$info";;
    x86_64) grep -q 'ELF 64-bit.*x86-64' <<<"$info";;
  esac
  if [[ ${VX_SMOKE:-0} == 1 ]]; then
    env -u VX_COIN_TTY -u VX_BENCH_TTY -u VX_NET_LAB bash tools/smoke.sh "$bin"
    python3 -B tools/setup_smoke.py "$bin"
    python3 -B tools/serial_smoke.py "$bin"
    env -u VX_COIN_TTY -u VX_BENCH_TTY -u VX_NET_LAB python3 -B tools/restore_smoke.py "$bin"
    env -u VX_COIN_TTY -u VX_BENCH_TTY -u VX_NET_LAB python3 -B tools/station_smoke.py "$bin"
  fi
done

#!/usr/bin/env bash
# Build the dev.60 two-version test pair. No upload target or serial connection.
set -euo pipefail
cd "$(dirname "$0")/.."
out=${1:?new test output directory}
key=${2:?existing Ed25519 private key outside source tree}
core=${PLATFORMIO_CORE_DIR:-$HOME/.platformio}
build=${PLATFORMIO_BUILD_DIR:-$PWD/firmware/esp32/.pio/build}
export PLATFORMIO_BUILD_DIR="$build"
tool="$core/packages/tool-esptoolpy/esptool.py"
mkdir "$out"
for seq in 1 2; do
    VX_SEQUENCE=$seq pio run -j 3 -d firmware/esp32 -e esp32dev
    if grep -aqE 'VX_POST |VX_READ |TLS_OPEN' "$build/esp32dev/firmware.bin"; then
        echo "Emulation-only transport: refusing distribution build" >&2
        exit 1
    fi
    cp "$build/esp32dev/firmware.bin" "$out/app-$seq.bin"
    python3 "$tool" --chip esp32 image_info "$out/app-$seq.bin"
done
cp "$build"/esp32dev/{bootloader,partitions}.bin "$out/"
cp "$core/packages/framework-arduinoespressif32/tools/partitions/boot_app0.bin" "$out/"
cp "$out/app-1.bin" "$out/firmware.bin"
python3 "$tool" --chip esp32 merge_bin -o "$out/VerizonX-ESP32-4MB.bin" \
    --flash_mode dio --flash_freq 40m --flash_size 4MB \
    0x1000 "$out/bootloader.bin" 0x8000 "$out/partitions.bin" \
    0xe000 "$out/boot_app0.bin" 0x10000 "$out/app-1.bin"
openssl pkey -in "$key" -pubout -outform DER | tail -c32 >"$out/reader.pub"
python3 -B tools/sign_esp32.py "$out/app-2.bin" "$key" "$out/VerizonX-2.vxs"
python3 -B tools/verify_reader_build.py "$out"

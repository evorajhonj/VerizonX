# VerizonX v2 — dev.60 qualification follow-up

VM evidence only. This is not a release. Logs below are relative to artifacts/dev.60. The wired images are the original dev.60 artifacts, not a rebuild with the follow-up gateway sources.

## Full disk trial matrix

| CPU | Boot | Result | Evidence |
| --- | --- | --- | --- |
| i686 | BIOS | Retained A on simulated failure; promoted B after two healthy boots | trials/i686-bios.log |
| i686 | IA32 OVMF | Same | trials/i686-uefi.log |
| x86_64 | BIOS | Same | trials/x86_64-bios.log |
| x86_64 | X64 OVMF | Same | trials/x86_64-uefi.log |

tools/qualify_upgrade.py OLD CANDIDATE CPU MODE signs the compressed candidate with a disposable Ed25519 key. Use matching OVMF for UEFI, unset it for BIOS. The tests used the **same dev.60 image** as OLD and CANDIDATE, with a new manifest sequence. The package was pre-staged on a private ext4 state volume, not downloaded from an update service. The external VM controller verified the package, copied the state disk, required boot, WAN origin and database reopening, and selected B only after two successes. The rejection trial injected a false readiness result and verified that A reopened the database. This is fallback before promotion, not undoing a committed migration.

tools/firmware_interrupt.py artifacts/dev.60 covers all four targets (trials/interrupt.log). It kills the disposable controller at candidate readiness or returns failure, compares hashes of the original disk and state pair, and checks replay rejection. It also checks for a mismatch between a declared platform and actual kernel or partition headers. It does not simulate physical power removal. Cross-version migration, an actual remote update and post-promotion recovery remain open.

## ESP32 HTTPS

In xt-https.log the native ESP32 mbedTLS client validates the gateway certificate over a private UART carrying TLS records. The isolated test uses the Rust reader routes and a temporary loopback owner endpoint, test key and empty database. The owner uploaded the signed package, approved the fingerprint and assigned the release. The reader authenticated, fetched its own image over HTTPS, verified it, updated virtual flash and rebooted into stock sequence 2. xt-untrusted.log verifies that a different certificate for the same host was rejected before binding. Provisioning uses the public certificate only; never distribute management.der.

Build with PLATFORMIO_BUILD_FLAGS=-DVX_QEMU_TLS in a dedicated output directory. Run tools/xtensa_https.py QEMU_XTENSA TEST_APP ESP32_ARTIFACTS CARGO_TEST_JSONL. Set VX_BAD_CA=1 to repeat the negative test. The harness needs an x86_64 gateway test binary. Neither the emulated stream nor the test trust path belongs in a release. The production HTTPClient, actual Ethernet/WiFi stack and existing field certificates have not been qualified.

## Wireless

The Rust vm-radio command reads a validated fabric.json and separate root-only simulation keys. The shared vx_radio_config function refuses interfaces outside mac80211_hwsim. The appliance startup source can supervise the AP and simulated secondary WAN when dependencies are present. Without them it retains wired operation. The separate x86_64 Ubuntu-based VM passed simultaneous WPA2 and WPA3 scenarios in separate runs, checking portal availability, admin isolation, WAN origin and loss (radio-service.log). It uses an isolated VX-ISP and does not validate the standard image's procd, NAT or paid forwarding path.

The standard wired images still lack verified radio packages. No rejected APK was installed or trust policy weakened. No physical tests or endurance workload ran.

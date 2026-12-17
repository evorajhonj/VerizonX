# dev.60 — appliance and reader build record

> Historical baseline. [Newer HTTPS, wireless startup and disk trials](dev-60-qualification.md) supersede the earlier transport and qualification limits.

**Only for disconnected VMs and offline artifact inspection.** The appliance retains the VM disk model and MAC guards. This is not a production ISO or a hardware release. No v1 migration, public upload, physical test or endurance run.

## Execution boundary

| Component | Included | Evidence and remaining limits |
| --- | --- | --- |
| x86_64 and i686 | BIOS and EFI squashfs disk images, embedded gateway/UI and pinned reader public key | 57 driver/traffic checks per rootfs. 112 tests passed per BIOS guest, including the signed native envelope and TLS reset/throttle tests. Both EFI boot/API checks passed; see [follow-up](dev-60-vm.md). |
| Wired network | Validated fabric.json consumed at startup by vm-init and vx-fabric, extra bridge port, VLAN services, secondary uplink, paid forwarding rules, TTL filter, sample DNS denylist, optional masquerading | Four socket-only QEMU guests. No host NIC, scripts injected at runtime or replacement gateway. Only configuration is seeded. No arbitrary physical interface discovery claim. |
| WAN | vx-balance runs under procd, probes both local test origins, applies nft mark 102 for configured UDP 3074 and TCP 80/443 paths, then broader fallback on loss | Both BIOS targets passed tools/fabric_boot.py: second LAN DHCP/portal/admin, reader listener, paid rules, both probes, primary outage with fallback mark and recovery. The test ignores probe messages from before the injected outage. Probe status is not evidence of seamless TCP migration or successful paid internet traffic through a real modem. |
| WiFi | External access point on wired LAN; ESP32 station mode is separate | Internal AP and wireless WAN are **not** in these images. Package verification failed for radio dependencies. The separate x86_64 radio image now runs the gateway; see [radio tests](dev-60-vm.md). |
| Station | TLS reader-only service at 10.15.0.1:8790; administration remains on 8788. Reader profile, discovery, heartbeat and pending event retry in native code | Simulated reader integration on both CPU targets. Native QEMU boot and UART-bridged pairing passed. Certificate interoperability, GPIO, LAN8720 and on-device OTA not tested. |
| Updates | Owner upload, signature and digest verification, sequence checks, idle station download | One staged package per gateway. Reader installation and rollback across power loss still require qualification. |

## Build contracts

- Compile the all-feature Linux musl gateway for both CPU targets. Supply a 32-byte public appliance key via VX_UPDATE_PUBLIC and a **different** raw Ed25519 public key via VX_READER_PUBLIC to tools/image.sh. VX_PIN_CACHE=1 verifies cached indexes before using the matching wired snapshot. Private keys stay outside the image and project.
- Run `bash tools/build_esp32.sh NEW_OUTPUT_DIRECTORY PRIVATE_KEY_PATH` from a PlatformIO environment with esptool dependencies. This produces a disposable development pair, not a production signing pipeline. Pin the matching reader.pub during image assembly.
- firmware/esp32/platformio.ini targets classic esp32dev, 4 MiB, dual app partitions. Use PlatformIO with VX_SEQUENCE=1 for the base, 2 for the update. The combined image contains bootloader at 0x1000, partitions at 0x8000, boot_app0 at 0xe000 and app at 0x10000. An OTA takes the app only.
- Local serial provisioning expects station ID, link (wifi or lan), invite token, public management certificate PEM in ca, raw signing key as 64 hex digits in pub, plus ssid/password for WiFi. These are lab credentials; credentials at rest and dependable time synchronization need production review. Do not distribute management.der: it also contains private key material.
- tools/sign_esp32.py APP KEY OUTPUT signs a VX60 header (magic, little-endian sequence and length, SHA-256 of app) with Ed25519. A 64-byte signature and app follow. The assigned release is sequence:sha256 of the entire package. tools/verify_reader_build.py artifacts/dev.60/esp32 checked assembly offsets, app equality, signature and tampered sequence rejection.
- tools/fabric_boot.py IMAGE runs the isolated four-guest regression. tools/guest_suite.py MANIFEST ARCH IMAGE runs the matching Rust test executable from a temporary state disk. Neither starts endurance. All outputs under artifacts/dev.60 are local lab products.

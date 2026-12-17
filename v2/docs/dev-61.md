# dev.61 — wireless packages and cross-version updates

The artifacts in `artifacts/dev.61/` are VM test disks, not production firmware. No v1 files, physical equipment or endurance run are part of this milestone.

## Package verification

The earlier cached index and the newly fetched base index listed iw 6.17-r1 with different package identities (e324d7c6 vs 588caa28). Version strings alone did not identify matching content. tools/verified_radio.sh uses the release key from the SHA-256-pinned builder, HTTPS feeds for its exact target, signed repository indexes and an unprivileged scratch APK transaction with scripts disabled. It transfers the matching indexes and payloads together and leaves the full build's signature checks enabled. Offline rebuilds revalidate the authenticated snapshot. The ABI parser selects only the ABI tag rather than an unrelated package section tag.

Both x86_64 and i686 root filesystems passed the 57 driver and traffic checks plus tools/verify_radio.py: cfg80211, mac80211, mac80211_hwsim, iw, wpad, daemon links, startup files and no baked-in radio keys. Both BIOS and EFI images use those standard root filesystems. No standalone Ubuntu guest is needed for this build.

## Runtime scope

The first disk boot exposed four simulated PHYs without wlan interfaces. tools/vm-fabric creates managed interfaces only when the sysfs path identifies a simulated radio. With the radio profile enabled, the appliance generates local keys; procd starts hostapd on wlan0 and wpa_supplicant on the secondary uplink. The current WAN peer is the fixed VX-ISP test network. tools/wifi_disk.py seeds a profile and creates only the phone and ISP peers inside QEMU. It does not provision physical WiFi cards or real ISP credentials.

## Migration

tools/migrate_vm.py first creates a disposable owner, second station, customer, simulated five-peso receipt, payment batch and paused balance using the dev.60 binary. The signed dev.61 full image is pre-staged on an ext4 state disk. The external VM supervisor checks the upload and requires two healthy candidate boots before promotion. The fixture compares selected records from the old and new SQLite databases, integrity and foreign keys, and the new gateway_versions entry. This is an additive schema-9 migration, not a schema downgrade or remote-server delivery test. The original A slot must remain readable without the new table.

## RC2 qualification

Use **artifacts/dev.61/rc2/**. All four image digests matched SHA256SUMS before the full-disk tests. The results below use the final radio interface filter. Earlier candidate trials and interrupted attempts are excluded. Seven targeted tests per CPU covered port selection, including a renamed wireless interface.

| Target | Signed dev.60 → RC2 promotion | Gateway migration + restart | Failed check + interruption | AP + WAN association |
| --- | --- | --- | --- | --- |
| x86_64 BIOS | Pass | Pass | Pass | WPA2 |
| x86_64 UEFI | Pass | Pass | Pass | WPA3 |
| i686 BIOS | Pass | Pass | Pass | WPA3 |
| i686 UEFI | Pass | Pass | Pass | WPA2 |

- **Signed handoff:** final-trials/*.log records two healthy candidate boots on each target, the selected SQLite record comparisons, integrity, foreign keys and the original slot. These four trials use a locally staged package.
- **Payload:** tools/migrate_payload.py extracts the gateway from each corresponding squashfs image. WSL2 runs dev.60 and then RC2 twice on disposable data (payload.log).
- **Recovery:** tools/firmware_interrupt.py checked previous disk retention and replay refusal after failed readiness and interrupted control (interrupt-recheck.log).
- **Radio:** wifi64.log, wifi32-final.log.retry and *-wifi-uefi.log cover simultaneous phone and ISP association, AP bridge membership and the local bootstrap API.

### Wireless forwarding

Both UEFI guests passed: x86_64 WPA2 (forward3.log) and i686 WPA3 (forward32.log). The test loads only peer fixtures from the disposable state disk. tools/wifi_peer.rs creates independent phone and ISP network namespaces in the guest. tools/wifi-forward moves simulated radios into them. The phone requests an HTTP resource on the ISP side. It receives the captive portal, reaches the test origin with a synthetic three-second paid entry, then sees the portal again after expiry. No wired origin is attached. This checks forwarding and captive enforcement, not a real coin sale, public Internet reachability or RF compatibility.

### HTTPS download, promotion and rollback

tools/firmware_feed.py is an **external VM supervisor** for a stopped lab appliance, not a daemon installed in RC2. The CLI uses only GitHub Releases in evorajhonj/VerizonX. Run `python3 tools/firmware_feed.py ROOT --stopped` with a stopped VM fixture. The latest stable release must include the signed `VerizonX-v2-{arch}-{mode}.vxf` asset, e.g. `VerizonX-v2-i686-bios.vxf`. This does not make a VM image safe for a physical disk.

tools/firmware_feed_test.py used a temporary loopback HTTPS server in WSL2 and x86_64 BIOS QEMU (feed.log). Untrusted TLS and a modified signature were rejected. After the candidate migrated a populated database, a simulated second readiness failure triggered an actual boot of dev.60. The original owner, receipt, batch, paused balance and station fields matched. The same RC2 payload signed with a higher sequence then passed two boots and the data checks. Duplicate downloads did not reinstall. The two sequences are test package numbers, not two different firmware builds. Four separate timer and URL tests used mocked time, not an endurance run.

### Reproduction

With the project QEMU environment configured, run from v2 in Linux. The feed example requires BIOS mode (OVMF unset). For wireless UEFI tests set OVMF to the matching firmware directory and compile the peer for the corresponding musl target.

```sh
d=artifacts/dev.61/rc2
python3 -B tools/firmware_schedule_test.py
env -u OVMF python3 -B tools/firmware_feed_test.py artifacts/dev.60/x86_64-bios.img.gz "$d/x86_64-bios.img.gz"
rustc --edition 2021 --target=x86_64-unknown-linux-musl -C linker=rust-lld -O tools/wifi_peer.rs -o "$d/peer-x86_64"
python3 -B tools/wifi_disk.py "$d/x86_64-uefi.img.gz" wpa2 "$d/peer-x86_64"
```

Still outside this evidence: a hosted release feed, autonomous in-appliance updates, real hardware, physical power cuts and endurance testing.

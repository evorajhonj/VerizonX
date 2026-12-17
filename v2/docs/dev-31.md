# VerizonX v2 · dev.31

[Feature matrix](../FEATURE-MATRIX.md) · [Previous build](dev-30.md)

## Station identity

The owner can rename a station, record a private description, reserve a VLAN number and override the portal title, announcement and accent. A blank override inherits the global setting. The selected station determines the customer theme; this is not automatic per-SSID detection. The portal receives neither the private description nor the management inventory.

Changes require the current station revision and an idle reader. Names must be unique, and VLAN reservations are unique across stations, including disabled ones. IDs 2–4094 are accepted except 15, reserved for management. Clearing the value releases it. A reservation does not tag frames or configure a switch.

## Queue policy

The default remains HTB without additional CAKE queues. The Network form stages a separate versioned `queues.json` on the VM. The boot script and privileged policy helper must both contain the dev.31 changes. Updating just the UI/app on a prior BIOS image does not activate them. The database snapshot does not include this sidecar.

With the profile enabled, each HTB customer class gets a CAKE leaf with its configured directional rate, diffserv4, wash, a 256 KB queue limit, selectable ATM framing and 0–64 bytes of overhead. IPv4 forwarding rules classify up to 32 distinct TCP or UDP ports by outbound destination and inbound source. Priorities are normal, priority, video and bulk. The presets are editable examples; ports alone do not identify applications. Rules do not grant internet access.

## Test coverage

The admin build passed with Chromium fixture checks at 320, 360, 768 and 1280 pixels. These check the VLAN conflict prompt, station save payload and priority preset submission. Local Rust tests passed (62 all-feature, 59 default), Clippy passed with warnings denied, and the two signed lab update bundles passed offline verification. The network-specific test returns early outside an isolated test guest. The initial parallel wrapper returned a nonzero exit despite two success markers. A separate sequential rerun exited zero and passed all 62 tests on both architectures, including guest CAKE attachment and the nftables rules check. See `recheck32.log` and `recheck64.log` in the build directory.

Guest tests run in [the disconnected harness](../tools/guest_suite.py), using a temporary state disk and a test binary, not a flashed release. The queue test checks the generated nftables rules and attaches then removes an HTB/CAKE hierarchy on guest loopback. It does not benchmark live user throughput, measure memory at full load or prove boot-time activation. Still required: full-image boot and rollback, multi-client shaping, VLAN integration, and endurance without a timing gap. Logs: `artifacts/dev.31/`.

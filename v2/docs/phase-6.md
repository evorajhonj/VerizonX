# Phase 6 · Operator controls and boot lab

This is development milestone 6 (2.0.0-dev.6), **not** release stage 6. The [product plan](../../docs/v2/README.md) uses six broader release stages. Work is still directed at stage 2, single-box alpha. A VM boot is not an appliance qualification.

## Policy and recovery

- **Settings** edits the name, accent, plain-text announcement, manual pause switch, per-session pause allowance, portal inactivity timeout and serial timing. Edits are versioned. Saving publishes immediately. A zero pause allowance means unlimited. A zero timeout disables auto-pause (default). A top-up does not reset the allowance until the prior balance reaches zero. Operator pauses and service holds do not consume it. Resume remains available when manual pause is disabled.
- The optional inactivity rule observes **portal polling**, not WiFi association or network traffic. The browser timestamp is persisted at most every 10 seconds, and the gateway checks every five seconds. A suspended browser can pause a connected user. Keep it off unless this behavior is intended. Active reader reservations and outage holds are excluded.
- **Devices** shows browser profiles, not physical hardware identities. The customer page displays a device number. The owner can inspect the latest 50 events per selected device. For recovery, verify the customer's claim independently, pause the source under Customers and open the portal in the replacement browser. Select the paused source and move time to an empty browser seen within two minutes. The move checks both revisions and rejects open reservations. Remaining time and pause usage move once, still paused. Pending coins, receipts, aliases and bandwidth settings stay with their original profiles. The two-IP lab binding is not a roaming solution.
- **Reader** shows counts. Configure debounce (10–100 ms) and quiet gap (150–1000 ms) in Settings with no reservation. Use [non-credit calibration](phase-5.md) first. These settings do not detect voltage or prove pulse accuracy.
- **System** reports gateway uptime, Linux memory, one-minute load, SQLite size, WAN and DNS state. Database checks include SQLite quick check, foreign keys, schema and owner presence.

## Backup and restore

Migration 004 upgrades the v2 database to schema 4. Preserve a separate stopped copy before upgrading. System → Create backup requires an idle reader. It checkpoints paid time, creates a local SQLite snapshot with VACUUM INTO, removes admin logins, checks the copy and displays its SHA-256. Store a protected off-device copy and the original hash separately. Files are **not encrypted**. Local snapshots consume disk space; there is no automatic retention yet.

For trusted, same-version backups only: stop the old instance. Set VX_DATA_HOME to a new existing parent directory without a .verizonx-v2-lab child. The restore command refuses to replace an installation. It verifies the checksum, checks the staged database and publishes the restored file. Start using the same data home, then verify owner access, balances and receipts before returning to service.

~~~bash
export VX_DATA_HOME="$(mktemp -d)"
"$BIN" restore "$SNAPSHOT" "$RECORDED_SHA256"
"$BIN"
~~~

Restoring rolls back **all** data, including voucher use and sales after the snapshot. Do not run both copies or treat this as a merge. Regression test: python3 -B tools/restore_smoke.py "$BIN".

## Boot and update experiments

Use the [build instructions](../README.md) first. Under Linux, run each target with its corresponding pinned 25.12.6 ImageBuilder archive and APK cache, not a v1 firmware image:

~~~bash
bash tools/image.sh 64 "$ARCHIVE64" "$APK_CACHE64"
bash tools/image.sh generic "$ARCHIVE32" "$APK_CACHE32"
python3 tools/boot_vm.py "$BIOS_SQUASHFS_IMG_GZ"
~~~

The builder extracts a new workspace under ~/.cache, adds the static application and procd service and prints the artifact paths. The QEMU smoke test uses a temporary raw copy, no NICs and snapshot mode; it waits for a boot-time loopback API probe. The image is a **VM test fixture**: networking services disabled, no external admin access, temporary /tmp data lost at restart. Never use it for real payments. Persistent storage, physical NIC configuration, protected local enrollment, EFI validation, power-loss recovery and target hardware testing are release blockers.

[OTA preflight](../tools/ota.py) handles app payloads only. Generate a canonical manifest, sign externally with an offline Ed25519 key and check against an independently trusted public key. Example for sequence 6 after sequence 5:

~~~bash
python3 tools/ota.py manifest "$BIN" x86_64 6 > manifest.json
openssl pkeyutl -sign -rawin -inkey "$OFFLINE_KEY" -in manifest.json -out manifest.sig
python3 tools/ota.py verify "$BIN" x86_64 5 --manifest manifest.json --signature manifest.sig --trusted-key "$PUBLIC_KEY"
~~~

The tool checks signature, ELF target, size, SHA-256, schema and increasing sequence. The caller supplies the installed sequence and trust anchor. No download, production signing trust, durable anti-rollback state, activation, A/B slots or automatic rollback is implemented. Do not ship private keys.

## Local VM validation · dev.6

Both SquashFS BIOS targets booted in QEMU TCG with 384 MiB, no NIC and a temporary disk snapshot. Each passed the loopback bootstrap API check after explicitly enabling guest loopback. Verified builds are under the ignored artifacts/dev.6-vm-only directory with SHA256SUMS. These tests do not exercise EFI, persistent appliance storage or physical hardware.

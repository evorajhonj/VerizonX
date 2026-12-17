# Phase 18 · Transaction durability and VM firmware trials

[Feature comparison](feature-comparison.md) · [Previous lab](phase-17.md)

**Qualification build 2.0.0-dev.18. Not a flash release.** Runtime qualification here is x86_64 BIOS on socket-paired QEMU guests. The i686 BIOS and x86_64 UEFI images were built and signed but did not undergo the new full trial. Test key only.

## Recovery boundary

SQLite opens with synchronous EXTRA and a three-second busy timeout. Before migration, reject unsupported newer schemas, quick-check errors and foreign-key violations. Browser registration and its audit event now share a transaction. Existing batch IDs prevent duplicate coin acceptance; settlement includes receipt, spent batches, time, audit and stored command response in one transaction.

A separate disposable database **inside the router VM** accepted five simulated pulses. After all settlement writes, before commit, the harness killed QEMU without syncing that sale. Reboot confirmed no receipt or time and 500 cents of unspent credit. A new reservation settled the balance; submitting the same settlement ID twice produced one receipt and 3,600,000 ms. This does not cover a pulse lost before acceptance, real device write caches or every interruption point.

## Customers and soak

- A temporary router instance in the guest opened 112 TCP sessions on loopback, sending the final HTTP header terminators in a burst. Registration produced 112 cookies; each of two follow-up rounds returned 112 distinct customer IDs. 336 requests total. This tests concurrent HTTP identities, not 112 wireless radios, DHCP leases, sustained paid traffic or simultaneous coin readers.
- The source now returns up to 128 admin client rows, with positive balances first and recent activity next. This report-only fix was made **after** the image build. It passed a separate 128-row regression test. Rebuild before qualifying the fix in a guest.
- Source: 27 all-feature and 25 default Rust tests passed. All-feature Clippy passed with warnings denied. Both image builds passed 57 driver checks and 9 autoload entries.
- Endurance began 2026-12-15 03:02:05 UTC (11:02:05 Manila). **Started, not certified.** A separate emulated phone checks the portal using DNS while the router checks the local bootstrap endpoint. This is a light availability workload, not a 24-hour load of 112 customers. Logs show the first pair and every 60th pair. A probe failure or measured gap over 60 seconds aborts. Host sleep or session termination can invalidate the run.
- Require both final markers: PASS: stability with at least 86400 seconds and PASS: dual boot complete in artifacts/dev.18-VM-only/endurance.log. Do not infer success from time alone.

## Automatic firmware trial

The VM supervisor owns a prepared local VM directory. It watches the serial console for the staged package, stops the active guest, extracts the package from its state disk, verifies the pinned key, manifest, architecture, mode, digest and monotonic sequence, and reserves the sequence before creating a new pair of disks. It probes the candidate twice, checking state mount, database reopen, WAN origin and gateway API. Directory and disk writes are flushed before the active pointer changes. Failed readiness retains the original system and data pair. On supervisor restart, an interrupted trial does not become active. A failed signed sequence must be replaced by a higher one.

- Passed: pre-staged dev.17 → dev.18 BIOS package sequence 19, two boots, B-19 selected and A retained. A separate injected failed readiness test booted A again with its database reopened. Controller-exit and stale-sequence regression tests passed using the earlier sequence 18 fixture.
- Scope: external QEMU supervisor, not a physical bootloader. The isolated test preloaded the package using debugfs; not browser delivery, unattended Internet download or production key management. No automatic downgrade after customers begin writing to an already promoted slot. No retention policy for old image pairs; provision sufficient space. Do not operate the offline controller at the same time.

## Reproduction

From v2, use the private offline QEMU setup described in the lab notes. Do not use physical disks or bridged adapters. Use fresh temporary fixtures. The first command takes a full day; do not launch it twice.

~~~sh
d=artifacts/dev.18-VM-only
a=artifacts/dev.17-VM-only
(cd "$d" && sha256sum -c SHA256SUMS)
VX_SALE_CUT=1 VX_LOAD=1 VX_ROOT_MIB=128 VX_SOAK_SECONDS=86400 python3 -uB tools/router_vm.py "$d/x86_64-bios.img.gz"
python3 -uB tools/firmware_auto_test.py "$a"/*x86_64-BIOS*.gz "$d/x86_64-bios.vxf" "$d/trust.pem"
python3 -uB tools/firmware_auto_test.py "$a"/*x86_64-BIOS*.gz "$d/x86_64-bios.vxf" "$d/trust.pem" --fail-health
python3 -B tools/firmware_interrupt.py "$a"/*x86_64-BIOS*.gz "$a/x86_64-bios.vxf" "$a/trust.pem"
~~~

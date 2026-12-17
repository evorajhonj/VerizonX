# VerizonX v2 · dev.25–28 verification notes

[Matrix](../FEATURE-MATRIX.md) · [Roadmap](../ROADMAP.md)

VM lab only. These are development builds, not production firmware. The test network connects QEMU guests by socket pairs. No real WAN, reader or customer traffic is involved.

## Changes by build

- **dev.25 — Network.** The owner can stage IPv4 host overrides, blocked domains and IPs, protocol/port exceptions and static reservations. Each section accepts up to 32 entries. The VM compiles typed rules at boot rather than inserting user text into shell commands. DHCP reservations must stay within the configured pool and leave the two fixture addresses free. A domain override alone does not grant pre-login access. Exceptions are by destination IP, not by URL or HTTP host.
- **dev.25 — System.** One weekly Manila-time schedule runs a database check, snapshot or idle VM reboot. It records the day before executing, so a skipped or interrupted action is not retried that day. A browser/manual correction changes only the scheduler offset (within one day), not billing time. No system clock or NTP synchronization is implied.
- **dev.26 — Reader.** Default first wait is 15 seconds, extension 30 seconds, maximum hold 120 seconds. Three empty attempts in 300 seconds trigger a 60-second cooldown. Owners can adjust these values except the hard cap. The cooldown no longer ends early when the counting window rolls over. Automatic claiming is off by default; when enabled, a new paid batch must settle and the quiet period must pass. Pending reader input blocks the claim.
- **dev.26 — Customers.** Owners can set a minimum time for manual pause and opt into separate device and redeemed-voucher retention periods (7–3650 days). Cleanup removes eligible aliases and device links or detaches redeemed voucher identity; it is not a financial history purge. Unspent funds, positive points and bans prevent device cleanup. The manual forget operation requires 24 hours of inactivity. Database snapshots are not complete backups of external policy files.
- **dev.27 — Vouchers.** From Vouchers, the owner can exchange whole minutes of unrestricted paused time for a single 24-hour voucher. The device revision and open payment check guard the debit. Used pauses, data quotas, deadlines, caps and penalties are excluded. Remaining milliseconds stay on the original account. Issuance, debit and audit commit together; duplicate codes roll back. The browser previews the code before confirmation. Only its digest is stored. No new cash receipt is generated.
- **dev.27 — Resolver.** Local override domains stay local for other record types as well. This avoids forwarding an AAAA lookup to an absent upstream resolver. The default-resolver VM check requires both the expected HTTP origin body and NXDOMAIN for a blocked domain.

- **dev.28 — Device inventory.** Owner changes require a reason, a current revision and an observed link. Access point labels do not grant free internet, change billing or modify permissions. A new IP keeps the label; a new MAC removes it. Marked devices are exempt from idle-link cleanup. The optional inventory table and voucher lookup index are additive to schema 9.
- **dev.28 — Grant history.** The device view summarizes seven Manila calendar days of coin receipts and linked voucher redemptions. It lists up to 12 recent grants with source, time and station where recorded. Anonymized vouchers cannot be linked. These figures measure credited minutes, not data traffic, elapsed time or unique cash sales.

## Evidence and limits

| Fixture | Result |
| --- | --- |
| dev.25 BIOS with signed dev.26 x86_64 app | App promoted, rebooted and reopened the database. VLAN and untagged HTTPS administration, carrier recovery, virtual serial settlement, rollback fixture, reboot and halt acknowledgments passed. The ROM probes are from dev.25. |
| dev.26 load | The in-guest HTTP probe exercised 112 loopback clients in three rounds. This does not represent 112 independent radios or a 24-hour soak. |
| dev.26 DNS | The initial default-resolver fetch failed. The IPv4-only retry reached the allowed origin; the second DNS question returned REFUSED. This is not a pass for the default resolver. |
| dev.27 exchange | Rust transaction tests cover excessive amounts, stale revisions, duplicate code rollback, duplicate redemption, quota rejection and conservation of time. Chromium with mocked API responses covered preview and confirmation at 320, 360, 768 and 1280 px. |
| dev.27 DHCP | A separate QEMU pool test with a 128-address profile gave three clients distinct leases including 192.0.2.124 for the reserved device. All 12 portal requests succeeded. Direct admin HTTPS was allowed for the configured owner MAC and denied to a second guest. |
| dev.28 source | 53 Rust tests with all features, 51 with default features, Clippy with warnings denied and the production admin build passed. Label lifecycle and Manila midnight boundaries have regression tests. Chromium fixtures passed at 320, 360, 768 and 1280 px, including AP marking and the grant chart. A subsequent signed update trial on the dev.27 x86_64 BIOS base promoted dev.28 and completed both boots. See [dev.29](dev-29.md). |
| dev.27 VM | Passed two x86_64 BIOS boots, default-resolver HTTP access, blocked-name NXDOMAIN, 112 in-guest HTTP clients, database reopening, reboot and halt acknowledgments. The VM profile was seeded, not entered through the browser. The image build reported a GRUB warning about the small BIOS boot partition; UEFI was not qualified in this run. |

Both dev.27 and dev.28 signed app bundles passed offline signature, architecture, schema, tamper and replay tests for x86_64 and i686. The dev.27 BIOS image contains dev.27 code; a dev.28 app bundle alone does not update the boot scripts. Lab signatures are not production credentials.

Local logs are under `artifacts/dev.26/`, `artifacts/dev.27/` and `artifacts/dev.28/`. Browser screenshots are under `artifacts/dev.28-ui/`. Package verification and compilation alone do not establish boot support.

## Remaining release checks

Test DHCP lease renewal and conflicts, denied IP and port forwarding, mixed payment contention during outages, backup restoration of external policy files, updated i686 boot, full OTA rollback and endurance. The matrix tracks additional work, including station firmware and wireless controls. No real-device tests or deployment were performed.

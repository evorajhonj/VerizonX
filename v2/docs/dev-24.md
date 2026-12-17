# VerizonX v2 · dev.24 verification record

[Feature matrix](../FEATURE-MATRIX.md) · [dev.22 base and contracts](dev-22.md)

This is a lab build. Do not flash a PC or netbook from these artifacts. All tests used QEMU or isolated fixtures. v1 has no migration or runtime dependency on this workspace.

## What changed after the base run

- **Sales:** date presets, a per-source/time-sold/day breakdown when the complete result fits one page, and a separate filtered CSV export. The latter runs a single SQLite statement, with a 2,000-row maximum. It refuses oversized queries rather than truncating them. Choose a narrower time range for larger histories. Only settled receipts contribute to revenue. A product here is the actual combination of amount and time sold, not a historical tariff ID.
- **Customers:** grant 1–1,440 minutes to the active, unpaused customer rows shown by the gateway with a current lease. Text search does not narrow this action. The owner confirms the count and provides an audit reason. The server checks each revision, active binding, lease, ban, expiry and open payment, and rejects the entire grant on conflict. Replaying the same request cannot credit a recipient again. Existing expiry and data restrictions stay intact. A grant does not create a receipt. This is not a grant to inactive or merely connected devices.
- **Rates:** individual resets restore ₱1 → 15 min, ₱5 → 60 min, ₱10 → 180 min. Reset sends a versioned rate edit, clearing the selected tier's promotion, data, validity, points and pause overrides. It does not reset global pause rules or station multipliers.

## Evidence by revision

| Revision and test surface | Observed | What this does not prove |
| --- | --- | --- |
| dev.22 rebuilt x86_64 QEMU BIOS, e1000 | 57 driver and traffic-control checks; WAN carrier recovery, management VLAN then direct DHCP, simulated serial reconnect and settlement, scheduled snapshot, rollback fixture, customer/pricing/business probes across boots | Actual USB or wireless hardware; native netbook firmware |
| dev.22 guest power | Unprivileged request acknowledged by the VM policy helper, reboot into changed DHCP profile, DB reopened, second power-off acknowledged and guest exited | A full browser-to-appliance power test; browser confirmation, owner permission and policy IPC were tested separately |
| dev.22 recovery | 112 distinct loopback HTTP sessions, reversible reset and offline snapshot restore retaining pre-restore data | 112 physical clients or a 24-hour run |
| dev.23 and dev.24 source | Filtered export checks confirm a 181-row result and refuse 2,001. Active group credit is atomic and audited, with no sale. | These extras were not part of the dev.22 guest image |
| dev.24 browser fixtures | Four viewport widths; active grant recipient list, confirmed rate reset, filtered CSV content, report reset, theme reuse, hidden portal items, busy station, redacted JSON and power confirmation | A live deployed admin panel |

The initial reboot attempt failed because the old validation compared the running interfaces with the **pending** configuration. The rebuilt helper checks the actual VM and currently active interface names. The harness uses QEMU with no host interfaces and restarts the guest on the same virtual disks. The failed run is not counted.

## Local artifacts

- `artifacts/dev.22-final/guest.log` is the two-boot and restore run. Earlier logs under `dev.22/` include the failed pre-fix attempt.
- `artifacts/dev.24-ui/` holds local browser screenshots. UI fixtures intercept all HTTP requests.
- `artifacts/dev.24/` is for application packages, **not** standalone boot images. Sequence 24, schema 9. The signed applications cannot replace the root policy helper; a compatible base is required. Rebuild matching BIOS/UEFI images before a release trial. Do not use the generated public key as a production trust anchor.

## Remaining work

N-12 access lists and Y-02 clock administration remain unimplemented. Other open areas include end-to-end station firmware and fleet rollout, hardware-specific inputs, QoS and failover, automatic update windows, real network concurrency, endurance and full recovery qualification. The signed catalog is currently restricted to offline report cards. The feature matrix is the detailed backlog. A tested scenario is not a production acceptance certificate.

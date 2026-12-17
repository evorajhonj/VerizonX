# Phase 19 · Customer management

[Matrix](../FEATURE-MATRIX.md) · [Roadmap](../ROADMAP.md) · [Migration](../db/migrations/006_customers.sql) · [Operations](../apps/gateway/src/customers.rs)

Version 2.0.0-dev.19. Development only. The v1 application, physical network and storage are outside this phase.

## Operator workflow

**Customers** searches by customer number, alias, IP and observed MAC. Pause a session here before merging. **Devices** selects the browser record, shows first/last seen, last DHCP observation, current balance, pauses, block reason and the last 50 customer audit records. Select an action, record the reason, review the confirmation. Empty-device recovery is a separate operation from merging.

| Action | Invariants |
|---|---|
| Add or deduct time | 1–43,200 whole minutes per change. No negative balance. Newly granted time starts paused. The correction does not create a cash receipt. |
| Merge | Different IDs, both paused with time. Move the entire source time and used pause count to the destination. Destination remains paused; the source becomes empty. No coin, voucher, account or receipt transfer. Both histories record the same event. |
| Block | Store customer ID and last known lease MAC, if any. Pause remaining time. Refuse customer commands and omit blocked bindings from paid policy refresh. Previously issued guest rules expire within their normal short TTL. |
| Unblock | Remove this customer's restriction, not other restrictions. Do not automatically resume billing. |
| DHCP continuity | Read server-side active lease data and the existing customer cookie. A changed MAC or IP creates a history entry, not a new grant. Conflicting live bindings are refused. A MAC alone never restores time. |

The owner-only controls endpoint accepts action **manage**, client, revision, reason and a nested change (operation adjust/merge/ban/unban). Merge also requires the destination revision. Server transactions reject stale revisions and open coin leases. Finish or cancel insertion before managing that customer. The audit write and account changes commit together. The browser cookie is not physical proof of identity: replacing both the cookie and MAC can create a new customer. Devices sharing an address may be affected by the same block. This is a captive access policy, not AP-level deauthentication.

## Compatibility

SQLite user version 6 adds device_links and restrictions. Existing version 5 databases migrate on open. Offline snapshot validation admits 5 and 6. Preserve the prior image and matching database as a pair; never start an older gateway against the migrated store. Signed artifact manifests now target 6. An older verifier expecting 5 does **not** provide an automatic cross-schema upgrade path. No production OTA release was issued.

## Verification

- 30 all-feature and 28 default Rust tests, Clippy with warnings denied, production TypeScript/Vite build and i686 static VM gateway cross-compile. The new migration test preserved 130,003 milliseconds and three prior pauses across a merge. The controls test rejected an unauthenticated request and stale duplicate adjustment.
- Offline Chromium fixture: 320, 360, 768 and 1280 px. Tested the merge form, confirmation and destination revision payload, dashboard, setup controls and customer portal. No live browser-to-appliance integration implied.
- The isolated x86_64 BIOS fixture uses three QEMU guests on private socket pairs. Customer checks use an independent SQLite file on the router guest and synthetic DHCP observations. No physical WiFi rotation, hardware ban or throughput result is claimed. The load fixture is loopback HTTP, not separate DHCP radios.
- Reproduce with the offline QEMU environment from the lab: VX_CUSTOMERS=1 VX_LOAD=1 VX_ROOT_MIB=128 python3 -uB tools/router_vm.py artifacts/dev.19-VM-only/x86_64-bios.img.gz
- Still open: full network-level rotation and ban verification with independent radios or emulated clients; 32-bit and UEFI reboot tests on this build; the earlier Phase 18 endurance log lacks its final pass marker. No phase-18 24-hour pass is claimed.
- Passed both guest boots: two synthetic devices received 30 and 20 minutes, merged to 50, then a five-minute deduction left 45. A ban persisted through reboot, including denial for a second browser using the same observed MAC. After unblocking, the original customer retained exactly 45 paused minutes and both other records had zero. No sale was created. The 112-session regression also passed.

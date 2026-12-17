# dev.43 — Pass speeds and shared vouchers

## Billing rules

- **Rates:** download and upload are independently set to 128–100,000 kbit/s or 0 to inherit. Named sets retain both fields. Applying an older set defaults to inheritance. A deposit captures the current terms when accepted, not when the customer finishes or reopens the portal.
- **Sessions:** combining credit keeps the lowest nonzero cap in each direction. A reasoned, revision-checked owner edit replaces the current pass caps. Emptying the balance clears the caps, including at expiry. A recovered pass carries its caps. Merging or converting a restricted pass to unrestricted time is rejected.
- **Bandwidth:** the portal reports the lower of pass and device limits before contention. The network supervisor also caps each active participant at its equal pool share. A device exemption removes it from both the divisor and shared cap, **not** from pass or device caps. This is a shared participant budget, not an aggregate WAN ceiling including exempt devices.
- **Vouchers:** each code admits 1–16 different customer records. Each gets a full independent grant, not a fraction of a common wallet. The redemption deadline is measured from issuance. Pass validity starts on redemption and obeys the existing top-up policy; there is no selectable alternative start mode. Customers are ledger identities, not verified people. Another identity can consume another seat.
- **Accounting:** earlier seats have their own receipts. The final seat consumes the original single-use voucher. A fresh repeat request is rejected; an exact command replay returns the prior result. Revocation stops further claims without undoing prior grants. Redemptions carry no cash revenue. Retention can clear customer links without resetting seat use.
- **Compatibility:** additive schema-9 tables. Old builds do not enforce the new tables. Do not downgrade a live database with active restrictions or shared codes. Back up before any migration.

## Verification

- Disconnected QEMU BIOS fixtures: **81 passed, 0 failed on each of i686 and x86_64**. Both guests shut down. The test executable ran on an unchanged base image; this is not a firmware upgrade test.
- WSL2: formatting, Clippy with warnings denied, 75 default tests and 81 all-feature tests passed.
- Ten isolated loopback probes passed for **each** musl binary (i686, x86_64): restore, directory, serial simulator, session, account, claim, satellite, station, operator and [pass](../tools/pass_smoke.py). The pass probe checks named rate restore, invalid seat counts, retry, restart, exhaustion and two non-cash grant records.
- Admin TypeScript and production build passed. Intercepted browser fixtures passed at 320, 360, 768 and 1280 px. These are layout and interaction checks, not live traffic tests.
- Sequence 43 lab app bundles passed offline signature, schema, architecture, tamper and replay checks. The signed lab index passed channel, sequence, tamper and package substitution checks. No installation or publication.
- Not verified: live throughput under contention, real coin readers or network hardware. No endurance test.

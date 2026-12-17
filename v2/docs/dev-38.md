# VerizonX v2 · dev.38

[Feature matrix](../FEATURE-MATRIX.md) · [Previous](dev-35-37.md)

Devices → Session archive scopes the report to the selected device. Session combines settled sales, voucher redemptions and nonfinancial time entries. Owner adjustments, group gifts and reward minutes have separate references and signed durations. Only Sale contributes to gross revenue and cash counts. The report snapshots the resulting balance and applicable deadline for new events. Issued voucher expiry is distinct from pass expiry. Existing receipts remain valid and missing historical terms are not inferred from a current customer balance.

The archive describes credit events, not every connect/disconnect interval. Link anonymization can remove a voucher's device association. Session end reasons and historical backfill remain out of scope for these records.

The mobile navigation is a single section picker. Desktop keeps direct tabs. Annual revenue is grouped by month; shorter windows use daily bars.

Validation: 72 all-feature and 68 default tests, warnings-denied Clippy, 72/72 in each isolated i686 and x86_64 guest, and mocked Chromium at 320, 360, 768 and 1280 px. See artifacts/dev.38. These are functional checks only. Endurance testing is deferred until feature completion.

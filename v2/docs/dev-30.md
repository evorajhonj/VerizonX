# VerizonX v2 · dev.30

[Matrix](../FEATURE-MATRIX.md) · [Roadmap](../ROADMAP.md) · [Previous](dev-29.md)

### Reports

Sales now groups every matching paid receipt by channel, Manila day, product and station, including on later result pages. Products are grouped by credited duration and amount, not current tariff name. The 50 highest-grossing combinations are shown separately; remaining combinations roll up into Other products. Recorded deposits, voucher issues, redemptions and corrections are not new cash sales. The 100-row page and 2,000-row export limits remain. Calendar shortcuts start on Monday, the first day of the month or January 1 in Manila.

### Customer controls

- Points corrections require the device revision, expected balance and reason. Zero changes, overdrafts and stale balances fail. The entry is appended to rewards and audit, without a receipt.
- Top-up validity defaults to the earlier deadline. Per customer the owner can choose the later deadline or add new validity to the existing deadline. Non-expiring top-ups do not erase an existing deadline. The rule applies to both coin settlement and voucher grants. Edit operations alone do not recalculate an active expiry. Device cleanup clears the preference.
- Time and reward balances are still customer-wide. Station-specific points are an earning rule, not separate wallets.

### Station operations

Local rates accept optional base minutes, points and a plain-text note for each of the three existing denominations. Empty values use global settings. The form can copy another station’s local overrides or clear them. A global promotion is applied before the station’s multiplier. Existing saved deposits retain their credited values. Publication rejects open leases and stale rate revisions.

Seller and location are owner-managed labels, not staff logins. Expected cash equals the recorded deposit total less previous collections. This includes unredeemed deposits and simulated inputs in the VM lab. Collection is a full closeout with an expected amount, cumulative total, profile revision and note. Active reservations and stale submissions are rejected. Collection history snapshots seller and location. It does not decrement wallet credit, issue a sale, pay out commissions or measure physical cash. The panel shows the ten most recent collections; station profiles and collection details stay out of the customer picker.

### Verification boundaries

- Local Rust: 59 all-feature tests, 57 default tests, Clippy with warnings denied. The sales regression covers 125 receipts, two Manila dates, pagination and grouping. A station regression checks that the advertised promotional minutes and actual stored time agree.
- The admin production build and Chromium fixtures passed at 320, 360, 768 and 1280 pixels. UI tests use mock API responses. Signed app preflight passed for i686 and x86_64 including modification, wrong-architecture and replay cases. These are not new flash images.
- [Guest runner](../tools/guest_suite.py) uses temporary disks and no network adapters. All 59 tests passed inside both i686 and x86_64 guests (logs: `guest32.log` and `guest64.log`). Its test binary is built from dev.30; the BIOS images are earlier lab fixtures. This checks code running inside the guest, not a full app OTA or physical platform.
- The dev.29 diagnostic endurance process was left running. Its check 360 timestamp was 06:35:16 UTC at elapsed second 1441; check 420 was 07:21:16 UTC at elapsed second 1683. This does not establish uninterrupted operation. Future runs reject wall or elapsed gaps over 60 seconds, backward clocks and divergence between clocks. Four runner tests passed.

Artifacts and logs are local to `artifacts/dev.30/`. External hardware, production deployment and 24-hour release qualification are not claimed.

# Phase 20 · Pricing and customer rewards

[Feature matrix](../FEATURE-MATRIX.md) · [Roadmap](../ROADMAP.md) · [Schema 7](../db/migrations/007_pricing.sql) · [Pricing module](../apps/gateway/src/pricing.rs)

**Scope:** 2.0.0-dev.20, isolated x86 VM lab only. No hardware deployment or real payment processing.

## Admin → Rates

Each existing ₱1, ₱5 or ₱10 tier has a time budget, optional combined upload/download cap (decimal MB), validity hours, manual pause count, pause cost in seconds, points earned per confirmed batch, and a scheduled bonus. Zero removes a tier restriction; the global pause policy still applies. Start times use Manila time. A blank start uses the gateway clock on save. Promotion windows include the start and exclude the end. There is one window per tier, not recurring calendar rules.

An insertion locks the bonus at reservation time, not the last pulse. Rates cannot change during an open reservation. Saved coin batches retain their terms even if a different price is configured before settlement. Validity starts at settlement and runs through pauses and outages. A pass ends at the first of exhausted time, exhausted bytes or wall-clock expiry. Data-only products without any time budget and speed overrides on individual tariffs are not implemented.

Top-ups share a single session. Time and purchased bytes add; the earliest nonzero expiry, smallest nonzero pause allowance, and largest penalty apply to the whole balance. A time-only top-up cannot remove an existing data limit. Operator recovery to an empty customer moves the terms. Merging two restricted balances is rejected rather than stripping restrictions. An operator or automated pause does not incur the voluntary manual-pause penalty. A manual pause that would consume the remaining balance is refused.

## Data accounting

A private nftables table on the QEMU router measures accepted forward traffic after the normal forward filter. Local portal requests are not forwarded. The policy helper returns only bounded samples; the gateway applies per-IP deltas against the previously bound customer. Without a sample the helper is not granted new access for capped clients. The database stores remaining bytes, not packet contents. This is sampled enforcement: traffic between refreshes can overshoot a small cap; a crash may lose the most recent unsampled traffic. This is not a packet-exact production quota.

## Points and wheel

Points are earned on coin settlement, not reservation, cancellation or an unspent batch. The earned amount and receipt commit in one SQLite transaction. Redemption deducts the configured points and adds minutes, never cash revenue. The free wheel is off by default. The operator configures a minimum point balance, two minute prizes, and the top-prize percentage. One spin per browser identity per Manila day; a spin consumes no points. The server selects the prize; the portal animation displays it. The history table enforces the daily uniqueness constraint. Duplicate command IDs replay the previously committed response.

Reward claims wait until any data-capped or validity-limited session ends, and cannot run during insertion or outage. The portal shows only the current customer's latest 30 entries. The admin sees the most recent 30 across customers. The complete ledger persists. Voucher points, manual point adjustments and station-specific settings remain separate backlog items.

## Qualification

- Rust tests cover promotion boundaries, saved batch terms, expiry during a pause and WAN hold, pause penalties, reward eligibility, replay, daily reset, separate revenue and history isolation. Static i686 compilation is not a guest boot.
- Offline Chromium fixtures cover admin rate submission and wheel request payloads at 320, 360, 768 and 1280 px. Screenshots show sample settings, not defaults.
- Schema 7 is forward-only. Preserve a pre-migration snapshot with its matching older image. Prior v6 update verifiers do not accept a v7 package automatically. No cross-version OTA claim.
- The Phase 18 endurance run is still unverified. Keep physical hardware out of these tests.

### Reproduction

From v2 with the offline QEMU environment configured, use disposable disks only:

~~~sh
d=artifacts/dev.20-VM-only
VX_PRICING=1 VX_CUSTOMERS=1 VX_LOAD=1 VX_ROOT_MIB=128 python3 -uB tools/router_vm.py "$d/x86_64-bios.img.gz"
python3 -uB tools/meter_vm.py "$d/x86_64-bios.img.gz"
~~~

## Recorded results · x86_64 BIOS

- 34 all-feature and 32 default Rust tests passed. All-feature Clippy, React production build, offline UI audit and i686 cross-compile passed.
- Both isolated boots passed, including 112 HTTP sessions and the previous customer-management regression. The independent pricing database reopened with 10 points, three ledger entries, one cash receipt and a second same-day spin rejected.
- A separate phone/router/origin fixture started with 1,600 bytes and an hour. Forwarded traffic reached the origin, exhausted the test allowance and returned the phone to the captive portal. The API reported zero bytes and zero time. This fixture seeds a small balance for fast testing; it does not simulate a physical coin reader.
- VM image SHA-256: 2dc45f74b5e185853954eef0929bfd2de80e3f7998c3c9b668c9dde70a2cddc1.

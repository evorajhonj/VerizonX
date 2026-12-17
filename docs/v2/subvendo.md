# Sub-Vendo · v2 local and remote stations

[Plan](README.md) · [Admin ownership](admin-menus.md) · [Rust boundaries](architecture.md) · [Release gates](validation.md)

**Decision:** one gateway owns the database, rates, receipts and internet access. Every install has one built-in station. A paired Sub-Vendo is a remote coin collection point for that same gateway, not another independent billing server.

## Two profiles in the same release plan

| Boundary | Single-box implementation | Multi-station implementation |
| --- | --- | --- |
| Identity | Seed one permanent local station per installation. Give each reader a stable ID, not a USB path. | Enroll additional station IDs and attach readers; renaming never changes identity. |
| Reader interface | Domain receives typed ready, burst, fault and disconnect events through a local adapter. Support a simulated adapter for tests. | Add an authenticated network adapter emitting the same events. A remote unit cannot set price, grant access or write the ledger. |
| Ownership | One active lease per station and reader. Bind the generation to the paying customer, quoted rate version and slot. Resolve the local station on the server. | Validate the requested station against the site. Busy at A must not block station B. A single customer cannot open competing leases. |
| Money | Store a non-null origin station on leases, coin batches, credit entries, orders and receipts. Track redemption separately from issuance. | Sum cash by origin, not current device or redemption site. A moved or retired station retains its ledger history. |
| Rates | The local station uses the default rate set. Snapshot the chosen version at start. | Assign another versioned set per station. No edits to active quotes. |
| Presentation | Omit station selection, filters, seller settings and hardware discovery from the single-box UI. | Show the selector only for multiple eligible stations; a single eligible station is auto-selected. |
| Recovery | Import existing single-box v1 activity under the seeded local ID and reconcile against v1 totals. Quarantine ambiguous imports. | Schema migration adds remote metadata without rewriting balances. Disable the module without deleting recorded sales. |

## Qualification order before accepting remote payments

1. Both 32-bit and 64-bit single-box builds meet the [qualification gates](validation.md), including physical reader, concurrent phone, disk pressure, power interruption, restore and 24-hour soak trials. No unexplained credit variance.
2. Test two **simulated** stations. Run simultaneous inserts, identical local sequence numbers, duplicate deliveries, delayed events after lease turnover, disconnect and restart. Each accepted burst belongs to exactly one origin and one customer.
3. Pilot one **wired LAN** station first. Require per-station enrollment, revocation, version compatibility and durable acknowledgements. Deduplicate by station, reader, boot generation and sequence. Offline stations stop accepting new sales; retain uncertain credit for reconciliation. Never silently transfer it to the next customer.
4. Compare the sum of station receipts with gateway totals, including saved balances and voucher issue versus use. Verify a failed satellite leaves local payments working. Drain outstanding leases before disablement and test rollback with historical reports intact.
5. Only then qualify wireless transports, device-specific firmware updates and seller reporting. Require separate hardware tests; compatibility with existing commercial devices is not assumed.

The local ID and reader boundary reduce later changes. They do not remove the need to design and test a transport protocol, remote power-loss behavior and physical coin acceptance.

# VerizonX v2 · Rust product plan

[Try customer portal](customer-preview.html) · [First boot](admin-preview.html#setup) · [Admin dashboard](admin-preview.html) · [OTA](admin-preview.html#ota) · [Try responsive sales](sales-preview.html) · [Firmware choice](firmware-ota.md) · [Modules](modules.md) · [Comparison scorecard](scorecard.md)

**Phase 1: foundation.** Build in an independent [v2 workspace](../../v2/README.md). React, TypeScript, shadcn/ui, Tailwind and Vite power the admin panel. Rust serves its compiled assets. The lightweight customer portal remains independent. HTML previews are design references, not firmware. No hardware or migration guarantees yet. Keep v1 available until release gates pass.

| Decision | Design |
| --- | --- |
| Build ourselves | Rust services, business rules, UI, templates, JSON contracts, event protocol, database schema, migrations and station protocol. No Python service, FlareWiFi SDK, external hotspot API, vendor themes or binary dependencies from reference images. |
| Reuse deliberately | General-purpose open-source libraries, Linux drivers, SQLite and routing tools. Verify licenses, target compatibility and cost before pinning. Keep the project's GPLv3 policy and third-party notices. |
| Sell WiFi, not a general POS | Coin-operated WiFi and vouchers only. No GCash, online payment processing, PPPoE server, e-loading, PC/phone rental, forced cloud login, licensing service, chat or default free grants. WiFi rewards, marketplace, centralized management and AI/MCP require owner opt-in. |
| Deploy locally | No external fonts, CDN, analytics or cloud account. Customer and operator pages must work without upstream internet. Pause paid use during verified outages under a visible policy. |
| Protect older devices | Same credit, security and recovery guarantees on both architectures. Scale down charts, history and optional workloads, not correctness. |

## Planning documents

1. [Feature register](features.md) — scope, priorities and reference observations.
2. [Rust workspace and runtime](architecture.md) — proposed file tree, boundaries, data ownership and contracts.
3. [Dynamic UI specification](ui.md) — customer journeys, operator navigation and live behavior.
4. [Qualification and migration](validation.md) — netbooks, hardware, fault tests and release gates.

5. [Admin menus and submenus](admin-menus.md) — one home per requirement, with release and permission gates.
6. [Sub-Vendo expansion](subvendo.md) — local, LAN and wireless stations with seller collections and batch updates.

## Current scope for planning

The register groups observed admin capabilities into **51 Base, 41 Extended, 12 Optional and 10 Sub-Vendo requirements**. All 114 are in v2 scope. Profiles control deployment, not whether we plan them. The single-box build is a test milestone, not the full release. Product behavior is informed by observed screens; financial safeguards, validation and the Rust design are independent engineering requirements, not extra feature counts.

## Engineering outcomes

- **Explain every peso.** A receipt traces a coin burst through pending credit, sale, granted time and applied access. A dispute can be resolved without editing SQL.
- **Protect the current payer.** Use an exclusive lease, a busy message, limited empty attempts and visible cooldown. No FIFO queue is promised. No empty-click loop and no reassignment of someone else's money.
- **No charging for a broken gateway.** Distinguish WiFi departure, ISP failure, reboot and access-rule failure. Show the operator which stopped the timer.
- **Change the portal without flashing.** Draft, preview on a phone, publish and undo locally. The default customer path remains uncluttered.
- **Prove it runs on a netbook.** Publish measured client loads, memory and coin accuracy per tested device, not an unlimited-users promise.

## Integration order

| Stage | Deliverable | Exit condition |
| --- | --- | --- |
| 1a · Foundation | Build React admin and Rust HTTP + SQLite + SSE with a simulated reader for both Linux musl targets | Boot candidate images; measure idle, reconnect and storage behavior before choosing dependencies. |
| 1b · Integration prototype | One slot, one rate, two phones, receipt, countdown, pause and admin timeline | Simultaneous starts, duplicate Done, disconnect and restart pass with no duplicate grants. |
| 2 · single-box alpha | All Base rows in the register and v1 import rehearsal | Real serial, access and accounting agree; owner can recover a backup offline. |
| 3 · single-box qualification | Hardware soak, signed upgrade, rollback, UI accessibility and recovery drills | Each advertised image passes its own matrix; unresolved payment discrepancies block release. |
| 4 · operator expansion | Integrate Extended and Optional groups, controller, marketplace, rewards, AI/MCP and OTA | Each module has a storage budget, off switch, migration and failure test. |
| 5 · Sub-Vendo pilot | Integrate LAN and wireless stations, sellers and per-board updates | Pass the [station gate](subvendo.md) before opening satellite payments. |
| 6 · v2 candidate | Validate all enabled profiles, including module and station rollback | Report supported configurations and [measured outcomes](scorecard.md); label unverified combinations. |

**Decisions before implementation:** obtain the oldest actual netbook's CPU model, RAM and boot mode; confirm save-credit and expiry policies; select the first sales profile and maximum customer load for physical trials. Proposed defaults are one wired reader, time-only rates, no promotional grants and a 10-client netbook trial. Do not require those answers to review the design.

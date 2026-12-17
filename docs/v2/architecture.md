# Rust workspace and runtime

[Plan](README.md) · [UI](ui.md) · [Validation](validation.md)

Proposed new subtree alongside the unchanged v1 Go application. No Rust scaffolding in the planning commit. Keep extraction folders, production databases, credentials, signing keys and generated images outside version control.

## Proposed file tree

```text
v2/
  Cargo.toml                    workspace, shared dependency policy, release profiles
  Cargo.lock                    reproducible application dependency graph
  rust-toolchain.toml           tested compiler and targets
  .cargo/config.toml            target linker configuration, no native CPU assumptions
  apps/
    gateway/src/
      main.rs                   composition, shutdown, health
      config.rs                 typed settings and validated defaults
      jobs.rs                   bounded background jobs
    net-helper/src/
      main.rs                   restricted privileged local service
      policy.rs                 validate supported network and power operations
    controller/src/             separate owner-hosted multi-site service
    update-agent/src/           trusted package staging and boot health checks
    mcp/src/                    optional read-only reporting bridge
    vxctl/src/
      main.rs                   offline import, backup checks, owner recovery
    simulator/src/
      main.rs                   development-only virtual reader, clock, uplink, clients
  crates/
    domain/src/
      money.rs                  integer centavos and checked arithmetic
      pricing.rs                versioned rate calculator
      slot.rs                   reservation and cancellation states
      credit.rs                 pending credit, settlement and reversals
      session.rs                remaining time, expiry and suspension reasons
      voucher.rs                issuance and redemption rules
    application/src/
      commands.rs               transactions and idempotency
      queries.rs                read models for customer, staff and reports
      reconcile.rs              recover interrupted work and access rules
      ports.rs                  station-aware reader, storage, clock and network interfaces
    storage/src/
      sqlite.rs                 bounded connections, transaction policy
      journal.rs                financial records and pending deliveries
      migrations.rs             schema version and integrity checks
      import_v1.rs              read-only legacy adapter
    hardware/src/
      serial.rs                 CP2102 adapter
      burst.rs                  framing, calibration and late-event handling
      station.rs                station ID, authenticated LAN/WiFi adapters and replay protection
    network/src/
      interfaces.rs             stable NIC roles and link state
      access.rs                 desired vs observed authorization
      shaping.rs                directional limits and counters
      reachability.rs           departure vs WAN failure
    web/src/
      customer.rs               customer routes and view models
      admin.rs                  operator routes and permissions
      events.rs                 filtered snapshots and deltas
      auth.rs                   enrollment, sessions and protection
      theme.rs                  validated theme data, preview and publication
    extensions/src/             module registry, capability checks, package validation
    control/src/                gateway trust, sync and site policy revisions
    rewards/src/                WiFi points, prize eligibility and grant journal
    maintenance/src/
      backup.rs                 consistent export and restore staging
      update.rs                 signed manifests and compatibility policy
      diagnostics.rs            redaction and health records
  ui/
    admin/                      React + TypeScript + Vite
      components.json           shadcn/ui configuration
      src/
        components/ui/          local shadcn/ui primitives
        lib/                    shared client utilities
        main.tsx                application entry
      dist/                     generated assets, excluded from Git
    customer/                   separate HTML, CSS and small JS modules
    locales/                    en, fil
    themes/default/             manifest and fallback values
  db/
    migrations/                 numbered SQL, immutable after release
    fixtures/                   synthetic scenarios only
  stations/                     original remote board builds and OTA profiles
  contracts/                    versioned JSON schemas, event catalog, helper messages
  platform/
    openwrt/                    image profiles, init services, device permissions
    targets/                    i686 and x86_64 toolchain definitions
  tests/
    stations/                     original remote board builds and OTA profiles
  contracts/                  permission and wire format tests
    scenarios/                  concurrency, outages and recovery
    migration/                  anonymized v1 fixture expectations
    browser/                    captive browser and admin journeys
    hardware/                   bench protocols and result schemas
  tools/                        build, size checks, SBOM and packaging
```

## Execution model

```mermaid
flowchart LR
  C[Customer browser] --> W[Rust web layer]
  O[Operator browser] --> W
  W --> A[Application commands and queries]
  R[Reader] --> A
  A --> D[Pure domain rules]
  A --> S[(SQLite writer)]
  S --> Q[Committed event outbox]
  Q --> E[Filtered live events]
  E --> W
  Q --> N[Access reconciliation]
  N --> H[Local privileged helper]
  H --> G[Gateway rules and counters]
  G --> N
```

**Stack:** Rust, Tokio, Axum, Serde, rusqlite and SQLite. Admin: React, TypeScript, Vite, shadcn/ui, Tailwind CSS, Lucide and TanStack Query. Add TanStack Table and Recharts with the sales module, loaded only there. Build the admin bundle first and embed it for offline delivery. Node is a build tool only. Keep the public portal independent of the React runtime. No Python, PHP or external hotspot SDK on the device.

**Ownership:** domain has no network, filesystem or clock calls. Inject a clock for deterministic tests. Gateway runs unprivileged with narrowly assigned serial access. Restrict network changes and confirmed power actions to a peer-checked local helper with typed messages, not shell strings. Keep update installation under a separate trusted supervisor. Use built-in modules plus the isolated [module contract](modules.md) and [signed updater](firmware-ota.md). No uploaded executable code.

## State and money

- Persist integer centavos, signed 64-bit counters with explicit limits, UTC timestamps and remaining seconds. Convert to site time for reports. Use monotonic time for elapsed durations within a boot. Prevent clock correction from minting or erasing credit.
- Logical records: sites, stations, operators, devices, readers, rate_versions, slot_leases, coin_batches, credit_entries, orders, receipts, sessions, access_intents, voucher_batches, voucher_uses, audit_events, outbox, themes and schema_history. Index current leases, unprocessed events, expiry and report time ranges.
- Seed a single local station. Scope credit and leases by origin as defined in the [Sub-Vendo boundary](subvendo.md). A slot has one live lease. Acquire by conditional write, never check-then-create. Bind a lease generation to a device proof and rate version. Repeated starts return the current lease. A spectator gets only availability, never owner identity.
- Counting starts only after reader readiness. Separate time to first coin from paid inactivity and maximum reservation. Empty attempts alone accrue cooldown. Proposed test values: 15 seconds to first coin, 30 seconds after a burst, 3 empty starts in 5 minutes then 60 seconds cooldown. Tune at the bench, show policy before activation and handle users behind shared IPs.
- Close with a measured quiet interval before changing ownership. Uncertain pulses go to review, not the next phone. Durable batch IDs prevent replay of accepted events. A raw serial signal lost before persistence cannot be recreated by software; use a physical sales interlock where available and document limits.
- Commit captured credit before confirming it. On Done, consume confirmed credit, write the receipt, grant or extend entitlement and enqueue desired access **in one transaction**. Unspent value stays attributable. Repeated commands return the original result. Corrections append compensating entries instead of rewriting history.
- Payment does not prove network access. Start charging only after applied access is observed. A failure preserves paid value and schedules reconciliation. Keep manual pause, uplink loss and operator suspension independent so clearing one cannot override another. Revoke expired access with independently expiring gateway rules.
- On restart reconcile unfinished orders, lease generations, intended access and actual rules before reopening sales. Checkpoint remaining time in bounded batches; measure maximum restored time after power loss. Never deduct unknown downtime by default.

## Original interface contract

| Boundary | Inputs | Return or delivery |
| --- | --- | --- |
| Customer snapshot | Current device proof | Its own rates, session, lease, balance, revision and server time |
| Reserve / finish / cancel | Authorized station and slot, expected revision, operation ID and proof | Lease or receipt, or typed busy, cooldown, offline or conflict result |
| Pause / resume / redeem | Entitlement or voucher reference and operation ID | New snapshot, pending access or actionable rejection |
| Operator query | Role, filter, cursor and bounded page size | Redacted rows, revision and aggregate totals |
| Operator change | Permission, expected revision, reason, confirmation for sensitive actions | Audit ID and applied or pending result |
| Event stream | Authorized scope and last revision | Snapshot then ordered deltas; gap triggers fresh snapshot |

Use independent versioned namespaces for customer and management requests. Reads are safe; mutations require POST or another explicit write method, origin checks, CSRF protection and an idempotency key scoped to actor and request body. Reject key reuse with different input. Authorize every stream and disconnect expired sessions. Do not use MAC or IP alone as account proof. Design management access for a trusted local network with authenticated encrypted transport. Keep secrets out of URLs, logs, exports and public views.

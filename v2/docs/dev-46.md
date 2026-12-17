# dev.46 — Hotspot diagnostics

The owner dashboard reports the kernel release alongside hardware model and architecture. **System → Network diagnostics** shows WAN and DNS states, whether access rules were applied, the hold state and up to 128 leased clients. The device view remains the source of countdown, grant, expiry and pause information.

The neighbor list is passive. A MAC appears only for a complete entry in the gateway's IPv4 cache on vxlan0 with the same IP as a current hotspot lease. Entries on other interfaces, malformed addresses and unrelated IPs are ignored. A cached observation may be stale; it does not authenticate a customer or demonstrate radio presence. Linked means a portal binding exists. Applied is a gateway status flag, not an individual traffic test.

Non-router runs omit the neighbor list. Missing kernel or cache information is shown as unavailable. The redacted download continues to use an explicit field list and excludes neighbor names and addresses.

## Evidence

- The lease filter test includes a current client, wrong interface, incomplete cache record, invalid MAC and unrelated address. The operator probe checks the kernel field and that a non-router process returns no neighbors.
- The UI fixture opens the diagnostics section at 320, 360, 768 and 1280 px. The admin build, Clippy with warnings denied, 79 default and 85 all-feature tests passed in WSL2.
- The lab-only application packages and signed index passed architecture, schema, signature, substitution, tamper, sequence and checksum checks. Nothing was installed or published. See [upgrade limitations](dev-44-45.md) before using a ledger from a newer build.
- Both disconnected BIOS guests passed 85 tests each and shut down successfully. Ten functional probes passed per release binary.
- No endurance run or physical test. No claim of physical driver support or firmware deployment.

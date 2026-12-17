# VerizonX v2 · dev.29

[Feature matrix](../FEATURE-MATRIX.md) · [Roadmap](../ROADMAP.md) · [Previous build notes](dev-27.md)

## Device administration

Customers can be filtered by guest, member, subscriber or infrastructure. Member and subscriber are owner-assigned WiFi labels, not subscriptions, separate credentials or a new billing system. Device actions require a current revision, owner access, a reason and no open payment for the client. A role change does not change purchased time. Retention skips named membership records. A customer must return to guest before being marked as an access point or forgotten.

Expiry replaces the current session deadline with 1–8760 hours from the operation, or zero to remove it. It never creates time. A deadline can end a paused balance. The pause cap is 1–100, or zero to inherit policy. Prior pauses remain counted, and the global limit still applies. Individual bandwidth controls remain in Network.

## Portal settings

The editor accepts one banner per line, up to six. The admin parses the restricted markup into text, tag, text color and alignment. The gateway accepts structured values only. The portal builds elements with textContent; no uploaded document, script, external style or media is executed. Example:

```html
<strong style="color:#5134bb;text-align:center">Welcome</strong>
<em style="color:#242142;text-align:left">Weekend WiFi rates</em>
```

Banners rotate every eight seconds. Optional tones use the browser audio API after the customer initiates a purchase. The text countdown remains available if audio is unavailable. Saved browser themes include the banner draft and sound preference. Active settings commit with the settings revision and audit entry in SQLite. The new tables are additive to schema 9.

## Evidence

- **dev.28 on dev.27 BIOS, x86_64:** signed app promotion, database reopen, WAN recovery, both admin network modes, default DNS, blocked name, pre-login HTTP, reboot and halt acknowledgments passed. The 112-client loopback test and helper probes run from the base image. They do not independently validate each new app endpoint.
- **dev.29:** 55 all-feature and 53 default Rust tests passed. Clippy with warnings denied and the production admin build passed. Mocked Chromium workflows at 320, 360, 768 and 1280 pixels covered membership and session action payloads, banner preview, invalid markup rejection, discard and theme restoration, and customer rendering. Sound output and physical readers are not verified.
- **Signed app preflight:** i686 and x86_64 sequence 29 passed signature, schema, target, tamper and replay checks. No i686 guest boot is claimed. The BIOS base in the update test directory is a hard link to the dev.27 image, not a new flash image.

## Endurance status

**Continuity not established.** Between checks 360 and 420 the wall timestamps advanced by 2,760 seconds, but elapsed test time advanced by only 242 seconds. The original process cannot establish continuous uptime, even if its final marker reports success. See [dev.30](dev-30.md).

The first transient user unit stopped during initial boot when its WSL session ended. It did not pass. The retry uses [tools/endurance.sh](../tools/endurance.sh) in a dedicated WSL process with an exclusive lock. Check the most recent START block. It uses three QEMU guests connected only by socket pairs and a disposable state disk. Local log: `artifacts/dev.29/soak.log`. The 86,400-second timer starts only at **BEGIN soak**, after the second boot. A heartbeat is not a pass. Require **PASS: stability** with at least 86,400 seconds and **PASS: x86_64 reboot complete**. Sleep, WSL termination, a missed probe or a gap over 60 seconds can invalidate the run. The retry times out after 26 hours. Check EXIT 0 as well as the two PASS markers. No auto-restart or persistent service was installed.

Open: real guest profile editing, audio verification, station firmware, physical qualification, network policy coverage and all other non-verified matrix groups. This is not release approval.

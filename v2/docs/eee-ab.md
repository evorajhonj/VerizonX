# VerizonX v2 · Eee i686 BIOS A/B test

## Build 69: no minimum owner password length

Blank passwords are rejected. The factory login remains first-use only.

## Build 68: local maintenance (untested)

On a private, isolated network only, open http://10.0.0.1/admin/ and
enter the displayed phone IP on the Eee keyboard followed by Enter.
The local console grants that DHCP address ten minutes. Continue in
the browser. This HTTP path is **unencrypted**: do not use on public
WiFi. Sign out, type OFF and press Enter before reconnecting customers.
This option does not isolate the network for you.

On a blank unit admin / admin is only the factory setup step. Set a
non-blank permanent password to create the owner. Existing owners
must use their existing credentials. Private mode is not password recovery.
HTTPS remains available for existing owners; no certificate is offered
for download on the HTTP entry page. The following build notes are historical.

## Build 67: mobile admin before payment

From the hotspot LAN open http://10.0.0.1/admin/ in a regular browser.
The public entry page needs no coins, WAN, customer session or admin cookie.
It cannot accept credentials or issue commands. Open secure admin uses HTTPS.
The OS may still show its own captive network notification.

For an owner phone that does not trust the appliance, use a private, isolated
connection to obtain /admin/verizonx.crt. Never trust a file just because a
hotspot page offers it. Compare its entire SHA-256 with Admin CA SHA256 on
the physical appliance display before installation. On Windows use
`Get-FileHash .\VerizonX.crt -Algorithm SHA256` and transfer that same
verified file to the phone over a trusted connection. If the values differ,
do not install or enter a password. Never install on customer devices.
Trusting a root affects more than this site. Use the phone's certificate
settings; remove obsolete roots when changing hardware or retiring the site.

A per-address private issuer signs one server certificate. Its signing key
is not written to disk. Only the public root is served by the LAN endpoint.
The existing direct management identity is unchanged. Re-verify after a
fresh install, subnet change, or renewal (on restart after 775 days).
Admin sign-in still requires the owner account, and first enrollment is
restricted to a private connection. No changes to internet forwarding.

## Build 66: single main vendo

Use the signed build 66 .vxb via System > Updates on build 64 or later.
Back up first, stage, and restart. For fresh installations use the main66
disk image on a spare drive. The image erases the target.

No station picker, extra coin boxes, remote reader pairing, or reader OTA.
The appliance stops listening on port 8790. It uses the main USB reader.
On startup it disables additional stations, moves customers and unspent
non-void deposits to the main reader, and retains historical sales.
Separate station balances are no longer available. Do not install this
single-vendo image on a live multi-vendo site. Older schema and development
fixtures are retained for compatibility.

## Build 65: Insert Coin recovery

On build 64 use System > Updates > Offline firmware upload with the signed
VerizonX-v2-eee-i686.vxb from build 65. Back up first. Restart after staging.
No DHCP pool or reader changes are required.

All DHCP pool addresses now accept real client MACs. A reservation retries
a temporary missing lease using the same request ID. No payments are retried.
Switching from the captive window to a browser can replace an empty binding;
use the original browser for active time, saved coins, or recent attempts.

## Build 64: private first login and offline updates

Fresh Eee install: use VerizonX-eee-i686-plug64.img.gz on a spare disk only.
Keep the public AP disconnected. Connect one admin computer directly to the
USB LAN adapter using DHCP. Within ten minutes of boot open https://10.0.0.1/admin/
and create a username and password (15 characters minimum). The shared endpoint
requires the browser to be the sole DHCP lease. If necessary reboot privately
and reconnect. This is first-claim enrollment: anyone alone on the LAN during
that window could become owner. Only attach the AP after setting the password.
Existing owners keep their login. Local development still uses enrollment.txt.

One CP210x with factory serial settings and 1/5/10 pulse mapping enables
PROMAX 9600 billing after enrollment. Saved overrides remain authoritative.
Verify actual denominations before collecting money. Billing requires an
active coin reservation and WAN checks. No SET output is driven automatically;
the acceptor can still physically swallow coins without a gate.

System > Updates > Offline firmware upload accepts a signed Eee A/B .vxb
(up to 32 MiB) without WAN. Back up first, confirm staging, then restart.
Do not upload a disk image or flash a .vxb. Earlier versions without this
control cannot bootstrap offline upload from a file in their admin UI.

For a fresh management login VM test set VX_FIRST_SETUP=1 instead of
VX_SHARED_TEST=1 in the WAN test below.

## Build 63: automatic WAN recovery

The wired profile watches vxwan0 carrier, clears the old lease on disconnect,
and restarts a single DHCP client when the cable returns. After 20 seconds
without an address and default route it retries with the alternate broadcast
setting. No modem IP or static address is assumed. Look for the gateway, no
offer, cable, or overlap indication on tty1. A WAN lease alone does not lift
billing protection: reachability, DNS and policy checks still apply.

Build with tools/build-ab.sh candidate using the deployment key, never the lab key.
Run tools/ab_panel.py with VX_WAN_TEST=1, VX_SHARED_TEST=1 and VX_MONITOR_TEST=1
to simulate a 192.168.254.254 upstream and disconnect/reconnect it in QEMU.
The .img.gz is a destructive whole-drive image. The signed .vxb is for the
existing A/B updater only. An offline gateway cannot fetch a GitHub release.

## Shared portal address (new builds only)

On an isolated LAN with DHCP, browse to http://10.0.0.1/ for customers or
https://10.0.0.1/admin/ for management (replace the IP if configured).
Since build 67 the HTTP /admin entry links to HTTPS without forcing a redirect. The device certificate is
locally issued; verify it on a trusted cable before using a shared network.
Every client in the configured LAN pool can reach login. Enroll privately
before attaching customers. The old direct management endpoint remains for recovery.

Run the monitor test with VX_SHARED_TEST=1 as well as VX_MONITOR_TEST=1
to check portless HTTP, the mobile admin entry, login and authenticated logs.
Online checks target the stable GitHub release; offline uploads require the same signing key.
Staging is not installation: restart during downtime and verify the active build.

## Local hardware monitor

The stable-channel candidate `artifacts/eee/VerizonX-eee-ab-monitor.img.gz` adds
a supervised status screen on tty1. It does not change the existing test release.
Use a spare disk only. The older image needs both Ethernet adapters before boot.

The screen refreshes every three seconds. With the default port roles, connect
the UE306 when prompted. During initial startup VerizonX retries the port check
automatically. A detected adapter is not necessarily linked; a link does not
guarantee a WAN address or internet access. USB serial detection identifies
the adapter, not coin pulses. Listening means the local TCP socket is open.

The six newest events appear on screen. The authenticated System Log reads
up to 64 hardware events from RAM, cleared on reboot. Build 64 does not display an enrollment code.

VM check: set `VX_MONITOR_TEST=1` when running `tools/ab_panel.py` in the Eee
test environment. It connects a virtual USB LAN adapter late and verifies
hardware events via the signed-in browser with an emulated FTDI adapter.

## Choose the correct image

- `artifacts/eee/VerizonX-eee-ab-test-channel.img.gz`: isolated test only.
  Its built-in GitHub client is pinned to [test release 62](https://github.com/evorajhonj/VerizonX/releases/tag/v2.0.0-ab-test.62).
  It uses a lab public key, not the deployment key. Do not deploy to paying customers.
- `artifacts/eee/VerizonX-eee-ab.img.gz`: stable-channel **candidate** for the latest public
  release. Does not accept the lab key. No stable A/B update published.
- A .vxb file is not a disk image. Never write it directly to a disk.
  Single-slot images and v1 cannot install these updates. A one-time A/B install is required.
  Do not overwrite an existing installation. Automated migration from older layouts is not included.

For a bench check, verify the matching .sha256, write the whole test-channel
image to a spare drive (1 GB or larger) and follow the [wired setup](eee-1000ha.md).
Disconnect the original disk and any duplicate A/B media before boot.
Use only synthetic test records. Record the initial values and export a backup.
Check clock, DNS and WAN. Select **System → Updates → Check and stage update**.
After verification, restart in a maintenance window, with no active sales.
Allow automatic restarts for installation, trial and normal boot. Verify the
active build and the original records before allowing any customers.
If a hard hang prevents restart, a power cycle may be needed to return to the
previous selection. No hardware watchdog has been qualified on the Eee.

## Disk contract (753 MiB; fixed MBR, legacy BIOS only)

| Partition | Role | Installer writes |
| --- | --- | --- |
| 1 | 48 MiB boot filesystem, GRUB, two kernel files, signed sequence floor | inactive kernel, floor and boot choices only |
| 2 | 96 MiB system A, SquashFS and disposable overlay | only while B runs |
| 3 | 96 MiB system B, SquashFS and disposable overlay | only while A runs |
| 4 | 512 MiB persistent ext4 | live state plus a temporary trial copy |

The boot service derives the disk from /rom, checks partition geometry and
mount identities, rechecks the Ed25519 signature, schema, product, hashes,
size and sequence, then verifies the inactive kernel and root readback.
No update writes a new MBR, bootloader, active system partition or data image.
The kernel, drivers, OS, gateway and both UIs ship together; no .vxu overlay
can shadow the new gateway in this profile.

GRUB consumes the one-use trial *before* starting its kernel. A trial gets a copy of
the live directory, including the account DB and TLS identity. Inbound access
is blocked and the reader is not started in managed billing mode. Local admin
bootstrap and portal listener must both respond for 12 consecutive checks before
the permanent choice changes. Failure returns to the old slot on restart;
kernel panic is configured to reboot. A power cut after the flag is consumed
also returns to the old slot unless the health checks already committed.
The original live directory stays on partition 4. No stale database snapshot
is restored over it. This does not protect against disk failure, incompatible
future software or defects appearing after commit. Keep independent backups.
Only release backward-compatible schema-9 builds; after a failed trial, use
a new, strictly higher sequence.

## Release and verification

Only the .vxb and SHA256SUMS were uploaded as a prerelease. No branch updates.
The GitHub tag identifies the asset, not a v2 source checkout. The same
Linux 6.12.112 version was repackaged for the test. This exercises replacement
of both kernel and root, not a kernel-version transition. The signer checks
the embedded key, sequence and version-matched atl1e, ax88179_178a, cp210x,
ch341, pl2303 and ftdi_sio modules. Use a matched kernel and root from one build.

The live test runs the Rust download function from WSL against the public
prerelease and checks the byte-for-byte result. The test harness places those
bytes in the staging location of an isolated disposable QEMU disk. There is
no live internet access in the guest. See artifacts/eee/github-prerelease.log
and ab-{live,failure,interrupt}-{0,1,2}.log. A forced negative health
decision is injected only in a local fixture. The interruption test stops
QEMU after GRUB consumes its trial flag. Boot checks include admin HTTPS,
SQLite integrity, foreign keys, owner, paused paid time, receipt, voucher,
tariff and a separate file. Physical Eee boot, real coin accounting and a
single end-to-end on-device download remain outstanding.

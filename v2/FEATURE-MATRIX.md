# VerizonX v2 feature matrix

[Eee hardware status service](docs/eee-ab.md#local-hardware-monitor) · Y-08/Y-10: missing USB Ethernet, late attachment, virtual FTDI and authenticated Syslog events verified in i686 QEMU. Physical adapters and coin pulses remain unverified.

[Eee BIOS A/B full firmware](docs/eee-ab.md) — GitHub prerelease 62 fetched and verified by the Rust client. QEMU passed full kernel/root replacement, failed health rollback, GRUB handoff interruption and synthetic data checks. Same kernel version; physical qualification pending. [Single-slot app updater](docs/eee-ota.md) remains a separate profile.

[dev.60 · Appliance integration and native ESP32](docs/dev-60.md) · VM builds only. UEFI and Xtensa tested. [Radio VM and test boundaries](docs/dev-60-vm.md). [HTTPS and A/B qualification](docs/dev-60-qualification.md). [dev.61 · Standard WiFi images and migration](docs/dev-61.md). No hardware or endurance qualification.

[Roadmap](ROADMAP.md) · [Comparison by firmware](docs/feature-comparison.md) · [Phase 19](docs/phase-19.md)

[dev.59 · VM networking, radios and stations](docs/dev-59.md) · [dev.54–57 · Admission, coin tiers and firmware trials](docs/dev-54-57.md) · [dev.51–53 · Recovery, readers and network profiles](docs/dev-51-53.md) · [dev.49–50 · Operator access, logs and gateway enrollment](docs/dev-49-50.md) · [dev.47–48 · Station wallets, outage windows and portal](docs/dev-47-48.md) · [dev.46 · Diagnostics](docs/dev-46.md) · [dev.44–45 · Sessions, vouchers and VM checks](docs/dev-44-45.md) · [dev.43 · Pass speeds and shared vouchers](docs/dev-43.md) · [dev.41–42 · Customers, reader and backups](docs/dev-41-42.md) · [dev.40 · Stations, portal and reporting](docs/dev-40.md) · [dev.39 · Serial calibration and payment windows](docs/dev-39.md) · [dev.38 · Session reporting](docs/dev-38.md) · [dev.35–37 · Customers, pauses and portal](docs/dev-35-37.md) · [dev.34 · Accounts, dashboard and cleanup](docs/dev-34.md) · [dev.33 · Gateway keys and live audit](docs/dev-33.md) · [dev.32 · Voucher studio and test evidence](docs/dev-32.md) · [dev.31 · Station identity and queue rules](docs/dev-31.md) · [dev.30 · Sales, stations and session controls](docs/dev-30.md) · [dev.29 results](docs/dev-29.md) · [dev.25–28 results](docs/dev-27.md) · [dev.24 results](docs/dev-24.md) · [dev.22 implementation and test boundaries](docs/dev-22.md) · [dev.21 scope and remaining gates](docs/phases-21-32.md) · VM evidence only.

114 deduplicated reference groups. **dev.61 snapshot:** 114 VM tested, 0 partial, 0 in progress, 0 planned. These are counts of groups, not a completion percentage. VM tested means the listed scenario passed, not physical qualification. A row may cover several related operations. Evidence is a UI observation, not a runtime claim. L = LPB 1.1.7.5; K = KitiFi 2.1 stable; T = TarakiFi 1.8.37; A = Adopisoft 6 beta.15; ~A = module vocabulary; I = KitiFi 2.0.12.115 portal only. The raw controls and private inventories stay outside distribution.

Partial = some functionality exists, requirements remain. Planned = not verified as delivered. In progress = current slice, not full parity. P0 = base or safety gate, P1 = extended or satellite, P2 = optional. Phase means target for remaining work. Each check also inherits the phase acceptance gate.


**Release gate remains closed.** The 114 groups count cumulative VM scenarios, not integrations. Wired policy now boots inside the VM appliance. Both UEFI architectures booted and answered the loopback API. The dev.61 standard disks include verified radio packages on both CPU targets. Radio tests are limited to simulated devices. Xtensa HTTPS pairing and signed OTA passed over an encrypted UART tunnel. All four signed dev.60 → final RC2 disk migrations passed. The external VM supervisor also passed loopback HTTPS delivery and populated fallback on x86_64 BIOS. [VM results and limitations](docs/dev-61.md). No endurance run.

## Dashboard

| ID | Menu | Requirement | Evidence | State | Priority | Phase | Verification |
|---|---|---|---|---|---|---|---|
| D-01 | Overview | Sales totals by day, week, month and year; revenue trend and channel breakdown | L main; T dashboard | VM tested | P0 | 26 | Manila periods, settlement totals and channel groups; zero-filled trends and monthly year view checked separately in Chromium |
| D-02 | Overview | Recent transactions with type, amount, minutes and reference | T dashboard | VM tested | P0 | 26 | Five recent paid transactions with channel, reference, amount and time; paginated receipt aggregates |
| D-03 | Overview | Live uplink and interface throughput, totals and history graph | L main, tools/realtime-graph; T _wan_traffic | VM tested | P0 | 26 | Interface rates and totals; saved five-minute deltas, reset handling and expiry tested with synthetic timestamps |
| D-04 | Overview | System status: uptime, temperature where available, server and coin reader state | L main; T dashboard | VM tested | P0 | 26 | Gateway and reader state, uptime and optional temperature in VM; no sensor qualification |
| D-05 | Overview | System resources: CPU load, memory, storage, board model and architecture | L main, system-status; A general | VM tested | P0 | 26 | Resource snapshot with CPU load, memory, disk, architecture and board when available |

## Customers

| ID | Menu | Requirement | Evidence | State | Priority | Phase | Verification |
|---|---|---|---|---|---|---|---|
| C-01 | WiFi users | Connected, paused, disconnected and known devices; search by IP, MAC, alias or hostname | L users; T devices; ~A wifi-hotspot | VM tested | P0 | 19 | Owner directory filters before paging, 50 per page; 521-profile fixture and hostname/state filtering verified |
| C-02 | WiFi users | Device profile: edit display name, inspect balance, activity, session and usage graphs | T devices; L users | VM tested | P0 | 19 | Alias and activity, balances, grants and billed time split at midnight; hold, restart and pause exclusions |
| C-03 | WiFi users | Disconnect a client or pause and resume access | T sessions; L users; I portal.js | VM tested | P0 | 19 | Owner pause, resume and end verified against session state; not physical packet enforcement |
| C-04 | WiFi users | Member and subscriber views with expiry and speed overrides for WiFi users only | K hotspot/member, hotspot/subscriber | VM tested | P1 | 19 | Member to subscriber transition, active-pass expiry, pause allowance and per-client limits persisted on both VM builds; no throughput claim |
| C-05 | WiFi users | Mark and unmark infrastructure access points | T devices | VM tested | P1 | 19 | Mark, unmark, reopen and clear on MAC change with no credit change; both guest architectures |
| C-06 | WiFi users | Forget inactive devices and clear finished or zero-time sessions | T devices; K hotspot/users | VM tested | P1 | 19 | Confirmed zero-time guest cleanup with stale-preview rejection; protected balances, members, bans and leases |
| C-07 | Sessions | Inspect current and past sessions: source, grant, start, remaining time, expiry and status | T sessions; L users | VM tested | P0 | 19 | dev.44: session grant and balance history plus timestamped pause, resume and end events from upgrade onward; live device countdown |
| C-08 | Sessions | Grant or adjust time, expiry, pause allowance and session speed for one customer | L users; K hotspot/users | VM tested | P0 | 19 | dev.43: owner speed edits, stale revisions, expiry, pause caps and time; device ceiling survives session end |
| C-09 | Sessions | Send time to all connected WiFi customers | L users | VM tested | P1 | 19 | Grant all active leased sessions independent of search and page; reject changed recipient sets, paused sessions, duplicates and stale revisions |
| C-10 | Sessions | Merge sessions, prevent switching while time remains and control expiry on top-up | L portal-settings, users; K settings/portalsettings | VM tested | P1 | 19 | Merge, top-up deadline modes, active and paused station lock with configurable override |
| C-11 | Sessions | Handle randomized device address changes with verified continuity, not automatic credit transfer by MAC alone | L portal-settings | VM tested | P0 | 19 | Simulated DHCP rotation retains the existing identity only after the old lease disappears. Active conflicting identities refused; no MAC-only transfer |
| C-12 | Stored credit | Inspect stored coins and transaction history; correct a balance with a recorded reason | A stored-coins; T devices; ~A wifi-hotspot | VM tested | P0 | 19 | dev.44: itemized deposits, full balance, owner void with reason, audit and sale isolation; open, paid, foreign and repeated voids refused |
| C-13 | Stored credit | Retain confirmed value on cancellation and show it on the next insertion | I portal.js; A stored-coins | VM tested | P0 | 19 | Saved deposit survives cancellation and separate payer; continued payment after mocked reconnect |
| C-14 | Access rules | Allow, block or unblock devices with notes and individual upload/download limits | L mac-control; T devices | VM tested | P0 | 19 | Versioned device limits, ban reason, restart and unblock verified; not throughput testing |
| C-15 | Access rules | Manage hotspot IP and device bindings | K hotspot/ipbindings, hotspot/users | VM tested | P1 | 19 | Reserved client reacquired host 124; competing guest requested the same address and retained its own lease. Cached x86_64 VM image |

## Rates and rewards

| ID | Menu | Requirement | Evidence | State | Priority | Phase | Verification |
|---|---|---|---|---|---|---|---|
| R-01 | Time rates | Add, edit, enable or retire peso tiers with duration, pulse mapping and customer notes | L timer-rates; K home/rates | VM tested | P0 | 20 | dev.55: three configurable coin channels with editable 1–1000 peso values, enable/retire, notes and existing time and pulse settings. Tested remapped serial credit, saved amounts, duplicates and retirement. |
| R-02 | Time rates | Set validity, expiration, pause allowance and directional speed per tier | L timer-rates; K home/rates | VM tested | P0 | 20 | dev.43: saved tier speeds, pause caps and expiry; old deposits retain caps across restart and price change |
| R-03 | Time rates | Select default rates and reset overrides | K home/rates | VM tested | P1 | 20 | Named global base rate sets with version checks, active lease exclusion and per-tier reset. Applying clears promotions but preserves deposited terms |
| R-04 | Data rates | Offer data-based passes with price, allowance, expiry, speed and remaining-data display | L timer-rates, portal-settings; ~A wifi-hotspot | VM tested | P1 | 20 | dev.43: priced timed passes with MB, expiry, directional limits and remaining quota. Not unlimited-duration data-only plans |
| R-05 | Pause policy | Set manual pause availability, low-time visibility threshold and paused validity | L portal-settings, timer-rates | VM tested | P0 | 20 | Manual controls, low-time threshold and paused validity across restart |
| R-06 | Pause policy | Pause billing during a verified upstream outage, independently of customer departure | T system; ~A autopause | VM tested | P0 | 20 | Hold boundary, interrupted payment, restored timer and independent manual pause checked |
| R-07 | Pause policy | Auto-pause after disconnect, set a grace interval and optionally resume on return | L portal-settings; T system | VM tested | P1 | 20 | Lost binding grace period and optional return; synthetic lease events, not radio disconnection |
| R-08 | Pause policy | Configure traffic-idle pause and amount-specific limits or unlimited pauses | ~A autopause | VM tested | P1 | 20 | dev.47: real nft loopback meter with simulated timer steps; active traffic defers pause, 30 idle seconds freezes balance. Zero tier cap inherits global (zero global means unlimited) |
| R-09 | Pause policy | Apply an explicitly disclosed pause penalty | T system | VM tested | P1 | 20 | Deduct once on voluntary pause, reject repeat |
| R-10 | Points | Assign points to rates and vouchers, manage customer balances and expose redemption | K home/rates, hotspot/users, settings/portalsettings; L timer-rates, voucher-generator | VM tested | P2 | 20 | Guest points and voucher tests; owner corrections reject stale balances and overdrafts, no new sales |
| R-11 | Spin wheel | Configure opt-in WiFi prizes, odds, eligibility and claim limits; keep the wheel disabled unless authorized | L spinwheel | VM tested | P2 | 20 | Default off; eligibility, odds and one free spin per Manila day |
| R-12 | Spin wheel | Inspect spin history and reconcile awarded WiFi credits separately from sales | L spinwheel | VM tested | P2 | 20 | Separate history; rewards never create receipts |

## Vouchers

| ID | Menu | Requirement | Evidence | State | Priority | Phase | Verification |
|---|---|---|---|---|---|---|---|
| V-01 | Voucher list | Track unused, redeemed and expired codes by batch, generation date, use time and device | L voucher-generator, system-logs; T vouchers | VM tested | P0 | 21 | 250-code paged archive: batch, issue and use time, device, expiry, retirement and digest exclusion |
| V-02 | Voucher list | Generate batches with quantity, prefix, length, character set, price, duration and validity | K home/generate; L voucher-generator; T vouchers | VM tested | P0 | 21 | Batch quantity, prefix, suffix length and alphabet, face value, time and validity; dev.32 guest reruns |
| V-03 | Voucher list | Redeem a code, track use and cap repeated failed entries with a timed ban | K settings/portalsettings, home/generate; T vouchers | VM tested | P0 | 21 | One winner, replay, duplicate and expiry checks; five failures block only that user until window rolls |
| V-04 | Voucher list | Print selected or all unused codes and export batches | T vouchers; K home/generate | VM tested | P0 | 21 | dev.45: reopen saved batch CSV, verify unused entries and print or export selected or all. Original CSV required; no plaintext recovery |
| V-05 | Voucher list | Import codes and manage unused or consumed records without erasing past sales | L voucher-generator; T vouchers; ~A wifi-hotspot | VM tested | P1 | 21 | Duplicate import rollback and unused retirement without creating sales |
| V-06 | Voucher options | Set custom data, speed, shared user count, start of validity and pause limits | L voucher-generator; ~A wifi-hotspot | VM tested | P1 | 21 | dev.44: fixed issue or redemption start, seat limits, per-customer grants, MB, speeds and pause caps across restart |
| V-07 | Voucher options | Issue a voucher from a coin purchase or convert remaining time instead of consuming it twice | L portal-settings | VM tested | P1 | 21 | Paused unrestricted minutes converted once; disk reopen before retry and after redemption |
| V-08 | Print layout | Edit voucher HTML and CSS with constrained placeholders, print preview and sanitized publication | K settings/vouchertemplate; L printer-voucher-template | VM tested | P1 | 21 | Restricted voucher template editor, print preview and revision-checked gateway publication; restored template and invalid markup rejection verified |

## Coin processing

| ID | Menu | Requirement | Evidence | State | Priority | Phase | Verification |
|---|---|---|---|---|---|---|---|
| P-01 | Coin slot | Choose serial reader, port and baud rate; show reader availability | L coinslot-settings, main | VM tested | P0 | 31 | [Main-slot USB](docs/usb-reader.md): CP2102, CH340, PL2303 and FTDI driver discovery via sysfs fixtures; QEMU FTDI opened by both BIOS targets. Managed calibration/billing, optional DTR or TXD BREAK, lease and outage lock. PTY and packaged UI checks; physical pulse accuracy and SET levels unverified. |
| P-02 | Coin slot | Configure coin denominations, pulse counts, burst window and debounce | L coinslot-settings; ~A wired-coinslot | VM tested | P0 | 31 | Main pulse map, debounce and quiet window; two pulses settled as ₱5 on virtual serial |
| P-03 | Coin slot | Simulate insertion without a sale and display confirmed coin totals during payment | ~A wired-coinslot; I portal.js | VM tested | P0 | 31 | Non-charging map preview and pending paid totals before settlement |
| P-04 | Insertion rules | Configure insertion countdown, show a waiting dialog, busy rejection and countdown expiry | K settings/portalsettings; I portal.js; T system | VM tested | P0 | 20 | Busy rejection, non-shortening extensions, hard deadline and stale dialog after reconnect |
| P-05 | Insertion rules | Limit repeated empty attempts with adjustable count, reset period and cooldown | K settings/portalsettings; L portal-settings; I portal.js | VM tested | P0 | 20 | Configurable limits, empty attempts, per-caller cooldown and competing reservation |
| P-06 | Insertion rules | Prevent new insertions while internet is down and indicate unavailable actions | L interface; T portal | VM tested | P0 | 20 | Hold rejects new purchase, preserves pending coins; mocked portal shows hold and recovery |
| P-07 | Insertion rules | Configure automatic claiming versus explicit completion of paid time | L portal-settings | VM tested | P1 | 20 | Quiet and explicit claim, interrupted deposit retained after clean restart, completion replay |
| P-08 | Additional hardware | Supported boards only: GPIO or serial board mode, signal edge, bias, relay polarity, delay, LEDs and quick rejection | L coinslot-settings; K home/vendo; ~A wired-coinslot | VM tested | P2 | 31 | dev.59 VM reader runtime: serial and GPIO trace modes, rising/falling edges, idle bias, debounce, active-low/high delay, LED and stale-heartbeat inhibition. No physical GPIO. dev.60: Native GPIO, serial and relay logic compiled; no pin timing qualification. |
| P-09 | Additional hardware | Optional banknote input with separate pulse and debounce settings for WiFi credit | L coinslot-settings | VM tested | P2 | 31 | dev.59 optional note trace with separate debounce and three tier mappings, disabled-input rejection and restart replay. Simulated note and coin settled ₱6 across two readers. dev.60: Native second channel compiled, no electrical validation. |

## Sales

| ID | Menu | Requirement | Evidence | State | Priority | Phase | Verification |
|---|---|---|---|---|---|---|---|
| S-01 | Transactions | Filter transactions by date, purchase type, channel, device and status; inspect reference, price, time and expiry | L sales-inventory; T sales; K home/sales | VM tested | P0 | 26 | Filters, receipt and voucher references, new pass deadlines at settlement; no historical backfill |
| S-02 | Transactions | Export filtered sales records | K home/sales | VM tested | P0 | 26 | Single-query export through 2,000 rows; browser CSV and oversized refusal verified |
| S-03 | Reports | Daily sales reports, selectable periods, transaction counts, average purchase and product breakdown | K home/salesreport; L sales-inventory | VM tested | P0 | 26 | 125 receipts across pages and Manila midnight; full matching product and channel totals; browser period selection |
| S-04 | Reports | Inspect cancelled purchases and separate sale, grant and stored-change records | ~A wifi-hotspot | VM tested | P1 | 26 | Separate Grant, Sale, Deposit and Attempt rows; adjustments do not change gross |
| S-05 | Reports | Reset displayed reporting period without destroying financial history | T sales; L sales-inventory | VM tested | P1 | 26 | Browser reset sends a new read query; ledger and prior sales remain intact |

## Portal

| ID | Menu | Requirement | Evidence | State | Priority | Phase | Verification |
|---|---|---|---|---|---|---|---|
| U-01 | Appearance | Edit business title, subtitle, footer link, logo, banner and color theme | T portal; K settings/portaltemplate | VM tested | P0 | 24 | Admin image upload and preview, bounded 32×32 RGBA logo, local footer, subtitle, banners and accent; publication survives restart |
| U-02 | Appearance | Preview a draft, discard changes, save reusable themes and publish the active layout locally | L portal-design | VM tested | P0 | 24 | Theme save, restore, discard and preview in Chromium; atomic gateway publish and reopen in guests |
| U-03 | Appearance | Edit sanitized portal HTML and CSS with a live code preview and reusable layouts; no uploaded scripts | L portal-design; ~A adopisoft-theme-pro | VM tested | P1 | 24 | dev.48: validated template and inline style subset, live two-panel preview, reusable browser themes and invalid markup rejection |
| U-04 | Appearance | Select a theme variant per captive network | A themes/variants-lans | VM tested | P1 | 24 | dev.57: saved theme variants follow the active /24 before station overrides. Guest resolution and owner API create/list/remove passed on both architectures. |
| U-05 | Content | Edit announcements and redirect after successful payment | K settings/portalsettings; L portal-settings | VM tested | P0 | 24 | Announcement editor plus local session, device or rates destination; browser-tested voucher success, no external redirects |
| U-06 | Content | Show or hide available rate lists, payment actions and voucher entry; always retain device details | L portal-settings; T portal | VM tested | P0 | 24 | Visibility persisted over guest reboot; browser hides rates, coins and vouchers but not device details |
| U-07 | Content | Manage a media library, rotating banners and coin/countdown sounds | L portal-design, portal-settings; T portal | VM tested | P1 | 24 | dev.48: six fixed-size banner icons, import, reorder, remove and reuse. Rotating text and synthesized payment/countdown tones; not uploaded audio |
| U-08 | Content | Show an internet status notice and portal alarm | L portal-settings; ~A adopisoft-theme-pro | VM tested | P1 | 24 | WAN hold notice and low-time alert; a single 660 Hz Web Audio start verified after interaction. No speaker or background playback claim |

## Network

| ID | Menu | Requirement | Evidence | State | Priority | Phase | Verification |
|---|---|---|---|---|---|---|---|
| N-01 | Interfaces | Select WAN and LAN ports, view link status and apply or revert changes | T system; K network/wan | VM tested | P0 | 27 | Reversed MAC trial on isolated BIOS router without login rebooted automatically. Revision 3 restored previous ports; WAN origin, LAN DHCP, portal and management HTTPS returned. |
| N-02 | Interfaces | Configure DHCP or static uplink, gateway, DNS and LAN subnet | T system; L wan | VM tested | P0 | 27 | dev.52–53: DHCP or private static /24 WAN with gateway, LAN prefix and resolver controls. Disconnected guests exercised the static address and route in an isolated table and checked generated dnsmasq config. No routed static failover claim. |
| N-03 | Interfaces | Set captive address and maximum connected customers | L interface | VM tested | P0 | 27 | dev.54: independent session and lease limits and configurable portal host. Excess grants paused without a manual pause penalty. Guest credit and admission tests plus generated DHCP config. |
| N-04 | Interfaces | Bridge ports and support additional or hybrid LAN interfaces | K network/bridge; T system | VM tested | P1 | 27 | dev.59 private Linux runner: two LAN ports on a bridge reached distinct WAN paths. dev.60: QEMU appliance served DHCP, portal and management via secondary bridge member. |
| N-05 | Interfaces | Create WAN, LAN or bridged VLANs with tagged interfaces and per-network DHCP | L vlan; K network/vlan | VM tested | P1 | 27 | Owner editor, saved version, subnet checks and VM boot integration. Three disconnected guests: DHCP from tags 202 LAN and 303 bridge, tagged WAN lease on 101, management and primary portal still reachable. Secondary tags have no paid forwarding. |
| N-06 | Interfaces | Configure supported WiFi radios, SSID visibility, channel, country, encryption and wireless uplink | L wan; T system | VM tested | P1 | 27 | dev.59 diskless QEMU: hostapd and supplicant on separate simulated radios. Hidden SSID, PH channel 6, WPA2/WPA3 associations and heartbeat transfer. No physical RF test. dev.60: Separate x86_64 gateway initramfs passed simultaneous WPA2/WPA3 AP and station WAN tests in two runs, portal access, admin isolation and upstream loss. The gateway now renders AP and WAN settings from fabric.json at boot. Both radio modes passed with shared startup code. dev.61: Verified wireless packages on both standard targets. RC2 BIOS and UEFI on both CPUs passed simultaneous AP and WAN association, bridge and API checks. Both UEFI guests also passed captive → synthetic paid forwarding → captive over simulated WiFi to a test origin. See [standard disk tests](docs/dev-61.md). |
| N-07 | DHCP & DNS | Manage DHCP pool, lease duration, DNS servers, leases and static reservations | L wan; K dhcp/dhcpserver, dhcp/dhcpleases | VM tested | P0 | 27 | dev.48: validated resolver staging, pool and reserved leases. Guest dnsmasq syntax validation, persistence and invalid address rejection; no external DNS queries |
| N-08 | DHCP & DNS | Maintain local DNS overrides | A dns-override | VM tested | P1 | 27 | Rebooted x86_64 guest fetched the local override with its default resolver and got NXDOMAIN for a blocked name |
| N-09 | Bandwidth | Set overall WAN and per-user up/down caps, shared pool and exempt devices | L speed-limiter; T system | VM tested | P0 | 23 | dev.55: production HTB plan tested on isolated guest loopback in both directions. Two simultaneous 256 kbit/s classes under contention; per-device caps, exemptions and active share calculation tested separately. |
| N-10 | Bandwidth | Set application and port priorities with gaming and browsing presets and protocol rules | K network/portpriority; L speed-limiter | VM tested | P1 | 23 | dev.57: named IPv4 endpoints override service priority. Guest packet counters verified two destinations on the same port; classification is by endpoint, not payload. |
| N-11 | Bandwidth | Configure smart queues, CAKE profile, link layer and overhead for supported hardware | L speed-limiter; ~A cake-sqm | VM tested | P1 | 23 | dev.44–45: Ethernet and ATM CAKE with overhead under HTB; UDP payloads and queue counters in both guests. Kernel warning documented; no contention claim |
| N-12 | Access filters | Maintain pre-login allowed sites by protocol and port and blocked domains or IPs | L tools/walled-garden, tools/site-blocking; T system | VM tested | P0 | 27 | dev.48: guest nft syntax, UDP allowed port and denial on another port and blocked IP via isolated loopback. Earlier routed HTTP exception and blocked domain fixture |
| N-13 | Access filters | Toggle tethering restrictions, ad filtering and modem NAT compatibility | L interface; T system | VM tested | P1 | 27 | dev.59 namespace runner: pre-routing TTL heuristic, DNS test-domain filtering and masqueraded versus routed source addresses. Not comprehensive tether or advertising detection. dev.60: Appliance boot generated TTL and DNS policy; no claim of complete ad or sharing prevention. |
| N-14 | Multi-WAN | Manage multiple uplinks, health targets, failover and traffic policies for browsing and gaming | K network/wan; L system-logs | VM tested | P1 | 27 | dev.59 namespace runner: two health targets, UDP game and TCP web paths, alternate preference, WAN loss, both down and recovery. dev.60: Both i686 and x86_64 BIOS guests passed a four-VM loss, fallback-rule and recovery check with the resident supervisor. No live ISP tests. |

## System

| ID | Menu | Requirement | Evidence | State | Priority | Phase | Verification |
|---|---|---|---|---|---|---|---|
| Y-01 | General | First setup: site language, currency, timezone and host name | A setup, general | VM tested | P0 | 28 | English/Filipino portal, PHP symbol/code, Manila/UTC reporting, validated site label and guest hostname. Both guest architectures passed hostname round-trip; portal fixtures passed at four widths. Operator content is not translated. |
| Y-02 | General | Configure local time, browser sync, manual setting and NTP | L schedule-timezone | VM tested | P0 | 28 | Browser, manual Manila and one-shot local NTP sync. Malformed replies rejected. Separate owner-only idle VM clock action with five-minute bound; guest kernel change and restore on i686 and x86_64. No RTC persistence claim. |
| Y-03 | General | Cron manager: schedule approved actions by day and time, including auto-reboot and outage policies; no shell commands | L schedule-timezone, portal-settings; T system | VM tested | P1 | 28 | dev.47: one weekly allowlisted maintenance action plus an independent outage/manual-resume window, including midnight rollover. No shell commands |
| Y-04 | Administrator accounts | Set owner username and password, change credentials and review sign-in device history | A user; K home/profile | VM tested | P0 | 25 | Activation, credential rotation, session revocation and persisted coarse sign-in history |
| Y-05 | Administrator accounts | Manage login throttling, lockout, protected recovery and management network restrictions and admin HTTPS | ~A admin-security; T system; L forgot | VM tested | P0 | 25 | dev.51–53: single-use recovery key, sign-in code enforcement, owner session revocation and lockout. Guest HTTPS reset, Secure cookie and peer predicate checked on both architectures. |
| Y-06 | Administrator accounts | Create or disable operator accounts, assign permissions and edit profile details | L account-manager; T account | VM tested | P1 | 25 | dev.49: operator profiles with independent sales and health access, revision guards, session revocation, restart and disable checks. No owner delegation. |
| Y-07 | Administrator accounts | Optional sign-in challenge | L interface | VM tested | P1 | 25 | Optional owner-only single-use list with staged activation, replay rejection and rotation |
| Y-08 | Logs | Live system log, severity, date, tag and text filters; bounded retention | L system-logs; K system/logs, hotspot/hotspotlogs | VM tested | P0 | 28 | dev.50: guest log snapshot, newest 256 lines, severity/date/tag/text filters, owner only. Tested bridge and UI separately; not a firmware boot qualification. |
| Y-09 | Logs | Filter device activity and events by category and time | ~A device-logs | VM tested | P1 | 19 | Date, device, derived category and severity filters before pagination and export |
| Y-10 | Diagnostics | Inspect hardware identifiers, OS version, network checks, neighbors, sessions and applied access | L system-status; T diagnostic | VM tested | P0 | 31 | dev.46: platform, Linux release, WAN, DNS, rule state, current leased neighbors and session views. Cache filtering tested with synthetic records in both guests; no physical network test |
| Y-11 | Diagnostics | Run ping and selectable-server speed tests | K tools/ping, tools/speedtest; L tools/speedtest | VM tested | P1 | 28 | dev.59 owner-only fixed-origin TCP ping and 1 MiB download. Two loopback origins, unavailable server, invalid selector and visitor denial. No public benchmark. dev.60: Two VM probe endpoints included in the appliance image. |
| Y-12 | Diagnostics | Prepare a redacted bug report | A report-bug | VM tested | P1 | 28 | Allowlisted JSON with network, backup, update and fleet counts; mocked downloads at four widths |
| Y-13 | Storage & backup | Inspect database and disk usage, create encrypted backups, list, download, upload and restore | A database; L backup-restore; T system | VM tested | P0 | 28 | Encrypted browser download and recovery, snapshot listing, checksum, upload authorization and offline restore. Gateway copies remain unencrypted |
| Y-14 | Storage & backup | Daily scheduled backups, selective restore and previous-database recovery | L backup-restore; ~A backup-restore | VM tested | P1 | 28 | Simulated two due daily jobs, automatic copy retention, design-only restore with rollback snapshot, previous data restored in separate lab home |
| Y-15 | Storage & backup | Configure inactive-client and redeemed-voucher retention while preserving outstanding credit | A data-retention | VM tested | P1 | 28 | 521 profiles: bounded 500-row cleanup, used voucher anonymization, preserved stored credit and restored database. File-based policy does not travel with SQLite |
| Y-16 | Storage & backup | Expand storage on supported disks and reset configuration with a recovery copy | T system; L maintenance | VM tested | P1 | 31 | dev.45: 128 to 256 MiB MBR expansion, exact table and second boot, offline factory reset and recovery of receipt and balance on both guests. Not physical disk qualification |
| Y-17 | Update Center | Check versions, release notes and package size; install signed app updates and inspect upgrade logs | L maintenance; K system/update; A updates | VM tested | P0 | 28 | dev.54–56: signed release and package checks via VM-side HTTPS client with notes, sizes and progress, plus bounded app trial history in admin. Existing signed application staging and recovery path. No hosted public channel. |
| Y-18 | Update Center | Stage gateway firmware OTA or verified offline packages with compatibility checks and recovery | T updates; L maintenance | VM tested | P0 | 28 | dev.54 x86_64 BIOS: full signed disk promoted after two healthy boots; forced failure retained original data pair and booted it. Rejected damaged, stale and incompatible targets. dev.60: x86_64 and i686 BIOS and UEFI passed signed same-image A/B promotion, forced readiness fallback, controller interruption, disk/state preservation and replay refusal. Not a cross-version migration or physical power-loss trial. dev.61: Signed dev.60 → final RC2 migrations, two healthy boots, record checks and controller interruption passed on all four targets. x86_64 BIOS: external VM supervisor passed loopback HTTPS, populated rollback after forced readiness failure, higher sequence promotion and duplicate suppression. Not on-device or public feed qualification. See [final image results](docs/dev-61.md). |
| Y-19 | Update Center | Review OTA channels, maintenance window, signed metadata, download progress and recovery history | K system/update; L maintenance; A updates | VM tested | P0 | 28 | dev.53–56: VM supervisor time windows and retained history, signed channel discovery and byte progress via CLI. Verified isolated TLS mirror and supervisor outcomes. Not an unattended public deployment. |
| Y-20 | Power | Reboot or shut down with explicit confirmation and visible status | T dashboard; A power | VM tested | P0 | 31 | VM reboot, direct DHCP, DB reopen and halt; browser confirmation tested separately |
| Y-21 | Machine trust | Review and revoke trusted machine identities; require approval for new management relationships | A machine-trust, account-linking | VM tested | P1 | 25 | dev.50: gateway key identities with single-use join, fingerprint approval, rotation and revocation. No hardware attestation. |

## Sub-Vendo

| ID | Menu | Requirement | Evidence | State | Priority | Phase | Verification |
|---|---|---|---|---|---|---|---|
| M-01 | Stations | Discover and approve pending devices; bind, activate, disable, unbind or remove stations | T sub_vendos; K home/vendo | VM tested | P1 | 22 | dev.51–53: invited reader discovery, private pending hardware, fingerprint approval, scoped reporting, revoke, disable and guarded retirement. No unsolicited LAN scanning. |
| M-02 | Stations | Edit station name, location and description; inspect board, interface, status, firmware, uptime and last seen | K home/vendo; T sub_vendos; L multi-coinslot/manage-coinslot | VM tested | P1 | 22 | Owner-only board, interface, firmware and uptime snapshots alongside existing profile, heartbeat and offline state; cleared on unpair |
| M-03 | Stations | Support separately qualified LAN and wireless satellites including an ESP32 profile, including board-specific binding and signal controls | L multi-coinslot/manage-coinslot; ~A lan-subvendo, wireless-coinslot | VM tested | P1 | 22 | dev.59 paired LAN/WiFi ESP32 profiles and board/transport checks, offline inhibition and durable replay. Separate hwsim heartbeat transport test. dev.60: Native LAN8720/WiFi binary built. Xtensa mbedTLS to Rust TLS over virtual UART: verified enrollment, fingerprint binding, authenticated heartbeat and wrong certificate rejection. No physical LAN8720/WiFi test. |
| M-04 | Stations | Reserve VLANs or select a station network interface | T sub_vendos; L multi-coinslot/manage-coinslot | VM tested | P1 | 22 | dev.44: owner VLAN reservation, duplicate and management ID rejection, restart, release and reuse. Provisioning tracked under N-05 |
| M-05 | Stations | Display a customer station picker with busy stations unavailable | I portal.js | VM tested | P1 | 22 | Busy and stale stations disabled in browser; ledger rejects occupied selection and stale reserve |
| M-06 | Station pricing | Assign coin value and a rate set; copy from a source or apply defaults across vendos | T sub_vendos; L timer-rates; K home/rates | VM tested | P1 | 22 | Per-station raw pulse mapping, rates, copy/reset and version checks. Replayed ₱5 after remapping and restart stayed one sale |
| M-07 | Station pricing | Scope voucher batches and points by station using the existing editors | K home/generate, home/rates | VM tested | P1 | 22 | dev.47: scoped voucher redemption, earning, corrections, spending and history; prior pooled balances pinned to selected station on migration |
| M-08 | Collections | Filter existing reports by station; show last collection, current cash and total sales | K home/vendo, home/salesreport; L sales-inventory | VM tested | P1 | 22 | Station grouping, expected cash, last collection and closeout; saved credit survives, replay rejected |
| M-09 | Collections | Associate a seller profile and location with a station for collection reporting | K home/seller | VM tested | P1 | 22 | Seller and location snapshot retained after reassignment and reopen; no seller login implied |
| M-10 | Station updates | Check and install compatible station firmware by OTA individually or in a batch | T sub_vendos; K home/vendo | VM tested | P1 | 29 | dev.59 VM reader signed instruction bundles: two-station batch, single advance, tamper, wrong target, stale sequence, busy and restart checks. Not a physical microcontroller flasher. dev.60: Signed native update constructed and verified offline. Xtensa QEMU installed the 997644-byte signed package to virtual OTA flash and booted stock sequence 2. Authorized HTTPS download from the gateway passed over a ciphertext-only virtual UART relay. Reader rollback untested. |

## Fleet

| ID | Menu | Requirement | Evidence | State | Priority | Phase | Verification |
|---|---|---|---|---|---|---|---|
| F-01 | Gateways | Run an owner-hosted controller with gateway join requests, approval, device list and disconnection | L centralized-server | VM tested | P2 | 29 | dev.50: controller invite, gateway join request, owner approval, heartbeat and disconnection tested over loopback. Not an autonomous gateway agent. |
| F-02 | Gateways | Show last synchronization and distribute scoped WiFi configuration to selected gateways | L centralized-server | VM tested | P2 | 29 | dev.50: per-site versioned shared pool delivered on the next authenticated heartbeat. No remote apply confirmation or throughput claim. |

## Extensions

| ID | Menu | Requirement | Evidence | State | Priority | Phase | Verification |
|---|---|---|---|---|---|---|---|
| X-01 | Installed modules | Enable, disable, configure and update compatible WiFi modules behind declared permission boundaries | A updates; ~A marketplace | VM tested | P2 | 30 | Signed declarative WiFi report modules only: field permissions, activation, disable and versioned update. No executable plugin loading |
| X-02 | Marketplace | Browse plugin details, releases and compatibility and install verified packages from a signed catalog | ~A marketplace | VM tested | P2 | 30 | Offline signed report catalog CLI lists title, release, schema, digest and permitted fields; rejects tampering and rollback. No hosted store |
| X-03 | Marketplace | Uninstall a plugin with explicit retention or removal of its own data; never delete the sales ledger | ~A marketplace | VM tested | P2 | 30 | Uninstall retains or purges module field preferences in separate library; versions preserved, original sales unchanged |
| X-04 | AI & MCP | Configure the optional AI integration and MCP service with visible status and read-only WiFi reports | A ai | VM tested | P2 | 30 | Admin MCP enable/status, read-only scope and revocation; offline activity model and sales trend tested with six simulated payments via both gateway binaries. Optional language-model HTTP compatibility used a stub, not a live LLM. |
| X-05 | AI & MCP | Create labeled, scoped access keys and review creation and last-use dates; revoke keys | A ai | VM tested | P2 | 30 | Labeled sales, health and combined reporting keys. Owner inventory, creation, usage and revocation verified across restart |

## Deliberately excluded reference features

- **Exclude:** PPPoE/IPoE subscriber services and billing, GCash and other online payment services, e-loading, cash-in/out, desktop and phone rental, unrelated timers/relays, SMS campaigns, chat, unrelated games, default free-time promotions, vendor activation and trials, mandatory cloud hosting, hosted tunnels and SSH administration. VLAN and WAN management remain gateway functions.

Commercial activation, unrelated payments and rentals are not parity gaps. See the roadmap for project-specific release tests.

## Phase 20 delivery notes

[Pricing and rewards](docs/phase-20.md). VM tested means the targeted scenario passed in the guest or fixture, not on a physical appliance. Coin rates use existing denominations, optional data caps and wall-clock validity. Rewards are time only. dev.43 adds directional speeds. Unlimited-duration data-only plans and recurring promotions remain open. Phase 21 adds voucher points and verifies persistence across a VM reboot.

## Phase 19 delivery notes

[Guest test and limitations](docs/phase-19.md). C-02 now includes a billed-time graph, Y-09 includes category filters and C-07 includes pause, resume and end events recorded from dev.44. C-08 now supports minute adjustments, per-session expiry and pause caps in dev.29. C-10 supports merging paused balances and configurable top-up deadlines. C-11/C-15 use cookie continuity plus observed DHCP changes, not unrestricted static IP assignment. C-14 includes persistent bans, unblocking and an audit reason. Synthetic address tests passed; network qualification remains open.

## Reference coverage by product

This appendix maps the observed features of each build back to the ID prefixes above. These are not additional requirements. The exclusion policy takes precedence over any mixed row. No control label is proof of implementation.

### LPB 1.1.7.5

| Observed area | Feature detail | Matrix family |
|---|---|---|
| Dashboard | Today, week, month and year sales; revenue charts; interface bandwidth; system uptime and temperature; server and coin socket status; resource and hardware details. | D |
| Mobile users | Connected, paused and disconnected filters; usage graphs, remaining time, expiry, sessions, speed, edit, chat, send time, add credit, allow or block MAC, pause and cleanup. | C |
| Accounts | Operator password change, sub-account creation, status, permissions, management and deletion; password recovery. | Y |
| Timer and data rates | Station selection, pulse mapping, notes, points, pause limits, directional speed, edit, duplicate to another station and delete. | R |
| Voucher generator | Price, quantity, prefix, length, duration, cap, shared users, points, speed, pause and expiry. Filter by batch or use; import, export and delete. Separate print template and preview. | V |
| Sales inventory | Total sales, transaction count, averages and breakdown; date range, product and station filters; IP and MAC columns; inventory reset. | S |
| Coin settings | Direct board or serial input, coin/relay/bill/clear inputs, trigger delay, bounce timing, fast rejection, reboot control, timer and bill-pulse tabs. | P |
| Multi-coinslot | ESP32 settings, main station, names, description, enabled/offline state, relay mode and network interface. | M |
| Portal design | Template selection, live preview, file refresh, code editor, asset upload and discard. | U |
| Portal settings | Branding, banners, buy time/data/voucher, rates, code entry, chat, e-load/cash-in, printer, auto-pause, alarm, insertion countdown and pause visibility threshold. | U/P |
| Free time and spin wheel | Claim counts, unique devices, duration, pause limit, reset interval, data cap, redirect, activity log, wheel settings, prizes and spin history. | R/Excluded |
| Interfaces and WAN | Portal address, client ceiling, anti-tethering, internet checks, VLAN, wireless radios, channel, SSID, encryption and connected clients. | N |
| Traffic management | Global and per-user speed, application and port priority, MAC controls, interface graphs, site blocking, walled garden and speed test. | N |
| Logs and scheduling | System and voucher logs, hardware/system status, scheduled actions by day and time, timezone selection, browser/NTP/manual clock setting. | Y |
| Maintenance | Machine information, activation, version check, release notes, firmware upload and keep-settings option. Encrypted backup, daily automation, backup list and upload/restore. | Y |
| Centralized server and remote monitoring | Device join requests, approval and sync, license/client counts, remote monitoring service selection including ZeroTier and Ngrok. | F |
| Electronic payments and load | Activation, rates by payment method, expiry, payment history and channel; load services, load sales, balance and voucher payment. | Excluded |
| Other modules | Desktop management, accounts, rates, vouchers and sales; phone rental equivalents; PPPoE accounts, plans, customer portal editor and SMS/email expiry notification thresholds. | Excluded |

### KitiFi v2.1-stable

| Observed area | Feature detail | Matrix family |
|---|---|---|
| Home | System, sales and traffic dashboard; admin profile and password. | D/Y |
| Vendo and seller | Vendo requests, server/location, coin collection, current and total sales, board/version/status, firmware files, bulk updates, wireless settings, signal and LED assignments. Seller list, profiles and locations. | M |
| Rates | Price, duration, validity, pause limit, points, defaults, reset and apply to all vendos. | R |
| Generate | Voucher character set, length, prefix, quantity, station, batch, default/custom/member/subscriber rates, points, validity, print, export and delete. | V |
| Revenue | Sales inventory and daily sales report, period totals, transaction details, station breakdown, export and deletion. | S |
| Hotspot | Users, members and subscribers; time, expiry, pause limit, coins, points, speed editing, MAC binding, adding time, clearing zero-time users. Free-time settings, IP bindings and dated hotspot logs. | C |
| DHCP and IPoE | Static devices, lease and speed reload, DHCP networks, VLAN ranges, IPoE leases and users with upload/download fields. | N/Excluded |
| Network | Bridge ports, VLAN devices, WAN configuration, tracked IPs, multi-WAN rules with separate browsing and gaming policies, port priority presets and ZeroTier controls. | N |
| PPP | Active sessions, logs, server configuration/restart and PPP users. | Excluded |
| Portal settings | Per-user bandwidth, extension expiry formula, brand and footer, currency, announcement, insertion timer, separate coin and voucher ban counts and minutes, pause/redeem/rates/voucher visibility. | U/P |
| Templates | Portal template, banner and logo upload; voucher HTML and CSS; GCash QR image, account name and number. | U/V/Excluded |
| System and tools | Backup creation/upload/restore, cron jobs, license, system logs, OTA update and post-update logs, ping and selectable-server speed test. | Y |

### KitiFi v2.0.12.115

| Observed area | Feature detail | Matrix family |
|---|---|---|
| Portal / service records only | **Admin menu unverified.** The shipped init files refer to coin handling, uptime limiting, multi-WAN, TTL and a tunnel. Customer JavaScript shows station selection, busy response, timeout after repeated cancellations, pause/resume and saved-credit messaging. These are not evidence of administrator controls. The separately supplied stable templates are not substituted for this build. | P/M/R/N |

### TarakiFi 1.8.37

| Observed area | Feature detail | Matrix family |
|---|---|---|
| Dashboard | Hardware state, revenue by channel, recent transactions, WAN upload/download, reboot and shutdown. | D |
| Devices and sessions | Connected and known clients, names, IP, hostname, balance, time and coin adjustments, AP marking, kick, block/unblock, reset, inactive cleanup, session source, start, expiry, grant and pause. | C |
| Sales | Revenue and transactions by coin, voucher, online payment, rental, PPPoE, manual and satellite sources. Separate reset actions by business line. | S |
| Vouchers | Batch generation, count, duration, character type, prefix, validity, directional speed, selected or unused printing, redemption MAC and cleanup. | V |
| Portal studio | Business branding, footer and links, logo and hero image, themes, colors, visibility of coin/voucher/device/pause controls, countdown, offline action policy, online checkout including test mode, eLoad and coin/tick sounds. | U |
| Satellite stations | Reserve VLANs, detected devices, connection, firmware and last seen, bind/dismiss, station location, coin value and rates, activation, unbind, update check and installation. | M |
| Network | Built-in WiFi, SSID visibility, channel/country, LAN roles, subnet and gateway, multi-port and hybrid VLAN modes, WAN selection/addressing, DNS, upstream admin access and tethering controls. | N |
| Session and traffic rules | Pause on departure or upstream failure, domain/IP filters, coin source, insertion popup timeout, rate tiers, minutes per peso, pause penalty, per-client or pooled bandwidth and MAC exceptions. | R/N |
| Maintenance | SSH toggle, backup download and restore, disk usage and expansion, scheduled reboot, manual power actions, firmware package installation and system logs. | Y |
| Diagnostics and routers | Network checks and reapply, authorization state, interfaces, neighbors and active sessions. Router list, type, host, location and last seen. | Y/F |
| Account and access | Name, email, password, remote connection setup, license status, trial and activation. | Y |
| Other modules | Rental rate tiers; PPPoE dashboard, settings, plans, subscriber list/detail/form, import/export, overdue billing actions and SMS templates. | Excluded |

### Adopisoft 6.0.0-beta.15

| Observed area | Feature detail | Matrix family |
|---|---|---|
| Setup and general | Language, currency, timezone, hostname, application settings, system information and resource views. | Y/D |
| Identity | Admin user, password change, device history and clear history; account linking and machine trust pages. | Y |
| Data | Database and SQLite information, stored coins, client inactivity retention and redeemed voucher cleanup including remaining-credit option. | C/Y |
| Network | Interfaces and DNS override screens. | N |
| Themes | Theme selection, sounds, variants and per-network variant assignment. | U |
| Operations | Logs, bug reporting, reboot, shutdown, cleanup, widgets and error views. | Y |
| Updates | Version list, update checks, downloads, plugin updates and system upgrade. | Y |
| AI | MCP server status, enable switch, authorization and API key creation, listing, last-used tracking and revocation. | X |
| **Module terms below** | Availability not verified | — |
| WiFi hotspot | Rate, device, session, custom speed, trial, voucher management, sale records and averages. | R/C/V/S |
| Wired coinslot | Board selection, denomination, coin pin, debounce, pulse count/edge/window, timeout and simulated coin input. | P |
| Wireless coinslot | Online/offline status, acceptor delay, denomination and firmware options. | M |
| LAN sub-vendo | Station online/offline state, acceptor delay, denomination and firmware options. | M |
| Auto-pause | Disconnect timeout, idle pause, outage pause, auto-resume and pause limits by amount. | R |
| CAKE SQM | Queue creation, active status and applying traffic shaping changes. | N |
| Network manager | Access point, bridge, device, network, reservation and VLAN controls. | N |
| Device logs | Event category, device, activity, filter, search and clearing. | Y |
| Admin security | Admin sign-in protection, lockout duration, WAN login/SSH options, HTTPS and email recovery. | Y |
| Backup and restore | Backup selection including accounts, restore state and pending reboot. | Y |
| eCash | Payment confirmation and status checking; mixed customer and operator text. | Excluded |
| Pro theme | Theme and banner customization vocabulary. | U |
| Marketplace | Plugin information, uninstall/data removal and reboot messages. | X |
| PPPoE server | Subscriber service, speed and reminder vocabulary. | Excluded |
| Activation | Activation status and code entry. | Excluded |
| v5 restore | Manifest present only in this survey; no mapped English control dictionary. | Excluded |

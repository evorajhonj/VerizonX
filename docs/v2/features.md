# VerizonX v2 · Piso WiFi feature register

[Plan](README.md) · [Menu map](admin-menus.md) · [Sub-Vendo boundary](subvendo.md)

**114 proposed requirement groups, not a count of buttons or working features.** Each row has one owner. Common controls such as filtering, editing and saving are grouped with their task. Dashboard summaries and shortcuts read the owning page's data. Implementation safeguards such as signatures and correction records are VerizonX constraints, not claims about other products.

| Profile | Groups | Scope |
| --- | ---: | --- |
| Base | 51 | Single box, local reader, time and vouchers. Release gate. |
| Extended | 41 | Advanced WiFi capabilities included in v2. |
| Optional | 12 | In scope for v2 but disabled until configured, authorized and tested. |
| Sub-Vendo | 10 | In v2: remote stations, seller collections and batch OTA. Enable on paired installations. |

## How to read the evidence

The last column names the closest observed page or module, not copied specifications. L = LPB 1.1.7.5 dashboard; K = KitiFi v2.1-stable page templates; T = TarakiFi 1.8.37 admin templates; A = Adopisoft v6 beta.15 admin views. **~A** means plugin vocabulary only. **I** means customer-side evidence from KitiFi v2.0.12.115, not its admin menu. No runtime behavior inferred from the presence of a label. Keep the detailed inventory in the ignored reference folder, not the distribution.

## Scope decisions

- **Merge:** mobile users, WiFi clients and hotspot users describe one customer record. Coin balance is distinct from paid time. One price engine supplies both checkout and vouchers. One log store, one reporting model, one bandwidth policy, one theme editor.
- **Modularize:** station discovery, remote provisioning, named vendos, collection splits and station updates belong only to Sub-Vendo. Main-box operation must not depend on them. Points apply to WiFi purchases only.
- **Exclude:** PPPoE/IPoE subscriber services and billing, GCash and other online payment services, e-loading, cash-in/out, desktop and phone rental, unrelated timers/relays, SMS campaigns, chat, unrelated games, default free-time promotions, vendor activation and trials, mandatory cloud hosting, hosted tunnels and SSH administration. VLAN and WAN management remain gateway functions.
- **Adapt rather than copy:** restricted theme data instead of executing uploads; sales corrections rather than destructive history deletion; authorized recovery rather than exposure of account secrets. Busy and cooldown do not imply a FIFO queue. No proprietary reference runtime or API is required. All profiles are current design scope, not promises of shipment. Update Center replaces the old combined updates/power page: old Y-18 power is now Y-20; old Y-19 firmware is now Y-18.

## Dashboard

| ID | Submenu | Profile | Requirement | Evidence |
| --- | --- | --- | --- | --- |
| D-01 | Overview | Base | Sales totals by day, week, month and year; revenue trend and channel breakdown | L main; T dashboard |
| D-02 | Overview | Base | Recent transactions with type, amount, minutes and reference | T dashboard |
| D-03 | Overview | Base | Live uplink and interface throughput, totals and history graph | L main, tools/realtime-graph; T _wan_traffic |
| D-04 | Overview | Base | System status: uptime, temperature where available, server and coin reader state | L main; T dashboard |
| D-05 | Overview | Base | System resources: CPU load, memory, storage, board model and architecture | L main, system-status; A general |

## Customers

| ID | Submenu | Profile | Requirement | Evidence |
| --- | --- | --- | --- | --- |
| C-01 | WiFi users | Base | Connected, paused, disconnected and known devices; search by IP, MAC, alias or hostname | L users; T devices; ~A wifi-hotspot |
| C-02 | WiFi users | Base | Device profile: edit display name, inspect balance, activity, session and usage graphs | T devices; L users |
| C-03 | WiFi users | Base | Disconnect a client or pause and resume access | T sessions; L users; I portal.js |
| C-04 | WiFi users | Extended | Member and subscriber views with expiry and speed overrides for WiFi users only | K hotspot/member, hotspot/subscriber |
| C-05 | WiFi users | Extended | Mark and unmark infrastructure access points | T devices |
| C-06 | WiFi users | Extended | Forget inactive devices and clear finished or zero-time sessions | T devices; K hotspot/users |
| C-07 | Sessions | Base | Inspect current and past sessions: source, grant, start, remaining time, expiry and status | T sessions; L users |
| C-08 | Sessions | Base | Grant or adjust time, expiry, pause allowance and session speed for one customer | L users; K hotspot/users |
| C-09 | Sessions | Extended | Send time to all connected WiFi customers | L users |
| C-10 | Sessions | Extended | Merge sessions, prevent switching while time remains and control expiry on top-up | L portal-settings, users; K settings/portalsettings |
| C-11 | Sessions | Extended | Handle randomized device address changes with verified continuity, not automatic credit transfer by MAC alone | L portal-settings |
| C-12 | Stored credit | Base | Inspect stored coins and transaction history; correct a balance with a recorded reason | A stored-coins; T devices; ~A wifi-hotspot |
| C-13 | Stored credit | Base | Retain confirmed value on cancellation and show it on the next insertion | I portal.js; A stored-coins |
| C-14 | Access rules | Base | Allow, block or unblock devices with notes and individual upload/download limits | L mac-control; T devices |
| C-15 | Access rules | Extended | Manage hotspot IP and device bindings | K hotspot/ipbindings, hotspot/users |

## Rates & passes

| ID | Submenu | Profile | Requirement | Evidence |
| --- | --- | --- | --- | --- |
| R-01 | Time rates | Base | Add, edit, enable or retire peso tiers with duration, pulse mapping and customer notes | L timer-rates; K home/rates |
| R-02 | Time rates | Base | Set validity, expiration, pause allowance and directional speed per tier | L timer-rates; K home/rates |
| R-03 | Time rates | Extended | Select default rates and reset overrides | K home/rates |
| R-04 | Data rates | Extended | Offer data-based passes with price, allowance, expiry, speed and remaining-data display | L timer-rates, portal-settings; ~A wifi-hotspot |
| R-05 | Pause policy | Base | Set manual pause availability, low-time visibility threshold and paused validity | L portal-settings, timer-rates |
| R-06 | Pause policy | Base | Pause billing during a verified upstream outage, independently of customer departure | T system; ~A autopause |
| R-07 | Pause policy | Extended | Auto-pause after disconnect, set a grace interval and optionally resume on return | L portal-settings; T system |
| R-08 | Pause policy | Extended | Configure traffic-idle pause and amount-specific limits or unlimited pauses | ~A autopause |
| R-09 | Pause policy | Extended | Apply an explicitly disclosed pause penalty | T system |
| R-10 | Points | Optional | Assign points to rates and vouchers, manage customer balances and expose redemption | K home/rates, hotspot/users, settings/portalsettings; L timer-rates, voucher-generator |
| R-11 | Spin wheel | Optional | Configure opt-in WiFi prizes, odds, eligibility and claim limits; keep the wheel disabled unless authorized | L spinwheel |
| R-12 | Spin wheel | Optional | Inspect spin history and reconcile awarded WiFi credits separately from sales | L spinwheel |

## Vouchers

| ID | Submenu | Profile | Requirement | Evidence |
| --- | --- | --- | --- | --- |
| V-01 | Voucher list | Base | Track unused, redeemed and expired codes by batch, generation date, use time and device | L voucher-generator, system-logs; T vouchers |
| V-02 | Voucher list | Base | Generate batches with quantity, prefix, length, character set, price, duration and validity | K home/generate; L voucher-generator; T vouchers |
| V-03 | Voucher list | Base | Redeem a code, track use and cap repeated failed entries with a timed ban | K settings/portalsettings, home/generate; T vouchers |
| V-04 | Voucher list | Base | Print selected or all unused codes and export batches | T vouchers; K home/generate |
| V-05 | Voucher list | Extended | Import codes and manage unused or consumed records without erasing past sales | L voucher-generator; T vouchers; ~A wifi-hotspot |
| V-06 | Voucher options | Extended | Set custom data, speed, shared user count, start of validity and pause limits | L voucher-generator; ~A wifi-hotspot |
| V-07 | Voucher options | Extended | Issue a voucher from a coin purchase or convert remaining time instead of consuming it twice | L portal-settings |
| V-08 | Print layout | Extended | Edit voucher HTML and CSS with constrained placeholders, print preview and sanitized publication | K settings/vouchertemplate; L printer-voucher-template |

## Payments

| ID | Submenu | Profile | Requirement | Evidence |
| --- | --- | --- | --- | --- |
| P-01 | Coin slot | Base | Choose serial reader, port and baud rate; show reader availability | L coinslot-settings, main |
| P-02 | Coin slot | Base | Configure coin denominations, pulse counts, burst window and debounce | L coinslot-settings; ~A wired-coinslot |
| P-03 | Coin slot | Base | Simulate insertion without a sale and display confirmed coin totals during payment | ~A wired-coinslot; I portal.js |
| P-04 | Insertion rules | Base | Configure insertion countdown, show a waiting dialog, busy rejection and countdown expiry | K settings/portalsettings; I portal.js; T system |
| P-05 | Insertion rules | Base | Limit repeated empty attempts with adjustable count, reset period and cooldown | K settings/portalsettings; L portal-settings; I portal.js |
| P-06 | Insertion rules | Base | Prevent new insertions while internet is down and indicate unavailable actions | L interface; T portal |
| P-07 | Insertion rules | Extended | Configure automatic claiming versus explicit completion of paid time | L portal-settings |
| P-08 | Additional hardware | Optional | Supported boards only: GPIO or serial board mode, signal edge, bias, relay polarity, delay, LEDs and quick rejection | L coinslot-settings; K home/vendo; ~A wired-coinslot |
| P-09 | Additional hardware | Optional | Optional banknote input with separate pulse and debounce settings for WiFi credit | L coinslot-settings |

## Sales

| ID | Submenu | Profile | Requirement | Evidence |
| --- | --- | --- | --- | --- |
| S-01 | Transactions | Base | Filter transactions by date, purchase type, channel, device and status; inspect reference, price, time and expiry | L sales-inventory; T sales; K home/sales |
| S-02 | Transactions | Base | Export filtered sales records | K home/sales |
| S-03 | Reports | Base | Daily sales reports, selectable periods, transaction counts, average purchase and product breakdown | K home/salesreport; L sales-inventory |
| S-04 | Reports | Extended | Inspect cancelled purchases and separate sale, grant and stored-change records | ~A wifi-hotspot |
| S-05 | Reports | Extended | Reset displayed reporting period without destroying financial history | T sales; L sales-inventory |

## Portal

| ID | Submenu | Profile | Requirement | Evidence |
| --- | --- | --- | --- | --- |
| U-01 | Appearance | Base | Edit business title, subtitle, footer link, logo, banner and color theme | T portal; K settings/portaltemplate |
| U-02 | Appearance | Base | Preview a draft, discard changes, save reusable themes and publish the active layout locally | L portal-design |
| U-03 | Appearance | Extended | Edit sanitized portal HTML and CSS with a live code preview and reusable layouts; no uploaded scripts | L portal-design; ~A adopisoft-theme-pro |
| U-04 | Appearance | Extended | Select a theme variant per captive network | A themes/variants-lans |
| U-05 | Content | Base | Edit announcements and redirect after successful payment | K settings/portalsettings; L portal-settings |
| U-06 | Content | Base | Show or hide available rate lists, payment actions and voucher entry; always retain device details | L portal-settings; T portal |
| U-07 | Content | Extended | Manage a media library, rotating banners and coin/countdown sounds | L portal-design, portal-settings; T portal |
| U-08 | Content | Extended | Show an internet status notice and portal alarm | L portal-settings; ~A adopisoft-theme-pro |

## Network

| ID | Submenu | Profile | Requirement | Evidence |
| --- | --- | --- | --- | --- |
| N-01 | Interfaces | Base | Select WAN and LAN ports, view link status and apply or revert changes | T system; K network/wan |
| N-02 | Interfaces | Base | Configure DHCP or static uplink, gateway, DNS and LAN subnet | T system; L wan |
| N-03 | Interfaces | Base | Set captive address and maximum connected customers | L interface |
| N-04 | Interfaces | Extended | Bridge ports and support additional or hybrid LAN interfaces | K network/bridge; T system |
| N-05 | Interfaces | Extended | Create WAN, LAN or bridged VLANs with tagged interfaces and per-network DHCP | L vlan; K network/vlan |
| N-06 | Interfaces | Extended | Configure supported WiFi radios, SSID visibility, channel, country, encryption and wireless uplink | L wan; T system |
| N-07 | DHCP & DNS | Base | Manage DHCP pool, lease duration, DNS servers, leases and static reservations | L wan; K dhcp/dhcpserver, dhcp/dhcpleases |
| N-08 | DHCP & DNS | Extended | Maintain local DNS overrides | A dns-override |
| N-09 | Bandwidth | Base | Set overall WAN and per-user up/down caps, shared pool and exempt devices | L speed-limiter; T system |
| N-10 | Bandwidth | Extended | Set application and port priorities with gaming and browsing presets and protocol rules | K network/portpriority; L speed-limiter |
| N-11 | Bandwidth | Extended | Configure smart queues, CAKE profile, link layer and overhead for supported hardware | L speed-limiter; ~A cake-sqm |
| N-12 | Access filters | Base | Maintain pre-login allowed sites by protocol and port and blocked domains or IPs | L tools/walled-garden, tools/site-blocking; T system |
| N-13 | Access filters | Extended | Toggle tethering restrictions, ad filtering and modem NAT compatibility | L interface; T system |
| N-14 | Multi-WAN | Extended | Manage multiple uplinks, health targets, failover and traffic policies for browsing and gaming | K network/wan; L system-logs |

## System

| ID | Submenu | Profile | Requirement | Evidence |
| --- | --- | --- | --- | --- |
| Y-01 | General | Base | First setup: site language, currency, timezone and host name | A setup, general |
| Y-02 | General | Base | Configure local time, browser sync, manual setting and NTP | L schedule-timezone |
| Y-03 | General | Extended | Cron manager: schedule approved actions by day and time, including auto-reboot and outage policies; no shell commands | L schedule-timezone, portal-settings; T system |
| Y-04 | Administrator accounts | Base | Set owner username and password, change credentials and review sign-in device history | A user; K home/profile |
| Y-05 | Administrator accounts | Base | Manage login throttling, lockout, protected recovery and management network restrictions and admin HTTPS | ~A admin-security; T system; L forgot |
| Y-06 | Administrator accounts | Extended | Create or disable operator accounts, assign permissions and edit profile details | L account-manager; T account |
| Y-07 | Administrator accounts | Extended | Optional sign-in challenge | L interface |
| Y-08 | Logs | Base | Live system log, severity, date, tag and text filters; bounded retention | L system-logs; K system/logs, hotspot/hotspotlogs |
| Y-09 | Logs | Extended | Filter device activity and events by category and time | ~A device-logs |
| Y-10 | Diagnostics | Base | Inspect hardware identifiers, OS version, network checks, neighbors, sessions and applied access | L system-status; T diagnostic |
| Y-11 | Diagnostics | Extended | Run ping and selectable-server speed tests | K tools/ping, tools/speedtest; L tools/speedtest |
| Y-12 | Diagnostics | Extended | Prepare a redacted bug report | A report-bug |
| Y-13 | Storage & backup | Base | Inspect database and disk usage, create encrypted backups, list, download, upload and restore | A database; L backup-restore; T system |
| Y-14 | Storage & backup | Extended | Daily scheduled backups, selective restore and previous-database recovery | L backup-restore; ~A backup-restore |
| Y-15 | Storage & backup | Extended | Configure inactive-client and redeemed-voucher retention while preserving outstanding credit | A data-retention |
| Y-16 | Storage & backup | Extended | Expand storage on supported disks and reset configuration with a recovery copy | T system; L maintenance |
| Y-17 | Update Center | Base | Check versions, release notes and package size; install signed app updates and inspect upgrade logs | L maintenance; K system/update; A updates |
| Y-18 | Update Center | Base | Stage gateway firmware OTA or verified offline packages with compatibility checks and recovery | T updates; L maintenance |
| Y-19 | Update Center | Base | Review OTA channels, maintenance window, signed metadata, download progress and recovery history | K system/update; L maintenance; A updates |
| Y-20 | Power | Base | Reboot or shut down with explicit confirmation and visible status | T dashboard; A power |
| Y-21 | Machine trust | Extended | Review and revoke trusted machine identities; require approval for new management relationships | A machine-trust, account-linking |

## Sub-Vendo

| ID | Submenu | Profile | Requirement | Evidence |
| --- | --- | --- | --- | --- |
| M-01 | Stations | Sub-Vendo | Discover and approve pending devices; bind, activate, disable, unbind or remove stations | T sub_vendos; K home/vendo |
| M-02 | Stations | Sub-Vendo | Edit station name, location and description; inspect board, interface, status, firmware, uptime and last seen | K home/vendo; T sub_vendos; L multi-coinslot/manage-coinslot |
| M-03 | Stations | Sub-Vendo | Support separately qualified LAN and wireless satellites including an ESP32 profile, including board-specific binding and signal controls | L multi-coinslot/manage-coinslot; ~A lan-subvendo, wireless-coinslot |
| M-04 | Stations | Sub-Vendo | Reserve VLANs or select a station network interface | T sub_vendos; L multi-coinslot/manage-coinslot |
| M-05 | Stations | Sub-Vendo | Display a customer station picker with busy stations unavailable | I portal.js |
| M-06 | Station pricing | Sub-Vendo | Assign coin value and a rate set; copy from a source or apply defaults across vendos | T sub_vendos; L timer-rates; K home/rates |
| M-07 | Station pricing | Sub-Vendo | Scope voucher batches and points by station using the existing editors | K home/generate, home/rates |
| M-08 | Collections | Sub-Vendo | Filter existing reports by station; show last collection, current cash and total sales | K home/vendo, home/salesreport; L sales-inventory |
| M-09 | Collections | Sub-Vendo | Associate a seller profile and location with a station for collection reporting | K home/seller |
| M-10 | Station updates | Sub-Vendo | Check and install compatible station firmware by OTA individually or in a batch | T sub_vendos; K home/vendo |

## Central management

| ID | Submenu | Profile | Requirement | Evidence |
| --- | --- | --- | --- | --- |
| F-01 | Gateways | Optional | Run an owner-hosted controller with gateway join requests, approval, device list and disconnection | L centralized-server |
| F-02 | Gateways | Optional | Show last synchronization and distribute scoped WiFi configuration to selected gateways | L centralized-server |

## Extensions

| ID | Submenu | Profile | Requirement | Evidence |
| --- | --- | --- | --- | --- |
| X-01 | Installed modules | Optional | Enable, disable, configure and update compatible WiFi modules behind declared permission boundaries | A updates; ~A marketplace |
| X-02 | Marketplace | Optional | Browse plugin details, releases and compatibility and install verified packages from a signed catalog | ~A marketplace |
| X-03 | Marketplace | Optional | Uninstall a plugin with explicit retention or removal of its own data; never delete the sales ledger | ~A marketplace |
| X-04 | AI & MCP | Optional | Configure the optional AI integration and MCP service with visible status and read-only WiFi reports | A ai |
| X-05 | AI & MCP | Optional | Create labeled, scoped access keys and review creation and last-use dates; revoke keys | A ai |
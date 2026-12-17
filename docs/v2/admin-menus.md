# Admin navigation · VerizonX v2

[Requirements and source key](features.md) · [Dynamic behavior](ui.md) · [Station expansion](subvendo.md)

The sidebar has **twelve groups with all modules enabled**. Dashboard opens directly. Each other group expands one level, with the last selected child remembered. The tables below map every requirement ID to its only owning submenu; ranges are inclusive. Show a submenu only if at least one of its controls is enabled for the current release, hardware and operator. Never show empty placeholders.

## Full sidebar · hide unconfigured modules

```text
Dashboard
Customers       WiFi users · Sessions · Stored credit · Access rules
Rates & passes  Time rates · Data rates · Pause policy · Points · Spin wheel
Vouchers        Voucher list · Voucher options · Print layout
Payments        Coin slot · Insertion rules · Additional hardware
Sub-Vendo       Stations · Station pricing · Collections · Station updates
Sales           Transactions · Reports
Portal          Appearance · Content
Network         Interfaces · DHCP & DNS · Bandwidth · Access filters · Multi-WAN
System          General · Administrator accounts · Logs · Diagnostics
                Storage & backup · Update Center · Power · Machine trust
Central management  Gateways
Extensions      Installed modules · Marketplace · AI & MCP
```

**Navigation rules**

- First-owner setup is a one-time flow, not a sidebar item. The account menu holds personal settings and sign-out. The public portal never links to admin.
- Dashboard cards link to filtered views: sales → Transactions, customer status → WiFi users, throughput → Bandwidth, reader → Coin slot, system → Diagnostics. Do not duplicate editors.
- Customer detail opens Sessions and Stored credit with a client filter. Rate and voucher forms link to Pause policy and Bandwidth for defaults. Individual overrides stay on their owning record.
- Payments configures how money arrives. Rates determines what it buys. Sales records what happened. Portal changes presentation only, not enforced policy.
- Hide unavailable or unauthorized actions and check authorization server-side. Compact desktop tables become mobile summary rows with a detail drawer. Preserve query filters on back navigation.
- For paired sites, show Sub-Vendo directly after Payments. Station pricing selects existing rates. Collections opens the existing reports with a station filter. No second sales, voucher or customer system.

## Dashboard

| Submenu | Base | Extended | Optional | Sub-Vendo |
| --- | --- | --- | --- | --- |
| Overview | D-01–D-05 | — | — | — |

## Customers

| Submenu | Base | Extended | Optional | Sub-Vendo |
| --- | --- | --- | --- | --- |
| WiFi users | C-01–C-03 | C-04–C-06 | — | — |
| Sessions | C-07–C-08 | C-09–C-11 | — | — |
| Stored credit | C-12–C-13 | — | — | — |
| Access rules | C-14 | C-15 | — | — |

## Rates & passes

| Submenu | Base | Extended | Optional | Sub-Vendo |
| --- | --- | --- | --- | --- |
| Time rates | R-01–R-02 | R-03 | — | — |
| Data rates | — | R-04 | — | — |
| Pause policy | R-05–R-06 | R-07–R-09 | — | — |
| Points | — | — | R-10 | — |
| Spin wheel | — | — | R-11–R-12 | — |

## Vouchers

| Submenu | Base | Extended | Optional | Sub-Vendo |
| --- | --- | --- | --- | --- |
| Voucher list | V-01–V-04 | V-05 | — | — |
| Voucher options | — | V-06–V-07 | — | — |
| Print layout | — | V-08 | — | — |

## Payments

| Submenu | Base | Extended | Optional | Sub-Vendo |
| --- | --- | --- | --- | --- |
| Coin slot | P-01–P-03 | — | — | — |
| Insertion rules | P-04–P-06 | P-07 | — | — |
| Additional hardware | — | — | P-08–P-09 | — |

## Sales

| Submenu | Base | Extended | Optional | Sub-Vendo |
| --- | --- | --- | --- | --- |
| Transactions | S-01–S-02 | — | — | — |
| Reports | S-03 | S-04–S-05 | — | — |

## Portal

| Submenu | Base | Extended | Optional | Sub-Vendo |
| --- | --- | --- | --- | --- |
| Appearance | U-01–U-02 | U-03–U-04 | — | — |
| Content | U-05–U-06 | U-07–U-08 | — | — |

## Network

| Submenu | Base | Extended | Optional | Sub-Vendo |
| --- | --- | --- | --- | --- |
| Interfaces | N-01–N-03 | N-04–N-06 | — | — |
| DHCP & DNS | N-07 | N-08 | — | — |
| Bandwidth | N-09 | N-10–N-11 | — | — |
| Access filters | N-12 | N-13 | — | — |
| Multi-WAN | — | N-14 | — | — |

## System

| Submenu | Base | Extended | Optional | Sub-Vendo |
| --- | --- | --- | --- | --- |
| General | Y-01–Y-02 | Y-03 | — | — |
| Administrator accounts | Y-04–Y-05 | Y-06–Y-07 | — | — |
| Logs | Y-08 | Y-09 | — | — |
| Diagnostics | Y-10 | Y-11–Y-12 | — | — |
| Storage & backup | Y-13 | Y-14–Y-16 | — | — |
| Update Center | Y-17–Y-19 | — | — | — |
| Power | Y-20 | — | — | — |
| Machine trust | — | Y-21 | — | — |

## Sub-Vendo

| Submenu | Base | Extended | Optional | Sub-Vendo |
| --- | --- | --- | --- | --- |
| Stations | — | — | — | M-01–M-05 |
| Station pricing | — | — | — | M-06–M-07 |
| Collections | — | — | — | M-08–M-09 |
| Station updates | — | — | — | M-10 |

## Central management

| Submenu | Base | Extended | Optional | Sub-Vendo |
| --- | --- | --- | --- | --- |
| Gateways | — | — | F-01–F-02 | — |

## Extensions

| Submenu | Base | Extended | Optional | Sub-Vendo |
| --- | --- | --- | --- | --- |
| Installed modules | — | — | X-01 | — |
| Marketplace | — | — | X-02–X-03 | — |
| AI & MCP | — | — | X-04–X-05 | — |
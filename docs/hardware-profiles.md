# VerizonX · x86 hardware profiles

The host routes traffic and owns DHCP, captive sessions and accounting. The external access point bridges WiFi clients to the hotspot LAN. Internal WiFi is not a substitute for either Ethernet interface in these profiles.

## Netbook

**Reference layout:** one built-in Ethernet port, two available USB ports, internal boot storage. A USB boot drive requires an additional port. The same topology applies to a single-NIC mini PC.

```mermaid
flowchart LR
    ISP["ISP modem · LAN"] --- WAN
    subgraph HOST["Netbook · VerizonX"]
        WAN["Built-in Ethernet · WAN"] --> GW["Gateway"]
        GW --> LAN["USB 1 · hotspot LAN"]
        UART["USB 2 · serial"] --> GW
    end
    LAN --- NIC["TP-Link UE306"]
    NIC --- INJ["Injector · LAN input"]
    INJ -->|"PoE output"| AP["EAP110-Outdoor · bridge"]
    AP -. WiFi .- Phones["Customers"]
    COIN["Allan 1239"] -->|"Conditional direct RXD"| TTL["5-pin CP2102"]
    TTL --> UART
```

USB 1 and USB 2 identify physical connections, not kernel device numbers. The diagram shows signal paths, not power wiring. The [direct RXD electrical contract](coin-rxd.md) applies independently of the host.

| Constraint | Qualification criterion |
| --- | --- |
| CPU | 32-bit target: Pentium 4 class with SSE2. A model family or Atom label alone is insufficient. |
| Memory | 512 MiB is the VM test configuration, not a production minimum. Record free memory under expected client load. |
| Ethernet | Both interfaces appear at first boot. Check the actual USB adapter revision and driver binding. |
| USB contention | Simultaneous LAN traffic and coin bursts produce no reader disconnects, missing pulses or duplicate credits. |
| Lid and power | Closing the lid must not suspend routing. Verify restart after power loss and recovery of the modem and AP separately. |
| Storage | Admin state, sales and paused balances survive a clean reboot. |

## Dual Ethernet

**Reference host:** Acer Veriton X4650G with two detected non-USB Ethernet interfaces. This layout leaves USB available for the reader and storage. An additional USB Ethernet adapter does not automatically replace the second onboard port.

```mermaid
flowchart LR
    ISP["ISP modem"] --- WAN["NIC A · WAN"]
    WAN --> GW["VerizonX · mini PC"]
    GW --> LAN["NIC B · LAN"]
    LAN --- INJ["Injector · LAN input"]
    INJ -->|"PoE output"| AP["EAP110-Outdoor"]
    TTL["CP2102 · coin reader"] -->|"USB"| GW
```

## USB-only

**Candidate, not hardware-qualified.** A host without Ethernet needs two supported USB Ethernet adapters plus a serial adapter. With USB boot media this becomes four USB devices.

```mermaid
flowchart LR
    ISP["Modem"] --- A["USB Ethernet A · WAN"]
    A --- H["VerizonX · laptop"]
    H --- B["USB Ethernet B · LAN"]
    B --- I["Injector · LAN input"]
    I -->|"PoE output"| AP["Access point"]
    C["CP2102"] --- H
```

Two USB NICs can enumerate in a different order. Record each adapter's MAC address, physical port and assigned role across cold boots. Reject the layout if roles change or a late adapter leaves a role unbound.

## Interface selection

[First-boot logic](../openwrt_overlay/etc/uci-defaults/99-veritonfi-setup) scans physical Ethernet-type devices under `/sys/class/net`, skipping wireless entries. Non-USB devices precede USB devices. The first candidate becomes WAN, the second LAN. Fallback names `eth0` and `eth1` do not prove either device exists.

| Role | Default |
| --- | --- |
| WAN | DHCP client; upstream subnet must not overlap the LAN |
| LAN | `10.0.0.1/24`; DHCP pool `10.0.0.10–10.0.0.249`, 12-hour leases |
| Portal / admin | `http://10.0.0.1:100/` and `/admin` on the same host |
| Reader | `SERIAL_PORT`, default `/dev/ttyUSB0` |

Read-only runtime diagnostics:

```sh
grep -m1 '^flags' /proc/cpuinfo
ip -br link
ip -br address
ip route
uci get network.wan.device
uci get network.lan.device
ls -l /sys/class/net/*/device/driver
ls -l /dev/ttyUSB*
logread | grep -Ei 'cp210|ttyUSB|coin_rxd|usb disconnect'
```

## Firmware

| CPU and boot mode | Image under `dist/VerizonX/` |
| --- | --- |
| 32-bit x86 · legacy BIOS | `x86-32/VerizonX-x86-32-BIOS.img.gz` |
| Compatible x86 · IA32 UEFI | `x86-32/VerizonX-x86-32-UEFI.img.gz` |
| x86-64 · legacy BIOS | `x86-64/VerizonX-x86-64-BIOS.img.gz` |
| x86-64 · x64 UEFI | `x86-64/VerizonX-x86-64-UEFI.img.gz` |

UEFI bitness is a firmware property. A 64-bit CPU can have IA32 firmware. Neither image family targets ARM. See [build targets](../README.md#build) and [driver packages](../build_openwrt_25_12_6.sh).

### Validation scope

| Environment | Evidence |
| --- | --- |
| 32-bit QEMU, BIOS and IA32 UEFI, two emulated Ethernet NICs | LAN portal, admin setup and login, monitoring, logs, WAN web blocking and shutdown passed |
| Physical netbook, USB Ethernet, CP2102 and Allan 1239 | Pending physical verification; VM results do not cover USB timing, signal levels or sustained throughput |

Hardware reports should include host model, CPU flags, RAM, firmware mode, image checksum, NIC IDs and drivers, USB topology, cold-boot role mapping, measured throughput and expected versus credited pulses. Exclude credentials, customer identifiers and database exports.

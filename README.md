<img src="portal/assets/VerizonX.svg" width="58" alt="VerizonX logo">

# VerizonX

A Piso WiFi gateway for **32-bit and 64-bit x86 netbooks, laptops and mini PCs** with two Ethernet interfaces. Customers buy time with coins or vouchers and can pause a paid session. The admin dashboard shows sales, connected devices, bandwidth and system health.

The Go binary embeds the portal, admin UI and SQLite schema. It creates `VerizonX.db` on first boot. No Node.js or PHP service is needed.

<p>
  <img src="docs/portal.png" width="260" alt="Customer portal with three WiFi rates and separate IP and MAC rows">
  <img src="docs/waiting.png" width="260" alt="Waiting for the coin slot">
</p>

## Application updates

Existing VerizonX v1.0.0 installations can install [app patches](https://github.com/evorajhonj/VerizonX/releases) without flashing a disk. See the [update contract, checksum verification and recovery procedure](docs/updates.md). These archives are not bootable firmware.

## Hardware profiles

| Host | WAN | Hotspot LAN | Reference |
| --- | --- | --- | --- |
| Netbook or laptop with one Ethernet port | Built-in | USB Ethernet | [Netbook topology](docs/hardware-profiles.md#netbook) |
| Mini PC or desktop with two Ethernet ports | First onboard NIC | Second onboard NIC | [Dual Ethernet](docs/hardware-profiles.md#dual-ethernet) |
| Laptop without Ethernet | USB adapter A | USB adapter B | [USB-only candidate](docs/hardware-profiles.md#usb-only) |

[Firmware and validation matrix](docs/hardware-profiles.md#firmware) · [Coin reader interface](docs/coin-rxd.md)

### Mini PC wiring

Example hardware: Acer Veriton X4650G as the gateway, TP-Link UE306 as the second Ethernet adapter when needed, TP-Link EAP110-Outdoor, Allan 1239 and CP2102.

```mermaid
flowchart LR
  ISP["ISP modem · LAN"] -->|"1 · Ethernet"| WAN
  subgraph GW["Mini PC · VerizonX"]
    WAN["WAN · DHCP"] --> LAN["Hotspot LAN · 10.0.0.1"]
    USB["USB · ttyUSB0"]
  end
  LAN -->|"2 · Ethernet"| INJ["24 V passive injector · LAN in"]
  INJ -->|"3 · PoE out"| AP["EAP110-Outdoor · AP mode"]
  AP -. WiFi .-> Phones["Customer phones"]
  PSU["Protected supply"] --> COIN["Allan 1239"]
  COIN -->|"Verified open collector · 3.3 V pull-up"| TTL["CP2102 · RXD"]
  TTL -->|"USB"| USB
```

**Before first boot:** leave the public access point disconnected. Use cable 2 to connect a trusted laptop directly to the mini PC's hotspot LAN. Move it to the injector’s **LAN** port only after creating the admin account. The powered **PoE** port goes only to the access point.

**Hardware contract:** [Allan 1239 → CP2102 direct RXD](docs/coin-rxd.md) requires a verified open-collector output without an internal pull-up. Do not connect an unknown signal or 12 V to RXD. See also [EAP110-Outdoor specifications](https://www.omadanetworks.com/ph/business-networking/omada-wifi-outdoor/eap110-outdoor/).

## Build

Use Go 1.22 or newer. For firmware, use an x86-64 Linux host with the OpenWrt ImageBuilder prerequisites, Bash, curl, tar, zstd, gzip, and gdisk (`sgdisk`). Build as an ordinary user. The first image build needs internet access.

```sh
go mod download
go test ./...
go vet ./...
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -buildvcs=false -trimpath -ldflags="-s -w" -o veritonfi .
bash build_openwrt_25_12_6.sh
(cd dist/VerizonX/x86-64 && sha256sum -c SHA256SUMS)
```

For **32-bit x86** (Pentium 4 class with SSE2, not ARM), use the same x86-64 Linux build host and replace the last three commands with:

```sh
CGO_ENABLED=0 GOOS=linux GOARCH=386 GO386=sse2 go build -buildvcs=false -trimpath -ldflags="-s -w" -o veritonfi-386 .
bash build_openwrt_25_12_6.sh x86-32
(cd dist/VerizonX/x86-32 && sha256sum -c SHA256SUMS)
```

Both targets install the binary as `veritonfi`. Build settings come from `defaults/`, not the operator’s local configuration. Do not run the appliance binary on your workstation: its normal startup configures the network and firewall.

## Release artifacts

Only the architecture directories under `dist/VerizonX/` contain current firmware. Each has its own `SHA256SUMS` and two compressed disk images. Do not publish the entire working directory or legacy files in `dist/`.

| Target | Legacy BIOS | UEFI |
| --- | --- | --- |
| x86-64 | `VerizonX-x86-64-BIOS.img.gz` | `VerizonX-x86-64-UEFI.img.gz` |
| x86-32 | `VerizonX-x86-32-BIOS.img.gz` | `VerizonX-x86-32-UEFI.img.gz` |

The source archive contains tracked files only. It is not the complete firmware source bundle. See [third-party notices and release requirements](THIRD_PARTY.md).

## First boot

1. Choose **x86-64** in `dist/VerizonX/x86-64/` for modern mini PCs or **x86-32** in `dist/VerizonX/x86-32/` for older hardware. For legacy boot use **BIOS**. For **UEFI**, match the firmware: x64 requires the 64-bit image and IA32 requires the 32-bit image, even on a 64-bit CPU. Extract the `.img.gz` and flash the image to a dedicated boot drive. **This erases the selected drive.** Keep the drive installed.
2. Connect the network adapters before boot. The first detected built-in Ethernet port is normally WAN. For LAN use the second built-in port, or the UE306 if there is only one. Check the console; option **[4]** swaps the ports. Keep the ISP network separate from `10.0.0.0/24`.
3. Set the trusted laptop to DHCP. Within 15 minutes open [Admin setup](http://10.0.0.1:100/admin). The first LAN client to complete setup owns the account. Choose a username and a unique password of at least 15 characters. There is no factory password.
4. Sign in, leave WAN web access off and use an isolated network for administration. HTTP is unencrypted. Restart an unclaimed unit if the setup window expires.
5. Connect the injector and access point as shown. Use a private test SSID with no second DHCP server or captive portal. Visit the [customer portal](http://10.0.0.1:100/) from two phones and confirm their MAC addresses differ.

## Bench test

| Price | Pulses | Time added |
| --- | ---: | ---: |
| ₱1 | 1 | 15 minutes |
| ₱5 | 5 | 1 hour |
| ₱10 | 10 | 3 hours |

- Verify **Timer rates** against the acceptor's actual programming. Check each coin separately, confirm the correct phone receives the time, and compare with **Sales inventory**.
- Under **Coin slot**, defaults are 15 seconds for the first coin, 60 seconds after each coin, a 5-second waiting check and a 1-minute cooldown after 3 empty turns. Payment resets the streak. Waiting is automatic retry, not a guaranteed queue.
- While phone A owns the slot, choose **Wait for slot** on B. Do not insert coins until the payment window opens on the intended phone. The reader cannot identify the person dropping a coin.
- Pause on A, refresh, then resume. A top-up during a pause should not restart the countdown.
- Back up sales and sessions before updating. Keep account recovery information separately. Test physical hardware before opening to customers.

## License

Copyright © 2026 VerizonX contributors. Original project code is licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`), without warranty. See [third-party notices](THIRD_PARTY.md) for fonts, dashboard design and firmware components.

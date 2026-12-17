# x86 driver and first-boot review · dev.12

Static inspection of local extracted files, not a hardware test. No vendor firmware was executed or incorporated. Reference locations are relative to the ignored reference/ directory, not dependencies. Presence means a matching kernel module file was found (.ko or compressed .ko.xz); absence does not exclude built-ins, downloads or user-space support.

## Expanded wired driver profile · dev.12

The matrix below records the **earlier baseline**. Both new driver builds use [the same package profile](../tools/drivers.sh) and corresponding 6.12.112 target packages. The [build gate](../tools/verify_drivers.py) checks the packaged rootfs archive for 57 required kernel components (52 modules and 5 built-ins), nine autoload entries and Realtek USB firmware. Package presence does not establish correct physical-device operation.

| Group | Both i686 and x86_64 |
| --- | --- |
| Intel and Broadcom | e100, e1000, e1000e, igb, igc, ixgbe, tg3, bnx2 |
| Realtek PCI | 8139cp, 8139too, r8169, r8125, r8126, r8127 |
| Other wired NICs | alx, atl1c, atl1e, atl2, via-rhine, via-velocity, sky2, forcedeth, pcnet32, built-in virtio_net |
| USB Ethernet | ASIX including AX88179, RTL8150/8152, AQC111, CDC Ethernet/NCM/EEM, RNDIS, LAN78xx, SMSC75xx/95xx, DM9601, SR9700, MCS7830, Pegasus |
| Serial | CP210x, CH340/341 via ch341, CH348, FTDI, PL2303, CDC ACM |
| Traffic control | CAKE, HTB, u32, flower, police |
| USB controllers | UHCI, OHCI, EHCI and xHCI PCI built in |

The default uses r8169. For an independent compatibility build, VX_REALTEK=r8168 selects the alternative instead of loading both. The alternative profile has not been qualified. CAKE is packaged, not selected automatically: the lab policy still uses HTB. The reader still expects a configured ttyUSB device or test PTY; CDC ACM module inclusion does not enable ttyACM coin input. No automatic hardware billing, physical NIC discovery, wireless AP or modem services are enabled by the package list.

Local BIOS images and their module inventories are under the ignored artifacts/dev.12-drivers-vm-only folder. Check SHA256SUMS there before use. Keep these VM fixtures off physical disks. To repeat the [isolated reboot test](../tools/router_vm.py), use the default e1000 model for x86_64 and set VX_VM_NIC=rtl8139 for i686. Both models passed fresh boot and database reopen, including DHCP, portal DNS, HTTP and the virtual WAN probe. See [VM qualification](phase-7-12.md) for the build order.

## Original baseline

| Image | Kernel tree | AX88179 / RTL8152 | CP210x / CH341 | Intel e1000e / igb / igc | Realtek PCI | HTB / CAKE |
|---|---|---|---|---|---|---|
| LPB 1.1.7.5 | 6.6.110 | both | neither found | all | r8168, r8125 | both |
| KitiFi 2.0.12.115 | 6.12.112 | both | neither found | all | r8169, r8125 | both |
| Adopisoft v6 | 6.12.94 | both | neither found | all | r8169, r8125 | both |
| TarakiFi 1.8.37 | 6.12.94+deb13-amd64 | both | both | all | r8169 | both |
| VerizonX dev.12 x86_64 | 6.12.112 | both | CP210x only | all | r8169 | HTB only |
| VerizonX dev.12 i686 | 6.12.112 | both | CP210x only | e1000e only | r8169 | HTB only |

## Setup evidence

- LPB: rootfs/etc/init.d/lpb-netfix and etc/config/{network,dhcp}. Attempts to normalize onboard Ethernet to eth0 (DHCP WAN), USB to eth1 (10.0.0.1/19 hotspot). The interface named lan is upstream, not the hotspot. Disk resize hooks are present.
- KitiFi: rootfs/etc/uci-defaults/10-kitifi-setup and 96-kitifi-coin. Board-aware selection with overrides, DHCP upstream by default, hotspot bridge default 10.0.0.1/22. Coin GPIO settings retained on upgrade. This is the extracted image, not a different source version.
- Adopisoft: rootfs/etc/uci-defaults/10-network, 75-captive-dns, 85-force-dhcp-server, and opt/flarewifi/app/core/resources/views/admin/setup/index.templ. Generic x86 pins eth0 to WAN and eth1 to LAN bridge at 10.0.0.1/20. Setup UI includes language, currency and timezone. Network defaults are distinct from owner setup.
- TarakiFi: rootfs/usr/local/sbin/tarakifi-x86-firstboot, opt/tarakifi/customer/app/services/x86_network.py and etc/systemd/system/tarakifi-*. Prefers onboard WAN, supports explicit WAN MAC, persists the network plan, bridges other ports and has a single-port VLAN 22 fallback. Separate grow-root, hotplug and network guard units exist.
- VerizonX: [builder](../tools/image.sh), [role fixture](../tools/vm-init), [reader](../apps/gateway/src/reader.rs). The two built guest trees have usbserial, cp210x, ax88179_178a, r8152 and corresponding module load entries. VM roles are fixture-specific. Unknown NICs are not automatically configured; no real WAN or public DHCP setup was tested. The image service does not set VX_COIN_TTY or VX_BENCH_TTY.

## Recommended single-box profile (not installed)

1. Inventory permanent MAC, bus, kernel driver and link state. Propose the Acer onboard Ethernet for WAN and the USB adapter for hotspot LAN. Require confirmation for ambiguous adapters, persist by identity and do not silently swap ports after unplugging a USB device. Keep DHCP off until upstream and customer interfaces are distinct and subnets do not overlap.
2. [TP-Link's UE306 specification](https://www.tp-link.com/nordic/home-networking/computer-accessory/ue306/) lists AX88179. Confirm the actual revision and USB ID. Use the EAP110-Outdoor as a bridged access point on the hotspot segment, with the gateway as DHCP authority. It does not require a local WiFi radio driver on the mini PC.
3. Treat CP2102 detection separately from a working coin acceptor. Match the USB device to a stable serial path and calibrate without billing. The actual Allan 1239 interface, pulse quality, electrical compatibility and disconnect behavior remain unverified. See [reader contract](phase-5.md).
4. Prioritize stable interface assignment, rollback on failed network setup, LAN-only enrollment and reader diagnostics over optional driver expansion. The UE306 and CP2102 do not by themselves justify adding CH341 or CAKE. Check each target's own kernel package set; do not transplant kernel modules from other firmware.

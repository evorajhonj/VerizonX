# VerizonX v2 / Eee PC 1000HA — wired hardware candidate

For the new full-system layout, see [Eee A/B test images and rollback](eee-ab.md). The earlier RC below is single-slot.

This is a whole disk BIOS image for i686, not an installer or a VM data disk.
The image starts directly on the media it is written to. Only test on a spare
drive. Do not overwrite the original Eee PC disk. Do not use for public sales.

## Bench startup

1. Verify the SHA-256 of the compressed file. Use an image writer in raw mode
   on a spare drive (1 GB or larger). Decompress .gz first if the writer
   requires .img. Writing erases the selected drive. Verify its model and size.
2. Leave the coin acceptor, ISP and public access point disconnected at first.
   Attach the USB Ethernet adapter before boot. Boot the spare media in BIOS
   mode. The normal first boot initializes the writable overlay within the
   image. It does not resize the original drive or install itself elsewhere.
3. Connect one management computer directly to the USB Ethernet adapter.
   Set the computer's Ethernet IPv4 address to 10.15.0.2, mask 255.255.255.252,
   no gateway or DNS. Disable other connections on this computer during setup.
   Open https://10.15.0.1:8788/admin/ on this isolated cable. The local certificate
   is self-signed. Do not enroll over a shared network.
4. Use the 64-character setup code on the netbook display. Choose a username
   and unique password (at least 15 characters). Check that sign-in works after
   a clean restart before relying on the installation. If no setup code appears,
   stop and record the last screen without sharing any code or password.
5. Connect the onboard Ethernet jack to the modem/router (DHCP). Its LAN must
   not overlap 10.0.0.0/24 or 10.15.0.0/30. Return the management computer
   to automatic addressing for the customer test. Expected DHCP range:
   10.0.0.20–119. Open http://10.0.0.1:8080/ and check IP and MAC.
6. For wireless clients, connect USB Ethernet to the LAN side of the EAP110's
   supplied injector, with its PoE output going only to the AP. Use bridge/AP
   mode, no second DHCP server or NAT. Keep the test SSID private.
7. Check USB serial detection with only the adapter attached. Do not connect
   an unverified 12 V coin signal to a USB UART. Commission and calibrate the
   reader before enabling billing. Test one coin of each denomination, check
   time and receipt, test pause/resume and verify no credit for a second user.

## Scope

Fixed wired profile: onboard WAN, USB LAN. Direct management uses a secondary
address, not a VLAN; the IP filter does not isolate an untrusted shared LAN.
Use a private bench only. Do not change VLAN, static WAN or management mode
settings on this candidate. WAN readiness uses outbound TCP 443 reachability
to 1.1.1.1 or 8.8.8.8, plus the local DNS listener. Restricted test networks may
intentionally show the outage state. No emulated wireless devices, VM state
disk or guest disk expansion hook. The [OTA image](eee-ota.md) supports signed application updates. Physical power controls and
automatic disk expansion are not enabled. The external VM updater is not an
appliance updater. Preserve your original disk as the recovery path.

# Phase 14 · VM hardware qualification

**Scope: isolated BIOS guests only.** The harness creates disposable raw images and QEMU socket pairs. No TAP, host adapter, block-device passthrough or USB passthrough is required. The appliance still needs a separately reviewed physical activation profile before deployment. Use the dev.14 harness with dev.14 images.

## Boot sequence

```mermaid
flowchart LR
    A[128 MiB base partition] --> B[Blank virtual capacity]
    B --> C{Guest preinit}
    C -->|Valid blank tail| D[Extend partition 2 and reboot]
    D --> C
    C -->|Already full| E[Mount writable overlay]
    C -->|Unexpected layout or data| F[Refuse expansion]
    E --> G[Resolve saved MAC roles]
    G --> H[Firewall and WAN DHCP]
    G --> I[LAN DHCP and DNS]
    H --> J[Gateway and connectivity checks]
    I --> J
```

The [preinit hook](../tools/78_vx_grow) runs before first overlay creation. [Disk validation](../apps/gateway/src/vm_disk.rs) requires the lab image marker, QEMU model VX14-ROUTER, the expected disk and sector geometry, and an exact two-partition BIOS layout for expansion. The grow path checks every byte after SquashFS for zeroes, updates only the partition length, syncs and verifies the MBR. It never tries to resize an existing writable filesystem. The harness checks that the MBR is unchanged apart from the new length and checks mounted capacity after reboot. This is not an in-place upgrade path or an EFI/GPT tool.

## Router

[Guest init](../tools/vm-init) maps the test NICs by MAC, applies firewall rules before forwarding, and starts an uplink DHCP client. The simulated ISP supplies the lease and default router. [Lease events](../tools/vm-wan) accept only the isolated test subnet and gateway. Deconfiguration clears the uplink address. IPv4 masquerading is restricted to LAN egress through vxwan0. The portal remains on the LAN; the admin remains on loopback. The test verifies router-to-origin connectivity and phone-to-portal access separately, not Internet access or real ISP interoperability.

## Serial input

The guest loads cp210x. The [probe](../apps/gateway/src/vm_probe.rs) opens a private Linux pseudo-terminal and scratch database. It runs the gateway's serial reader, not the simulated HTTP credit endpoint. It checks unowned pulses, competing reservations, invalid denominations, a valid five-pulse burst, a single ₱5 receipt for 3,600 seconds and zero credit to the other customer. No test sales are written to the router's database.

The normal guest stays in nonbilling bench mode. Explicit `VX_COIN_TTY=auto` selects a single bound CP210x at open/reconnect time, with no fallback to other adapters. Do not combine this with `VX_BENCH_TTY`. Discovery and PTY tests do not qualify USB electrical behavior, Allan pulse timings, real disconnects or permissions on physical hardware.

## Reproduction

Use the [VM build environment](phase-7-12.md) with the vm-router feature, current admin bundle and Python 3.11+. From v2 with QEMU and SeaBIOS configured:

~~~sh
dir=artifacts/dev.14-VM-only
(cd "$dir" && sha256sum -c SHA256SUMS)
python3 -B tools/expansion_refusal.py "$dir"/*x86_64*.img.gz
python3 -B tools/router_vm.py "$dir"/*x86_64*.img.gz
VX_ROOT_MIB=256 VX_VM_NIC=rtl8139 VX_TEST_SWAP=1 python3 -B tools/router_vm.py "$dir"/*i686*.img.gz
~~~

The refusal test fills part of the unused tail and verifies the entire disk hash after refusal. The router harness adds blank virtual capacity only; unlike phase 13 it leaves the partition at 128 MiB for the guest to grow. Default target: 512 MiB. Supported test range: 128–8192 MiB. The second network boot reuses the same overlay, reverses PCI order, and checks database reopen. The swap variant also changes the saved roles and virtual cables. All test disks are discarded on exit.

#!/usr/bin/env python3
"""Check the packaged x86 root filesystem, without loading guest modules."""
import os
from pathlib import PurePosixPath
import sys
import tarfile

required = set("""
e100 e1000 e1000e igb igc ixgbe tg3 bnx2 alx atl1c atl1e atl2
8139cp 8139too r8125 r8126 r8127 via-rhine via-velocity sky2 forcedeth pcnet32
usbnet asix ax88179_178a rtl8150 r8152 aqc111 cdc_ether cdc_ncm cdc_eem
rndis_host lan78xx smsc75xx smsc95xx dm9601 sr9700 mcs7830 pegasus
usbserial cp210x ch341 ch348 ftdi_sio pl2303 cdc-acm
sch_htb cls_u32 cls_flower act_police sch_cake
virtio_net xhci-pci ehci-pci ohci-pci uhci-hcd
""".split())
realtek = os.environ.get("VX_REALTEK","r8169")
if realtek not in {"r8168","r8169"}:
    sys.exit("Unsupported Realtek profile")
required.add(realtek)
autoload = set("""
usb-serial-cp210x usb-serial-ch341 usb-serial-ftdi usb-serial-pl2303 usb-serial-ch348
usb-acm usb-net-asix-ax88179 usb-net-rtl8152 sched-cake
""".split())
modules, builtins, startup, firmware = set(), set(), set(), set()
with tarfile.open(sys.argv[1],"r:gz") as archive:
    for member in archive:
        path = PurePosixPath(member.name)
        if not member.isfile() or not member.size:
            continue
        if path.parts[:2] == ("lib","modules"):
            if path.suffix == ".ko":
                modules.add(path.stem)
            if path.name == "modules.builtin":
                builtins.update(PurePosixPath(line.decode().strip()).stem for line in archive.extractfile(member))
        elif path.parts[:2] == ("etc","modules.d"):
            startup.add(path.name)
        elif path.parts[:3] == ("lib","firmware","rtl_nic"):
            firmware.add(path.name)
missing = (required - modules - builtins) | (autoload - startup)
if not any(name.startswith("rtl815") for name in firmware):
    missing.add("Realtek USB firmware")
if missing:
    sys.exit("Driver check failed: "+", ".join(sorted(missing)))
if {"r8168","r8169"} <= modules | builtins:
    sys.exit("Overlapping r8168/r8169 profiles")
for name in sorted(required):
    print(name, "built-in" if name in builtins else "module")
print(f"PASS: {len(required)} driver and traffic-control checks, {len(autoload)} autoload entries, Realtek USB firmware")

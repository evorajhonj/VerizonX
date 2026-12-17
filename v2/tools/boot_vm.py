#!/usr/bin/env python3
"""Smoke boot a compressed raw disk in an isolated VM with no network cards."""
import gzip
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

with tempfile.TemporaryDirectory(prefix="vx-boot-") as temp:
    image = Path(temp) / "guest.img"
    with gzip.open(sys.argv[1],"rb") as src, image.open("wb") as dst:
        shutil.copyfileobj(src,dst)
    log = Path(temp) / "serial.txt"
    cmd = [os.getenv("QEMU","qemu-system-x86_64"),"-machine","pc,accel=tcg",
           "-m","384","-nic","none","-display","none","-monitor","none",
           "-serial","file:"+str(log),"-no-reboot","-snapshot",
           "-drive",f"file={image},format=raw,if=ide"]
    mode="BIOS"
    if os.getenv("OVMF"):
        mode="UEFI"
        fw=Path(os.environ["OVMF"])
        prefix="OVMF32" if (fw/"OVMF32_CODE_4M.fd").is_file() else "OVMF"
        nvram=Path(temp)/"vars.fd"
        shutil.copyfile(fw/(prefix+"_VARS_4M.fd"),nvram)
        cmd+=["-drive",f"if=pflash,format=raw,unit=0,readonly=on,file={fw}/{prefix}_CODE_4M.fd",
              "-drive",f"if=pflash,format=raw,unit=1,file={nvram}"]
    if os.getenv("SEABIOS"):
        cmd += ["-L",os.environ["SEABIOS"]]
    p = subprocess.Popen(cmd)
    try:
        for _ in range(150):
            output = log.read_text(errors="replace") if log.exists() else ""
            if "VX2_GATEWAY_BOOT_OK" in output and (mode=="BIOS" or "VX_EFI_OK" in output):
                print(f"PASS: {mode} boot and loopback API",Path(sys.argv[1]).name)
                break
            if p.poll() is not None or "VX2_GATEWAY_BOOT_FAILED" in output:
                print(output[-1100:])
                sys.exit("Boot probe failed")
            time.sleep(1)
        else:
            print(output[-1100:])
            sys.exit("Boot timed out")
    finally:
        p.terminate()
        p.wait(timeout=10)

"""Firmware handoff exercise: two independent boot disks and private ext4 data."""
from pathlib import Path
import sys
import subprocess
import tempfile
import os

import firmware_vm as fw
import router_vm as vm

if __name__=="__main__":
    _,image,bundle,trust=sys.argv
    mode="uefi" if vm.uefi else "bios"
    arch="i686" if "i686" in Path(image).name else "x86_64"
    os.environ["VX_ROOT_MIB"]="128"
    with tempfile.TemporaryDirectory(prefix="vx17-fw-") as t:
        root=Path(t)/"machine"
        fw.initialize(root,Path(image),arch,mode,Path(trust))
        saved=root/"A"/"data.img"
        with (root/"upload").open("xb") as f:
            f.write(Path(bundle).read_bytes())
        subprocess.run(["debugfs","-w","-R","write upload /pending.vxf",saved],cwd=root,check=True)
        print("Testing original disk and dedicated state volume",flush=True)
        vm.cycle(root/"A",False)
        fw.extract(root,root/"pending.vxf")
        signed=root/"pending.vxf"
        assert signed.read_bytes()==Path(bundle).read_bytes()
        tampered=bytearray(signed.read_bytes())
        tampered[-1]^=1
        (root/"bad").write_bytes(tampered)
        for path,seq,platform in [(root/"bad",17,arch),(signed,18,arch),(signed,17,"i686" if arch=="x86_64" else "x86_64")]:
            try:
                fw.verify(path,root/"trust.pem",platform,mode,seq)
            except ValueError:
                continue
            raise AssertionError("unsafe update")
        print("PASS: altered payload, wrong architecture and stale firmware rejected",flush=True)
        def check(candidate):
            assert fw.status(root)["active"]=="A"
            vm.cycle(candidate,True)
            return True
        assert fw.install(root,signed,check)=="B-18"
        assert fw.status(root)["active"]=="B-18"
        assert saved.exists()
        print("PASS: signed full disk promoted, prior disk retained and data reopened",flush=True)

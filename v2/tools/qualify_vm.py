"""Offline, serial VM release checks. Fail closed; never flash or publish."""
import argparse
from pathlib import Path
import os
import subprocess
import tempfile
import time
import json
import fcntl
import hashlib
import router_vm as vm
from verify_update import inspect


def verify(d):
    names={}
    for line in (d/"SHA256SUMS").read_text().splitlines():
        digest,name=line.split("  ",1)
        if name in names or name not in {"trust.pem","i686-ui.vxu","x86_64-ui.vxu","i686-bios.img.gz","x86_64-bios.img.gz"}:
            raise ValueError("unexpected artifact")
        path=d/name
        if path.is_symlink() or not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest()!=digest:
            raise ValueError("artifact mismatch")
        names[name]=digest
    if len(names)!=5:
        raise ValueError("incomplete artifact set")
    return names


def trial(d,arch,soak):
    image=d/(arch+"-bios.img.gz")
    package=d/(arch+"-ui.vxu")
    sequence=inspect(package,d/"trust.pem",arch,21)["sequence"]
    with tempfile.TemporaryDirectory(prefix="vx22-check-") as temp:
        root=Path(temp)
        vm.provision(image,root/"base.img",128)
        vm.provision(image,root/"router.img",128)
        seed=root/"seed"
        seed.mkdir()
        (seed/"pending.vxu").write_bytes(package.read_bytes())
        data=root/"data.img"
        with data.open("xb") as f:
            f.truncate(192*1024*1024)
        subprocess.run(["mke2fs","-q","-t","ext4","-O","^orphan_file","-L","VX17-STATE","-d",seed,data],check=True)
        os.environ.update(VX_ROOT_MIB="128",VX_BUSINESS="1",VX_PRICING="1",VX_CUSTOMERS="1",VX_LOAD="1",
                          VX_VM_NIC="rtl8139" if arch=="i686" else "e1000")
        print("BOOT",arch,"with staged app",flush=True)
        vm.cycle(root,False)
        subprocess.run(["debugfs","-R","dump /slots.json selection",data],cwd=root,check=True)
        if json.loads((root/"selection").read_text())!=[sequence,sequence]:
            raise RuntimeError("signed app was not promoted")
        print("PASS:",arch,"signed app active",flush=True)
        if soak:
            os.environ["VX_SOAK_SECONDS"]="86400"
        vm.cycle(root,True)
        print("PASS:",arch,"reboot complete",flush=True)


def recovery_trial(d, arch):
    """Hard stop before receipt commit, replay, then offline recovery on separate disks."""
    with tempfile.TemporaryDirectory(prefix="vx21-recovery-") as temp:
        root=Path(temp)
        image=d/(arch+"-bios.img.gz")
        for name in ("base.img","router.img"):
            vm.provision(image,root/name,128)
        saved=os.environ.copy()
        try:
            os.environ.pop("VX_SOAK_SECONDS",None)
            os.environ.update(VX_ROOT_MIB="128",VX_BUSINESS="1",VX_PRICING="1",
                              VX_POWER_CUT="1",VX_SALE_CUT="1",VX_TEST_RECOVERY="1",
                              VX_VM_NIC="rtl8139" if arch=="i686" else "e1000")
            print("RECOVERY",arch,flush=True)
            vm.cycle(root,False)
            vm.cycle(root,True)
            vm.recovery(root)
        finally:
            os.environ.clear()
            os.environ.update(saved)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("directory",type=Path)
    parser.add_argument("--endurance",action="store_true")
    parser.add_argument("--recovery",action="store_true",help="also simulate interrupted settlement and offline restore for each target")
    parser.add_argument("--arch",choices=("both","i686","x86_64"),default="both")
    args=parser.parse_args()
    if vm.uefi:
        parser.error("BIOS suite requires OVMF unset")
    for key in ("VX_BUNDLE","VX_POWER_CUT","VX_SALE_CUT","VX_TEST_RECOVERY","VX_SOAK_SECONDS","VX_TEST_SWAP"):
        os.environ.pop(key,None)
    d=args.directory.resolve(strict=True)
    with (d/"qualification.lock").open("a") as fd:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        inputs=verify(d)
        started=time.monotonic()
        targets=["i686","x86_64"] if args.arch=="both" else [args.arch]
        for arch in targets:
            if args.recovery:
                recovery_trial(d,arch)
            trial(d,arch,args.endurance and arch==targets[-1])
        if verify(d)!=inputs:
            raise RuntimeError("artifacts changed during qualification")
        print("PASS: selected VM checks",targets,"elapsed seconds",int(time.monotonic()-started),flush=True)
        print("NOT A RELEASE: physical, scale and platform gates are separate.")


if __name__=="__main__":
    main()

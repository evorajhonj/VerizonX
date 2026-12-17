"""Offline VM-only controller for signed complete-disk packages, never host devices."""
from pathlib import Path
import argparse
import os
import socket
import tempfile
import time
import firmware_vm as firmware
import router_vm as vm


def probe(root,watch=None,expand=True):
    # No phone console mutations. Require routing, storage, restored database and the gateway.
    if expand:
        vm.grow(root)
    a,b=socket.socketpair()
    c,d=socket.socketpair()
    procs=[]
    try:
        procs.append(vm.boot(root,"router",[(a,"02:56:58:00:00:01"),(c,"02:56:58:00:00:02")]))
        procs.append(vm.boot(root,"origin",[(d,"02:56:58:00:00:03")]))
        router=procs[0]
        for _ in range(420):
            output=(root/"router.log").read_text(errors="replace")
            if any(p.poll() is not None for p in procs) or "VX2_GATEWAY_BOOT_FAILED" in output:
                return False
            markers=["VX_STATE_MOUNTED","VX_DATABASE_REOPEN","VX_WAN_ORIGIN_OK","VX2_GATEWAY_BOOT_OK"]
            if watch:
                markers.remove("VX_DATABASE_REOPEN")
            if vm.uefi:
                markers.append("VX_EFI_OK")
            if all(m in output for m in markers):
                router.stdin.write(b"\n")
                router.stdin.flush()
                time.sleep(3)
                if watch:
                    watch(router,root/"router.log")
                router.stdin.write(b"sync; poweroff\n")
                router.stdin.flush()
                return router.wait(timeout=60)==0
            time.sleep(1)
        return False
    finally:
        for p in procs:
            vm.stop(p)
        for s in (a,b,c,d):
            s.close()


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("root",type=Path)
    commands=p.add_subparsers(dest="command",required=True)
    init=commands.add_parser("initialize")
    init.add_argument("image",type=Path)
    init.add_argument("trust",type=Path)
    init.add_argument("--arch",choices=["x86_64","i686"],required=True)
    init.add_argument("--capacity",type=int,default=256)
    commands.add_parser("status")
    apply=commands.add_parser("apply")
    apply.add_argument("--stopped",required=True,action="store_true")
    args=p.parse_args()
    root=args.root.resolve()
    mode="uefi" if vm.uefi else "bios"
    if args.command=="initialize":
        if mode=="uefi" and (args.arch=="i686") != (Path(os.environ["OVMF"])/"OVMF32_CODE_4M.fd").is_file():
            p.error("Select matching IA32 or X64 OVMF")
        firmware.initialize(root,args.image,args.arch,mode,args.trust,args.capacity)
        os.environ["VX_ROOT_MIB"]=str(args.capacity)
        vm.grow(root/"A")
    if args.command=="apply":
        state=firmware.status(root)
        if mode!=state["mode"]:
            p.error("boot mode mismatch: check OVMF")
        if vm.uefi and (state["arch"]=="i686") != (Path(os.environ["OVMF"])/"OVMF32_CODE_4M.fd").is_file():
            p.error("UEFI architecture mismatch")
        os.environ["VX_ROOT_MIB"]=str(state["capacity"])
        with tempfile.TemporaryDirectory() as tmp:
            package=Path(tmp)/"upload"
            firmware.extract(root,package)
            firmware.install(root,package,probe)
    print(firmware.status(root))


if __name__=="__main__":
    main()

"""Single-owner QEMU supervisor; watch the guest's atomically staged upload."""
import fcntl
import hashlib
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time

import firmware_vm as fw
import router_vm as vm
from firmware_controller import probe


def window(text):
    if not re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]-(?:[01][0-9]|2[0-3]):[0-5][0-9]",text):
        raise ValueError("expected HH:MM-HH:MM in Manila time")
    start,end=(int(t[:2])*60+int(t[3:]) for t in text.split("-"))
    if start==end:
        raise ValueError("empty maintenance window")
    return start,end


def permitted(bounds,epoch):
    if bounds is None:
        return True
    start,end=bounds
    minute=(int(epoch)//60+480)%1440
    return (minute-start)%1440 < (end-start)%1440


def event(root,state,outcome,digest=None):
    history=state.setdefault("history",[])
    history.append(dict(at=int(time.time()),outcome=outcome,active=state["active"],
                        floor=state["floor"],trial=state["trial"],sha256=digest))
    state["history"]=history[-64:]
    fw.commit(root,"state",fw.encode(state))


def wait_for_upload(root, last, bounds=None):
    detected=None
    def monitor(p,log):
        nonlocal detected
        offset=log.stat().st_size
        while p.poll() is None:
            if not permitted(bounds,time.time()):
                time.sleep(5)
                continue
            p.stdin.write(b"f=/etc/verizonx/pending.vxf; if test -s $f; then stamp=$(ls -i $f | awk '{print $1}'); if [ \"$stamp\" != \"$prior\" ]; then sha256sum $f; prior=$stamp; fi; fi\n")
            p.stdin.flush()
            time.sleep(5)
            with log.open("rb") as f:
                f.seek(offset)
                lines=f.read()
                offset+=len(lines)
            found=re.search(rb"(?m)^([a-f0-9]{64})\s+/etc/verizonx/pending.vxf",lines)
            if found and found[1].decode()!=last:
                if not permitted(bounds,time.time()):
                    p.stdin.write(b"prior=\n")
                    p.stdin.flush()
                    continue
                detected=found[1].decode()
                print("Detected staged firmware; shutting down guest for trial",flush=True)
                return
        raise RuntimeError("active guest exited")
    if not probe(root,watch=monitor,expand=False):
        raise RuntimeError("active boot failed")
    return detected


def supervise(root,once=False,bounds=None):
    with (root/"supervisor.lock").open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        while True:
            state=fw.status(root)
            if state["mode"]!=("uefi" if vm.uefi else "bios"):
                raise ValueError("boot mode mismatch")
            if vm.uefi and (state["arch"]=="i686") != (Path(os.environ["OVMF"])/"OVMF32_CODE_4M.fd").is_file():
                raise ValueError("UEFI architecture mismatch")
            os.environ["VX_ROOT_MIB"]=str(state["capacity"])
            if state["trial"]:
                print("Recovering previous selection after interrupted trial",flush=True)
                event(root,state,"interrupted")
                state["trial"]=None
                fw.commit(root,"state",fw.encode(state))
            active=root/state["active"]
            detected=wait_for_upload(active,state.get("last_upload"),bounds)
            with tempfile.TemporaryDirectory() as td:
                upload=Path(td)/"upload"
                fw.extract(root,upload)
                digest=hashlib.sha256(upload.read_bytes()).hexdigest()
                if digest!=detected or not permitted(bounds,time.time()):
                    event(root,state,"deferred",digest)
                    if once:
                        return active.name
                    continue
                event(root,state,"detected",digest)
                def health(candidate):
                    return probe(candidate) and probe(candidate,expand=False)
                try:
                    selected=fw.install(root,upload,health)
                except (RuntimeError,ValueError,OSError,subprocess.SubprocessError) as exc:
                    selected=fw.status(root)["active"]
                    if selected!=active.name:
                        raise
                    print("REJECTED: retained",selected,str(exc),flush=True)
                    if not probe(active,expand=False):
                        event(root,fw.status(root),"fallback-unhealthy",digest)
                        raise RuntimeError("fallback unhealthy") from exc
                else:
                    print("PROMOTED",selected,"after two clean boots",flush=True)
                current=fw.status(root)
                current["trial"]=None
                current["last_upload"]=digest
                event(root,current,"retained" if selected==active.name else "promoted",digest)
            if once:
                return selected


if __name__=="__main__":
    import argparse
    import json
    parser=argparse.ArgumentParser()
    parser.add_argument("root",type=Path)
    parser.add_argument("--window",type=window,help="Manila HH:MM-HH:MM, end exclusive")
    parser.add_argument("--history",action="store_true",help="Print VM outcomes without starting a VM")
    args=parser.parse_args()
    root=args.root.resolve(strict=True)
    if args.history:
        print(json.dumps(fw.status(root).get("history",[]),indent=2))
    else:
        supervise(root,bounds=args.window)

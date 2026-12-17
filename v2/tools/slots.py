#!/usr/bin/env python3
"""Offline v2 app slots for the isolated Linux lab. Not a system installer."""
from contextlib import contextmanager
import fcntl
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

import ota


def commit(root, name, data, mode=0o600):
    with tempfile.NamedTemporaryFile(dir=root,delete=False) as f:
        f.write(data)
        os.fchmod(f.fileno(),mode)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name,root/name)
    fd=os.open(root,os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def initialize(root,arch,app,key,sequence):
    # Only a new lab. A caller cannot rotate the key by passing it on an update.
    root.mkdir(mode=0o700)
    manifest=ota.describe(app,arch,sequence)
    commit(root,"trust.pem",key.read_bytes())
    commit(root,"A",app.read_bytes(),0o700)
    commit(root,"state",ota.encode(dict(active="A",floor=sequence,manifest=manifest,trial=None)))


@contextmanager
def locked(root):
    with (root/"lock").open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        state=json.loads((root/"state").read_bytes())
        if state["trial"] is not None:
            # Crash before confirmation: keep the last healthy binary.
            state["trial"]=None
            commit(root,"state",ota.encode(state))
        active=state["active"]
        manifest=state["manifest"]
        if active not in ("A","B") or ota.describe(root/active,manifest["arch"],manifest["sequence"])!=manifest:
            raise ValueError("active slot integrity failure")
        yield state


def stage(root,app,manifest,sig,probe):
    with locked(root) as state:
        slot="B" if state["active"]=="A" else "A"
        with tempfile.TemporaryDirectory(dir=root) as d:
            folder=Path(d)
            for src,dst in [(app,"payload"),(manifest,"manifest"),(sig,"signature")]:
                shutil.copyfile(src,folder/dst)
            subprocess.run([sys.executable,Path(ota.__file__),"verify",folder/"payload",
                            state["manifest"]["arch"],str(state["floor"]),"--manifest",folder/"manifest",
                            "--signature",folder/"signature","--trusted-key",root/"trust.pem"],
                           capture_output=True,check=True)
            candidate=json.loads((folder/"manifest").read_bytes())
            commit(root,slot,(folder/"payload").read_bytes(),0o700)
        state["trial"]=slot
        state["floor"]=candidate["sequence"]
        commit(root,"state",ota.encode(state))
        try:
            if not probe(root/slot):
                raise RuntimeError("trial failed")
            if ota.describe(root/slot,candidate["arch"],candidate["sequence"])!=candidate:
                raise ValueError("slot changed during trial")
        except Exception:
            state["trial"]=None
            commit(root,"state",ota.encode(state))
            raise
        state.update(active=slot,manifest=candidate,trial=None)
        commit(root,"state",ota.encode(state))


def qualify(app,arch):
    # No production data, key material or active service is involved.
    with tempfile.TemporaryDirectory(prefix="vx-slots-") as directory:
        d=Path(directory)
        key,pub,manifest,sig,root=[d/n for n in ("key","pub","manifest","sig","slots")]
        subprocess.run(["openssl","genpkey","-algorithm","ED25519","-out",key],check=True)
        subprocess.run(["openssl","pkey","-in",key,"-pubout","-out",pub],check=True)
        initialize(root,arch,app,pub,1)
        def sign(seq):
            manifest.write_bytes(ota.encode(ota.describe(app,arch,seq)))
            subprocess.run(["openssl","pkeyutl","-sign","-rawin","-inkey",key,
                            "-in",manifest,"-out",sig],check=True)
        def healthy(binary):
            env={k:v for k,v in os.environ.items() if not k.startswith("VX_")}
            return subprocess.run([sys.executable,"-B",Path(__file__).with_name("restore_smoke.py"),binary],
                                  env=env,timeout=45).returncode==0
        sign(2)
        stage(root,app,manifest,sig,healthy)
        with locked(root) as s:
            assert s["active"]=="B"
        for n in (2,3,4,5,6):
            sign(n)
            if n==3:
                manifest.write_bytes(manifest.read_bytes()+b" ")
            candidate=app
            if n==6:
                candidate=d/"altered"
                candidate.write_bytes(app.read_bytes()+b"tamper")
            try:
                if n==5:
                    # Terminate the installer after durable staging but before health confirmation.
                    pid=os.fork()
                    if pid==0:
                        try:
                            stage(root,app,manifest,sig,lambda _:os._exit(42))
                        finally:
                            os._exit(1)
                    assert os.waitstatus_to_exitcode(os.waitpid(pid,0)[1])==42
                    assert json.loads((root/"state").read_bytes())["trial"]=="A"
                else:
                    stage(root,candidate,manifest,sig,lambda _:False)
                    raise AssertionError("unsafe promotion")
            except subprocess.CalledProcessError:
                assert n in (2,3,6)
            except RuntimeError:
                assert n==4
            with locked(root) as s:
                assert s["active"]=="B" and s["manifest"]["sequence"]==2 and not s["trial"]
                assert s["floor"]=={2:2,3:2,4:4,5:5,6:5}[n]
        print("PASS:",arch,"signed promotion, stale and tampered package rejection, failed and interrupted trial recovery")


if __name__=="__main__":
    qualify(Path(sys.argv[1]),sys.argv[2])

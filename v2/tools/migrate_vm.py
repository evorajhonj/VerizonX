"""Signed, populated dev.60 -> dev.61 trial; no physical disks or host NICs."""
import json
import os
from pathlib import Path
import secrets
import shutil
import sqlite3
import subprocess as sp
import sys
import tempfile

import firmware_auto as controller
import firmware_vm as fw
import router_vm as vm
import smoke

LAB=".verizonx-v2-lab"
DB=LAB+"/lab-v2.sqlite3"

def snapshot(db, migrated):
    with sqlite3.connect(db.as_uri()+"?mode=ro",uri=True) as c:
        assert c.execute("PRAGMA integrity_check").fetchall()==[("ok",)]
        assert not c.execute("PRAGMA foreign_key_check").fetchall()
        assert c.execute("PRAGMA user_version").fetchone()==(9,)
        assert bool(c.execute("SELECT 1 FROM sqlite_master WHERE name='gateway_versions'").fetchone())==migrated
        if migrated:
            assert c.execute("SELECT version FROM gateway_versions").fetchall()==[("2.0.0-dev.61",)]
        return [c.execute("SELECT "+cols+" FROM "+table+" ORDER BY 1").fetchall() for table,cols in
                [("owner","*"),("receipts","*"),("batches","*"),("customers","id,remaining,paused"),("stations","id,name")]]

def seed(binary,path):
    admin,customer=smoke.Client(),smoke.Client()
    auth=dict(username="vmowner",password=secrets.token_hex(18))
    with smoke.server(binary,path) as smoke.base:
        admin.call("login",dict(**auth,setup_code=(path/LAB/"enrollment.txt").read_text()))
        assert admin.call("status")["version"]=="2.0.0-dev.60"
        admin.call("stations",dict(action="create",name="Migration Box"))
        customer.call("customer",{})
        lease=customer.reserve()
        admin.call("lab/pulse",dict(lease=lease,event=secrets.token_hex(16),pulses=5))
        receipt=customer.call("command",smoke.command("finish",lease=lease))
        assert receipt["seconds"]==3600
        customer.call("command",smoke.command("pause",revision=1))
        assert admin.call("status")["total_cents"]==500
    data=snapshot(path/DB,False)
    assert len(data[1])==1 and data[3][0][1]>0 and data[3][0][2]==1
    print("PASS dev.60 owner, station, payment, receipt and paused balance")
    return data

def inspect(slot,work,migrated,expected):
    out=work/("after.db" if migrated else "before.db")
    sp.run(["debugfs","-R","dump /"+DB+" "+str(out),slot/"data.img"],check=True)
    assert snapshot(out,migrated)==expected, "migration data mismatch"

def run(arch,binary,old,new,work):
    mode="uefi" if vm.uefi else "bios"
    seed_dir=work/"seed"
    seed_dir.mkdir()
    expected=seed(binary,seed_dir)
    if not new:return
    assert old.read_bytes()!=new.read_bytes()
    key,pub=work/"key",work/"pub"
    sp.run(["openssl","genpkey","-algorithm","ED25519","-out",key],check=True)
    sp.run(["openssl","pkey","-in",key,"-pubout","-out",pub],check=True)
    fw.pack(new,arch,mode,61,key,seed_dir/"pending.vxf")
    root=work/"machine"
    fw.initialize(root,old,arch,mode,pub)
    disk=root/"A/data.img"
    sp.run(["mke2fs","-q","-F","-t","ext4","-O","^orphan_file","-L","VX17-STATE","-d",seed_dir,disk],check=True)
    fixes="".join(f"set_inode_field /{p.relative_to(seed_dir)} {field} 65534\n"
                  for p in [seed_dir/LAB,*(seed_dir/LAB).rglob("*")] for field in ("uid","gid"))
    sp.run(["debugfs","-w","-f","-",disk],input=fixes,text=True,stdout=sp.DEVNULL,check=True)
    try:
        if not __debug__:raise RuntimeError("assertions required")
        selected=controller.supervise(root,once=True)
        assert selected=="B-61"
        assert fw.status(root)["previous"]=="A"
        inspect(root/"A",work,False,expected)
        inspect(root/"B-61",work,True,expected)
        print("PASS",arch,mode,"dev.60 -> dev.61, two healthy boots, exact records, integrity and old slot")
    except Exception:
        for log in root.glob("*/router.log"):
            print(log,log.read_text(errors="replace")[-1100:])
        raise

if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="vx-migration-") as work:
        run(sys.argv[1],Path(sys.argv[2]),*(list(map(Path,sys.argv[3:])) or [None,None]),Path(work))

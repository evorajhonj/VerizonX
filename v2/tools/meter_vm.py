"""Paid-quota smoke test, only on private QEMU disks and socket pairs."""
import hashlib
import os
from pathlib import Path
import secrets
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import router_vm as vm


def exercise(root):
    os.environ["VX_ROOT_MIB"]="128"
    vm.provision(Path(sys.argv[1]),root/"base.img",128)
    token=secrets.token_hex(32)
    seed=root/"seed"/".verizonx-v2-lab"
    seed.mkdir(parents=True)
    db=sqlite3.connect(seed/"lab-v2.sqlite3")
    for migration in sorted(Path("db/migrations").glob("*.sql")):
        db.executescript(migration.read_text())
    db.execute("INSERT INTO customers(id,checkpoint,remaining,quota) VALUES(?,0,3600000,1600)",(hashlib.sha256(token.encode()).hexdigest(),))
    db.commit()
    db.close()
    data=root/"data.img"
    with data.open("xb") as f:
        f.truncate(192*1024*1024)
    subprocess.run(["mke2fs","-q","-t","ext4","-O","^orphan_file","-d",seed.parent,data],check=True)
    for path in ["/.verizonx-v2-lab","/.verizonx-v2-lab/lab-v2.sqlite3"]:
        subprocess.run(["debugfs","-w","-R",f"set_inode_field {path} uid 65534",data],check=True)
    a,b=socket.socketpair()
    c,d=socket.socketpair()
    guests={}
    def log(role):
        return (root/(role+".log")).read_text(errors="replace")
    def send(role,cmd):
        guests[role].stdin.write((cmd+"\n").encode())
        guests[role].stdin.flush()
    try:
        guests["router"]=vm.boot(root,"router",[(a,"02:56:58:00:00:01"),(c,"02:56:58:00:00:02")])
        guests["phone"]=vm.boot(root,"phone",[(b,"02:00:00:00:00:02")])
        guests["origin"]=vm.boot(root,"origin",[(d,"02:56:58:00:00:03")])
        for _ in range(230):
            if "VX_LAN_DHCP_DNS_PORTAL_OK" in log("phone") and "VX2_GATEWAY_BOOT_OK" in log("router"):
                break
            time.sleep(1)
        else:
            raise RuntimeError("guest startup")
        send("phone","")
        send("router","")
        time.sleep(3)
        send("phone",f"read_pass() {{ wget -T 6 -O- --header='Cookie: vx2_customer={token}' http://portal.vx.test:8080/api/v2/customer; echo; }}; read_pass")
        time.sleep(6)
        send("phone","for i in 1 2 3 4 5 6 7 8; do wget -T 3 -qO- http://198.51.100.2/ | grep -q VX_TEST_ORIGIN && echo VX_PAID_''VISIT; sleep 1; done; read_pass; sleep 4; wget -T 4 -qO- http://198.51.100.2/ | grep -q 'id=\"buy\"' && echo VX_BACK_''CAPTIVE; echo VX_SAMPLE_''DONE")
        for _ in range(70):
            if "VX_SAMPLE_DONE" in log("phone"):
                break
            time.sleep(1)
        send("router","verizonx-gateway vm-meter; nft list table inet vx_meter")
        time.sleep(3)
        result=log("phone")
        assert '"quota":1600' in result and "VX_PAID_VISIT" in result
        assert '"quota":0' in result and '"remaining_ms":0' in result
        assert "VX_BACK_CAPTIVE" in result
        print("PASS: forwarded guest traffic consumed quota, access expired and captive portal returned")
    except Exception:
        for role in guests:
            print(role,log(role)[-2150:].replace(token,"<fixture>"))
        raise
    finally:
        for guest in guests.values():
            vm.stop(guest)
        for link in a,b,c,d:
            link.close()


if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="vx20-meter-") as t:
        exercise(Path(t))

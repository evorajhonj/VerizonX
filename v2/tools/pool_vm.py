"""Isolated Ethernet hub for overlapping DHCP and portal traffic. No external sockets."""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import threading
import time

from router_vm import boot, stop, provision


def hub(ports):
    # QEMU's stream backend prefixes each Ethernet frame with a big-endian size.
    locks = {p: threading.Lock() for p in ports}
    def relay(src):
        try:
            with src.makefile("rb") as peer:
                while True:
                    header = peer.read(4)
                    size = int.from_bytes(header, "big")
                    if not 14 <= size <= 65536:
                        return
                    frame = peer.read(size)
                    if len(frame) != size:
                        return
                    for dest in ports:
                        if dest is not src:
                            with locks[dest]:
                                dest.sendall(header + frame)
        except OSError:
            return
    for port in ports:
        threading.Thread(target=relay, args=(port,), daemon=True).start()


def exercise(root):
    os.environ["VX_ROOT_MIB"] = "128"
    provision(Path(sys.argv[1]),root/"base.img",128)
    direct=os.getenv("VX_MAX_POOL")=="1"
    reserved = os.getenv("VX_RESERVATION") == "1"
    if reserved and not direct:
        raise ValueError("reservation fixture requires VX_MAX_POOL=1")
    if direct:
        seed=root/"seed"/".verizonx-v2-lab"
        seed.mkdir(parents=True)
        (seed/"dhcp.conf").write_text("2 10 128 192.0.2 02:00:00:00:00:06\n")
        if reserved:
            (seed/"access.json").write_text(json.dumps({
                "version": 1, "hosts": "", "blocked": "", "free": "",
                "reservations": "02:00:00:00:00:07 124",
            }))
        data=root/"data.img"
        with data.open("xb") as f:
            f.truncate(192*1024*1024)
        subprocess.run(["mke2fs","-q","-t","ext4","-O","^orphan_file","-d",seed.parent,data],check=True)
        subprocess.run(["debugfs","-w","-R","set_inode_field /.verizonx-v2-lab uid 65534",data],check=True)
    ports = [socket.socketpair() for _ in range(4)]
    uplink,modem = socket.socketpair()
    guests = {}
    def log(role):
        return (root/(role+".log")).read_text(errors="replace")
    def send(role, data):
        line = guests[role].stdin
        line.write(data+b"\n")
        line.flush()
    clients = ("one","two","three")
    try:
        hub([p[0] for p in ports])
        guests["router"]=boot(root,"router",[(ports[0][1],"02:56:58:00:00:01"),(uplink,"02:56:58:00:00:02")])
        guests["origin"]=boot(root,"origin",[(modem,"02:56:58:00:00:03")])
        for i,role in enumerate(clients):
            guests[role]=boot(root,role,[(ports[i+1][1],f"02:00:00:00:00:0{i+6}")])
        for _ in range(230):
            if "VX2_GATEWAY_BOOT_OK" in log("router") and all("done loading kernel modules" in log(k) for k in clients):
                break
            time.sleep(1)
        else:
            raise RuntimeError("startup timeout")
        for client in clients:
            send(client,b"")
        time.sleep(3)
        for client in clients:
            send(client,b"ip link set eth0 up; for retry in 1 2; do udhcpc -n -q -i eth0 -s /etc/vx-lease -t 6 -T 6 && break; sleep 2; done")
        for _ in range(130):
            if all("obtained from 192.0.2.1" in log(k) for k in clients):
                break
            time.sleep(1)
        addresses={log(k).split(" obtained from 192.0.2.1")[0].split()[-1] for k in clients}
        if len(addresses)!=3 or not addresses<={f"192.0.2.{n}" for n in range(4,130 if direct else 10)}:
            raise RuntimeError("duplicate or missing lease")
        if reserved:
            if "lease of 192.0.2.124 obtained from 192.0.2.1" not in log("two"):
                raise RuntimeError("reserved client did not receive host 124")
            print("PASS: static lease 192.0.2.124 allocated to guest two")
            # Reacquire the reservation, then request it from an unrelated DHCP client.
            # Both must still reach the portal using their own assigned leases.
            import re
            for client in ("two","three"):
                before=len(log(client))
                send(client,b"udhcpc -n -q -i eth0 -r 192.0.2.124 -s /etc/vx-lease -t 5 -T 5 && echo VX_REBIND_''OK")
                for _ in range(75):
                    time.sleep(1)
                    section=log(client)[before:]
                    if "VX_REBIND_OK" in section:
                        break
                else:
                    raise RuntimeError("DHCP rebind timed out: "+client)
                found=re.findall(r"lease of (192[.]0[.]2[.]\d+) obtained from 192[.]0[.]2[.]1",section)
                if not found or found[-1] != log(client).split(" obtained from 192.0.2.1")[0].split()[-1]:
                    raise RuntimeError("DHCP reservation conflict: "+client)
            print("PASS: reserved MAC reacquired host 124; competing DHCP client retained its distinct address")
        for client in clients:
            send(client,b"""for i in 1 2 3 4; do wget -T 8 -qO- http://portal.vx.test:8080/ | grep -q 'id="buy"' || break; echo VX_POOL_''PAGE; done""")
        for _ in range(75):
            if all(log(k).count("VX_POOL_PAGE")==4 for k in clients):
                print("PASS: 3 concurrent guest clients, distinct leases, 12 portal fetches",sorted(addresses))
                if direct:
                    for client,allowed in [("two",False),("one",True)]:
                        send(client,b"""ip addr add 10.15.0.2/30 dev eth0; if wget --no-check-certificate -T 6 -qO- https://10.15.0.1:8788/admin/ | grep -q /admin/assets;then echo VX_ACCESS_''YES;else echo VX_ACCESS_''NO;fi;ip addr del 10.15.0.2/30 dev eth0""")
                        marker="VX_ACCESS_YES" if allowed else "VX_ACCESS_NO"
                        for _ in range(45):
                            time.sleep(1)
                            if marker in log(client):
                                break
                        else:
                            raise RuntimeError("direct client decision incorrect")
                    print("PASS: 128-address configuration; direct HTTPS blocked for unapproved MAC and available for owner")
                return
            time.sleep(1)
        raise RuntimeError("overlapping requests failed")
    except Exception:
        for role in guests:
            print(role,log(role)[-740:])
        raise
    finally:
        for p in guests.values():
            stop(p)
        for link in [uplink,modem]+[s for pair in ports for s in pair]:
            link.close()


if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="vxpool-") as td:
        exercise(Path(td))

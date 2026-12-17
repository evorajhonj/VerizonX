"""Four socket-only VMs. Seed only configuration, never inject a replacement executable."""
from pathlib import Path
import gzip
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import router_vm as vm


def run(image,root):
    vm.provision(image,root/"router.img",128)
    seed=root/"seed"
    seed.mkdir()
    import json
    home=seed/".verizonx-v2-lab"
    home.mkdir()
    (home/"fabric.json").write_text(json.dumps(dict(version=1,bridge=True,secondary=True,
        gaming=True,browsing=True,tether=True,ads=True,modem_nat=True,
        targets=["198.51.100.2","203.0.113.2"],radio=False,ssid="VM",hidden=False,
        country="PH",channel=6,encryption="wpa2",wireless_uplink=False)))
    state=root/"data.img"
    with state.open("xb") as f:
        f.truncate(64*1024*1024)
    subprocess.run(["mke2fs","-q","-t","ext4","-O","^orphan_file","-d",seed,state],check=True)
    def output(role="router"):
        return (root/(role+".log")).read_text(errors="replace")
    def wait(marker,seconds=210,role="router",offset=0):
        deadline=time.monotonic()+seconds
        while marker not in output(role)[offset:]:
            if time.monotonic()>deadline or p.poll() is not None:
                raise RuntimeError(marker+" missing: "+output(role)[-850:])
            time.sleep(1)
    def send(line):
        p.stdin.write((line+"\n").encode())
        p.stdin.flush()
    def console():
        send("")
        time.sleep(2)
    lan="02:56:58:00:00:01"
    wan="02:56:58:00:00:02"
    for field in ("uid","gid"):
        subprocess.run(["debugfs","-w","-R",f"set_inode_field /.verizonx-v2-lab {field} 65534",state],check=True)
    with gzip.open(image,"rb") as src, (root/"base.img").open("wb") as out:
        shutil.copyfileobj(src,out)
    a,b=socket.socketpair()
    c,d=socket.socketpair()
    e,f=socket.socketpair()
    g,h=socket.socketpair()
    peers=[]
    p=vm.boot(root,"router",[(c,wan),(a,lan),(e,"02:56:58:00:00:04"),(g,"02:56:58:00:00:05")])
    try:
        peers.append(vm.boot(root,"origin",[(d,"02:56:58:00:00:03")]))
        peers.append(vm.boot(root,"phone",[(f,"02:00:00:00:00:02")]))
        peers.append(vm.boot(root,"spare",[(h,"02:56:58:00:00:06")]))
        wait("VX_BRIDGE_ACTIVE",260)
        wait("VX_FABRIC_READY",40)
        wait("VX2_GATEWAY_BOOT_OK",100)
        console()
        send("ip -br addr; nft list chain ip vx_balance path; test -s /etc/vx-reader.pub && grep -q doubleclick /tmp/vx-active.conf && nft list ruleset | grep -q 'ip ttl' && echo VX_POLICY_''OK")
        wait("VX_POLICY_OK",20)
        wait("VX_PATH_11",60)
        send("nft list chain inet vx_lab forward | grep -c vxwan1; nft list chain ip vx_egress uplink; nft list chain ip vx_balance path")
        send("test $(nft list chain inet vx_lab forward | grep -c vxwan1) = 2 && nft list chain ip vx_egress uplink | grep -q vxwan1 && nft list chain ip vx_balance path | grep -q 3074 && echo VX_SPARE_''OK")
        wait("VX_SPARE_OK",25)
        send("grep -qi ':2256 ' /proc/net/tcp && echo VX_READER_''BOUND")
        wait("VX_READER_BOUND",20)
        print("PASS built-in bridge, policy, key, reader listener, paid rules and both WAN probes")
        wait("VX_MANAGEMENT_OK",140,"phone")
        print("PASS DHCP, portal and admin via second LAN port")
        def toggle(action):
            peers[0].stdin.write(("\nip link set eth0 "+action+"\n").encode())
            peers[0].stdin.flush()
        peers[0].stdin.write(b"\n")
        peers[0].stdin.flush()
        time.sleep(2)
        start=len(output())
        toggle("down")
        wait("VX_PATH_01",50,offset=start)
        send("nft list chain ip vx_balance path")
        send("nft list chain ip vx_balance path | grep -v dport | grep -q 'mark set' && echo VX_FAILOVER_''OK")
        wait("VX_FAILOVER_OK",15)
        start=len(output())
        toggle("up")
        wait("VX_PATH_11",50,offset=start)
        print("PASS primary outage and recovery")
    except Exception:
        for role in ("phone","origin","router"):
            print(role,output(role)[-1150:])
        raise
    finally:
        for guest in [*peers,p]:
            vm.stop(guest)
        for s in (a,b,c,d,e,f,g,h):
            s.close()


if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="vx-fabric-") as tmp:
        run(Path(sys.argv[1]),Path(tmp))

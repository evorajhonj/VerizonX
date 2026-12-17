"""Three isolated guests: tagged DHCP plus the standard management and portal checks."""
from pathlib import Path
import gzip
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import router_vm as vm


def run(image,binary,root):
    vm.provision(image,root/"router.img",128)
    seed=root/"seed"
    seed.mkdir()
    shutil.copyfile(binary,seed/"candidate")
    (seed/"candidate").chmod(0o755)
    import json
    for name in ("vm-init","vm-segments","vm-tag-lease"):
        shutil.copyfile(Path(__file__).with_name(name),seed/name)
    (seed/"plan").write_text(json.dumps(dict(version=1,segments=[
        dict(tag=101,role="wan",subnet="10.1.1.0/24",first=10,last=19),
        dict(tag=202,role="lan",subnet="10.2.2.0/24",first=20,last=29),
        dict(tag=303,role="bridge",subnet="10.3.3.0/24",first=30,last=39)])))
    state=root/"data.img"
    with state.open("xb") as f:
        f.truncate(64*1024*1024)
    subprocess.run(["mke2fs","-q","-t","ext4","-O","^orphan_file","-d",seed,state],check=True)
    def output(role="router"):
        return (root/(role+".log")).read_text(errors="replace")
    def wait(marker,seconds=210,role="router"):
        deadline=time.monotonic()+seconds
        while marker not in output(role):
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
    p=vm.boot(root,"router",[])
    try:
        wait("VX2_GATEWAY_BOOT_OK")
        console()
        send("cd /etc/verizonx && cp candidate /usr/bin/vx-temp && mv /usr/bin/vx-temp /usr/bin/verizonx-gateway && cd .verizonx-v2-lab && echo VX_STAGE_''OK")
        wait("VX_STAGE_OK",15)
        send("cd /etc/verizonx; cp vm-init /etc/init.d/verizonx; cp vm-segments /etc/vx-segments; cp vm-tag-lease /etc/vx-tag-lease")
        send("chmod 755 /etc/init.d/verizonx /etc/vx-tag-lease; cp plan .verizonx-v2-lab/vlans.json; sync; poweroff")
        assert p.wait(70)==0
    finally:
        vm.stop(p)
    print("PASS staged v2 VM service, gateway and three tag profiles")
    with gzip.open(image,"rb") as src, (root/"base.img").open("wb") as out:
        shutil.copyfileobj(src,out)
    a,b=socket.socketpair()
    c,d=socket.socketpair()
    peers=[]
    p=vm.boot(root,"router",[(c,wan),(a,lan)])
    try:
        peers.append(vm.boot(root,"origin",[(d,"02:56:58:00:00:03")]))
        peers.append(vm.boot(root,"phone",[(b,"02:00:00:00:00:02")]))
        wait("VX2_GATEWAY_BOOT_OK",260)
        console()
        send("ip -br addr; logread | grep -E 'tag|error' | tail -10; echo VX_TAG_''REPORT")
        wait("VX_TAG_REPORT",20)
        if "VX_TAG_FAILED" in output() or "VX_TAG_PROFILE_REJECTED" in output():
            raise RuntimeError(output()[-1250:])
        wait("VX_MANAGEMENT_OK",150,"phone")
        print("PASS original DHCP, portal and admin VLAN")
        def peer(index,line):
            peers[index].stdin.write((line+"\n").encode())
            peers[index].stdin.flush()
        peer(0,"")
        peer(1,"")
        time.sleep(2)
        peer(0,"ip link add link eth0 name tag101 type vlan id 101; ip link set tag101 up")
        peer(0,"ip addr add 10.1.1.1/24 dev tag101; dnsmasq -C /dev/null --port=0 --bind-interfaces --interface=tag101 --dhcp-range=10.1.1.10,10.1.1.19,255.255.255.0,10m --dhcp-leasefile=/tmp/tag101")
        for tag,network in [(202,"10.2.2."),(303,"10.3.3.")]:
            peer(1,f"ip link add link eth0 name tag{tag} type vlan id {tag}; ip link set tag{tag} up")
            peer(1,f"udhcpc -f -n -q -t 5 -T 2 -i tag{tag} -s /bin/true && echo VX_TAG_''{tag}")
            wait("VX_TAG_"+str(tag),35,"phone")
            assert network in output("phone").split("VX_TAG_"+str(tag))[0][-380:]
            print("PASS DHCP client",tag,network)
        send("for i in $(seq 1 65); do ip -4 addr show dev vxt101 | grep -q 'inet 10[.]1[.]1[.]1[0-9]/24' && { echo VX_TAG_''WAN; break; }; sleep 1; done")
        wait("VX_TAG_WAN",90)
        print("PASS tagged WAN lease")
    except Exception:
        for role in ("phone","origin","router"):
            print(role,output(role)[-1150:])
        raise
    finally:
        for guest in [*peers,p]:
            vm.stop(guest)
        for s in (a,b,c,d):
            s.close()


if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="vx-tagboot-") as tmp:
        run(Path(sys.argv[1]),Path(sys.argv[2]),Path(tmp))

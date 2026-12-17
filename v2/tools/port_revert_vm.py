"""Offline BIOS trial. Wrong WAN/LAN, no admin confirmation, then client recovery."""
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
        send(f"echo {wan} {lan} 1 >ports.previous; echo {lan} {wan} 2 >ports.conf; cp ports.conf ports.trial; sync; poweroff")
        assert p.wait(60)==0
    finally:
        vm.stop(p)
    print("PASS staged unconfirmed reverse assignment")
    a,b=socket.socketpair()
    c,d=socket.socketpair()
    p=vm.boot(root,"router",[(a,lan),(c,wan)])
    try:
        wait("VX_VLAN_UP")
        time.sleep(10)
        console()
        send("cat /sys/class/net/vxlan0/address; echo VX_TRIAL_''LIVE")
        wait("VX_TRIAL_LIVE",20)
        assert wan in output().split("VX_TRIAL_LIVE")[0][-180:]
        print("PASS reversed LAN confirmed; withholding management login")
        assert p.wait(420)==0
    except Exception:
        print(output()[-1400:])
        raise
    finally:
        vm.stop(p)
        for s in (a,b,c,d):
            s.close()
    print("PASS unattended reboot")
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
        send("cd /etc/verizonx/.verizonx-v2-lab; test ! -e ports.trial && cat ports.conf && echo VX_RESTORED_''OK")
        wait("VX_RESTORED_OK",20)
        assert f"{wan} {lan} 3" in output().split("VX_RESTORED_OK")[0][-220:]
        wait("VX_MANAGEMENT_OK",150,"phone")
        print("PASS prior MAC pair revision 3, WAN origin, LAN DHCP and portal")
    finally:
        for guest in [*peers,p]:
            vm.stop(guest)
        for s in (a,b,c,d):
            s.close()


if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="vx-revert-") as tmp:
        run(Path(sys.argv[1]),Path(sys.argv[2]),Path(tmp))

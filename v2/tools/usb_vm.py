"""QEMU FTDI test, only emulated USB and anonymous LAN/WAN socket pairs."""
from pathlib import Path
import socket
import sys
import tempfile
import time
import router_vm as vm


def run(root,image):
    vm.provision(image,root/"router.img",128)
    a,b=socket.socketpair()
    c,d=socket.socketpair()
    p=vm.boot(root,"router",[(a,"02:56:58:00:00:01"),(c,"02:56:58:00:00:02")],usb_reader=True)
    def log():
        return (root/"router.log").read_text(errors="replace")
    def send(line):
        p.stdin.write((line+"\n").encode())
        p.stdin.flush()
    try:
        deadline=time.monotonic()+360
        while time.monotonic()<deadline and p.poll() is None:
            if "VX_VLAN_UP" in log():
                break
            time.sleep(1)
        else:
            raise RuntimeError("no boot")
        for _ in range(25):
            send("")
            time.sleep(1)
            send("echo VX_TTY_''READY")
            time.sleep(1)
            if "VX_TTY_READY" in log():
                break
        send("ls -l /dev/ttyUSB*;readlink -f /sys/class/tty/ttyUSB0/device/driver")
        send("for i in $(seq 1 70);do for p in /proc/[0-9]*;do")
        send("case $(readlink $p/exe) in */verizonx-gateway) grep -q '^Uid:.*65534' $p/status || continue;; *) continue;; esac")
        send("if ls -l $p/fd 2>/dev/null|grep -q '/dev/ttyUSB0';then echo VX_FTDI_''OPEN;break 2;fi;done;sleep 1;done")
        send("wget -qO- http://127.0.0.1:8788/api/v2/bootstrap|grep -q configured && echo VX_API_''READY")
        for _ in range(170):
            data=log()
            if "VX_API_READY" in data and "VX_FTDI_OPEN" in data and "ftdi_sio" in data:
                print("PASS",image.name,"FTDI bound, non-root gateway opened ttyUSB0 and API responded")
                return
            time.sleep(1)
        raise RuntimeError("FTDI reader not confirmed")
    except Exception:
        print(log()[-1300:])
        raise
    finally:
        vm.stop(p)
        for s in (a,b,c,d):
            s.close()


if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="vx-ftdi-") as tmp:
        run(Path(tmp),Path(sys.argv[1]))

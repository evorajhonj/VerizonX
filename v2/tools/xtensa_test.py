"""Native Xtensa pairing, NVS and Update library test. No NIC; UART emulates only the HTTP transport."""
import hashlib
import json
import os
from pathlib import Path
import secrets
import signal
import subprocess
import sys
import tempfile
import smoke
from satellite_smoke import bearer


def run(qemu, app, artifacts, gateway, root):
    os.environ["VX_SETUP_DEMO"]="1"
    for key in ("VX_VM","VX_NET_LAB","VX_COIN_TTY","VX_BENCH_TTY"):
        os.environ.pop(key,None)
    if b"VX_POST " not in app.read_bytes():
        raise ValueError("requires the isolated UART emulation build")
    flash=root/"test.bin"
    image=(artifacts/"VerizonX-ESP32-4MB.bin").read_bytes()[:65536]+app.read_bytes()
    flash.write_bytes(image.ljust(4194304,b"\xff"))
    ota=(artifacts/"VerizonX-2.vxs").read_bytes()
    digest=hashlib.sha256(ota).hexdigest()
    owner=smoke.Client()
    with smoke.server(gateway,root) as smoke.base:
        owner.call("login",dict(username="owner",password=secrets.token_hex(24),
            setup_code=(root/".verizonx-v2-lab/enrollment.txt").read_text()))
        owner.call("stations",dict(action="create",name="QEMU ESP32"))
        invite=owner.call("business",dict(action="discover",station=2))["token"]
        profile=dict(board="ESP32",link="lan",mode="gpio",edge="falling",bias="up",
            relay_low=True,delay=80,led=True,quick=True,debounce=20,notes=True,note_gap=60,note_counts=[1,2,3])
        cmd=[qemu,"-machine","esp32","-monitor","none","-display","none","-serial","stdio",
             "-nic","none","-drive",f"file={flash},if=mtd,format=raw"]
        with subprocess.Popen(cmd,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.STDOUT) as p:
            def send(data):
                p.stdin.write(data)
                p.stdin.flush()
            def respond(data):
                send(json.dumps(data,separators=(",",":")).encode()+b"\n")
            paired=False
            sent=0
            fp=None
            signal.signal(signal.SIGALRM,lambda *_:sys.exit("ESP32 timeout"))
            signal.alarm(480)
            try:
                for raw in p.stdout:
                    line=raw.decode(errors="replace").strip()
                    if line.startswith("Unprovisioned:"):
                        respond(dict(station=2,link="lan",token=invite,pub=(artifacts/"reader.pub").read_bytes().hex(),
                            ca="-----BEGIN CERTIFICATE-----"))
                    elif line.startswith("VX_POST "):
                        _,key,body=line.split(" ",2)
                        hello=json.loads(body)
                        assert hello["station"]==2 and hello["hardware"]["firmware"]=="1"
                        reply=bearer(key).call("reader",hello)
                        if reply.get("pending"):
                            fp=reply["fingerprint"]
                        else:
                            assert paired and reply["release"]=="2:"+digest
                        respond(reply)
                    elif line.startswith("Approval fingerprint:"):
                        assert fp and line.endswith(fp)
                        owner.call("business",dict(action="bind",station=2,fingerprint=fp))
                        owner.call("controls",dict(action="equipment",station=2,version=0,profile=profile))
                        owner.call("controls",dict(action="rollout",board="ESP32",sequence=2,digest=digest,stations=[2]))
                        paired=True
                        print("PASS ESP32 discovery, owner fingerprint approval and release assignment")
                    elif line.startswith("VX_GET "):
                        assert paired and line=="VX_GET 2:"+digest
                        sent=0
                        send(str(len(ota)).encode()+b"\n")
                    elif line.startswith("VX_READ "):
                        size=int(line.split()[1])
                        assert 0<size<=1024 and sent+size<=len(ota)
                        send(ota[sent:sent+size])
                        sent+=size
                        if sent%131072==108 or sent==len(ota):print("Transferred",sent)
                    elif line=="VerizonX-ESP32:2":
                        assert paired and sent==len(ota)
                        print("PASS native signed OTA, reboot to stock sequence 2")
                        return
                    elif line.startswith(("VerizonX-","Guru Meditation","E (","abort()")):
                        print(line[:110])
                raise RuntimeError("emulator exited before OTA boot")
            finally:
                signal.alarm(0)
                p.terminate()
                p.wait(timeout=8)


if __name__=="__main__":
    with tempfile.TemporaryDirectory() as tmp:
        run(*map(Path,sys.argv[1:]),Path(tmp))

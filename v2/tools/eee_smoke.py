"""Boot disposable copy of the unmodified, single-disk Eee appliance image."""
import gzip, os, shutil, ssl, subprocess, tempfile, time, urllib.request, json
from pathlib import Path
# Private QEMU socket link: offer DHCP, never forward packets to the host.
import socket, struct, threading
def serve_wan(sock):
    def read(n):
        data = b""
        while len(data)<n:
            chunk=sock.recv(n-len(data))
            if not chunk: raise EOFError()
            data+=chunk
        return data
    def offer():
        try:
            while True:
                frame=read(int.from_bytes(read(4),"big"))
                if frame[12:14]!=b"\x08\x00" or frame[23:24]!=b"\x11" or frame[36:38]!=b"\x00C": continue
                payload=frame[42:]
                if len(payload)<243 or payload[240:242]!=bytes([53,1]): continue
                kind={1:2,3:5}.get(payload[242])
                if not kind: continue
                ip=socket.inet_aton("192.168.81.1")
                dest=b"\xff"*4
                reply=bytearray(payload[:240])
                reply[0]=2
                reply[16:20]=socket.inet_aton("192.168.81.25")
                reply[20:24]=ip
                reply.extend(bytes([53,1,kind,54,4])+ip+bytes([51,4,0,0,14,16,1,4,255,255,255,0,3,4])+ip+bytes([6,4])+ip+b"\xff")
                reply=reply.ljust(300,b"\0")
                udp=struct.pack("!4H",67,68,len(reply)+8,0)+reply
                hdr=struct.pack("!BBHHHBBH4s4s",69,0,len(udp)+20,1,0,64,17,0,ip,dest)
                total=sum(struct.unpack("!10H",hdr))
                while total>>16: total=(total&65535)+(total>>16)
                hdr=hdr[:10]+struct.pack("!H",65535-total)+hdr[12:]
                packet=b"\xff"*6+bytes.fromhex("525400aaee010800")+hdr+udp
                sock.sendall(struct.pack("!I",len(packet))+packet)
                print("DHCP reply",kind,flush=True)
        except (EOFError,OSError): return
    threading.Thread(target=offer,daemon=True).start()
root = Path("artifacts/eee")
with tempfile.TemporaryDirectory() as tmp:
    disk = Path(tmp)/"disk.raw"
    with gzip.open(root/"VerizonX-eee-i686-bios-ota-rc.img.gz") as src, disk.open("xb") as dst:
        shutil.copyfileobj(src,dst)
    for attempt in ([2] if os.getenv("VX_PORTAL_ONLY") else [0,1,2]):
        server,guest=socket.socketpair()
        serve_wan(server)
        cmd=[os.environ["QEMU"],"-L",os.environ["SEABIOS"],"-machine","pc,accel=tcg","-cpu","max,-lm","-m","768",
             "-display","none","-monitor","none","-serial","stdio","-no-reboot","-drive",f"file={disk},format=raw,if=ide",
             "-netdev",f"socket,id=wan,fd={guest.fileno()}",
             "-device","e1000,romfile=,netdev=wan,mac=52:54:00:12:34:51",
             "-netdev","user,id=lan,restrict=on,net=10.15.0.0/24,host=10.15.0.2,hostfwd=tcp:127.0.0.1:19388-10.15.0.1:8788",
             "-device","qemu-xhci,id=usb","-device","usb-net,netdev=lan,mac=52:54:00:12:34:52,bus=usb.0"]
        if attempt==2:
            pos=next(i for i,s in enumerate(cmd) if "hostfwd=" in s)
            cmd[pos]="user,id=lan,restrict=on,net=10.0.0.0/24,host=10.0.0.20,hostfwd=tcp:127.0.0.1:19480-10.0.0.1:8080"
        log=Path(tmp)/f"dhcp-boot{attempt}.log"
        with log.open("wb") as stream:
            p=subprocess.Popen(cmd,pass_fds=(guest.fileno(),),stdin=subprocess.DEVNULL,stdout=stream,stderr=subprocess.STDOUT)
            try:
                opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPSHandler(context=ssl._create_unverified_context()))
                for i in range(180):
                    time.sleep(1)
                    if i%5==0: shutil.copyfile(log,root/log.name)
                    if p.poll() is not None: raise RuntimeError(log.read_text(errors="replace")[-400:])
                    try:
                        if attempt==2:
                            req=urllib.request.Request("http://127.0.0.1:19480/",headers={"Host":"10.0.0.1:8080"})
                            with opener.open(req,timeout=2) as r:
                                assert b"class=\"scenery\"" in r.read()
                            print("Customer portal OK",flush=True)
                            time.sleep(12)
                            break
                        req=urllib.request.Request("https://127.0.0.1:19388/api/v2/bootstrap",headers={"Host":"10.15.0.1:8788"})
                        with opener.open(req,timeout=.7) as r:
                            assert json.load(r)["configured"] is False
                        print("HTTPS setup OK",attempt,flush=True)
                        time.sleep(4)
                        break
                    except OSError as e:
                        if i%15==14: print(str(e),flush=True)
                else: raise RuntimeError("no appliance response")
            finally:
                p.terminate()
                p.wait(10)
                guest.close()
                server.close()
                shutil.copyfile(log,root/log.name)

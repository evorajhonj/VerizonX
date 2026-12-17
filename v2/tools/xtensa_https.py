"""SPI flash and UART are virtual. Only ciphertext passes between mbedTLS and rustls."""
import json, os, secrets, shutil, signal, socket, ssl, subprocess, sys, tempfile, time
import urllib.request
from pathlib import Path
import smoke


def test(qemu, app, builds, manifest, root):
    exe, = [v["executable"] for v in map(json.loads,manifest.read_text().splitlines())
            if v.get("executable") and v["profile"]["test"] and "verizonx_gateway-" in v["executable"]]
    shutil.copyfile(builds/"reader.pub",root/"reader.pub")
    flash=root/"esp.bin"
    fw=app.read_bytes()
    assert b"TLS_OPEN" in fw and b"VX_POST " not in fw
    flash.write_bytes(((builds/"VerizonX-ESP32-4MB.bin").read_bytes()[:65536]+fw).ljust(4194304,b"\xff"))
    env=dict(os.environ,VX_XTENSA_TEST=str(root),VX_SETUP_DEMO="1")
    with subprocess.Popen([exe,"--exact","tls::xtensa_loopback","--nocapture"],env=env) as server:
        try:
            for _ in range(150):
                if (root/"ports").exists():break
                if server.poll() is not None:raise RuntimeError("test gateway stopped")
                time.sleep(.1)
            port,admin=map(int,(root/"ports").read_text().split())
            smoke.base=f"http://127.0.0.1:{admin}"
            ca=ssl.DER_cert_to_PEM_cert((root/"reader-cert.der").read_bytes())
            negative=os.getenv("VX_BAD_CA")=="1"
            if negative:
                alien=root/"alien.crt"
                subprocess.run(["openssl","req","-new","-x509","-newkey","ec",
                    "-pkeyopt","ec_paramgen_curve:P-256","-nodes","-days","1",
                    "-subj","/CN=10.15.0.1","-addext","subjectAltName=IP:10.15.0.1,DNS:10.15.0.1",
                    "-keyout",root/"alien.key","-out",alien],check=True)
                ca=alien.read_text()
            owner=smoke.Client()
            owner.call("login",dict(username="owner",password=secrets.token_hex(24),
                setup_code=(root/".verizonx-v2-lab/enrollment.txt").read_text()))
            owner.call("stations",dict(action="create",name="Xtensa TLS"))
            req=urllib.request.Request(smoke.base+"/api/v2/reader-package",(builds/"VerizonX-2.vxs").read_bytes(),
                {"Content-Type":"application/octet-stream","X-VX2":"local","Origin":smoke.base})
            with owner.http.open(req,timeout=15) as reply:release=json.load(reply)
            assert release["sequence"]==2
            print("PASS signed package upload")
            invite=owner.call("business",dict(action="discover",station=2))["token"]
            cfg=dict(board="ESP32",link="lan",mode="gpio",edge="falling",bias="up",relay_low=True,
                     delay=80,led=True,quick=True,debounce=20,notes=True,note_gap=60,note_counts=[1,2,3])
            cmd=[qemu,"-machine","esp32","-monitor","none","-display","none","-serial","stdio",
                 "-nic","none","-drive",f"file={flash},if=mtd,format=raw"]
            with subprocess.Popen(cmd,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.STDOUT) as p:
                conn=None
                paired=False
                received=0
                opens=0
                def send(data):
                    p.stdin.write(data)
                    p.stdin.flush()
                try:
                    for raw in p.stdout:
                        line=raw.decode(errors="replace").strip()
                        if line.startswith("Unprovisioned:"):
                            send(json.dumps(dict(station=2,link="lan",token=invite,
                                pub=(builds/"reader.pub").read_bytes().hex(),ca=ca)).encode()+b"\n")
                        elif line=="TLS_OPEN":
                            opens+=1
                            if opens>7:raise RuntimeError("too many connection retries")
                            if conn:conn.close()
                            conn=socket.create_connection(("127.0.0.1",port),timeout=20)
                            print("TLS session",opens)
                        elif line.startswith("TLS_OUT "):
                            n=int(line.split()[1])
                            assert 0<n<=18000
                            data=p.stdout.read(n)
                            assert invite.encode() not in data and b"Authorization:" not in data
                            conn.sendall(data)
                        elif line.startswith("TLS_IN "):
                            n=int(line.split()[1])
                            assert 0<n<=1024
                            data=conn.recv(n)
                            send(len(data).to_bytes(2,"little")+data)
                            received+=len(data)
                            if received%131072<len(data):print("Ciphertext bytes",received)
                        elif negative and line.startswith("TLS_FAILED "):
                            if int(line.split()[-1]) & 8 and not paired:
                                print("PASS untrusted certificate refused before enrollment")
                                return
                            raise RuntimeError("unexpected verification failure: "+line)
                        elif line.startswith("Approval fingerprint: "):
                            if negative: raise RuntimeError("untrusted gateway accepted")
                            owner.call("business",dict(action="bind",station=2,fingerprint=line.split()[-1]))
                            owner.call("controls",dict(action="equipment",station=2,version=0,profile=cfg))
                            owner.call("controls",dict(action="rollout",board="ESP32",stations=[2],**release))
                            paired=True
                            print("PASS certificate-verified enrollment and owner binding")
                        elif line=="VerizonX-ESP32:2":
                            assert paired and opens>=3 and received>997644
                            print("PASS HTTPS heartbeat, authorized native image download, signed install and sequence 2 boot")
                            return
                        elif line.startswith(("VerizonX-","Guru Meditation","E (","abort()","TLS_","http/")):
                            print(line[:120])
                    raise RuntimeError("QEMU exited before upgrade")
                finally:
                    if conn:conn.close()
                    p.terminate()
                    p.wait(timeout=10)
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__=="__main__":
    signal.signal(signal.SIGALRM,lambda *_:sys.exit("HTTPS fixture timeout"))
    signal.alarm(620)
    with tempfile.TemporaryDirectory() as folder:
        test(*map(Path,sys.argv[1:]),Path(folder))

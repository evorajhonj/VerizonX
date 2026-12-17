"""Gateway/reader integration on VM loopback, disposable keys and synthetic signals."""
import hashlib
import http.client
import http.server
import json
from pathlib import Path
import os
import secrets
import subprocess
import sys
import tempfile
import threading
from contextlib import contextmanager
import smoke
from satellite_smoke import bearer
from station_agent import Station, package

@contextmanager
def mirror(images,port=31124):
    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            body=images[self.path]
            self.send_response(200)
            self.send_header("Content-Length",str(len(body)))
            self.end_headers()
            self.wfile.write(body)
    with http.server.ThreadingHTTPServer(("127.0.0.1",port),Handler) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            yield
        finally:
            server.shutdown()

def fetch(digest):
    conn=http.client.HTTPConnection("127.0.0.1",31124,timeout=4)
    try:
        conn.request("GET","/"+digest)
        return conn.getresponse().read(4194305)
    finally:
        conn.close()

def denied(fn):
    try:
        fn()
    except ValueError:
        return
    raise AssertionError("unexpected acceptance")

def run(binary,root):
    os.environ["VX_SETUP_DEMO"]="1"
    owner=smoke.Client()
    auth=dict(username="owner",password=secrets.token_hex(24))
    key=root/"key"
    pub=root/"public"
    subprocess.run(["openssl","genpkey","-algorithm","ED25519","-out",key],check=True)
    subprocess.run(["openssl","pkey","-in",key,"-pubout","-out",pub],check=True)
    images={"/vx-speed":b"X"*1048576}
    def release(seq):
        image=package("ESP32",seq,key)
        digest=hashlib.sha256(image).hexdigest()
        images["/"+digest]=image
        return dict(action="rollout",board="ESP32",sequence=seq,digest=digest)
    with smoke.server(binary,root) as smoke.base:
        owner.call("login",dict(auth,setup_code=(root/".verizonx-v2-lab/enrollment.txt").read_text()))
        guest=smoke.Client()
        guest.call("probe",dict(server="primary"),401)
        owner.call("probe",dict(server="unknown"),400)
        owner.call("probe",dict(server="primary"),503)
        fabric=owner.call("status")["fabric"]
        plan=dict(fabric,bridge=True,secondary=True,gaming=True,tether=True,ads=True,modem_nat=True,radio=True,hidden=True)
        owner.call("controls",dict(action="fabric",plan=dict(plan,targets=["invalid","203.0.113.2"])),400)
        owner.call("controls",dict(action="fabric",plan=plan))
        owner.call("controls",dict(action="fabric",plan=plan),409)
        agents={}
        with mirror(images),mirror(images,31125):
            backup=owner.call("probe",dict(server="backup"))
            assert backup["server"]=="backup" and backup["bytes"]==1048576
            result=owner.call("probe",dict(server="primary"))
            assert result["bytes"]==1048576 and result["mbps"]>0 and result["tcp_ms"]>=0
            for station,link in [(2,"lan"),(3,"wifi")]:
                owner.call("stations",dict(action="create",name="Box "+str(station)))
                invite=bearer(owner.call("business",dict(action="discover",station=station))["token"])
                hello=dict(station=station,hardware=dict(board="ESP32",interface=link,firmware="0",uptime=1))
                proposal=invite.call("reader",hello)
                peer=bearer(proposal["token"])
                owner.call("business",dict(action="bind",station=station,fingerprint=proposal["fingerprint"]))
                cfg=dict(board="ESP32",link=link,mode="gpio" if station==2 else "serial",edge="falling",
                         bias="up",relay_low=True,delay=80,led=True,quick=True,debounce=20,notes=True,note_gap=60,note_counts=[1,2,3])
                save=dict(action="equipment",version=0,station=station,profile=cfg)
                owner.call("controls",dict(save,profile=dict(cfg,note_counts=[1,1,3])),400)
                owner.call("controls",save)
                owner.call("controls",save,409)
                peer.call("reader",dict(hello,hardware=dict(hello["hardware"],board="wrong")),409)
                agents[station]=(Station(root/str(station),"ESP32",link,station,pub),peer)
            first=release(1)
            owner.call("controls",dict(first,stations=[2,555]),409)
            assert all(not r["release"] for r in owner.call("status")["equipment"])
            owner.call("controls",dict(first,stations=[2,3]))
            owner.call("controls",dict(first,stations=[2]),409)
            for station,(agent,peer) in agents.items():
                send=lambda v:peer.call("reader",v)
                assert agent.heartbeat(send,0)["reject"]
                denied(lambda:agent.install(lambda d:fetch(d)+b"x"))
                original=fetch(first["digest"])
                changed=bytes([original[0]^1])+original[1:]
                denied(lambda:agent.verify(changed,"1:"+hashlib.sha256(changed).hexdigest()))
                denied(lambda:agent.verify(original,"2:"+first["digest"]))
                other=Station(root/"incompatible","VX-USB","lan",99,pub)
                denied(lambda:other.verify(original,"1:"+first["digest"]))
                assert agent.install(fetch)
                assert not agent.install(fetch)
                buyer=smoke.Client()
                buyer.call("customer",{})
                buyer.call("command",smoke.command("select",station=station))
                lease=buyer.reserve()
                assert lease and not agent.heartbeat(send,0)["enabled"]
                assert agent.outputs(81)==dict(enabled=True,relay=False,led=True,reject=False)
                denied(lambda:agent.install(fetch))
                assert agent.outputs(2600)["reject"]
                assert not agent.outputs(2600)["enabled"]
                agent.heartbeat(send,2700)
                trace=[(2800,0),(2801,1),(2805,0)] if station==2 else [(2800,0),(2820,0),(2900,0)]
                packet=agent.capture(trace,3000,note=station==3)
                assert (agent.root/"last-event").exists()
                assert send(packet)["accepted"]
                reboot=Station(agent.root,"ESP32",agent.link,station,pub)
                assert reboot.sequence==1 and reboot.flush(send)["replayed"]
                assert buyer.call("customer")["credit_cents"]==(100 if station==2 else 500)
                buyer.call("command",smoke.command("finish",lease=lease))
                agent.heartbeat(send,3100)
            owner.call("controls",dict(release(2),stations=[2]))
            agents[2][0].heartbeat(lambda v:agents[2][1].call("reader",v),4000)
            assert agents[2][0].install(fetch)
            assert agents[3][0].sequence==1
            agents[2][0].heartbeat(lambda v:agents[2][1].call("reader",v),4100)
            assert owner.call("status")["stations"][1]["hardware"]["firmware"]=="2"
            # Test the alternate GPIO polarity and separate note limits.
            dev=Station(root/"signals","ESP32","wifi",99,pub)
            def pulse(packet):
                return dict(profile=dict(cfg,mode="gpio",bias="down",edge="rising",notes=False,relay_low=False),
                            lease="demo",online=True,counts=[1,5,10])
            dev.heartbeat(pulse,0)
            assert dev.outputs(100)["relay"]
            denied(lambda:dev.capture([(100,1)],110,note=True))
            assert dev.capture([(100,1),(101,0),(102,1)],110)["burst"]["pulses"]==1
            assert not dev.outputs(120)["relay"]
    with smoke.server(binary,root) as smoke.base:
        owner.call("login",auth)
        report=owner.call("status")
        assert report["total_cents"]==600 and len(report["equipment"])==2
        assert report["fabric"]==dict(plan,version=1)
    if "--fabric" in sys.argv:
        for mode in ("--profile","--qualify"):
            subprocess.run([sys.executable,"-B",Path(__file__).with_name("fabric_lab.py"),root/".verizonx-v2-lab/fabric.json",mode],check=True)
    print("PASS reader profiles, note/coin debounce, replay, signed batch and single VM delivery, diagnostics and persistence")

if __name__=="__main__":
    with tempfile.TemporaryDirectory() as root:
        run(sys.argv[1],Path(root))

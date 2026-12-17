#!/usr/bin/env python3
"""Self-isolates with unshare -Urn. All addresses and interfaces are disposable."""
import http.cookiejar
import json
import os
from pathlib import Path
import pty
import secrets
import signal
import subprocess as sp
import sys
import tempfile
import time
import urllib.request
from contextlib import ExitStack

def run(*cmd, stdin=None):
    return sp.run(cmd, input=stdin, text=True, stdout=sp.PIPE, check=True, timeout=8).stdout

def stop(proc):
    if proc.poll() is None:
        proc.terminate()
    try:
        proc.wait(timeout=3)
    except sp.TimeoutExpired:
        proc.kill()
        proc.wait()

def launch(*args, **kwargs):
    proc=sp.Popen(args, **kwargs)
    stack.callback(stop,proc)
    return proc

def namespace():
    child=launch("unshare","-n","sleep","90")
    for _ in range(100):
        if os.readlink(f"/proc/{child.pid}/ns/net") != os.readlink("/proc/self/ns/net"):
            return child.pid
        time.sleep(.02)
    raise RuntimeError("unshare failed")

def enter(pid):
    return ["nsenter","-t",str(pid),"-n"]

def link(port,pid,net):
    root="vx"+port+"0"
    peer="test"+port
    run("ip","link","add",root,"type","veth","peer","name",peer)
    run("ip","link","set",peer,"netns",str(pid))
    run("ip","addr","add",net+".1/24","dev",root)
    run("ip","link","set",root,"up")
    run(*enter(pid),"ip","link","set",peer,"up")
    run(*enter(pid),"ip","addr","add",net+".2/24","dev",peer)
    run(*enter(pid),"ip","route","add","default","via",net+".1")

def wait_for(fn):
    for _ in range(50):
        if fn():return
        time.sleep(.1)
    raise RuntimeError("Timed out waiting for lab condition")

def customer(path,payload=None):
    args=[*enter(client),"curl","--noproxy","*","-fsS","--max-time","3","-c",jar,"-b",jar]
    if payload is not None:
        args+=["-H","Content-Type: application/json","-H","X-VX2: local","-d",json.dumps(payload)]
    return json.loads(run(*args,"http://192.0.2.1:8080/api/v2/"+path))

def admin(path,body=None):
    req=urllib.request.Request(base+"/api/v2/"+path,json.dumps(body).encode() if body is not None else None,
        {"X-VX2":"local","Content-Type":"application/json"})
    with browser.open(req,timeout=10) as response:
        return json.load(response)

def cmd(action,**fields):
    return customer("command",dict(action=action,request=secrets.token_hex(16),**fields))

def check_path():
    return run(*enter(client),"curl","--noproxy","*","-sS","--max-time","3","-w","%{response_code}","-o","/dev/null","http://198.51.100.2/")

def check_isolation():
    for ns in ("user","net"):
        if os.readlink("/proc/self/ns/"+ns)==os.environ["VX_BEFORE_"+ns]:
            raise SystemExit("Refusing to run outside fresh unshare -Urn")
    if [i["ifname"] for i in json.loads(run("ip","-j","link"))]!=["lo"]:
        raise SystemExit("Test requires an empty network namespace")


import shutil
def start_dns(root,uplink):
    global busybox
    cache=Path.home()/".cache/verizonx-v2-lab/usr"
    dns=shutil.which("dnsmasq") or str(cache/"sbin/dnsmasq")
    busybox=shutil.which("busybox") or str(cache/"bin/busybox")
    cfg=Path(__file__).with_name("dnsmasq.lab.conf").resolve()
    for prefix,opts in [
        (enter(uplink),["--conf-file=/dev/null","--no-hosts","--no-resolv","--bind-interfaces",
                       "--listen-address=198.51.100.2","--address=/upstream.test/198.51.100.2"]),
        ([],["--conf-file="+str(cfg),"--dhcp-leasefile="+root+"/leases"])]:
        proc=launch(*prefix,dns,"--no-daemon","--user=root","--group=root","--log-facility=-",*opts)
        time.sleep(.2)
        if proc.poll() is not None:raise RuntimeError("dnsmasq startup failed")

def dhcp(root,pid,number):
    nic=f"phone{number}"
    run("ip","link","add",nic,"type","veth","peer","name","eth"+str(number))
    run("ip","link","set",nic,"master","vxlan0")
    run("ip","link","set",nic,"up")
    peer="eth"+str(number)
    run("ip","link","set",peer,"netns",str(pid))
    run(*enter(pid),"ip","link","set",peer,"address",f"02:00:00:00:00:0{number}")
    run(*enter(pid),"ip","link","set",peer,"up")
    script=Path(root)/f"lease-{number}"
    script.write_text("""#!/bin/sh
set -eu
if [ "$1" = bound ] || [ "$1" = renew ]; then
  printf '%s %s %s %s' "$ip" "$subnet" "$router" "$dns"
fi
""")
    script.chmod(0o700)
    offer=run(*enter(pid),busybox,"udhcpc","-f","-n","-q","-T","1","-t","4","-i",peer,"-s",str(script))
    fields=offer.split()[-4:]
    assert fields==[f"192.0.2.{number}","255.255.255.0","192.0.2.1","192.0.2.1"],offer
    run(*enter(pid),"ip","addr","add",fields[0]+"/24","dev",peer)
    run(*enter(pid),"ip","route","add","default","via",fields[2])
    for host,expected in [("portal.vx.test","192.0.2.1"),("origin.upstream.test","198.51.100.2")]:
        answer=run(*enter(pid),busybox,"nslookup","-type=A",host,fields[3])
        assert expected in answer.split("Name:")[-1],answer
    dual=run(*enter(pid),busybox,"nslookup","portal.vx.test",fields[3])
    assert "NXDOMAIN" not in dual and "192.0.2.1" in dual.split("Name:")[-1],dual
    print("PASS: DHCP",fields[0],"and local + upstream DNS")

def setup_network(root):
    global client,second,uplink
    client=namespace()
    second=namespace()
    uplink=namespace()
    link("wan",uplink,"198.51.100")
    run("ip","link","add","vxlan0","type","bridge")
    run("ip","addr","add","192.0.2.1/24","dev","vxlan0")
    run("ip","link","set","vxlan0","up")
    start_dns(root,uplink)
    dhcp(root,client,2)
    dhcp(root,second,3)

if __name__=="__main__":
    if len(sys.argv)==2:
        if os.getuid()==0:
            raise SystemExit("Run as a regular user, not root")
        for ns in ("user","net"):
            os.environ["VX_BEFORE_"+ns]=os.readlink("/proc/self/ns/"+ns)
        os.execvp("unshare",["unshare","-Urn",sys.executable,__file__,sys.argv[1],"isolated"])
    check_isolation()
    binary=sys.argv[1]
    with tempfile.TemporaryDirectory(prefix="vx-net-") as root, ExitStack() as stack:
        jar=root+"/cookies"
        run("ip","link","set","lo","up")
        setup_network(root)
        if binary=="--dhcp-only":sys.exit(0)
        Path("/proc/sys/net/ipv4/ip_forward").write_text("1")
        run("nft","-f","-",stdin=(Path(__file__).parent/"lab.nft").read_text()+"\n"+(Path(__file__).parent/"vm-input.nft").read_text())
        public=Path(root)/"public"
        public.mkdir()
        (public/"index.html").write_text("test upstream")
        (public/"payload").write_bytes(bytes(1024*1024))
        (public/"sample").write_bytes(bytes(256*1024))
        origin="""
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
class Server(SimpleHTTPRequestHandler):
    def do_POST(self):
        self.rfile.read(int(self.headers["Content-Length"]))
        self.send_response(204)
        self.end_headers()
ThreadingHTTPServer(("198.51.100.2",80),Server).serve_forever()
"""
        launch(*enter(uplink),sys.executable,"-c",origin,cwd=public,stdout=sp.DEVNULL,stderr=sp.DEVNULL)
        master,slave=pty.openpty()
        gateway=launch(binary,stdout=sp.PIPE,text=True,env=dict(os.environ,VX_NET_LAB="1",VX_BENCH_TTY=os.ttyname(slave),VX_PORT="0",VX_DATA_HOME=root))
        for line in gateway.stdout:
            if line.startswith("VerizonX lab:"):
                base=line.split()[2].split("/admin/")[0]
                break
        else:raise RuntimeError("Gateway failed to start")
        browser=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        proof=(Path(root)/".verizonx-v2-lab/enrollment.txt").read_text()
        admin("login",dict(username="owner",password=secrets.token_hex(20),setup_code=proof))
        wait_for(lambda:admin("status")["bench"]["online"])
        for _ in range(5):
            os.write(master,b"\x00")
            time.sleep(.09)
        wait_for(lambda:admin("status")["bench"]["bursts"]==1)
        status=admin("status")
        assert status["bench"]["last_count"]==5 and status["pulses"]==0
        os.close(master)
        os.close(slave)
        wait_for(lambda:not admin("status")["bench"]["online"])
        print("PASS: pseudo-terminal burst, non-billing isolation and disconnect")
        assert check_path()=="307"
        assert b"WiFi rates" in sp.check_output([*enter(client),"curl","--noproxy","*","-fsSL","--max-time","4","http://198.51.100.2/"])
        assert run(*enter(client),"curl","--noproxy","*","-sS","-o","/dev/null","-w","%{response_code}","http://192.0.2.1:8080/api/v2/status")=="404"
        customer("customer",{})
        devices=[(client,jar),(second,root+"/second.cookies")]
        client,jar=devices[1]
        customer("customer",{})
        client,jar=devices[0]
        wait_for(lambda:not admin("status")["network"]["held"])
        assert len(admin("status")["network"]["leases"])==2
        lease=cmd("reserve")["lease"]
        admin("lab/pulse",dict(event=secrets.token_hex(16),lease=lease,pulses=1))
        assert check_path()=="307"
        cmd("finish",lease=lease)
        wait_for(lambda:check_path()=="200")
        client,jar=devices[1]
        assert check_path()=="307"
        lease=cmd("reserve")["lease"]
        admin("lab/pulse",dict(event=secrets.token_hex(16),lease=lease,pulses=5))
        cmd("finish",lease=lease)
        wait_for(lambda:check_path()=="200")
        people=admin("status")["network"]["clients"]
        second_profile=next(c for c in people if c["ip"]=="192.0.2.3")
        admin("limits",dict(client=second_profile["client"],down=2000,up=500,version=second_profile["version"]))
        wait_for(lambda:admin("status")["network"]["applied"])
        def speed(device):
            return float(run(*enter(device[0]),"curl","--noproxy","*","-fsS","-o","/dev/null","-w","%{time_total}","--max-time","7","http://198.51.100.2/payload"))
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(2) as pool:
            fast,slow=list(pool.map(speed,devices))
        print(f"Parallel 1 MiB downloads: {fast:.2f}s at 4 Mbit/s; {slow:.2f}s at 2 Mbit/s")
        assert fast>1.5 and slow>3.5 and slow>fast*1.5
        def upload(device):
            return float(run(*enter(device[0]),"curl","--noproxy","*","-fsS","-o","/dev/null","-w","%{time_total}","--max-time","7","--data-binary","@"+str(public/"sample"),"http://198.51.100.2/"))
        with ThreadPoolExecutor(2) as pool:
            fast,slow=list(pool.map(upload,devices))
        print(f"Parallel 256 KiB uploads: {fast:.2f}s at 1 Mbit/s; {slow:.2f}s at 500 kbit/s")
        assert fast>1.4 and slow>3.3 and slow>fast*1.5
        cmd("pause",revision=1)
        wait_for(lambda:check_path()=="307")
        paused=customer("customer")["remaining_ms"]
        client,jar=devices[0]
        assert check_path()=="200"
        pending=cmd("reserve")["lease"]
        admin("lab/pulse",dict(event=secrets.token_hex(16),lease=pending,pulses=1))
        run("ip","link","set","vxwan0","down")
        wait_for(lambda:admin("status")["network"]["held"])
        held=customer("customer")
        assert held["held"] and held["lease"] is None and held["credit_cents"]==100
        time.sleep(5.5)
        assert customer("customer")["remaining_ms"]==held["remaining_ms"]
        run("ip","link","set","vxwan0","up")
        wait_for(lambda:not admin("status")["network"]["held"])
        wait_for(lambda:check_path()=="200")
        assert customer("customer")["remaining_ms"]<held["remaining_ms"]
        client,jar=devices[1]
        assert customer("customer")["remaining_ms"]==paused and check_path()=="307"
        cmd("resume",revision=2)
        wait_for(lambda:check_path()=="200")
        print("PASS: independent client access, WAN loss freezes time and saves pending credit; recovery respects manual pause")
        gateway.send_signal(signal.SIGINT)
        gateway.wait(timeout=8)
        wait_for(lambda:"192.0.2." not in run("nft","list","set","inet","vx_lab","paid"))
        print("PASS: kernel grant expiration after shutdown")

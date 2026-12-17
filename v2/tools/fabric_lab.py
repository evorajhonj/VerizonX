"""Isolated dual-path network runtime. Requires an empty private user/network namespace."""
from contextlib import ExitStack
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import sys
import tempfile
import time
import net_lab as lab

run=lab.run
enter=lab.enter
safe_hosts=(("198.51.100.2","198.51.100.3"),("203.0.113.2","203.0.113.3"))


def radio(plan,secret):
    if not plan["radio"]:
        return {}
    if not re.fullmatch("[0-9a-f]{32}",secret) or not 1<=plan["channel"]<=11 or plan["country"] not in ("US","PH","JP"):
        raise ValueError("radio settings")
    ssid=plan["ssid"].encode()
    if not 1<=len(ssid)<=32 or plan["encryption"] not in ("wpa2","wpa3"):
        raise ValueError("radio settings")
    sae=plan["encryption"]=="wpa3"
    key="SAE" if sae else "WPA-PSK"
    pmf=2 if sae else 1
    if plan["wireless_uplink"]:
        password=f'sae_password="{secret}"' if sae else "psk="+hashlib.pbkdf2_hmac("sha1",secret.encode(),ssid,4096,32).hex()
        return {"wpa_supplicant.conf":f"""country={plan['country']}
network={{
    ssid={ssid.hex()}
    scan_ssid={int(plan['hidden'])}
    scan_freq={2407+5*plan['channel']}
    key_mgmt={key}
    ieee80211w={pmf}
    {password}
}}
"""}
    return {"hostapd.conf":f"""interface=wlan0
driver=nl80211
country_code={plan['country']}
hw_mode=g
channel={plan['channel']}
ssid2={ssid.hex()}
ignore_broadcast_ssid={int(plan['hidden'])}
wpa=2
wpa_key_mgmt={key}
rsn_pairwise=CCMP
ieee80211w={pmf}
wpa_passphrase={secret}
"""}


def links(second):
    for index in range(1,3 if second else 2):
        ns=lab.namespace()
        port="port"+str(index)
        run("ip","link","add",port,"type","veth","peer","name","client")
        run("ip","link","set","client","netns",str(ns))
        run("ip","link","set",port,"master","bridge0")
        run("ip","link","set",port,"up")
        run(*enter(ns),"ip","link","set","client","up")
        run(*enter(ns),"ip","addr","add",f"10.99.0.{index+1}/24","dev","client")
        run(*enter(ns),"ip","route","add","default","via","10.99.0.1")
        yield ns


def configure(plan,healthy):
    available=[i+1 for i,up in enumerate(healthy) if up and (i==0 or plan["secondary"])]
    primary=available[0] if available else 3
    game=2 if plan["gaming"] and 2 in available else primary
    web=2 if plan["browsing"] and 2 in available else primary
    policy=f"""flush chain ip fabric select_path
add rule ip fabric select_path iifname bridge0 meta mark set {primary}
add rule ip fabric select_path iifname bridge0 udp dport 3074 meta mark set {game}
add rule ip fabric select_path iifname bridge0 tcp dport {{80,443}} meta mark set {web}
flush chain ip fabric grants
flush chain ip fabric nat_out
"""
    if plan["tether"]:
        policy+="add rule ip fabric select_path iifname bridge0 ip ttl { 63,127 } counter drop\n"
    for i in available:
        policy+=f"add rule ip fabric grants iifname bridge0 oifname vxw{i}0 ip saddr 10.99.0.0/24 meta mark {i} counter accept\n"
        policy+=f"add rule ip fabric grants iifname vxw{i}0 oifname bridge0 ct state established,related counter accept\n"
        if plan["modem_nat"]:
            policy+=f"add rule ip fabric nat_out oifname vxw{i}0 ip saddr 10.99.0.0/24 masquerade\n"
    run("nft","-f","-",stdin=policy)
    return available


def check(plan):
    healthy=[]
    for i,dst in enumerate(plan["targets"]):
        if dst not in safe_hosts[i]:
            raise ValueError("health target outside VM")
        try:
            with socket.create_connection((dst,80),.35):
                healthy.append(True)
        except OSError:
            healthy.append(False)
    return configure(plan,healthy)


def prepare(plan,root):
    lab.check_isolation()
    if len(plan["targets"])!=2 or any(dst not in safe_hosts[i] for i,dst in enumerate(plan["targets"])):
        raise ValueError("invalid VM targets")
    run("ip","link","set","lo","up")
    run("ip","link","add","bridge0","type","bridge")
    run("ip","addr","add","10.99.0.1/24","dev","bridge0")
    run("ip","link","set","bridge0","up")
    clients=list(links(plan["bridge"]))
    for i,net in enumerate(("198.51.100","203.0.113"),1):
        endpoint=lab.namespace()
        lab.link("w"+str(i),endpoint,net)
        run(*enter(endpoint),"ip","addr","add","192.0.2.90/32","dev","lo")
        run(*enter(endpoint),"ip","link","set","lo","up")
        run("ip","rule","add","fwmark",str(i),"table",str(100+i))
        run("ip","route","add","default","via",net+".2","dev","vxw"+str(i)+"0","table",str(100+i))
        lab.launch(*enter(endpoint),sys.executable,"-B",str(Path(__file__).with_name("fabric_origin.py")),str(i))
    run("nft","-f","-",stdin="""table ip fabric {
 chain select_path { type filter hook prerouting priority mangle; policy accept; }
 chain grants { type filter hook forward priority filter; policy drop; }
 chain nat_out { type nat hook postrouting priority srcnat; policy accept; }
}
""")
    Path("/proc/sys/net/ipv4/ip_forward").write_text("1")
    for dev in ("all","vxw10","vxw20"):
        Path("/proc/sys/net/ipv4/conf/"+dev+"/rp_filter").write_text("0")
    cache=Path.home()/".cache/verizonx-v2-lab/usr"
    dns=shutil.which("dnsmasq") or str(cache/"sbin/dnsmasq")
    lab.launch(dns,"--no-daemon","--conf-file=/dev/null","--no-hosts","--no-resolv","--user=root","--group=root",
               "--bind-interfaces","--interface=bridge0","--address=/ads.vx.test/"+("0.0.0.0" if plan["ads"] else "192.0.2.90"))
    time.sleep(.5)
    check(plan)
    return clients


def trial(plan,root):
    clients=prepare(plan,root)
    def request(ns,game=False,ttl=64):
        return run(*enter(ns),sys.executable,"-B",str(Path(__file__).with_name("fabric_origin.py")),
                   "client",str(int(game)),str(ttl)).strip()
    if len(clients)!=2 or not plan["secondary"]:
        raise ValueError("qualification needs two LANs and two WANs")
    assert check(plan)==[1,2]
    for client in clients:
        response=request(client)
        if response!="1:198.51.100.1":
            print("unexpected",response,run("nft","list","table","ip","fabric"),run("ip","rule","list"))
            raise AssertionError("primary route")
        response=request(client,True)
        assert response=="2:203.0.113.1",(response,run("nft","list","table","ip","fabric"))
    assert request(clients[0],ttl=63)=="blocked"
    bb=shutil.which("busybox") or str(Path.home()/".cache/verizonx-v2-lab/usr/bin/busybox")
    dns=run(*enter(clients[0]),bb,"nslookup","-type=A","ads.vx.test","10.99.0.1")
    assert "0.0.0.0" in dns,dns
    print("PASS two bridged LANs, TCP web, UDP game, NAT, DNS filter and TTL heuristic")
    check(dict(plan,modem_nat=False,tether=False,browsing=True))
    assert request(clients[1],ttl=63)=="2:10.99.0.3"
    print("PASS non-NAT routed modem and alternate browsing policy")
    run("ip","link","set","vxw10","down")
    assert check(plan)==[2] and request(clients[0])=="2:203.0.113.1"
    run("ip","link","set","vxw20","down")
    assert check(plan)==[] and request(clients[0])=="blocked"
    run("ip","link","set","vxw10","up")
    run("ip","route","replace","default","via","198.51.100.2","dev","vxw10","table","101")
    assert check(plan)==[1] and request(clients[1],True)=="1:198.51.100.1"
    print("PASS failover, both down fail closed, primary recovery")
    key=secrets.token_hex(16)
    ap=radio(plan,key)["hostapd.conf"]
    sta=radio(dict(plan,wireless_uplink=True,encryption="wpa3"),key)["wpa_supplicant.conf"]
    assert "ignore_broadcast_ssid=1" in ap and "key_mgmt=SAE" in sta and "ieee80211w=2" in sta
    print("PASS AP and wireless client configuration rendering only")


def apply_profile(plan,root):
    """Exercise selected policy only; does not change the plan for fixture assertions."""
    clients=prepare(plan,root)
    if plan["radio"]:
        # The key never crosses the admin API. It is ephemeral to this VM test.
        for name,body in radio(plan,secrets.token_hex(16)).items():
            config=Path(root)/name
            config.write_text(body)
            config.chmod(0o600)
    previous=None
    for _ in range(3):
        active=check(plan)
        if active!=previous:
            print(json.dumps({"version":plan["version"],"active_wan":active,
                "lan_ports":len(clients),"radio_configured":plan["radio"]}),flush=True)
            previous=active
        time.sleep(1)
    for i,ns in enumerate(clients):
        for protocol in [0,1]:
            result=run(*enter(ns),sys.executable,"-B",str(Path(__file__).with_name("fabric_origin.py")),
                       "client",str(protocol),"64").strip()
            print(json.dumps({"client":i+1,"traffic":"game" if protocol else "web","path":result}))


if __name__=="__main__":
    if len(sys.argv) not in (3,4) or sys.argv[2] not in ("--profile","--qualify"):
        raise SystemExit("fabric_lab.py fabric.json --profile|--qualify")
    if len(sys.argv)==3:
        if os.getuid()==0:
            raise SystemExit("VM user required")
        for key in ("user","net"):
            os.environ["VX_BEFORE_"+key]=os.readlink("/proc/self/ns/"+key)
        os.execvp("unshare",["unshare","-Urn",sys.executable,"-B",__file__,sys.argv[1],sys.argv[2],"isolated"])
    with tempfile.TemporaryDirectory() as root, ExitStack() as stack:
        lab.stack=stack
        execute=trial if sys.argv[2]=="--qualify" else apply_profile
        execute(json.loads(Path(sys.argv[1]).read_text()),root)

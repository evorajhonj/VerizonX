"""Disposable local viewer permissions regression. No external devices."""
from pathlib import Path
import os
import secrets
import sys
import tempfile

import smoke


def check_time(admin):
    import socket
    import time
    import threading
    import scheduler_time as clock

    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as peer:
        peer.bind(("127.0.0.1",31123))
        peer.settimeout(5)
        def reply():
            for valid in (False,True,False,True):
                request,addr=peer.recvfrom(48)
                stamp=clock.encode(time.time()+30)
                echo=request[40:] if valid else bytes(8)
                peer.sendto(bytes([36,2])+bytes(22)+echo+stamp*2,addr)
        server=threading.Thread(target=reply,daemon=True)
        server.start()
        try:
            clock.sync(admin,peer.getsockname()[1])
        except ValueError:
            pass
        else:
            raise AssertionError("uncorrelated time response accepted")
        calendar=clock.sync(admin,peer.getsockname()[1])

        assert calendar["version"]==1 and 27000<calendar["offset"]<31000
        request=dict(version=1,days=0,minute=0,task="disabled",confirm="",clock=0)
        assert admin.call("calendar",request)["offset"]==0
        sync=dict(request,version=2,ntp=True,clock=None)
        admin.call("calendar",dict(sync,clock=1),400)
        admin.call("calendar",sync,400)
        assert admin.call("status")["calendar"]["version"]==2
        result=admin.call("calendar",sync)
        server.join(timeout=5)
        assert result["version"]==3 and 27000<result["offset"]<31000
        assert admin.call("calendar",dict(request,version=3))["offset"]==0


def run(binary):
    for name in ("VX_VM","VX_NET_LAB","VX_COIN_TTY","VX_BENCH_TTY"):
        os.environ.pop(name,None)
    os.environ["VX_SETUP_DEMO"]="1"
    admin, viewer = smoke.Client(),smoke.Client()
    owner = dict(username="owner",password=secrets.token_hex(20))
    account = dict(username="frontdesk",password=secrets.token_hex(20))
    permissions = dict(label="Shift A",sales=False,health=True)
    with tempfile.TemporaryDirectory(prefix="vx-roles-") as root:
        with smoke.server(binary,root) as url:
            smoke.base=url
            proof=Path(root)/".verizonx-v2-lab/enrollment.txt"
            admin.call("login",dict(owner,setup_code=proof.read_text()))
            assert admin.call("system-log")=={"available":False,"rows":[]}
            peer=smoke.Client()
            invite=admin.call("business",dict(action="site",name="West"))["token"]
            peer.http.addheaders=[("Authorization","Bearer "+invite)]
            join=peer.call("fleet/join",{})
            peer.call("fleet/join",{},401)
            peer.http.addheaders=[("Authorization","Bearer "+join["token"])]
            heartbeat=dict(version="dev",seq=1,wan=True,leases=2)
            peer.call("fleet",heartbeat,401)
            site=dict(id=join["site"],fingerprint=join["fingerprint"])
            admin.call("business",dict(site,action="approve"))
            admin.call("business",dict(site,action="distribute",revision=0,down=25000,up=18000))
            assert peer.call("fleet",heartbeat)["shared_pool"]==dict(revision=1,down=25000,up=18000)
            admin.call("business",dict(action="remove",id=join["site"]))
            peer.call("fleet",dict(heartbeat,seq=2),401)
            cfg=dict(action="mcp",revision=0,sales=False,health=True)
            token=admin.call("business",cfg)["token"]
            admin.call("business",cfg,409)
            import io,json,live_mcp
            port=int(url.rsplit(":",1)[1])
            packets=[dict(id=1,method="initialize"),dict(method="notifications/initialized"),
                     dict(id=2,method="tools/list"),dict(id=3,method="tools/call",params=dict(name="vx_health")),
                     dict(id=4,method="tools/call",params=dict(name="reboot"))]
            messages=[json.dumps(dict(jsonrpc="2.0",**obj)) for obj in packets]
            output=io.StringIO()
            live_mcp.serve(messages,output,lambda msg:live_mcp.gateway(msg,token,port=port))
            replies=list(map(json.loads,output.getvalue().splitlines()))
            assert len(replies)==4 and "wan" in str(replies[2]["result"]) and "error" in replies[3]
            assert token not in output.getvalue()
            peer.http.addheaders=[("Authorization","Bearer "+token)]
            rpc=dict(jsonrpc="2.0",id=1,method="tools/list")
            assert [t["name"] for t in peer.call("mcp",rpc)["result"]["tools"]]==["vx_health"]
            def run_tool(name):
                return peer.call("mcp",dict(rpc,method="tools/call",params=dict(name=name)))
            assert "error" in run_tool("vx_daily") and "error" in run_tool("reboot")
            assert "wan" in str(run_tool("vx_health")["result"])
            peer.call("summary",status=401)
            admin.call("business",dict(cfg,revision=1,health=False))
            peer.call("mcp",rpc,401)
            prefs=dict(revision=0,hostname="branch-2",language="fil",zone="UTC",currency="PHP-code")
            admin.call("locale",dict(prefs,hostname="bad host"),400)
            admin.call("locale",prefs)
            admin.call("locale",prefs,409)
            assert admin.call("status")["shop"]["daily"][0]["locale"]["zone"]=="UTC"
            customer=smoke.Client()
            customer.call("customer",{})
            assert customer.call("customer")["locale"]==dict(prefs,revision=1)
            check_time(admin)
            admin.call("calendar/clock",dict(confirm="SYNC",version=4),400)
            segments=[dict(tag=101,role="wan",subnet="10.1.1.0/24",first=10,last=19),
                      dict(tag=202,role="lan",subnet="10.2.2.0/24",first=20,last=29),
                      dict(tag=303,role="bridge",subnet="10.3.3.0/24",first=30,last=39)]
            tags=dict(action="vlans",plan=dict(version=0,segments=segments))
            for bad in (15,101):
                admin.call("controls",dict(action="vlans",plan=dict(version=0,segments=segments+[dict(segments[1],tag=bad,subnet="10.4.4.0/24")])),400)
            admin.call("controls",tags)
            admin.call("controls",tags,409)
            assert admin.call("status")["vlans"]==dict(version=1,segments=segments)
            theme=dict(action="theme",prefix="192.0.2",revision=0,source=admin.call("status")["policy"]["version"],remove=False)
            admin.call("controls",theme)
            assert admin.call("status")["system"]["themes"]["list"][0]["prefix"]=="192.0.2"
            admin.call("controls",dict(theme,remove=True,revision=1))
            assert not admin.call("status")["system"]["themes"]["list"]
            ports=admin.call("setup")
            original=ports["suggested"]
            assert ports["demo"] and all(p["link"] for p in ports["ports"])
            swap=dict(version=0,wan=original["lan"],lan=original["wan"])
            admin.call("setup",swap)
            admin.call("setup",swap,409)
            admin.call("business",dict(action="reporter",permissions=permissions,**account))
            viewer.call("login",account)
            viewer.call("calendar/clock",dict(confirm="SYNC",version=4),401)
            viewer.call("controls",tags,401)
            viewer.call("status",status=401)
            viewer.call("sales",status=401)
            result=viewer.call("reports")
            assert set(result)=={"label","health"} and result["label"]=="Shift A"
            change=dict(action="profile",username="frontdesk",revision=0,permissions=dict(label="Night",sales=True,health=False))
            viewer.call("business",change,401)
            admin.call("business",dict(change,permissions=dict(permissions,health=False)),400)
            admin.call("business",change)
            admin.call("business",change,409)
            viewer.call("reports",status=401)
        with smoke.server(binary,root) as url:
            smoke.base=url
            admin.call("login",owner)
            viewer.call("login",account)
            viewer.call("system-log",status=401)
            viewer.call("setup",status=401)
            pending=admin.call("setup")
            assert pending["previous"]==original and pending["saved"]["wan"]==swap["wan"]
            admin.call("setup",dict(pending["previous"],version=pending["saved"]["version"]))
            checked=admin.call("setup")
            assert checked["locale"]==dict(prefs,revision=1)
            assert checked["saved"]==dict(original,version=2)
            assert checked["previous"]==dict(swap,version=1)
            out=viewer.call("reports")
            assert set(out)=={"label","daily"} and out["label"]=="Night"
            assert viewer.call("sales")==out["daily"]
            viewer.call("calendar/clock",dict(confirm="SYNC",version=4),401)
            viewer.call("controls",tags,401)
            viewer.call("status",status=401)
            admin.call("business",dict(action="disable",username="frontdesk"))
            viewer.call("reports",status=401)
            viewer.call("sales",status=401)
    print("PASS: health only, sales denial, stale edit, revoke on change, restart, sales only, removal")


if __name__=="__main__":
    run(sys.argv[1])

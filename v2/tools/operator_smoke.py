"""Exercise persisted owner settings, status, imported passes and retention on loopback."""
from pathlib import Path
import os
import secrets
import sys
import tempfile
import time

import smoke


def run(binary):
    for key in ("VX_VM", "VX_NET_LAB", "VX_COIN_TTY", "VX_BENCH_TTY"):
        os.environ.pop(key, None)
    admin, user = smoke.Client(), smoke.Client()
    credentials = dict(username="owner", password=secrets.token_hex(20))
    with tempfile.TemporaryDirectory(prefix="vx-operator-") as root:
        with smoke.server(binary, root) as url:
            smoke.base = url
            proof = Path(root) / ".verizonx-v2-lab/enrollment.txt"
            admin.call("login", dict(**credentials, setup_code=proof.read_text()))
            status = admin.call("status")
            cal=dict(version=0,days=0,minute=0,task="disabled",clock=None,confirm="",outage=dict(days=127,start=0,duration=1440))
            admin.call("calendar",dict(cal,outage=dict(days=0,start=0,duration=1)),400)
            assert admin.call("calendar",cal)["outage"]==cal["outage"]
            admin.call("calendar",cal,409)
            access=dict(status["access"],resolvers="198.51.100.2")
            admin.call("access",dict(access,resolvers="127.0.0.1"),400)
            admin.call("access",access)
            admin.call("access",access,409)
            metrics = status["system"]
            assert metrics["bytes"] > 0 and metrics["total"] >= metrics["available"] > 0
            assert metrics["load"] and metrics["arch"] and "model" in metrics
            assert status["uptime"] >= 0 and "online" in status["bench"]
            assert "temperature" in metrics and metrics["kernel"]
            assert "neighbors" not in status["network"]
            storage = admin.call("setup")["storage"]
            assert storage["total"] >= storage["free"] >= 0
            policy = status["policy"]
            policy["identity"] = dict(monogram="VX", subtitle="Test", link="device",
                                      footer="Device", alarm=90, after="rates", logo="f08f"*1024)
            layout=dict(first="info",gap=10,radius=8)
            studio=dict(icons=["f80f"*1024]*6,layout=layout,slides=[dict(text="Welcome",tag="strong",color="#012345",align="center")],sounds=True)
            for invalid in (dict(studio,icons=["<svg>"]),dict(studio,layout=dict(layout,gap=33)),dict(studio,layout=dict(layout,first="script"))):
                admin.call("controls",dict(action="save",policy=dict(policy,studio=invalid)),400)
            policy["studio"]=studio
            admin.call("controls", dict(action="save", policy=policy))
            admin.call("controls", dict(action="save", policy=policy), 409)
            user.call("customer", {})
            assert user.call("customer")["identity"] == policy["identity"]

            def batch(*codes):
                return dict(action="batch", options=dict(codes=list(codes), minutes=10, users=2, down=900, up=350,
                            days=1, count=len(codes), length=16, prefix="", cap=1, points=0,
                            mb=0, validity=1))

            one, two, three = [secrets.token_hex(10).upper() for _ in range(3)]
            issued = admin.call("business", batch(one, two))["codes"]
            admin.call("business", batch(three, one), 409)
            admin.call("business", batch(three))
            user.call("command", smoke.command("redeem", code=one))
            assert issued[0]["users"]==2 and issued[0]["down"]==900
            user.call("command", smoke.command("redeem", code=one), 400)
            other = smoke.Client()
            other.call("customer", {})
            other.call("command", smoke.command("redeem", code=one))
            assert other.call("customer")["up"]==350
            other.call("command", smoke.command("redeem", code=two))
            admin.call("business", dict(action="retire", batch=issued[0]["batch"]))
            user.call("command", smoke.command("redeem", code=two), 400)
            session = user.call("customer")
            assert session["pause_limit"] == 1 and session["expires"] > int(time.time()*1000)
            user.call("command", smoke.command("pause", revision=session["revision"]))
            frozen = user.call("customer")
            assert frozen["paused"] and frozen["used"] == 1
        with smoke.server(binary, root) as url:
            smoke.base = url
            admin.call("login", credentials)
            assert admin.call("status")["calendar"]["outage"]==cal["outage"]
            assert admin.call("status")["access"]["resolvers"]==access["resolvers"]
            current = user.call("customer")
            assert (current["down"],current["up"])==(900,350)
            assert current["studio"]==studio and len(current["media_id"])==64
            assert current["identity"] == policy["identity"]
            assert current["remaining_ms"] == frozen["remaining_ms"]
            assert current["expires"] == frozen["expires"]
            user.call("command", smoke.command("resume", revision=current["revision"]))
            assert not user.call("customer")["can_pause"]
            now = int(time.time()*1000)
            filters = dict(start=now-86400000, end=now+60000, client=0, station=0,
                           kind="Issue", channel="", status="", search="", page=0)
            report = admin.call("insights", filters)
            assert report["gross"] == 0 and report["count"] == 3
            assert {r["state"] for r in report["rows"]} == {"Used", "Retired", "Ready"}
            assert all(code not in str(report) for code in (one, two, three))
    print("PASS: resources, portal publication, import rollback, shared-seat replay, speed limits, retirement, paused validity and restart")


if __name__ == "__main__":
    run(sys.argv[1])

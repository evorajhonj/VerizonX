"""Verify priced passes and per-customer voucher seats against a disposable gateway."""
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
    admin, a, b, c = [smoke.Client() for _ in range(4)]
    credentials = dict(username="owner", password=secrets.token_hex(20))
    with tempfile.TemporaryDirectory(prefix="vx-pass-") as root:
        with smoke.server(binary, root) as url:
            smoke.base = url
            proof = Path(root) / ".verizonx-v2-lab/enrollment.txt"
            admin.call("login", dict(**credentials, setup_code=proof.read_text()))
            for client in (a, b, c):
                client.call("customer", {})
            tier = dict(action="rate", pulses=1, minutes=20, bonus=0, hours=0,
                        terms=dict(down=800, up=230, mb=5, validity=2))
            admin.call("shop", dict(tier, version=0))
            admin.call("shop", dict(action="saveplan", name="Day", versions=[1,0,0]))
            admin.call("shop", dict(tier, version=1, terms={}))
            assert a.call("customer")["rates"][0]["down"] == 0
            code = secrets.token_hex(10).upper()
            batch = dict(codes=[code], minutes=15, days=2, count=1, length=16,
                         prefix="", cap=2, points=3, mb=5, validity=1, down=800, up=230)
            for invalid in (0, 17):
                admin.call("business", dict(action="batch",options=dict(batch,users=invalid)),400)
            admin.call("business", dict(action="batch",options=dict(batch,from_issue=True,validity=0)),400)
            result=admin.call("business", dict(action="batch",options=dict(batch,users=2,from_issue=True)))
            deadline=result["codes"][0]["expires"]
            assert result["codes"][0]["from_issue"]
            ticket=result["codes"][0]
            reprint=dict(action="reprint",batch=ticket["batch"],entries=[[ticket["id"],code]])
            a.call("business",reprint,401)
            assert admin.call("business",reprint)==result
            first = smoke.command("redeem", code=code)
            receipt = a.call("command", first)
            assert a.call("command", first) == receipt
        with smoke.server(binary, root) as url:
            smoke.base = url
            admin.call("login", credentials)
            assert admin.call("business",reprint)["codes"]==[]
            shop = admin.call("status")["shop"]
            assert shop["vouchers"][0]["claimed"] == 1
            admin.call("shop", dict(action="applyplan", id=shop["plans"][0]["id"], versions=[2,0,0]))
            row = a.call("customer")["rates"][0]
            assert (row["down"],row["up"],row["mb"]) == (800,230,5)
            a.call("command", smoke.command("redeem",code=code),400)
            b.call("command", smoke.command("redeem",code=code))
            c.call("command", smoke.command("redeem",code=code),400)
            for client in (a,b):
                state = client.call("customer")
                assert (state["down"],state["up"],state["quota"]) == (800,230,5000000)
                assert state["expires"]==deadline
                assert state["rewards"]["balance"] == 3 and state["pause_limit"] == 2
            voucher = admin.call("status")["shop"]["vouchers"][0]
            assert voucher["state"] == "Used" and voucher["claimed"] == 2
            now = int(time.time()*1000)
            report = admin.call("insights", dict(start=now-86400000, end=now+60000,
                client=0, station=0, kind="Session", channel="", status="", search="", page=0))
            assert report["count"] == 2 and report["gross"] == 0
            assert all(row["kind"]=="Redemption" and row["seconds"]==900 for row in report["rows"])
    print("PASS: tier restore, seat bounds, restart, replay, last seat, two independent grants, zero revenue")


if __name__ == "__main__":
    run(sys.argv[1])

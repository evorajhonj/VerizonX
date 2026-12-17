"""Functional checks with a disposable loopback gateway. No network enforcement."""
import os
from pathlib import Path
import secrets
import sys
import tempfile
import time

import smoke


def run(binary):
    for key in ("VX_VM", "VX_NET_LAB", "VX_COIN_TTY", "VX_BENCH_TTY"):
        os.environ.pop(key, None)
    owner, user = smoke.Client(), smoke.Client()
    credentials = dict(username="owner", password=secrets.token_hex(20))
    with tempfile.TemporaryDirectory(prefix="vx-sessions-") as root:
        with smoke.server(binary, root) as url:
            smoke.base = url
            proof = Path(root) / ".verizonx-v2-lab/enrollment.txt"
            owner.call("login", dict(**credentials, setup_code=proof.read_text()))
            user.call("customer", {})
            client = user.call("customer")["client"]

            def profile():
                clients = owner.call("status")["network"]["clients"]
                return next(c for c in clients if c["client"] == client)

            def manage(name, **params):
                change = dict(operation=name, **params)
                owner.call("controls", dict(action="manage", client=client,
                                            revision=profile()["revision"], reason="session fixture",
                                            change=change))

            def edit(op):
                owner.call("shop", dict(action="session", client=client,
                                        revision=profile()["revision"], op=op))

            bad = secrets.token_hex(16)
            hold = user.reserve()
            owner.call("lab/pulse",dict(lease=hold,event=bad,pulses=1))
            user.call("command",smoke.command("cancel",lease=hold))
            assert profile()["stored"] == 100 and profile()["deposits"][0]["event"] == bad
            manage("void",event=bad)
            assert profile()["stored"] == user.call("customer")["credit_cents"] == 0
            lease = user.reserve()
            assert lease
            owner.call("lab/pulse", dict(lease=lease, event=secrets.token_hex(16), pulses=5))
            assert user.call("customer")["credit_cents"] == 500
            assert owner.call("status")["sales"] == 0
            user.call("command", smoke.command("finish", lease=lease))
            edit("pause")
            assert user.call("customer")["paused"]
            manage("membership", kind="member")
            assert profile()["kind"] == "member"
            manage("membership", kind="subscriber")
            manage("adjust", minutes=15)
            manage("expiry", hours=2)
            manage("allowance", cap=4)
            manage("speed", down=1650, up=750)
            expires = profile()["expiry"]
            assert expires > int(time.time() * 1000)
            edit("resume")
            assert not user.call("customer")["paused"]
            limits = dict(client=client, down=2048, up=512, exempt=True, version=profile()["version"])
            user.call("limits", limits, 401)
            owner.call("limits", limits)
            owner.call("limits", limits, 409)
            manage("ban")
            user.call("customer", status=403)
        with smoke.server(binary, root) as url:
            smoke.base = url
            owner.call("login", credentials)
            user.call("customer", status=403)
            row = profile()
            assert row["kind"] == "subscriber" and row["expiry"] == expires and row["cap"] == 4
            assert row["exempt"] and row["effective_down"]==1650 and row["effective_up"]==512
            assert row["ban"] == "session fixture" and row["down"] == 2048 and row["up"] == 512
            manage("unban")
            assert user.call("customer")["remaining_ms"] > 0
            edit("end")
            assert user.call("customer")["remaining_ms"] == 0
            assert profile()["effective_down"]==2048
            now = int(time.time() * 1000)
            filters = dict(start=now-86400000, end=now+60000, client=client, station=0,
                           kind="Session", channel="", status="", search="", page=0)
            archive = owner.call("insights", filters)
            assert archive["gross"] == 500
            assert {"Ended","Paused","Resumed"} <= {r["state"] for r in archive["rows"] if r["kind"]=="Transition"}
            voids = owner.call("insights",dict(filters, kind="Deposit",status="Voided"))
            assert voids["count"]==1 and voids["rows"][0]["detail"]=="session fixture"
            assert {r["kind"]: r["seconds"] for r in archive["rows"] if r["kind"]!="Transition"} == {"Grant": 900, "Sale": 3600}
    print("PASS: stored deposit, owner pause, member and subscriber profiles, expiry, pause allowance, adjustment, resume, limits, ban across restart, unblock, end, archive")


if __name__ == "__main__":
    run(sys.argv[1])

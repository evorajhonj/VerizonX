"""Disposable owner directory, rate and template persistence, and cleanup after restore."""
from pathlib import Path
import os
import secrets
import sqlite3
import subprocess
import sys
import tempfile
import time
import smoke


def run(binary):
    for key in ("VX_VM", "VX_NET_LAB", "VX_COIN_TTY", "VX_BENCH_TTY"):
        os.environ.pop(key, None)
    owner, user = smoke.Client(), smoke.Client()
    credentials = dict(username="owner", password=secrets.token_hex(20))
    with tempfile.TemporaryDirectory() as root, tempfile.TemporaryDirectory() as dest:
        folder = Path(root)/".verizonx-v2-lab"
        query = dict(search="", presence="any", group="all", page=0)
        ticket = dict(action="ticket", revision=0, lines=[dict(tag="strong", color="#481fe9",
                      align="center", text="{{heading}} / {{price}}")])
        with smoke.server(binary, root) as smoke.base:
            owner.call("login", dict(**credentials, setup_code=(folder/"enrollment.txt").read_text()))
            user.call("customer", {})
            user.call("directory", query, 401)
            user.call("business", ticket, 401)
            owner.call("business", ticket)
            owner.call("business", ticket, 409)
            status = owner.call("status")
            versions = [r["version"] for r in status["shop"]["rates"]]
            owner.call("shop", dict(action="saveplan", name="Normal", versions=versions))
            owner.call("coin-policy", dict(status["slot"], inactive=7, redeemed=7))
            lease = user.reserve()
            owner.call("lab/pulse", dict(event=secrets.token_hex(16), lease=lease, pulses=5))
            user.call("command", smoke.command("cancel", lease=lease))
        # Age only the private fixture. Do not alter the VM clock.
        db = sqlite3.connect(folder/"lab-v2.sqlite3")
        with db:
            db.execute("UPDATE leases SET started=1,deadline=2,closed=3")
            db.execute("UPDATE customers SET checkpoint=1,seen=1,created_at=1,alias='Keep wallet'")
            db.executemany("INSERT INTO customers(id,checkpoint,seen,created_at,alias) VALUES(?,1,1,1,'Old profile')",
                           [(f"guest{i}",) for i in range(520)])
            db.execute("INSERT INTO vouchers(digest,minutes,issued,expires,used,customer) VALUES('retention',10,1,900,10,'guest1')")
        db.close()
        with smoke.server(binary, root) as smoke.base:
            owner.call("login", credentials)
            assert owner.call("directory", dict(query, search="Keep wallet"))["clients"][0]["client"]==1
            assert len(owner.call("directory", query)["clients"])==50
            assert len(owner.call("directory", dict(query, page=10))["clients"])==21
            plan = owner.call("status")["shop"]["plans"][0]
            owner.call("shop", dict(action="applyplan", id=plan["id"], versions=versions))
            owner.call("shop", dict(action="applyplan", id=plan["id"], versions=versions),409)
            for _ in range(40):
                if not owner.call("directory",dict(query, search="Old profile"))["more"]:
                    break
                time.sleep(.25)
            assert len(owner.call("directory",dict(query,search="Old profile"))["clients"])==20
            backup = owner.call("controls",dict(action="backup"))
        subprocess.run([binary,"restore",folder/"backups"/backup["file"],backup["sha"]],
                       env=dict(os.environ,VX_DATA_HOME=dest),check=True,capture_output=True)
        db = sqlite3.connect(Path(dest)/".verizonx-v2-lab/lab-v2.sqlite3")
        assert db.execute("SELECT customer,used FROM vouchers WHERE digest='retention'").fetchone()==(None,10)
        db.close()
        with smoke.server(binary,dest) as smoke.base:
            owner.call("login",credentials)
            status=owner.call("status")
            assert status["shop"]["business"]["ticket"]["lines"]==ticket["lines"]
            assert status["shop"]["plans"][0]["name"]=="Normal"
            assert user.call("customer")["credit_cents"]==500
            assert owner.call("directory",dict(query,search="Keep wallet"))["clients"]
            assert status["slot"]["inactive"]==0
    print("PASS: 521 profiles, 500-row retention cap, used voucher privacy, wallet, template and price set restore")


if __name__=="__main__":
    run(sys.argv[1])

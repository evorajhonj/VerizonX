"""Read-only API scopes and per-satellite pricing. Disposable VM state only."""
import os
from pathlib import Path
import secrets
import sys
import tempfile

import smoke


def bearer(token):
    agent = smoke.Client()
    agent.http.addheaders = [("Authorization", "Bearer " + token)]
    return agent


def run(binary):
    for key in ("VX_VM", "VX_NET_LAB", "VX_COIN_TTY", "VX_BENCH_TTY"):
        os.environ.pop(key, None)
    owner, buyer = smoke.Client(), smoke.Client()
    credentials = dict(username="owner", password=secrets.token_hex(20))
    with tempfile.TemporaryDirectory(prefix="vx-satellite-") as root:
        with smoke.server(binary, root) as smoke.base:
            proof = Path(root) / ".verizonx-v2-lab/enrollment.txt"
            owner.call("login", dict(**credentials, setup_code=proof.read_text()))
            buyer.call("customer", {})
            owner.call("stations", dict(action="create", name="West"))
            invite=bearer(owner.call("business",dict(action="discover",station=2))["token"])
            hello=dict(station=2,hardware=dict(board="Bench",interface="eth1",firmware="1.2",uptime=4))
            proposal=invite.call("reader",hello)
            invite.call("reader",hello,401)
            reader=bearer(proposal["token"])
            reader.call("reader",hello,401)
            assert owner.call("status")["stations"][1]["discovery"]["board"]=="Bench"
            assert "discovery" not in buyer.call("customer")["stations"][1]
            approve=dict(action="bind",station=2,fingerprint=proposal["fingerprint"])
            owner.call("business",dict(approve,fingerprint="bad"),409)
            owner.call("business",approve)
            owner.call("business",approve,409)
            health = bearer(owner.call("business", dict(action="key", name="Monitor", scope="health"))["token"])
            sales = bearer(owner.call("business", dict(action="key", name="Sales", scope="sales"))["token"])
            health.call("status", status=401)
            reader.call("summary", status=401)
            rates = dict(action="rates", station=2, revision=0, tiers=[], counts=[1, 2, 10])
            owner.call("stations", rates)
            owner.call("stations", rates, 409)
            hardware = dict(board="VM32", interface="eth1", uptime=109, firmware="1.2")
            ping = dict(station=2, hardware=hardware)
            health.call("reader", ping, 401)
            assert reader.call("reader", ping)["counts"] == rates["counts"]
            buyer.call("command", smoke.command("select", station=2))
            assert "hardware" not in buyer.call("customer")["stations"][1]
            lease = buyer.reserve()
            assert lease
            reset = dict(rates, revision=1, counts=[1, 5, 10])
            owner.call("stations", reset, 409)
            payload = dict(station=2, burst=dict(lease=lease, event=secrets.token_hex(16), pulses=2))
            assert not reader.call("reader", payload)["replayed"]
            assert buyer.call("customer")["credit_cents"] == 500
            buyer.call("command", smoke.command("finish", lease=lease))
            owner.call("stations", reset)
        with smoke.server(binary, root) as smoke.base:
            owner.call("login", credentials)
            assert reader.call("reader", payload)["replayed"]
            report = owner.call("status")
            assert report["stations"][1]["hardware"]["board"] == "VM32"
            assert report["total_cents"] == 500
            assert set(health.call("summary")) == {"time", "wan", "leases", "version"}
            assert set(sales.call("summary")) == {"time", "daily"}
            keys = owner.call("status")["shop"]["business"]["keys"]
            assert all(k["created"] <= k["seen"] and "digest" not in k for k in keys)
            owner.call("business", dict(action="revoke", id=next(k["id"] for k in keys if k["scope"]=="sales")))
            sales.call("summary", status=401)
            owner.call("business", dict(action="pair", station=2, enable=False))
            assert owner.call("status")["stations"][1]["hardware"] is None
            owner.call("stations",dict(action="create",name="Spare"))
            owner.call("stations",dict(action="retire",station=3),409)
            owner.call("stations",dict(action="toggle",station=3,enabled=False))
            owner.call("stations",dict(action="retire",station=3))
            owner.call("stations",dict(action="toggle",station=3,enabled=True),409)
            assert all(row["id"]!=3 for row in owner.call("status")["stations"])
            reader.call("reader", ping, 401)
    print("PASS: station telemetry, private inventory, mapping, retry after reset and restart, key scopes and revocation")


if __name__ == "__main__":
    run(sys.argv[1])

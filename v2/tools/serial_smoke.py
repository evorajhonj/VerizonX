#!/usr/bin/env python3
"""Exercise the billing reader with a Linux pseudo-terminal, never real hardware."""
import os
from pathlib import Path
import pty
import secrets
import sys
import tempfile
import time
import termios

import smoke


def wait_for(predicate):
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        if predicate():
            return
        time.sleep(.025)
    raise AssertionError("reader did not reach expected state")


def send(fd, count):
    for _ in range(count):
        os.write(fd, b"\0")
        time.sleep(.095)


def run(binary):
    master, slave = pty.openpty()
    os.environ.pop("VX_BENCH_TTY", None)
    os.environ.pop("VX_NET_LAB", None)
    os.environ.pop("VX_VM", None)
    os.environ["VX_COIN_TTY"] = os.ttyname(slave)
    admin, a, b = smoke.Client(), smoke.Client(), smoke.Client()
    with tempfile.TemporaryDirectory(prefix="vx-serial-") as root, smoke.server(binary, root) as url:
        smoke.base = url
        proof = Path(root) / ".verizonx-v2-lab/enrollment.txt"
        admin.call("login", dict(username="owner", password=secrets.token_hex(16),
                                 setup_code=proof.read_text()))
        wait_for(lambda: admin.call("status")["bench"]["online"])
        for customer in [a, b]:
            customer.call("customer", {})
        a.call("shop", dict(action="issue", count=1, minutes=1, days=1), 401)
        serial = dict(action="serial", policy=dict(version=0, port="auto", baud=1200))
        a.call("controls", serial, 401)
        admin.call("controls", dict(action="serial", policy=dict(version=0, port="/dev/random", baud=300)), 400)
        admin.call("controls", serial)
        admin.call("controls", serial, 409)
        wait_for(lambda: admin.call("status")["bench"]["online"])
        assert termios.tcgetattr(slave)[4] == termios.B1200
        send(master, 1)
        lease = a.reserve()
        admin.call("controls", dict(action="serial", policy=dict(version=1, port="auto", baud=300)), 409)
        assert lease
        wait_for(lambda: admin.call("status")["bench"]["discarded"] == 1)
        assert a.call("customer")["credit_cents"] == 0
        admin.call("lab/pulse", dict(lease=lease, event=secrets.token_hex(16), pulses=1), 409)
        send(master, 2)
        wait_for(lambda: admin.call("status")["bench"]["discarded"] == 2)
        send(master, 5)
        assert a.call("customer")["counting"]
        a.call("command", smoke.command("finish", lease=lease), 409)
        wait_for(lambda: a.call("customer")["credit_cents"] == 500)
        assert not b.call("customer")["credit_cents"]
        result = a.call("command", smoke.command("finish", lease=lease))
        assert result["seconds"] == 3600
        assert sum(day["serial"] for day in admin.call("status")["shop"]["daily"]) == 500
        mapping = dict(action="mapping", policy=dict(version=0, counts=[1, 2, 4]))
        a.call("controls", mapping, 401)
        admin.call("controls", mapping)
        assert admin.call("status")["pulse_map"] == dict(version=1, counts=[1, 2, 4])
        admin.call("controls", mapping, 409)
        face=dict(action="face",channel=5,version=0,pesos=20,enabled=True,note="Twenty")
        admin.call("shop",dict(face,enabled=False))
        assert [r["pulses"] for r in a.call("customer")["rates"]]==[1,10]
        admin.call("shop",dict(face,version=1))
        assert a.call("customer")["rates"][-1]["note"]=="Twenty"
        second = b.reserve()
        assert second
        admin.call("controls", dict(action="mapping", policy=dict(version=1, counts=[1, 5, 10])), 409)
        time.sleep(.05)
        send(master, 2)
        wait_for(lambda: b.call("customer")["credit_cents"] == 2000)
        assert not a.call("customer")["credit_cents"]
        assert b.call("command", smoke.command("finish", lease=second))["seconds"] == 3600
        assert sum(day["serial"] for day in admin.call("status")["shop"]["daily"]) == 2500
        assert b.reserve()
        time.sleep(.05)
        send(master, 1)
        os.close(master)
        os.close(slave)
        wait_for(lambda: b.call("customer")["offline"])
        assert not b.call("customer")["lease"]
        assert not b.call("customer")["credit_cents"]
        assert not b.reserve()
        print("PASS: 1200 baud, active configuration lock, unowned and invalid bursts rejected, serial credit pinned, owner mapping, two settlements, disconnect")


if __name__ == "__main__":
    run(sys.argv[1])

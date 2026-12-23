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
        profile = dict(version=0, port="auto", baud=9600, promax=True)
        admin.call("controls", dict(action="serial", policy=profile))
        wait_for(lambda: admin.call("status")["bench"]["online"] and termios.tcgetattr(slave)[4] == termios.B9600)
        lease = a.reserve()
        time.sleep(.1)
        os.write(master, b"noise")
        time.sleep(.4)
        assert not a.call("customer")["credit_cents"]
        total = 0
        for coin in [1,5,10,20,20]:
            for _ in range(coin):
                os.write(master, b"\x00")
                time.sleep(.012)
                os.write(master, b"\x00")  # bounce, not a second pulse
                time.sleep(.138)
            time.sleep(.28)
            total += coin
            assert a.call("customer")["credit_cents"] == total*100
            assert not b.call("customer")["credit_cents"]
        order = smoke.command("finish", lease=lease)
        receipt = a.call("command", order)
        assert receipt["seconds"] == 58500 and receipt["cents"] == 5600, receipt
        assert a.call("command", order) == receipt
        assert admin.call("status")["bench"]["credited"] == 5
        print("PASS: Linux PTY 9600, noise, bounce, rapid 1/5/10/20/20, owner isolation, receipt replay")

if __name__ == "__main__":
    run(str(Path(sys.argv[1]).resolve()))

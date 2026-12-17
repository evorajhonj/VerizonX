"""Managed USB-TTL workflow on Linux PTYs only."""
import os
from pathlib import Path
import pty
import secrets
import sys
import tempfile
import smoke
from serial_smoke import send, wait_for


def run(binary):
    master, slave = pty.openpty()
    os.environ.pop("VX_COIN_TTY", None)
    os.environ.pop("VX_BENCH_TTY", None)
    os.environ["VX_MANAGED_TTY"] = os.ttyname(slave)
    with tempfile.TemporaryDirectory() as root, smoke.server(binary, root) as smoke.base:
        owner, phone = smoke.Client(), smoke.Client()
        owner.call("login", dict(username="owner",password=secrets.token_hex(16),
                   setup_code=(Path(root)/".verizonx-v2-lab/enrollment.txt").read_text()))
        def state():
            return owner.call("status")["bench"]
        wait_for(lambda: state()["online"])
        assert state()["managed"] and not state()["billing"]
        send(master, 2)
        wait_for(lambda: state()["last_count"]==2)
        assert state()["credited"]==0
        policy=dict(version=0,port="auto",baud=1200,billing=True,output="off",invert=False)
        owner.call("controls",dict(action="serial",policy=dict(policy,output="dtr")),400)
        owner.call("controls",dict(action="serial",policy=policy))
        wait_for(lambda: state()["online"] and state()["billing"])
        phone.call("customer",{})
        lease=phone.reserve()
        assert lease
        send(master,1)
        wait_for(lambda: phone.call("customer")["credit_cents"]==100)
        owner.call("lab/outage",dict(offline=True))
        assert not phone.call("customer")["lease"]
        send(master,1)
        wait_for(lambda: state()["discarded"]>0)
        assert state()["credited"]==1
        owner.call("lab/outage",dict(offline=False))
        owner.call("controls",dict(action="serial",policy=dict(policy,version=1,billing=False)))
        wait_for(lambda: state()["online"] and not state()["billing"])
        assert owner.call("status")["serial_config"]["version"]==2
        print("PASS calibration, SET auto-port guard, managed billing, outage lock and bench recovery")
    os.close(master)
    os.close(slave)


if __name__=="__main__":
    run(sys.argv[1])

"""Disposable loopback owner lifecycle; no credentials or data from installed units."""
from pathlib import Path
import os
import secrets
import sys
import tempfile

import smoke


def run(binary):
    for key in ("VX_VM", "VX_NET_LAB", "VX_COIN_TTY", "VX_BENCH_TTY"):
        os.environ.pop(key, None)
    first, second = smoke.Client(), smoke.Client()
    password, replacement = secrets.token_hex(20), secrets.token_hex(20)
    credentials = dict(username="owner", password=password)
    with tempfile.TemporaryDirectory(prefix="vx-owner-") as root:
        with smoke.server(binary, root) as url:
            smoke.base = url
            proof = Path(root) / ".verizonx-v2-lab/enrollment.txt"
            first.call("login", dict(**credentials, setup_code=proof.read_text()))
            config=dict(action="limits",current=password,limits=dict(failures=4,seconds=120,revision=0))
            first.call("account",dict(config,limits=dict(config["limits"],seconds=5)),400)
            first.call("account",config)
            first.call("account",config,409)
            second.call("login", credentials)
            assert len(first.call("account")["history"]) == 2
            issued = first.call("account", dict(action="prepare", current=password))["codes"]
            assert len(set(issued)) == 21
            assert not first.call("account")["enabled"]
            first.call("account", dict(action="activate", current=password, confirm=issued[0]))
            second.call("account", status=401)
            first.call("account", dict(action="credentials", current=password,
                                       username="operator", password=replacement))
            info = first.call("account")
            assert info["name"] == "operator" and info["left"] == 20
            assert all(value not in str(info) for value in issued + [password, replacement])
        with smoke.server(binary, root) as url:
            smoke.base = url
            guest = smoke.Client()
            changed = dict(username="operator", password=replacement)
            guest.call("login", changed, 401)
            guest.call("login", dict(**changed, challenge=issued[1]))
            assert guest.call("account")["limits"]==dict(config["limits"],revision=1)
            assert guest.call("account")["left"] == 19
            key=guest.call("account",dict(action="recovery",current=replacement))["key"]
            reset=dict(username="operator",key=key,password=secrets.token_hex(22))
            second.call("recover",reset,401)
            second.call("recover",dict(reset,challenge=issued[2]))
            guest.call("account",status=401)
            second.call("recover",dict(reset,challenge=issued[3]),401)
            guest.call("login",dict(changed,password=reset["password"],challenge=issued[3]))
            assert guest.call("account")["left"]==17
            guest.call("account", dict(action="disable", current=reset["password"]))
            assert not guest.call("account")["enabled"]
    print("PASS: sign-in history, activation, owner revocation, password rotation, restart and challenge")


if __name__ == "__main__":
    run(sys.argv[1])

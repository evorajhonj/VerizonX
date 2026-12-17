"""Short loopback claim/expiry test using only disposable data and simulated deposits."""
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
    admin, user, other = smoke.Client(), smoke.Client(), smoke.Client()
    credentials = dict(username="owner", password=secrets.token_hex(20))

    def deposit(lease):
        admin.call("lab/pulse", dict(lease=lease, event=secrets.token_hex(16), pulses=1))

    with tempfile.TemporaryDirectory(prefix="vx-claim-") as root:
        with smoke.server(binary, root) as url:
            smoke.base = url
            proof = Path(root) / ".verizonx-v2-lab/enrollment.txt"
            admin.call("login", dict(**credentials, setup_code=proof.read_text()))
            for client in (user, other):
                client.call("customer", {})
            current = admin.call("status")
            default = dict(current["slot"], first=20, extend=10, low=1200, auto=5)
            config = admin.call("coin-policy", default)
            assert config["auto"] == 5
            tier = dict(action="rate", pulses=1, minutes=15, bonus=0, hours=0, version=0,
                        terms=dict(down=1450, up=520, starts=0, mb=20, validity=4, cap=2, penalty=0, points=0))
            admin.call("shop", dict(tier, terms=dict(tier["terms"],down=127)),400)
            admin.call("shop", tier)
            assert user.call("customer")["rates"][0]["down"]==1450
            claim = user.reserve()
            assert claim and not other.reserve()
            deposit(claim)
            state = user.call("customer")
            assert state["lease"]["ms"] > 10000 and state["credit_cents"] == 100
            assert admin.call("status")["sales"] == 0
            time.sleep(5.3)
            state = user.call("customer")
            assert state["receipt"]["cents"] == 100 and not state["can_pause"]
            assert not state["lease"] and not state["credit_cents"]
            assert admin.call("status")["sales"] == 1
            deposit(other.reserve())
            assert other.call("customer")["credit_cents"] == 100
        with smoke.server(binary, root) as url:
            smoke.base = url
            admin.call("login", credentials)
            state = other.call("customer")
            assert state["credit_cents"] == 100 and not state["lease"]
            assert admin.call("status")["sales"] == 1
            assert admin.call("status")["slot"] == config
            admin.call("coin-policy", dict(config, auto=0))
            admin.call("shop",dict(tier,version=1,terms=dict(tier["terms"],down=0,up=0)))
            lease = other.reserve()
            assert lease
            finish = smoke.command("finish", lease=lease)
            receipt = other.call("command", finish)
            assert receipt == other.call("command", finish)
            state = other.call("customer")
            assert state["rates"][0]["down"]==0
            assert (state["down"],state["up"],state["quota"])==(1450,520,20000000)
            assert admin.call("status")["total_cents"] == 200
    print("PASS: quiet claim, competing caller, protected window, low-time limit, interrupted deposit and explicit replay")


if __name__ == "__main__":
    run(sys.argv[1])

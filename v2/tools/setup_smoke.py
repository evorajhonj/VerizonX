"""Owner enrollment, manual assignment and recovery with isolated fixture NICs."""
from pathlib import Path
import os
import secrets
import sys
import tempfile

import smoke

def run(binary):
    admin=smoke.Client()
    credentials=dict(username="setup_owner",password=secrets.token_hex(16))
    for name in ("VX_VM","VX_NET_LAB","VX_BENCH_TTY","VX_COIN_TTY"):
        os.environ.pop(name,None)
    os.environ["VX_SETUP_DEMO"]="1"
    with tempfile.TemporaryDirectory(prefix="vx-profile-") as root:
        with smoke.server(binary,root) as url:
            smoke.base=url
            admin.call("setup",status=401)
            proof=Path(root)/".verizonx-v2-lab/enrollment.txt"
            admin.call("login",dict(**credentials,setup_code=proof.read_text()))
            report=admin.call("setup")
            assert report["demo"] and not report["saved"]
            assert report["storage"]["total"]>=report["storage"]["free"]>0
            profile=report["suggested"]
            assert profile["wan"].endswith("02") and profile["lan"].endswith("01")
            admin.call("setup",dict(profile,lan=profile["wan"]),400)
            admin.call("setup",dict(profile,wan="00:11:22:33:44:55"),400)
            reverse=dict(profile,wan=profile["lan"],lan=profile["wan"])
            smoke.Client().call("setup",reverse,401)
            admin.call("setup",reverse)
            admin.call("setup",profile,409)
        with smoke.server(binary,root) as url:
            smoke.base=url
            admin.call("login",credentials)
            assert admin.call("setup")["saved"]==dict(reverse,version=1)
        del os.environ["VX_SETUP_DEMO"]
        with smoke.server(binary,root) as url:
            smoke.base=url
            admin.call("login",credentials)
            result=admin.call("setup")
            assert result["missing"] and result["saved"]==dict(reverse,version=1)
    print("PASS: owner, distinct adapters, stale edit, manual swap across restart, missing adapter")

if __name__=="__main__":
    run(sys.argv[1])

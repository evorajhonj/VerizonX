"""Two stations: isolate wallets across restart and reconcile settled sales."""
from pathlib import Path
import secrets
import sys
import tempfile

import smoke


def run(binary):
    owner,a,b = smoke.Client(),smoke.Client(),smoke.Client()
    login = dict(username="station_owner",password=secrets.token_hex(20))
    with tempfile.TemporaryDirectory(prefix="vx-stations-") as home:
        with smoke.server(binary,home) as url:
            smoke.base=url
            proof=Path(home)/".verizonx-v2-lab/enrollment.txt"
            owner.call("login",dict(**login,setup_code=proof.read_text()))
            for client in (a,b):
                client.call("customer",{})
            create=dict(action="create",name="North")
            b.call("stations",create,401)
            owner.call("stations",create)
            def reserve_vlan(station, vlan, revision=0):
                return dict(action="details",station=station,name="North" if station==2 else "Main",
                            settings=dict(vlan=vlan,revision=revision,description="Private",brand="",notice="",accent=""))
            owner.call("stations",reserve_vlan(2,15),400)
            owner.call("stations",reserve_vlan(2,209))
            owner.call("stations",reserve_vlan(1,209),409)
            owner.call("stations",reserve_vlan(2,210),409)
            assert "details" not in b.call("customer")["stations"][1]
            b.call("command",smoke.command("select",station=2))
            opts=dict(minutes=5,days=1,count=1,length=16,prefix="",cap=1,points=9,mb=0,validity=1,station=2)
            code=owner.call("business",dict(action="batch",options=opts))["codes"][0]["code"]
            a.call("command",smoke.command("redeem",code=code),400)
            b.call("command",smoke.command("redeem",code=code))
            assert b.call("customer")["rewards"]["balance"]==9
            first,second=a.reserve(),b.reserve()
            assert first and second and first!=second
            event=secrets.token_hex(16)
            local=dict(lease=first,event=event,pulses=1)
            remote=dict(action="pulse",station=2,lease=second,event=secrets.token_hex(16),pulses=5)
            owner.call("stations",dict(remote,lease=first),409)
            owner.call("lab/pulse",local)
            owner.call("stations",remote)
            assert owner.call("stations",remote)["replayed"]
            disable=dict(action="toggle",station=2,enabled=False)
            owner.call("stations",disable,409)
        with smoke.server(binary,home) as url:
            smoke.base=url
            owner.call("login",login)
            assert owner.call("status")["stations"][1]["details"]["vlan"]==209
            assert owner.call("stations",remote)["replayed"]
            owner.call("stations",dict(remote,event=secrets.token_hex(16)),409)
            owner.call("stations",disable,409)
            assert a.call("customer")["credit_cents"]==100
            assert b.call("customer")["credit_cents"]==500
            for client in (a,b):
                lease=client.reserve()
                client.call("command",smoke.command("finish",lease=lease))
            owner.call("stations",reserve_vlan(2,None,1))
            owner.call("stations",reserve_vlan(1,209))
            owner.call("stations",disable)
            status=owner.call("status")
            assert status["total_cents"]==600
            assert [s["cents"] for s in status["stations"]]==[100,500]
            assert all(not s["pending"] for s in status["stations"])
            assert b.call("customer")["station"]==1
            assert b.call("customer")["rewards"]["balance"]==0
            assert any(r["station"]==2 and r["points"]==9 for r in status["shop"]["history"])
            print("PASS: independent station leases, pending credits across restart, retired-station totals")


if __name__=="__main__":
    run(sys.argv[1])

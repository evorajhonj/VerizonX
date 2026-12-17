"""One-shot VM loopback integration test, using a mock inference response."""
import http.server
import json
import secrets
import sys
import tempfile
import threading
from pathlib import Path
import live_mcp
import local_report
import smoke


def run(binary):
    owner=smoke.Client()
    with tempfile.TemporaryDirectory() as root, smoke.server(binary,root) as url:
        smoke.base=url
        proof=Path(root)/".verizonx-v2-lab/enrollment.txt"
        owner.call("login",dict(username="owner",password=secrets.token_hex(24),setup_code=proof.read_text()))
        grant=dict(action="mcp",sales=False,health=True,revision=0)
        token=owner.call("business",grant)["token"]
        def send(packet):
            return live_mcp.gateway(packet,token,port=int(url.rsplit(":",1)[1]))
        try:
            local_report.collect(send,"vx_daily")
        except ValueError:
            pass
        else:
            raise AssertionError("sales not granted")
        result=local_report.collect(send,"vx_health")
        assert set(result)=={"wan","leases"}
        owner.call("business",dict(grant,revision=1,health=False))
        try:
            local_report.collect(send,"vx_health")
        except ValueError:
            pass
        else:
            raise AssertionError("revocation not enforced")
        token=owner.call("business",dict(grant,revision=2,health=False,sales=True))["token"]
        days=local_report.collect(send,"vx_daily")
        assert len(days)==7 and "Not enough" in local_report.summarize("local-trend",days)
        sample=[dict(row,cents=value) for row,value in zip(sorted(days,key=lambda r:r["at"]),
            [100,200,99000,400,500,700,80000])]
        summary=local_report.summarize("local-trend",sample[::-1])
        assert "estimate PHP 6.00" in summary and "Difference: PHP +1.00" in summary
        try:
            local_report.trend(sample[:6]+[sample[5]])
        except ValueError:
            pass
        else:
            raise AssertionError("duplicate day accepted")
        assert "Insufficient activity" in local_report.summarize("local-activity",days)
        weekly=[dict(r,sales=10,uses=2,cents=5000) for r in sorted(days,key=lambda r:r["at"])]
        assert "identical" in local_report.activity(weekly)
        weekly[4].update(sales=100,uses=32,cents=69000)
        weekly[6].update(sales=300,uses=200,cents=300000)
        report=local_report.summarize("local-activity",weekly[::-1])
        assert "2 day(s) ago" in report and "PHP 690.00" in report and "3000.00" not in report
        assert report==local_report.activity(weekly)
        # Only backdate the disposable fixture's six settled test receipts.
        import sqlite3
        from contextlib import closing
        ordered=sorted(days,key=lambda row:row["at"])
        with closing(sqlite3.connect(proof.parent/"lab-v2.sqlite3")) as db:
            for i,day in enumerate(ordered[:-1]):
                customer=smoke.Client()
                customer.call("customer",{})
                lease=customer.reserve()
                assert lease
                owner.call("lab/pulse",dict(lease=lease,event=secrets.token_hex(16),pulses=10 if i==4 else 1))
                customer.call("command",smoke.command("finish",lease=lease))
                with db:
                    assert db.execute("UPDATE receipts SET created=? WHERE lease=?",(day["at"]+3600000,lease)).rowcount==1
        live=local_report.collect(send,"vx_daily")
        assert sum(r["cents"] for r in live)==1500
        assert "2 day(s) ago" in local_report.summarize("local-activity",live)
        assert "estimate PHP 1.00" in local_report.summarize("local-trend",live)
        owner.call("business",dict(grant,revision=3,health=False,sales=False))
        try:
            local_report.collect(send,"vx_daily")
        except ValueError:
            pass
        else:
            raise AssertionError("daily revocation not enforced")
        class Stub(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                assert self.path=="/v1/chat/completions"
                body=self.rfile.read(int(self.headers["Content-Length"]))
                assert not self.headers.get("Authorization") and token.encode() not in body
                payload=json.loads(body)
                assert "tools" not in payload
                assert json.loads(payload["messages"][1]["content"])==result
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b'{"choices":[{"message":{"content":"Fixture only"}}]}')
        with http.server.HTTPServer(("127.0.0.1",0),Stub) as httpd:
            worker=threading.Thread(target=httpd.handle_request,daemon=True)
            worker.start()
            assert local_report.summarize("fixture",result,httpd.server_port)=="Fixture only"
            worker.join()
    print("PASS: scoped report, denied sales, revocation, minimal data, mock provider response, daily totals offline robust trend and isolation forest")

if __name__=="__main__":
    run(sys.argv[1])

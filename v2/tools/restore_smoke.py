"""Disposable snapshot restore and overwrite-refusal regression."""
import os
import hashlib
import json
import time
import urllib.request
import urllib.error
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile

import smoke

binary=sys.argv[1]
a,b=smoke.Client(),smoke.Client()
creds=dict(username="operator",password=secrets.token_hex(16))
with tempfile.TemporaryDirectory() as home, tempfile.TemporaryDirectory() as dest:
    with smoke.server(binary,home) as url:
        smoke.base=url
        root=Path(home)/".verizonx-v2-lab"
        a.call("login",dict(**creds,setup_code=(root/"enrollment.txt").read_text()))
        b.call("customer",{})
        code=a.call("shop",dict(action="issue",minutes=60,count=1,days=1))["codes"][0]["code"]
        b.call("command",smoke.command("redeem",code=code))
        b.call("command",smoke.command("pause",revision=1))
        ms=b.call("customer")["remaining_ms"]
        a.call("controls",dict(action="check"))
        a.call("controls",dict(action="schedule",hours=24,keep=1))
        original=a.call("status")["policy"]
        copy=a.call("controls",dict(action="backup"))
        design=dict(action="design",file=copy["file"],sha=copy["sha"],version=original["version"])
        b.call("controls",design,401)
        a.call("controls",dict(design,sha="0"*64),400)
        a.call("controls",dict(design,file="../lab-v2.sqlite3"),400)
        changed=dict(original,brand="Alternate",manual=not original["manual"],quiet=400)
        a.call("controls",dict(action="save",policy=changed))
        a.call("controls",design,409)
        rollback=a.call("controls",dict(design,version=original["version"]+1))
        assert rollback["file"]!=copy["file"]
        current=a.call("status")["policy"]
        assert current["brand"]==original["brand"] and current["manual"]==changed["manual"] and current["quiet"]==400
        assert b.call("customer")["remaining_ms"]==ms
        a.call("controls",dict(action="design",file=rollback["file"],sha=rollback["sha"],version=current["version"]))
        assert a.call("status")["policy"]["brand"]=="Alternate"
        with a.http.open(smoke.base+"/api/v2/backups/"+copy["file"],timeout=12) as res:
            payload=res.read()
        assert hashlib.sha256(payload).hexdigest()==copy["sha"]
        def upload(client,checksum,status,body=payload):
            req=urllib.request.Request(smoke.base+"/api/v2/uploads/restore",body,
                {"Origin":smoke.base,"X-VX2":"local","X-Confirm":checksum,"Content-Type":"application/octet-stream"})
            try:
                response=client.http.open(req,timeout=12)
            except urllib.error.HTTPError as err:
                response=err
            with response:
                assert response.status==status,(response.status,status)
        # Authorization precedes body parsing. Avoid racing a rejected request
        # against a multi-packet send. Authorized checks use the full snapshot.
        upload(b,copy["sha"],401,payload[:32])
        upload(a,"0"*64,400)
        pending=Path(home)/"pending-restore"
        assert not pending.exists()
        upload(a,copy["sha"],200)
        assert pending.is_file()
        assert a.call("status")["policy"]["brand"]=="Alternate"
        upload(a,"0"*64,400)
        print("PASS: selective portal restore and rollback, authorization, download integrity and staging")
    schedule=root/"schedule.json"
    last=None
    for _ in range(2):
        config=json.loads(schedule.read_text())
        assert config["hours"]==24 and config["keep"]==1
        # Only the disposable fixture becomes due. No wall clock changes or long-running jobs.
        config["next"]=1
        schedule.write_text(json.dumps(config))
        with smoke.server(binary,home) as base:
            for _ in range(40):
                result=json.loads(schedule.read_text())
                if result["next"]>1:
                    break
                time.sleep(.25)
            assert result["next"]>1 and len(result["copies"])==1
            name,digest=result["copies"][0]
            newest=root/"backups"/name
            assert hashlib.sha256(newest.read_bytes()).hexdigest()==digest
            if last is not None:
                # The schedule commits before the previous file is unlinked.
                assert last != newest
                for _ in range(40):
                    if not last.exists():
                        break
                    time.sleep(.05)
                assert not last.exists()
            assert (root/"backups"/copy["file"]).exists()
            last=newest
    print("PASS: two due daily jobs, automatic retention and independent manual backup")
    def restore(digest):
        return subprocess.run([binary,"restore",pending,digest],
            env=dict(os.environ,VX_DATA_HOME=dest),capture_output=True).returncode
    assert restore("0"*64)!=0
    staged_hash=hashlib.sha256(pending.read_bytes()).hexdigest()
    assert restore(staged_hash)==0
    assert restore(staged_hash)!=0
    with smoke.server(binary,dest) as url:
        smoke.base=url
        a.call("status",status=401)
        a.call("login",creds)
        assert a.call("status")["policy"]["brand"]==original["brand"]
        assert b.call("customer")["remaining_ms"]==ms
        b.call("command",smoke.command("redeem",code=code),400)
    print("PASS: paused balance, used voucher, invalid hash, old login and overwrite refusal")

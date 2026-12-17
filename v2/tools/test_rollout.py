"""Short VM supervisor tests. No images, network access, clock edits or sleeps."""
import os
from pathlib import Path
import tempfile
from unittest.mock import patch
import hashlib
import firmware_auto as auto
import firmware_vm as fw

def run():
    for raw in ("00:00-00:00","24:00-02:00","04:60-06:00","9:00-13:00"):
        try:
            auto.window(raw)
        except ValueError:
            continue
        raise AssertionError(raw)
    for raw,start,end in (("23:40-00:25",1420,25),("08:00-09:15",480,555)):
        bounds=auto.window(raw)
        for m in range(1440):
            assert auto.permitted(bounds,(m-480)*60)==(start<=m<end if start<end else m>=start or m<end)
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)
        state=dict(active="A",trial="B-18",mode="bios",floor=18,capacity=128)
        fw.commit(root,"state",fw.encode(state))
        digest=hashlib.sha256(b"upload").hexdigest()
        with patch.dict(os.environ),patch.object(auto.vm,"uefi",False),patch.object(auto,"wait_for_upload",return_value=digest) as wait,patch.object(fw,"extract",side_effect=lambda _,p:p.write_bytes(b"upload")),patch.object(fw,"install",side_effect=ValueError("bad image")) as install,patch.object(auto,"probe",return_value=True):
            assert auto.supervise(root,once=True)=="A"
            state=fw.status(root)
            assert [e["outcome"] for e in state["history"]]==["interrupted","detected","retained"]
            assert state["last_upload"]==digest
            wait.return_value="changed"
            assert auto.supervise(root,once=True)=="A"
            assert install.call_count==1
            state=fw.status(root)
            assert state["history"][-1]["outcome"]=="deferred"
            state["history"]*=20
            auto.event(root,state,"retained")
            assert len(fw.status(root)["history"])==64
    print("PASS: Manila windows, interruption, rejection, upload change, retention")

if __name__=="__main__":
    run()

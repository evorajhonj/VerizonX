"""Read-only verification plus negative tests against a temporary package copy."""
from pathlib import Path
import sys
import tempfile
from verify_update import inspect

source=Path(sys.argv[1])
key=Path(sys.argv[2])
seq=int(sys.argv[3]) if len(sys.argv)>3 else 22
for arch,other in [("x86_64","i686"),("i686","x86_64")]:
    p=source/(arch+"-ui.vxu")
    m=inspect(p,key,arch,seq-1)
    assert m["sequence"]==seq and m["schema"]==9
    with tempfile.TemporaryDirectory() as tmp:
        bad=Path(tmp)/"changed.vxu"
        data=bytearray(p.read_bytes())
        for offset in [0,-1]:
            data[offset]^=1
            bad.write_bytes(data)
            data[offset]^=1
            try:
                inspect(bad,key,arch,seq-1)
                raise AssertionError("tampered package accepted")
            except ValueError:
                pass
        for target,floor in [(other,seq-1),(arch,seq)]:
            try:
                inspect(p,key,target,floor)
                raise AssertionError("replay or wrong architecture accepted")
            except ValueError:
                pass
    print("PASS",arch,"signature, schema, architecture, tamper, replay")

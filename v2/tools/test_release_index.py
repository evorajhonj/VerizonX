"""Negative checks using copies; no signing key or internet needed."""
import shutil
from pathlib import Path
import sys
import tempfile
from release_index import check, ARCHES


def reject(*args):
    try:
        check(*args)
    except ValueError:
        return
    raise AssertionError("invalid release accepted")


source, public = map(Path,sys.argv[1:3])
seq = int(sys.argv[3])
assert check(source,public,"lab",seq-1)["sequence"]==seq
reject(source,public,"candidate",seq-1)
reject(source,public,"lab",seq)
with tempfile.TemporaryDirectory() as folder:
    path=Path(folder)
    for name in ["release.vxi",*[a+"-ui.vxu" for a in ARCHES]]:
        shutil.copyfile(source/name,path/name)
    item=path/"release.vxi"
    data=item.read_bytes()
    for offset in (0,65,len(data)-1):
        changed=bytearray(data)
        changed[offset]^=1
        item.write_bytes(changed)
        reject(path,public,"lab",seq-1)
    item.write_bytes(data)
    shutil.copyfile(path/"i686-ui.vxu",path/"x86_64-ui.vxu")
    reject(path,public,"lab",seq-1)
print("PASS: signed notes, channel pinning, sequence floor, tamper and package substitution")

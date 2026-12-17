from pathlib import Path
import tempfile
import sys
import struct
from provision_vm import provision

with tempfile.TemporaryDirectory() as t:
    images=[Path(s) for s in sys.argv[1:]]
    assert images, "Pass one or more fresh BIOS .img.gz paths"
    for src in images:
        dst=Path(t)/src.stem
        provision(src,dst,512)
        with dst.open("rb") as disk:
            assert struct.unpack_from("<I",disk.read(512),474)[0]==512*2048
        for size,error in [(128,FileExistsError),(0,ValueError),(8193,ValueError)]:
            try:
                provision(src,dst,size)
            except error:
                continue
            raise AssertionError("unsafe expansion")
        print("PASS: fresh expansion, bounds and overwrite refusal",src.name)

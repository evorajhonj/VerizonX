"""Negative checks using only compressed files under a disposable directory."""
from pathlib import Path
import gzip
import sys
import tempfile
import subprocess

from efi_vm import END, provision


def exercise(image):
    with tempfile.TemporaryDirectory() as t:
        tmp=Path(t)
        new=tmp/"fresh.img"
        provision(image,new,256)
        report=subprocess.check_output(["sgdisk","-v",new],text=True)
        assert "No problems found" in report
        try:
            provision(image,new,320)
        except FileExistsError:
            pass
        else:
            raise AssertionError("overwrote a disk")
        raw=bytearray(gzip.decompress(image.read_bytes()))
        for offset in [528,1024,END*512-1,len(raw)-512]:
            raw[offset]^=1
            altered=tmp/"bad.gz"
            with gzip.open(altered,"wb",compresslevel=1) as f:
                f.write(raw)
            raw[offset]^=1
            try:
                provision(altered,tmp/"reject.img",256)
            except ValueError:
                continue
            raise AssertionError(f"unexpected success at {offset}")
        print("PASS: both GPT copies, overwrite refusal, invalid header/table and nonblank overlay rejection")


if __name__=="__main__":
    exercise(Path(sys.argv[1]))

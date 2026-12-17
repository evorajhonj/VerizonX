"""Provision fresh BIOS VM disks. No in-place mode and no block-device writes."""
import argparse
import gzip
from pathlib import Path
import stat
import struct

SECTOR = 512
MIB = 1024 * 1024
START = 33792
ORIGINAL = 128 * MIB
OFFSET = START * SECTOR


def provision(source, destination, size_mib):
    if not 128 <= size_mib <= 8192:
        raise ValueError("Guest data partition must be 128–8192 MiB")
    if not stat.S_ISREG(source.lstat().st_mode) or destination.suffix != ".img":
        raise ValueError("Use a regular compressed VM image and a new .img destination")
    with gzip.open(source, "rb") as src:
        data = bytearray(src.read(OFFSET + ORIGINAL + 1))
    if len(data) != OFFSET + ORIGINAL or data[510:512] != b"\x55\xaa":
        raise ValueError("Unexpected MBR or image length")
    parts = [(data[i+4], *struct.unpack_from("<II", data, i+8)) for i in range(446,510,16)]
    if parts != [(131,512,32768),(131,START,ORIGINAL//SECTOR),(0,0,0),(0,0,0)]:
        raise ValueError("Only the v2 BIOS two-partition layout is supported")
    if data[OFFSET:OFFSET+4] != b"hsqs":
        raise ValueError("Expected SquashFS")
    used = struct.unpack_from("<Q",data,OFFSET+40)[0]
    if not 96 < used < ORIGINAL or data.count(0,OFFSET+used) != ORIGINAL-used:
        raise ValueError("Unexpected data after SquashFS; refusing a used disk")
    struct.pack_into("<I",data,474,size_mib*MIB//SECTOR)
    with destination.open("xb") as disk:
        disk.write(data)
        disk.truncate(OFFSET + size_mib*MIB)


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source",type=Path)
    parser.add_argument("destination",type=Path)
    parser.add_argument("--size-mib",type=int,default=512)
    args=parser.parse_args()
    provision(args.source,args.destination,args.size_mib)

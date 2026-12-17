"""Offline consistency checks on the dev.60 test build directory (no serial access)."""
import hashlib
from pathlib import Path
import struct
import subprocess
import sys
import tempfile


def verify(folder):
    flash = (folder / "VerizonX-ESP32-4MB.bin").read_bytes()
    for offset, name in [(0x1000,"bootloader"),(0x8000,"partitions"),(0xe000,"boot_app0"),(0x10000,"app-1")]:
        part = (folder / (name+".bin")).read_bytes()
        if not part or flash[offset:offset+len(part)] != part:
            raise ValueError("wrong flash placement: "+name)
    if b"VerizonX-ESP32:1\0" not in flash[65536:]:
        raise ValueError("base app sequence")
    blob = (folder / "VerizonX-2.vxs").read_bytes()
    magic, seq, size, sha = struct.unpack("<4sII32s",blob[:44])
    app = blob[108:]
    if (magic != b"VX60" or seq != 2 or size != len(app) or
            not 1024 <= size <= 1966080 or hashlib.sha256(app).digest() != sha or
            app != (folder / "app-2.bin").read_bytes() or b"VerizonX-ESP32:2\0" not in app):
        raise ValueError("OTA payload mismatch")
    with tempfile.TemporaryDirectory() as tmp:
        pub, data, sig = (Path(tmp)/name for name in ("pub","header","signature"))
        pub.write_bytes(bytes.fromhex("302a300506032b6570032100")+(folder/"reader.pub").read_bytes())
        sig.write_bytes(blob[44:108])
        data.write_bytes(blob[:44])
        args = ["openssl","pkeyutl","-verify","-pubin","-inkey",pub,"-keyform","DER",
                "-rawin","-in",data,"-sigfile",sig]
        subprocess.run(args,check=True)
        data.write_bytes(blob[:4]+bytes([3])+blob[5:44])
        if subprocess.run(args,capture_output=True).returncode == 0:
            raise ValueError("invalid sequence accepted")
    print("PASS flash layout, OTA application, reader public key and sequence tamper rejection")


if __name__ == "__main__":
    verify(Path(sys.argv[1]))

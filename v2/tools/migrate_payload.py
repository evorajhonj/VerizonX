"""Exercise the exact gateway from each VM disk against a populated prior database."""
import gzip
from pathlib import Path
import subprocess
import sys
import tempfile

from migrate_vm import DB, seed, snapshot, smoke


def extract(image, binary):
    with gzip.open(image) as stream:
        raw = stream.read(256 * 1024 * 1024)
    offsets = [i for i in range(0, len(raw), 512) if raw.startswith(b"hsqs", i)]
    if len(offsets) != 1:
        raise ValueError(f"Expected one squashfs partition in {image}")
    disk = binary.with_suffix(".img")
    disk.write_bytes(raw[offsets[0]:])
    with binary.open("xb") as out:
        subprocess.run(["unsquashfs", "-cat", disk, "usr/bin/verizonx-gateway"],
                       stdout=out, check=True)
    binary.chmod(0o700)
    disk.unlink()


def check(old, new, name):
    with tempfile.TemporaryDirectory(prefix="vx-payload-") as tmp:
        root = Path(tmp)
        extract(old / name, root / "old")
        extract(new / name, root / "new")
        expected = seed(root / "old", root)
        for _ in range(2):
            with smoke.server(root / "new", root) as smoke.base:
                pass
            assert snapshot(root / DB, True) == expected
        print("PASS", name, "dev.60 -> dev.61 gateway migration and restart")


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Assertions required")
    for arch in ("x86_64", "i686"):
        for mode in ("bios", "uefi"):
            check(Path(sys.argv[1]), Path(sys.argv[2]), f"{arch}-{mode}.img.gz")

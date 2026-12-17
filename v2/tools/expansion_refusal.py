"""Boot a disposable VM with occupied free space and verify no bytes change."""
import hashlib
from pathlib import Path
import sys
import tempfile

from provision_vm import provision, MIB
from router_vm import boot, stop


def digest(disk):
    with disk.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").digest()


def test(image):
    with tempfile.TemporaryDirectory(prefix="vx14-refusal-") as tmp:
        root = Path(tmp)
        disk = root / "router.img"
        provision(image, disk, 128)
        with disk.open("ab") as dst:
            end = dst.tell() + 32*MIB
            dst.write(b"Existing data must not be overwritten")
            dst.truncate(end)
        before = digest(disk)
        guest = boot(root, "router", [])
        try:
            guest.wait(timeout=150)
            log = (root / "router.log").read_text(errors="replace")
            if "VX_DISK_REFUSED" not in log or digest(disk) != before:
                raise RuntimeError("occupied disk was not protected: " + log[-800:])
        finally:
            stop(guest)
        print("PASS: occupied tail refused; disk SHA-256 unchanged", image.name)


if __name__ == "__main__":
    test(Path(sys.argv[1]))

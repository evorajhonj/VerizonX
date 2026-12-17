"""Boot disposable BIOS guests with no NICs; exercise the cross-compiled Rust tests."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
import router_vm as vm


def run(manifest, arch, image):
    if arch not in {"i686", "x86_64"} or vm.uefi:
        raise ValueError("requires x86 BIOS")
    folder = Path(os.environ["CARGO_TARGET_DIR"]) / (arch+"-unknown-linux-musl/release/deps")
    builds = [json.loads(line) for line in manifest.read_text().splitlines()]
    exe, = [Path(x["executable"]) for x in builds if x.get("executable")
            and x["profile"]["test"] and Path(x["executable"]).parent == folder]
    if not exe.is_file() or exe.is_symlink() or not exe.name.startswith("verizonx_gateway-"):
        raise ValueError("unexpected test binary")
    with tempfile.TemporaryDirectory(prefix="vx-suite-"+arch+"-") as tmp:
        root = Path(tmp)
        vm.provision(image,root/"router.img",128)
        recovery=os.getenv("VX_SUITE_RECOVERY")=="1"
        if recovery:
            # Only enlarge this fresh temporary image. The guest preinit owns partition changes.
            disk=root/"router.img"
            with disk.open("r+b") as scratch:
                expected=bytearray(scratch.read(512))
                if int.from_bytes(expected[474:478],"little")!=128*2048:
                    raise ValueError("unexpected fixture partition")
                scratch.truncate(disk.stat().st_size+128*1024*1024)
            expected[474:478]=(256*2048).to_bytes(4,"little")
            exe=folder.parent/"verizonx-gateway"
            if not exe.is_file() or exe.is_symlink():
                raise ValueError("release gateway required")
        seed=root/"seed"
        seed.mkdir()
        shutil.copyfile(exe,seed/"suite")
        (seed/"suite").chmod(0o755)
        print("Fixture",arch,image.name,"suite",hashlib.sha256(exe.read_bytes()).hexdigest())
        state=root/"data.img"
        with state.open("xb") as file:
            file.truncate(64*1024*1024)
        subprocess.run(["mke2fs","-q","-t","ext4","-O","^orphan_file","-d",seed,state],check=True)
        if recovery:
            # QEMU exits on the required first preinit reboot (-no-reboot).
            grow=vm.boot(root,"router",[])
            try:
                if grow.wait(timeout=180)!=0 or "VX_DISK_GROWN" not in (root/"router.log").read_text(errors="replace"):
                    raise RuntimeError("expected one expansion reboot")
                with disk.open("rb") as scratch:
                    if scratch.read(512)!=expected:
                        raise RuntimeError("unexpected expansion layout")
                (root/"router.log").rename(root/"expansion.log")
                print("PASS: expansion reboot and exact partition table")
            finally:
                vm.stop(grow)
        proc=vm.boot(root,"router",[])
        def send(line):
            proc.stdin.write((line+"\n").encode())
            proc.stdin.flush()
        def wait(marker, seconds):
            deadline=time.monotonic()+seconds
            while time.monotonic()<deadline:
                output=(root/"router.log").read_text(errors="replace")
                if marker in output:
                    return output
                if proc.poll() is not None or "VX_TEST_ERROR" in output:
                    break
                time.sleep(1)
            raise RuntimeError("missing "+marker+"\n"+output[-3200:])
        try:
            wait("VX2_GATEWAY_BOOT_OK",210)
            send("")
            time.sleep(2)
            send("uname -m; test -x /etc/verizonx/suite || mount /dev/sdb /mnt; echo VX_SUITE_''START")
            wait("VX_SUITE_START",20)
            if recovery:
                send("p=/etc/verizonx/suite; test -x $p || p=/mnt/suite; $p vm-serial-test && echo VX_RECOVERY_''PASS || echo VX_TEST_''ERROR")
                output=wait("VX_RECOVERY_PASS",240).split("VX_SUITE_START")[-1]
                for marker in ("VX_SCHEDULE_OK","VX_BACKUP_RESET_RECOVERY_OK","VX_RACE_16_OK","VX_SERIAL_5P_500C_3600S_OK"):
                    if marker not in output:
                        raise RuntimeError("missing "+marker)
                    print(marker)
                send("sync; poweroff")
                if proc.wait(timeout=60)!=0:
                    raise RuntimeError("guest shutdown failed")
                with disk.open("rb") as scratch:
                    if scratch.read(512)!=expected:
                        raise RuntimeError("unexpected partition table after expansion")
                print("PASS:",arch,"fixture MBR 128 to 256 MiB and offline reset/recovery")
                return
            send("p=/etc/verizonx/suite; test -x $p || p=/mnt/suite; VX_ISOLATED_SUITE=1 $p --test-threads=1 --color never && echo VX_SUITE_''PASS || echo VX_TEST_''ERROR")
            result=wait("VX_SUITE_PASS",600).split("VX_SUITE_START")[-1]
            print(result)
            if not re.search(r"test result: ok\. [1-9]\d* passed; 0 failed; 0 ignored",result):
                raise RuntimeError("suite not complete")
            send("sync; poweroff")
            if proc.wait(timeout=60)!=0:
                raise RuntimeError("guest shutdown failed")
            print("PASS:",arch,"guest test binary; base firmware unchanged")
        finally:
            vm.stop(proc)


if __name__=="__main__":
    run(Path(sys.argv[1]),sys.argv[2],Path(sys.argv[3]))

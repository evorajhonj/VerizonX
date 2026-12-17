"""Full disk upgrade on a private VM pair with a pre-staged upload."""
import sys
import subprocess
import tempfile
from pathlib import Path
import shutil
import firmware_vm as fw
from firmware_auto import supervise

if __name__=="__main__":
    _,image,package,trust=sys.argv[:4]
    with tempfile.TemporaryDirectory() as t:
        root=Path(t)/"machine"
        import router_vm as vm
        cpu=sys.argv[sys.argv.index("--cpu")+1] if "--cpu" in sys.argv else "x86_64"
        mode="uefi" if vm.uefi else "bios"
        print("Trial",cpu,mode)
        fw.initialize(root,Path(image),cpu,mode,Path(trust))
        shutil.copyfile(package,root/"upload")
        subprocess.run(["debugfs","-w","-R","write upload /pending.vxf",root/"A/data.img"],cwd=root,check=True)
        if "--fail-health" in sys.argv[4:]:
            import firmware_auto
            original=firmware_auto.probe
            firmware_auto.probe=lambda path,**kw: False if path.name=="B-19" else original(path,**kw)
            assert supervise(root,once=True)=="A"
            assert fw.status(root)["active"]=="A" and fw.status(root)["trial"] is None
            print("PASS failed readiness retained A and original guest booted with reopened database")
            sys.exit(0)
        try:
            assert supervise(root,once=True)=="B-19"
            state=fw.status(root)
            assert state["previous"]=="A" and state["floor"]==19 and state["trial"] is None
            print("PASS automatic guest upload detection, upgrade, reboot and retained state pair")
        except Exception:
            for log in root.glob("*/router.log"):
                print(log,log.read_text(errors="replace")[-850:])
            raise

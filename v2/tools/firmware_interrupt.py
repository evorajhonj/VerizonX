"""Power-loss and health-failure injection for disposable firmware controller state."""
import os
from pathlib import Path
import sys
import tempfile

import firmware_vm as fw


def exercise(image,package,trust,cpu="x86_64",mode="bios"):
    for crash in [False,True]:
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)/"vm"
            fw.initialize(root,image,cpu,mode,trust)
            import hashlib
            def hashes():
                values=[]
                for name in ("router.img","data.img"):
                    with (root/"A"/name).open("rb") as src:
                        values.append(hashlib.file_digest(src,"sha256").digest())
                return values
            before=hashes()
            def fail(candidate):
                assert candidate.name=="B-18"
                assert fw.status(root)["active"]=="A"
                if crash:
                    os._exit(37)
                return False
            if crash:
                pid=os.fork()
                if not pid:
                    fw.install(root,package,fail)
                    os._exit(1)
                assert os.waitstatus_to_exitcode(os.waitpid(pid,0)[1])==37
            else:
                try:
                    fw.install(root,package,fail)
                except RuntimeError as exc:
                    assert "readiness failed" in str(exc)
                else:
                    raise AssertionError("unhealthy trial promoted")
            assert before==hashes(), "active disk or state changed"
            state=fw.status(root)
            assert state["active"]=="A" and state["floor"]==18
            assert (root/"A/router.img").is_file() and (root/"A/data.img").is_file()
            try:
                fw.install(root,package,lambda _:True)
            except ValueError as exc:
                assert "stale" in str(exc)
            else:
                raise AssertionError("sequence replayed")
            print("PASS: previous disk pair retained, replay blocked after", "controller interruption" if crash else "failed check")


if __name__=="__main__":
    if len(sys.argv)==2:
        import subprocess
        with tempfile.TemporaryDirectory() as tmp:
            key=Path(tmp)/"trial.pem"
            pub=Path(tmp)/"trial.pub"
            subprocess.run(["openssl","genpkey","-algorithm","ED25519","-out",key],check=True)
            subprocess.run(["openssl","pkey","-in",key,"-pubout","-out",pub],check=True)
            for cpu in ("x86_64","i686"):
                for mode in ("bios","uefi"):
                    print(cpu,mode)
                    image=Path(sys.argv[1])/f"{cpu}-{mode}.img.gz"
                    raw=image.read_bytes()
                    for a,m in [("i686" if cpu=="x86_64" else "x86_64",mode),(cpu,"bios" if mode=="uefi" else "uefi")]:
                        try:
                            fw.describe(raw,a,m,18)
                        except ValueError:
                            continue
                        raise AssertionError("mislabeled image")
                    bundle=Path(tmp)/f"{cpu}-{mode}.vxf"
                    fw.pack(image,cpu,mode,18,key,bundle)
                    exercise(image,bundle,pub,cpu,mode)
    else:
        exercise(*map(Path,sys.argv[1:]))

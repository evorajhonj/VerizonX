"""Short disconnected BIOS or UEFI A/B test with a throwaway lab trust root."""
from pathlib import Path
import subprocess
import sys
import tempfile
import firmware_vm as fw

def main(old, candidate, cpu="x86_64", boot="bios"):
    with tempfile.TemporaryDirectory(prefix="vx-ota-lab-") as tmp:
        root=Path(tmp)
        key=root/"lab.key"
        public=root/"lab.pem"
        package=root/"trial.vxf"
        subprocess.run(["openssl","genpkey","-algorithm","ED25519","-out",key],check=True)
        subprocess.run(["openssl","pkey","-in",key,"-pubout","-out",public],check=True)
        fw.pack(candidate,cpu,boot,19,key,package)
        fw.verify(package,public,cpu,boot,18)
        for arch,mode,floor in [("i686" if cpu=="x86_64" else "x86_64",boot,18),(cpu,"uefi" if boot=="bios" else "bios",18),(cpu,boot,19)]:
            try:
                fw.verify(package,public,arch,mode,floor)
            except ValueError:
                continue
            raise AssertionError("incorrect target accepted")
        other=root/"damaged.vxf"
        altered=bytearray(package.read_bytes())
        altered[-1]^=1
        other.write_bytes(altered)
        try:
            fw.verify(other,public,cpu,boot,18)
        except ValueError:
            print("PASS target, boot mode, replay and integrity checks")
        else:
            raise AssertionError("damaged payload accepted")
        runner=Path(__file__).with_name("firmware_auto_test.py")
        for flags in (["--fail-health"],[]):
            subprocess.run([sys.executable,"-Bu",runner,old,package,public,"--cpu",cpu,*flags],check=True,timeout=960)

if __name__=="__main__":
    main(Path(sys.argv[1]),Path(sys.argv[2]),*sys.argv[3:])

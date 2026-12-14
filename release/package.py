"""Build application-only update archives from the repository root."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile


def package(arch, target):
    env = dict(os.environ, GOOS="linux", GOARCH=arch, GO386="sse2",
               GOAMD64="v1", CGO_ENABLED="0")

    def go(*args):
        return subprocess.check_output(["go", *args], env=env, text=True).strip()

    version = go("doc", "-src", "./internal/config", "Version").split('"')[-2]
    name = f"VerizonX-{version}-{target}"
    with tempfile.TemporaryDirectory() as work:
        root = Path(work) / name
        root.mkdir()
        app = root / "veritonfi"
        go("build", "-buildvcs=false", "-trimpath", "-ldflags=-s -w", "-o", str(app), ".")
        for key, value in {"VERSION": version, "ARCH": arch,
                           "SHA256": hashlib.sha256(app.read_bytes()).hexdigest()}.items():
            (root / key).write_bytes((value + "\n").encode())
        for path in ("release/update.sh", "LICENSE", "THIRD_PARTY.md", "docs/updates.md"):
            shutil.copy(path, root)
        notices = root / "licenses"
        notices.mkdir()
        shutil.copy("portal/assets/OFL.txt", notices)
        shutil.copy(Path(go("env", "GOROOT")) / "LICENSE", notices / "Go-LICENSE")
        template = "{{if .Module}}{{if not .Module.Main}}{{.Module.Path}}@{{.Module.Version}}|{{.Module.Dir}}{{end}}{{end}}"
        for row in sorted(set(go("list", "-deps", "-f", template, ".").splitlines())):
            if not row:
                continue
            module, directory = row.split("|")
            files = [p for p in Path(directory).iterdir() if p.is_file() and
                     p.name.lower().startswith(("license", "copying", "notice"))]
            if not files:
                raise RuntimeError(f"Missing license: {module}")
            for path in files:
                shutil.copy(path, notices / (module.replace("/", "_") + "-" + path.name))
        archive = Path("output") / version / (name + ".tar.gz")
        archive.parent.mkdir(parents=True, exist_ok=True)
        with tarfile.open(archive, "w:gz", format=tarfile.GNU_FORMAT) as tar:
            tar.add(root, arcname=name)
        return archive


if __name__ == "__main__":
    archives = [package("amd64", "x86-64"), package("386", "x86-32")]
    sums = "".join(f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n" for p in archives)
    (archives[0].parent / "SHA256SUMS").write_bytes(sums.encode())
    print(sums)

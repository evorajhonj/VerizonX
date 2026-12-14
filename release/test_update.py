"""Exercise update failure paths on a Linux build host, without touching services."""
import hashlib
from pathlib import Path
import subprocess
import tempfile
import unittest


class PatchTest(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = root = Path(work.name)
        self.app = app = root / "app"
        (app / "configs").mkdir(parents=True)
        (root / "etc").mkdir()
        (root / "etc/admin.json").write_text("account")
        (app / "VerizonX.db").write_text("existing database")
        (app / "VerizonX.db-wal").write_text("pending writes")
        (app / "configs/rules").write_text("settings")
        (root / "ARCH").write_text("amd64")
        (root / "VERSION").write_text("test")
        self.executable("service", 'echo "$1" >> service.log')
        self.executable("app/veritonfi", "echo previous")
        self.executable("veritonfi", 'case "$1" in --version) echo test;; --check-backup) test ! -f corrupt;; *) exit 1;; esac')
        (root / "SHA256").write_text(hashlib.sha256((root / "veritonfi").read_bytes()).hexdigest())
        for name, cmd in {"id": "echo 0", "uname": "echo x86_64", "pidof": "exit 1",
                          "sync": ":", "sleep": ":", "wget": """test -f healthy && echo 'action="/admin/login" id="ratesGrid"'"""}.items():
            self.executable(name, cmd)
        script = Path(__file__).with_name("update.sh").read_text()
        for old, new in [("/opt/veritonfi", "app"), ("/etc/init.d/veritonfi", "service"),
                         ("/etc/veritonfi", "etc"), ("/tmp/verizonx-update.lock", "lock")]:
            self.assertIn(old, script)
            script = script.replace(old, str(root / new))
        (root / "update.sh").write_text(script.replace("PATH=/usr/sbin", f"PATH={root}:/usr/sbin"))

    def executable(self, name, body):
        path = self.root / name
        path.write_text("#!/bin/sh\n" + body + "\n")
        path.chmod(0o755)

    def apply(self, success=False):
        result = subprocess.run(["sh", "update.sh", "--apply"], cwd=self.root, capture_output=True, timeout=10)
        self.assertEqual(result.returncode == 0, success, result)
        self.assertFalse((self.root / "lock").exists())
        self.assertEqual((self.app / "VerizonX.db").read_text(), "existing database")
        self.assertEqual((self.app / "VerizonX.db-wal").read_text(), "pending writes")
        self.assertEqual((self.root / "etc/admin.json").read_text(), "account")
        self.assertEqual((self.app / "configs/rules").read_text(), "settings")
        self.assertEqual("echo previous" in (self.app / "veritonfi").read_text(), not success)

    def test_checksum(self):
        (self.root / "SHA256").write_text("invalid")
        self.apply()
        self.assertFalse((self.root / "service.log").exists())

    def test_arch(self):
        (self.root / "ARCH").write_text("386")
        self.apply()
        self.assertFalse((self.root / "service.log").exists())

    def test_corrupt_snapshot(self):
        (self.root / "corrupt").touch()
        self.apply()
        self.assertEqual((self.root / "service.log").read_text().splitlines(), ["stop", "start"])

    def test_failed_health(self):
        self.apply()
        self.assertEqual((self.root / "service.log").read_text().splitlines(), ["stop", "start"] * 2)

    def test_install(self):
        (self.root / "healthy").touch()
        self.apply(True)
        backup, = self.app.glob("backup.*")
        self.assertTrue((backup / "previous").is_file())
        self.assertEqual((backup / "VerizonX.db-wal").read_text(), "pending writes")


if __name__ == "__main__":
    unittest.main()

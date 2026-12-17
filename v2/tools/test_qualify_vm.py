"""Offline tests of VM runner gates. No boot or privileged system operations."""
import hashlib
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import qualify_vm as gates
from endurance_status import assess


class GateTests(unittest.TestCase):
    def test_clock_gap_overrides_even_successful_end_marker(self):
        report="""START run
BEGIN soak 86400 seconds
HEARTBEAT 360 1441 2026-12-15T06:35:16Z
HEARTBEAT 420 1683 2026-12-15T07:21:16Z
PASS: stability 22000 paired probes 86401 seconds
PASS: x86_64 reboot complete
EXIT 0"""
        self.assertEqual(assess(report)["status"],"discontinuous")
        self.assertEqual(assess(report+"\nSTART retry\n")["status"],"incomplete")
        self.assertNotEqual(assess("EXIT 0")["status"],"passed")

    def test_complete_marker_requires_heartbeat_coverage(self):
        from datetime import datetime, timedelta
        start=datetime(2026,12,15)
        counts=[1]+list(range(60,21601,60))
        stamps=[f"HEARTBEAT {i} {i*4} {start+timedelta(seconds=i*4):%Y-%m-%dT%H:%M:%SZ}" for i in counts]
        text="START run\nBEGIN soak 86400 seconds\n"+"\n".join(stamps)+"\nPASS: stability 21600 paired probes 86401 seconds\nPASS: x86_64 reboot complete\nEXIT 0"
        self.assertEqual(assess(text)["status"],"passed")
        self.assertEqual(assess(text.replace(stamps[35],""))["status"],"not passed")
        self.assertEqual(assess(text.replace("EXIT 0","EXIT 1"))["status"],"not passed")

    def test_elapsed_time_cannot_hide_a_sleep_or_clock_jump(self):
        gates.vm.probe_interval(10, 14, 500, 504)
        for elapsed, wall in [(4, 2500), (61, 4), (4, -1), (4, 15), (65, 65)]:
            with self.assertRaises(RuntimeError):
                gates.vm.probe_interval(10, 10+elapsed, 500, 500+wall)

    def test_marker_is_exact_and_fresh(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"phone.log"
            path.write_bytes(b"VX_WATCH_1\r\n")
            offset=path.stat().st_size
            with path.open("ab") as stream:
                stream.write(b"echo VX_WATCH_''1\r\nVX_WATCH_10\r\n")
            self.assertFalse(gates.vm.watch_seen(path,1,offset))
            with path.open("ab") as stream:
                stream.write(b"x"*20000+b"\r\nVX_WATCH_1\r\n")
            self.assertTrue(gates.vm.watch_seen(path,1,offset))

    def test_tamper_and_duplicate(self):
        with tempfile.TemporaryDirectory() as tmp:
            d=Path(tmp)
            lines=[]
            for name in ("trust.pem","i686-ui.vxu","x86_64-ui.vxu","i686-bios.img.gz","x86_64-bios.img.gz"):
                (d/name).write_bytes(name.encode())
                lines.append(hashlib.sha256(name.encode()).hexdigest()+"  "+name+"\n")
            manifest=d/"SHA256SUMS"
            manifest.write_text("".join(lines))
            self.assertEqual(len(gates.verify(d)),5)
            manifest.write_text("".join(lines+[lines[1]]))
            with self.assertRaises(ValueError):
                gates.verify(d)
            manifest.write_text("".join(lines))
            (d/"trust.pem").write_bytes(b"changed")
            with self.assertRaises(ValueError):
                gates.verify(d)

    def test_recovery_is_separate(self):
        order=[]
        def cycle(root,second):
            self.assertEqual(os.environ["VX_POWER_CUT"],"1")
            self.assertEqual(os.environ["VX_VM_NIC"],"rtl8139")
            self.assertNotIn("VX_SOAK_SECONDS",os.environ)
            order.append(second)
        with patch.dict(os.environ,{"VX_SOAK_SECONDS":"86400"}), \
                patch.object(gates.vm,"provision"),patch.object(gates.vm,"cycle",cycle), \
                patch.object(gates.vm,"recovery",lambda root:order.append("restore")):
            before=os.environ.copy()
            gates.recovery_trial(Path("."),"i686")
            self.assertEqual(os.environ.copy(),before)
            self.assertEqual(order,[False,True,"restore"])


if __name__=="__main__":
    unittest.main()

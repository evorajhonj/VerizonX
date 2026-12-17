#!/usr/bin/env python3
"""Run only the isolated two-client DHCP/DNS checks."""
from pathlib import Path
import os
import sys

if __name__ == "__main__":
    script = Path(__file__).with_name("net_lab.py")
    os.execv(sys.executable, [sys.executable, str(script), "--dhcp-only"])

#!/usr/bin/env python3
"""Exercise a disposable v2 process. No stored credentials or v1 fixtures."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from http.cookiejar import CookieJar
import json
import os
from pathlib import Path
import secrets
import signal
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request


@contextmanager
def server(binary, root):
    env = dict(os.environ, VX_PORT="0", VX_DATA_HOME=root)
    proc = subprocess.Popen([binary], env=env, stdout=subprocess.PIPE, text=True)
    try:
        for line in proc.stdout:
            if line.startswith("VerizonX lab: http://127.0.0.1:"):
                yield line.split()[2].split("/admin/")[0]
                break
        else:
            raise RuntimeError("Gateway failed to start")
    finally:
        if proc.poll() is None:
            proc.send_signal(signal.SIGINT)
            try:
                proc.wait(timeout=8)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
                raise


class Client:
    def __init__(self):
        self.http = urllib.request.build_opener(
            urllib.request.ProxyHandler({}), urllib.request.HTTPCookieProcessor(CookieJar())
        )

    def call(self, path, payload=None, status=200):
        data = json.dumps(payload).encode() if payload is not None else None
        headers = {"Content-Type": "application/json", "X-VX2": "local", "Origin": base}
        req = urllib.request.Request(base + "/api/v2/" + path, data, headers)
        try:
            response = self.http.open(req, timeout=8)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            if response.status != status:
                raise AssertionError(f"{path}: HTTP {response.status}, expected {status}")
            return json.load(response)

    def reserve(self):
        try:
            return self.call("command", command("reserve"))["lease"]
        except AssertionError as e:
            if "HTTP 409," not in str(e):
                raise
            return None


def command(action, **other):
    return {"action": action, "request": secrets.token_hex(16), **other}


if __name__ == "__main__":
    binary = sys.argv[1]
    admin, a, b = Client(), Client(), Client()
    credentials = dict(username="test_owner", password=secrets.token_hex(20))
    with tempfile.TemporaryDirectory(prefix="vx-smoke-") as root:
        with server(binary, root) as base:
            assert b"/admin/assets/" in admin.http.open(base + "/admin/", timeout=4).read()
            assert not admin.call("bootstrap")["configured"]
            admin.call("status", status=401)
            path = Path(root) / ".verizonx-v2-lab/enrollment.txt"
            admin.call("login", dict(**credentials, setup_code=path.read_text()))
            assert not path.exists()
            for customer in (a, b):
                customer.call("customer", {})
            with ThreadPoolExecutor(2) as pool:
                leases = list(pool.map(Client.reserve, (a, b)))
            assert sum(bool(x) for x in leases) == 1
            buyer, other = (a, b) if leases[0] else (b, a)
            lease = leases[0] or leases[1]
            assert other.call("customer")["busy"]
            burst = dict(lease=lease, event=secrets.token_hex(16), pulses=5)
            other.call("lab/pulse", burst, 401)
            assert not admin.call("lab/pulse", burst)["replayed"]
            assert admin.call("lab/pulse", burst)["replayed"]
            other.call("command", command("finish", lease=lease), 409)
            finish = command("finish", lease=lease)
            receipt = buyer.call("command", finish)
            assert receipt["seconds"] == 3600
            assert buyer.call("command", finish) == receipt
            buyer.call("command", command("pause", revision=1))
            paused = buyer.call("customer")
            assert paused["paused"] and paused["remaining_ms"] > 3590000
            assert not other.call("customer")["remaining_ms"]
            assert admin.call("status")["total_cents"] == 500
        with server(binary, root) as base:
            admin.call("status", status=401)
            admin.call("login", credentials)
            assert buyer.call("customer")["remaining_ms"] == paused["remaining_ms"]
            buyer.call("command", command("resume", revision=2))
            assert admin.call("status")["active"] == 1
            assert buyer.call("command", finish) == receipt
            assert admin.call("status")["sales"] == 1
            admin.call("logout", {})
            admin.call("status", status=401)
            print("PASS: setup, race, payment, replay, pause, restart, resume and logout")

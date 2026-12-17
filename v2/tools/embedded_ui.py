"""Stage embedded admin assets for the isolated browser fixture, not a live device."""
from pathlib import Path
import re
import sys
import tempfile
import urllib.request
import smoke


def run(binary):
    target = Path(sys.argv[2]) if len(sys.argv)>2 else Path("artifacts/usb/embedded")
    target.mkdir(parents=True,exist_ok=True)
    client = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with tempfile.TemporaryDirectory() as root, smoke.server(binary,root) as base:
        def get(path):
            with client.open(base+"/admin/"+path,timeout=10) as response:
                data = response.read()
            file = target / (path or "index.html")
            file.parent.mkdir(parents=True,exist_ok=True)
            file.write_bytes(data)
            return data
        html = get("").decode()
        for asset in re.findall(r'/admin/((?:assets/)?[a-zA-Z0-9_.-]+\.(?:js|css|svg))',html):
            data = get(asset)
            if asset.endswith(".css"):
                for font in set(re.findall(r"/admin/([a-zA-Z0-9_.-]+\.woff2)",data.decode())):
                    get(font)
            print(asset)


if __name__=="__main__":
    run(sys.argv[1])

"""Check feature row identities and published counts without running any lab workloads."""
from collections import Counter
from pathlib import Path
import re

source = Path(__file__).resolve().parents[1] / "FEATURE-MATRIX.md"
rows = {}
for number, line in enumerate(source.read_text(encoding="utf8").splitlines(), 1):
    if " snapshot:** " in line:
        summary = line
    if not re.match(r"^\| [A-Z]+-\d+", line):
        continue
    parts = [s.strip() for s in line.split("|")]
    if len(parts) != 10 or not parts[8]:
        raise SystemExit(f"Line {number}: malformed row or missing evidence")
    code, status = parts[1], parts[5]
    if code in rows or status not in {"VM tested", "Partial", "In progress", "Planned"}:
        raise SystemExit(f"Line {number}: duplicate ID or invalid status: {code}, {status}")
    rows[code] = status

c = Counter(rows.values())
actual = (f"{c['VM tested']} VM tested, {c['Partial']} partial, "
          f"{c['In progress']} in progress, {c['Planned']} planned.")
if not summary.startswith(f"{len(rows)} deduplicated reference groups.") or " snapshot:** " + actual not in summary:
    raise SystemExit("Update the snapshot: " + actual)
print(f"{len(rows)} groups: {actual}")

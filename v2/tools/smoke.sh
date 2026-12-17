#!/usr/bin/env bash
set -euo pipefail
exec python3 "$(dirname "$0")/smoke.py" "${1:?supply a gateway binary}"

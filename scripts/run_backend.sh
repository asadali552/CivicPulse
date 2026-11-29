#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../backend"

if [ ! -d ".venv" ]; then
  python3.12 -m venv .venv
fi

source .venv/bin/activate
if ! python -c 'import sys; raise SystemExit(sys.version_info < (3, 11))'; then
  echo "Use Python 3.12 to recreate the backend virtual environment. See the README." >&2
  exit 1
fi
pip install -r requirements.txt
exec uvicorn app.main:app --reload --port 8000

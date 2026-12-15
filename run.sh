#!/usr/bin/env bash
# Inicia el prototipo. Puerto por defecto: 8765 (se cambia con PORT=9000 ./run.sh)
set -e
cd "$(dirname "$0")"
if [ ! -d .venv ]; then
  python3 -m venv .venv
  .venv/bin/pip install -q -r requirements.txt
fi
PORT="${PORT:-8765}"
echo "Smart Parking Merlo en http://localhost:$PORT"
exec .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port "$PORT" --reload

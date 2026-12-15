#!/usr/bin/env bash
# Inicia la app y la publica con un link HTTPS temporal (Cloudflare) para abrirla desde cualquier celular.
# El link funciona mientras esta ventana esté abierta. Para cortar: Ctrl + C
set -e
cd "$(dirname "$0")"
PORT="${PORT:-8766}"
CF="$HOME/.local/bin/cloudflared"

if [ ! -x "$CF" ]; then
  echo "Descargando Cloudflare Tunnel (solo la primera vez)..."
  mkdir -p "$HOME/.local/bin"
  curl -sL -o "$CF" https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
  chmod +x "$CF"
fi

if [ ! -d .venv ]; then
  python3 -m venv .venv
  .venv/bin/pip install -q -r requirements.txt
fi

LOG_APP=$(mktemp); LOG_CF=$(mktemp)
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port "$PORT" > "$LOG_APP" 2>&1 &
APP=$!
trap 'kill $APP 2>/dev/null; rm -f "$LOG_APP" "$LOG_CF"' EXIT

sleep 3
if ! kill -0 $APP 2>/dev/null; then
  echo "La app no pudo arrancar. Esto dijo:"
  tail -n 15 "$LOG_APP"
  exit 1
fi

echo "Abriendo el link... (tarda unos segundos)"
set +e
"$CF" tunnel --no-autoupdate --url "http://localhost:$PORT" 2>&1 | tee "$LOG_CF" | while read -r linea; do
  link=$(echo "$linea" | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' || true)
  if [ -n "$link" ]; then
    echo
    echo "  ============================================================"
    echo "   Link para compartir:  $link"
    echo "  ============================================================"
    echo "   Funciona mientras esta ventana esté abierta. Ctrl + C para cortar."
    echo
  fi
done
echo
echo "El túnel se cerró. Últimos mensajes de Cloudflare:"
if grep -qiE "err|fail|unable|cannot" "$LOG_CF"; then grep -iE "err|fail|unable|cannot" "$LOG_CF" | tail -n 10; else tail -n 10 "$LOG_CF"; fi

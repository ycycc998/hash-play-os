#!/usr/bin/env bash
# HASH PLAY OS · Cloudflare 免费隧道（内测）启停脚本
# 用法：
#   deploy/tunnel.sh start    后台启动隧道，等待并打印公网 https 地址
#   deploy/tunnel.sh url      查看当前隧道地址
#   deploy/tunnel.sh status   查看是否在运行
#   deploy/tunnel.sh stop     停止隧道
# 隧道只把公网流量转发到本机 Fastify（http://127.0.0.1:4000），
# 该进程同时提供 /api/*、/（Mini App）与 /admin（管理后台）。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME_DIR="$ROOT/.runtime"
LOG_FILE="$RUNTIME_DIR/cloudflared.log"
PID_FILE="$RUNTIME_DIR/cloudflared.pid"
URL_FILE="$RUNTIME_DIR/cloudflared.url"
TARGET="${TUNNEL_TARGET:-http://127.0.0.1:4000}"
BIN="${CLOUDFLARED_BIN:-$HOME/.local/bin/cloudflared}"

is_running() {
  [ -f "$PID_FILE" ] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null
}

cmd_start() {
  if [ ! -x "$BIN" ]; then
    echo "[tunnel] cloudflared not found at $BIN" >&2
    exit 1
  fi
  if is_running; then
    echo "[tunnel] already running (pid $(cat "$PID_FILE")): $(cat "$URL_FILE" 2>/dev/null || echo 'url pending')"
    return 0
  fi
  if ! curl -fsS -m 3 "$TARGET/api/health" >/dev/null 2>&1; then
    echo "[tunnel] warning: $TARGET/api/health is not reachable yet; start the API first (pnpm start:api)" >&2
  fi
  mkdir -p "$RUNTIME_DIR"
  rm -f "$URL_FILE"
  # 本机网络到 Cloudflare 边缘的 QUIC(UDP 443) 不稳定（会反复 dial timeout），默认走 HTTP/2(TCP 443)；
  # 可用 TUNNEL_PROTOCOL=quic 显式覆盖。
  PROTOCOL="${TUNNEL_PROTOCOL:-http2}"
  nohup "$BIN" tunnel --no-autoupdate --url "$TARGET" --protocol "$PROTOCOL" >"$LOG_FILE" 2>&1 &
  echo $! >"$PID_FILE"
  for _ in $(seq 1 40); do
    if [ -f "$LOG_FILE" ]; then
      url="$(grep -aEo 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG_FILE" | head -1 || true)"
      if [ -n "$url" ]; then
        echo "$url" >"$URL_FILE"
        echo "[tunnel] running (pid $(cat "$PID_FILE")): $url"
        return 0
      fi
    fi
    sleep 0.5
  done
  echo "[tunnel] started (pid $(cat "$PID_FILE")) but no URL appeared yet; check $LOG_FILE" >&2
  exit 1
}

cmd_stop() {
  if is_running; then
    kill "$(cat "$PID_FILE")" 2>/dev/null || true
    sleep 1
  fi
  rm -f "$PID_FILE" "$URL_FILE"
  echo "[tunnel] stopped"
}

cmd_url() {
  if is_running && [ -f "$URL_FILE" ]; then cat "$URL_FILE"; else echo "[tunnel] not running" >&2; exit 1; fi
}

cmd_status() {
  if is_running; then
    echo "[tunnel] running (pid $(cat "$PID_FILE")): $(cat "$URL_FILE" 2>/dev/null || echo 'url pending') -> $TARGET"
  else
    echo "[tunnel] not running"
  fi
}

case "${1:-}" in
  start) cmd_start ;;
  stop) cmd_stop ;;
  url) cmd_url ;;
  status) cmd_status ;;
  *) echo "usage: $0 start|stop|status|url" >&2; exit 2 ;;
esac

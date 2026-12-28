#!/usr/bin/env bash
# HASH PLAY OS · 备份脚本（PostgreSQL 生产 / PGlite 本地）
# 用法：deploy/backup.sh [备份目录]     默认 ./backups/<时间戳>
# 只读取数据库与 .env 中的连接串，不修改任何运行中的服务。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT_DIR="${1:-$ROOT/backups/$STAMP}"
mkdir -p "$OUT_DIR"

# 读取 .env（若存在）而不 export 到日志
if [ -f "$ROOT/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$ROOT/.env"
  set +a
fi

if [ -n "${DATABASE_URL:-}" ]; then
  echo "[backup] postgres -> $OUT_DIR/db.sql.gz"
  pg_dump --no-owner --no-privileges "$DATABASE_URL" | gzip >"$OUT_DIR/db.sql.gz"
else
  DATA_DIR="${PGLITE_DIR:-$ROOT/.pglite}"
  case "$DATA_DIR" in
    /*) ;;
    *) DATA_DIR="$ROOT/$DATA_DIR" ;;
  esac
  if [ ! -d "$DATA_DIR" ]; then
    echo "[backup] PGlite 数据目录不存在：$DATA_DIR（API 还未启动过？）" >&2
    exit 1
  fi
  echo "[backup] pglite dir -> $OUT_DIR/pglite.tar.gz"
  tar -czf "$OUT_DIR/pglite.tar.gz" -C "$(dirname "$DATA_DIR")" "$(basename "$DATA_DIR")"
fi

# 代码版本与配置（.env 会包含密钥，只存到 0600 权限的备份目录）
git -C "$ROOT" rev-parse HEAD >"$OUT_DIR/git-commit.txt" 2>/dev/null || true
if [ -f "$ROOT/.env" ]; then
  cp "$ROOT/.env" "$OUT_DIR/env.backup"
  chmod 600 "$OUT_DIR/env.backup"
fi
chmod -R go-rwx "$OUT_DIR"
echo "[backup] done: $OUT_DIR"
du -sh "$OUT_DIR"

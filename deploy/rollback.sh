#!/usr/bin/env bash
# HASH PLAY OS · 回滚脚本
# 用法：deploy/rollback.sh <备份目录>
# 步骤：停服务 → 恢复数据库到备份点 → 切回 Git 版本（可选 RESET_CODE=1）→ 迁移 → 健康检查。
# 注意：回滚会覆盖当前数据库，仅在确认要丢弃备份之后的数据时使用。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${1:-}"
if [ -z "$BACKUP_DIR" ] || [ ! -d "$BACKUP_DIR" ]; then
  echo "usage: $0 <backup-dir>" >&2
  exit 2
fi

if [ -f "$ROOT/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$ROOT/.env"
  set +a
fi

echo "[rollback] 1/5 停止 API 与隧道"
"$ROOT/deploy/tunnel.sh" stop || true
pkill -f "tsx src/index.ts" 2>/dev/null || true

echo "[rollback] 2/5 恢复数据库"
if [ -n "${DATABASE_URL:-}" ]; then
  gunzip -c "$BACKUP_DIR/db.sql.gz" | psql "$DATABASE_URL" -v ON_ERROR_STOP=1
else
  DATA_DIR="${PGLITE_DIR:-$ROOT/.pglite}"
  case "$DATA_DIR" in /*) ;; *) DATA_DIR="$ROOT/$DATA_DIR" ;; esac
  rm -rf "$DATA_DIR"
  tar -xzf "$BACKUP_DIR/pglite.tar.gz" -C "$(dirname "$DATA_DIR")"
fi

if [ "${RESET_CODE:-0}" = "1" ] && [ -f "$BACKUP_DIR/git-commit.txt" ]; then
  echo "[rollback] 3/5 切回 Git 版本 $(cat "$BACKUP_DIR/git-commit.txt")"
  git -C "$ROOT" checkout "$(cat "$BACKUP_DIR/git-commit.txt")"
else
  echo "[rollback] 3/5 保留当前代码版本（如需切回代码请设 RESET_CODE=1）"
fi

echo "[rollback] 4/5 重新安装依赖并迁移（迁移是幂等的）"
(cd "$ROOT" && pnpm install --frozen-lockfile && pnpm --filter @hash-play/database migrate)

echo "[rollback] 5/5 启动并做健康检查"
(cd "$ROOT" && nohup pnpm start:api >"$ROOT/.runtime/api.log" 2>&1 &)
for _ in $(seq 1 30); do
  if curl -fsS -m 2 http://127.0.0.1:4000/api/health >/dev/null 2>&1; then
    echo "[rollback] OK: http://127.0.0.1:4000/api/health"
    exit 0
  fi
  sleep 1
done
echo "[rollback] 健康检查失败，请查看 .runtime/api.log" >&2
exit 1

# ROLLBACK · 回滚手册

> 原则：先止血（停公网入口），再恢复数据，最后验证。回滚会覆盖备份点之后的数据，执行前确认。

## 备份
```bash
deploy/backup.sh                 # → backups/<YYYYMMDD-HHMMSS>/
```
备份内容：
- PostgreSQL（设置了 `DATABASE_URL`）：`db.sql.gz`（`pg_dump --no-owner --no-privileges`）
- PGlite（本地）：`pglite.tar.gz`（`.pglite` 数据目录打包）
- `git-commit.txt`（当前提交）、`env.backup`（`.env` 副本，0600，目录权限仅本人可读）
- 备份目录已写入 `.gitignore`，不会被提交。

建议节奏：每次上线/迁移前必做；内测期每天一次。

## 回滚方式

### A. 配置/代码回滚（不丢数据）
1. `deploy/tunnel.sh stop`（如需切断公网）
2. `git log --oneline` 找到目标提交 → `git checkout <commit> -- .` 或 `git revert <bad-commit>`（仓库只做本地提交，不 push）
3. `pnpm install --frozen-lockfile`
4. `pnpm --filter @hash-play/database migrate`（迁移是幂等的，只会补未执行的）
5. 重启 API：`pnpm start:api`，检查 `curl -s http://127.0.0.1:4000/api/health`
6. 需要重新暴露：`deploy/tunnel.sh start`，按 DEPLOYMENT.md 更新 `WEBAPP_URL` 与 BotFather

### B. 数据回滚（恢复到某个备份点）
```bash
deploy/rollback.sh backups/<时间戳>
```
脚本步骤：
1. 停隧道、停 API（`pkill -f "tsx src/index.ts"`）
2. 恢复数据库：
   - 有 `DATABASE_URL`：`gunzip -c db.sql.gz | psql "$DATABASE_URL" -v ON_ERROR_STOP=1`
   - PGlite：删除现 `.pglite`，解包 `pglite.tar.gz`
3. 默认保留当前代码；要连代码一起切回则 `RESET_CODE=1 deploy/rollback.sh backups/<时间戳>`（`git checkout` 到 `git-commit.txt`）
4. `pnpm install --frozen-lockfile && pnpm --filter @hash-play/database migrate`
5. 后台启动 API 并轮询 `/api/health` 直到 200（超时 30s 报失败）

### C. 仅停公网（最轻止血）
```bash
deploy/tunnel.sh stop
```
API 仍在 `127.0.0.1:4000` 运行，只是外网不可达。

## 回滚后验证清单
- [ ] `curl -s http://127.0.0.1:4000/api/health` → `status: ok`
- [ ] `curl -s http://127.0.0.1:4000/api/status` → 版本、阶段、任务计数正常
- [ ] 用测试账号走一次登录 → 邀请码/好友列表仍在
- [ ] 管理员登录 `/api/admin/login` 正常
- [ ] 若重新开隧道：`deploy/tunnel.sh start` 后用新地址更新 `.env` 的 `WEBAPP_URL` 并重启 API

## 注意
- **PGlite 回滚会丢弃备份之后的所有用户数据**；内测期如无真实用户可按上执行。
- `deploy/rollback.sh` 恢复 PostgreSQL 用 `psql` 直接重放 dump（dump 内含 `DROP/CREATE` 语句）；生产执行前先确认目标库。
- 不要回滚 `.env` 到旧 token；token 泄露请直接去 BotFather 吊销重发。

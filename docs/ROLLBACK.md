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
- `deploy/rollback.sh` 恢复 PostgreSQL 用 `psql` 直接重放 dump（dump 含建表语句，但未加 --clean，不保证覆盖已有对象）；生产执行前先确认目标库。
- 不要回滚 `.env` 到旧 token；token 泄露请直接去 BotFather 吊销重发。

## 2026-12-29 无停机演练与限制

本批次仅对独立合成库完成原备份脚本副本打包、tar 校验、解包恢复及真实 HTTP `/api/health` 200（约 4.4M）；命令与输出摘要见 ACCEPTANCE.md / evidence/acceptance-2026-12-29/drill-output.txt。独立实例完成后正常关闭。无真实用户数据恢复证明。

**运行中的 PGlite 不应直接 tar 当作一致性备份**；单进程占用/写入期间复制不能证明一致性。维护窗口先暂停入口与写入、正常关闭 API 释放库，再运行备份，恢复到独立目录验证后才考虑切换。本批次禁止停机，故不执行该流程。

`rollback.sh` 当前会无条件停止隧道并 `pkill -f "tsx src/index.ts"`，且健康检查固定 4000；不可用于旁路演练。它也不启动 bot。PGlite 恢复需保持 tar 顶层目录名与目标目录名匹配。现有 PostgreSQL dump 未加 `--clean`，旧文“dump 内含 DROP/CREATE”不准确，不能假定可直接覆盖已有对象；正式演练应恢复到新空库并核验，当前脚本未经生产验证。未修改脚本或实际库。

### M4 V0.4 `0009`–`0011` 回滚注意（2026-12-29）
- 迁移 `0010` 给 `users` 增加 `avatar_cosmetic / frame_cosmetic / badge_cosmetic` 三列，而 main 代码的 `requireUser` 用 `db.select().from(users)` 会查询这三列。
- 因此若恢复到 `0009` 之前的数据库备份，**必须同时把代码切回 `0b95f62`**（V0.4 B05–B07 之前，迁移仅到 `0008`）；只还原数据库、保留 main 代码会让已登录用户请求报缺列 500。
- 若只回滚代码而保留已迁移数据库：`0009`–`0011` 为纯增量，`0b95f62` 代码可正常运行，无需还原数据库、不丢数据。
- 已在副本完成备份 → 迁移 → 还原演练，见 `V05_GROWTH_ACCEPTANCE.md` §5.5；切勿直接使用 `deploy/rollback.sh`（会停隧道、误杀 bot、不带 `MIGRATIONS_MAX` 重跑迁移）。

### M4 V1.0 `0016` / `0017` 回滚注意（2026-12-31）

> 迁移器只正向执行 `database/migrations/*.sql`，没有按编号自动 down 的机制；`database/rollbacks/` 仅存放**人工执行**的回滚脚本。执行任何 down/删表前必须先停 API/写入并按 `deploy/backup.sh` 备份，且确认可以丢弃对应业务数据；不要用 `deploy/rollback.sh` 做局部迁移回滚（它会停隧道/杀进程/整库恢复）。

- **`0016_v10_support_tickets.sql`（M4-B17 客服中心）为纯增量**：`feedback_tickets` 追加可空/带默认值的 `assigned_admin_id / priority / category / rating`，新增 `ticket_messages`，种子 `v10.support` 默认关闭，并幂等回填历史反馈/回复为初始消息。
  - 只回滚代码、保留已迁移库：旧代码不会查询新增列/表（`feedback_tickets` 新列均有默认值或可空），可正常运行、不丢数据；保持 `v10.support=false`。
  - 如需真正移除 schema（会丢失工单多轮消息与评分/分类/优先级/分派信息），使用人工脚本 [`database/rollbacks/0016_down.sql`](../database/rollbacks/0016_down.sql)（不会自动执行；按 `BEGIN/COMMIT` 删除 `v10.support`、`DROP ticket_messages`、移除 `feedback_tickets` 的 `rating/category/priority/assigned_admin_id` 列并删除 `_migrations` 中 `0016` 记录；原 `feedback_tickets`/`feedback_replies` 数据不受回填清理影响）。若 0017 也已应用，建议先执行 `0017_down.sql` 再执行 `0016_down.sql`。
- **`0017_v10_risk_audit.sql`（M4-B18 风控审计）为纯增量**：新建 `risk_alerts`（FK→`risk_rules`）与 `risk_rules`，种子 4 条规则与 `v10.risk` 默认关闭；旧代码不查询这两张表。
  - 只回滚代码：保持 `v10.risk=false` 即可，无需还原数据库、不丢数据。
  - 需要移除 schema：使用人工脚本 [`database/rollbacks/0017_down.sql`](../database/rollbacks/0017_down.sql)（不会自动执行；按 `BEGIN/COMMIT` 删除 `v10.risk`、`DROP risk_alerts`、`DROP risk_rules` 并删除 `_migrations` 中 `0017` 记录）。**会丢弃全部风控告警与处置记录**。
- 当前内测站 `.pglite` 仍为 `0015`，`0016` / `0017` 仅用于本地测试内存 PGlite（`0017` 下滚脚本若需验证请只在独立临时库执行）。

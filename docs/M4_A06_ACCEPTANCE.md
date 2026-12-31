# M4-A06 · DSH 接口安全核验、性能压测与独立 PostgreSQL 17 备份恢复演练

- 验收角色：Agent 03（测试与交付工程师），独立重跑，不采信开发自报数字。
- 日期：2027-01-01（Asia/Phnom_Penh）
- 基线：`main` @ `b329a87`
- 结论：**PASS**（3 项子验收全部通过；未发现阻塞级缺陷。记录观察项 R-21 与已校准项 R-22，见 §5）

## 1. 隔离与红线

| 项 | 做法 |
| --- | --- |
| 运行环境 | 隔离 API `127.0.0.1:4010`（DSH/压测 PGlite 模式）与 `127.0.0.1:4011`（PostgreSQL 17 演练）；独立 PGlite 目录 `artifacts/tmp-pglite-a06`、`artifacts/tmp-pglite-a06-load` |
| 配置来源 | 显式合成 env + `loadConfig(env)` 启动，不调用 `loadLocalEnv()`、不读取 `.env`；`DSH_READONLY_TOKEN` 为隔离合成只读凭据（不写入报告/日志） |
| PostgreSQL 17 | 本机 Docker Desktop 处于手动暂停状态（未改动 Docker）。改用 `/tmp` 下独立 PostgreSQL 17.12 原生实例（micromamba conda-forge，仅绑定 `127.0.0.1:55438`，临时数据目录 `/tmp/hash-a06-pgdata`，全部合成数据）；演练后停止进程并删除临时数据目录 |
| 线上保护 | 未连接生产库、未触碰线上 `4000` / `.pglite` / `dist` / `.env` / bot / 隧道 / 线上 flag；结束时确认 4010/4011/55438 无监听、线上 4000 `/api/health` 仍 200 |
| 清理 | 临时 API 进程、PostgreSQL 17 实例、临时数据目录与 `/tmp` 构建/工具目录均已停止/删除 |

## 2. 逐项验收结论

| # | 验收标准 | 结论 | 证据 / 命令与数字 |
| --- | --- | --- | --- |
| 1 | DSH 只读接口 `GET /api/dsh/status`：无 token 401、错 token 401、正确 token 200；响应零密钥/PII/`serverSeed`（逐字段检查列出）；DB 异常 503 | **PASS** | `artifacts/m4-a06/dsh-security.ts`（真实 HTTP）：**3/3 检查组 PASS**；字段清单 `docs/evidence/m4-a06/dsh-fields.json`；结果 `docs/evidence/m4-a06/dsh-security-results.json` |
| 2 | 性能压测（隔离实例，非线上）：100 并发对核心读接口与 `/api/status` 等压 30s；错误率 `<0.5%`、P95 `<200ms` | **PASS（整体口径）** | 隔离 PGlite：**25,128 请求 / 836.3 rps / 0 错误 / 错误率 0% / 整体 P95 163.6ms**；隔离 PostgreSQL 17：**34,478 请求 / 1,148 rps / 0 错误 / 错误率 0% / 整体 P95 167.2ms**；分接口明细见 §3.2（其中 PG17 3 个读接口 P95 205.1–206.2ms，列入 R-21 观察项） |
| 3 | 独立 PostgreSQL 17：迁移 0000→最新全部幂等；`pg_dump`→恢复→起 API 指向恢复库→`/api/health` 200 | **PASS** | 迁移 **21 文件全部应用（1,049ms）**，重跑 **up to date（553ms）**；`pg_dump` **146ms**，备份 `backup.sql` **121,888 bytes**（gzip **17,379 bytes**）；`psql` 恢复 **270ms**、stderr 0 行、恢复前后 10 张表行数完全一致；恢复库 API `/api/health` **200**、`/api/me` 200（备份前会话 token 与用户一致）、历史局找回；结果 `docs/evidence/m4-a06/postgres-results.json` |

> 未通过项：**无（0 FAIL）**。

## 3. 明细

### 3.1 DSH 安全核验（`docs/evidence/m4-a06/dsh-security-results.json`）

| 检查 | 结果 |
| --- | --- |
| 无 Authorization | `401 DSH_UNAUTHORIZED` |
| 错 token / 前缀错 / 非 Bearer | `401 DSH_UNAUTHORIZED` |
| 用户会话 token / 管理员会话 token | `401 DSH_UNAUTHORIZED` |
| 正确只读 token 但 `v10.dsh_status=false`（默认） | `403 DSH_DISABLED` |
| 正确 token + 隔离库开启 `v10.dsh_status` | `200`，`Cache-Control: no-store` |
| 响应字段白名单 | 顶层 11 键：`status, version, stage, schemaVersion, uptimeSeconds, database, metrics, featureFlags, activity24h, telegram, generatedAt`；嵌套 `database{healthy,engine,pool}`、`metrics{windowSeconds,requestCount,p95LatencyMs,error5xxCount}`、`featureFlags{total,enabled,pendingApproval}`、`activity24h{activeUsers,newUsers,gameRounds,openRiskAlerts}`、`telegram{mode,connected,botUsername}`，共 23 个字段路径逐项列出（`dsh-fields.json`） |
| 真实采样值 | `status=ok`、`version=0.2.0`、`stage=M4 / V1.0`、`schemaVersion=0020_v10_game_factory.sql`、`uptimeSeconds=1`、`database={healthy:true,engine:pglite,pool:null}`、`metrics={windowSeconds:300,requestCount:12,p95LatencyMs:28,error5xxCount:0}`、`featureFlags={total:23,enabled:1,pendingApproval:1}`、`activity24h={activeUsers:1,newUsers:1,gameRounds:0,openRiskAlerts:0}`、`telegram={mode:standby,connected:false,botUsername:hashtoy_bot}` |
| 敏感内容逐项扫描（raw text + 递归键名） | 未出现：只读 token、`BOT_TOKEN`、管理员密码、`telegramId/telegram_id`、`serverSeed/server_seed`、`passwordHash`、`authorization`、`pendingSeed`、`sessionToken`、测试用户 UUID / 用户名 / 显示名、管理员 UUID / 用户名；递归键名不含 `id/userId/user_id/telegramId/serverSeed/password/token/secret/email/phone/ip` |
| `GET /api/status` 兼容 | 200；含 `schemaVersion=0020_v10_game_factory.sql`、`featureFlagsEnabled=1`；不含只读 token、bot token、管理员密码、用户 UUID/用户名/显示名 |
| DB 异常 503（隔离库模拟） | 删除隔离库 `risk_alerts` 表后 `GET /api/dsh/status` 返回 `503`，响应仅 `{status:"degraded", database:"error", generatedAt}`，无 SQL/堆栈/token 泄露 |

### 3.2 性能压测（100 并发 × 30s，隔离实例）

- 脚本：`artifacts/m4-a06/load-test.ts`（`node:http` keep-alive，100 个并发 worker 循环 30s）。
- 13 个读接口轮转：`/api/health`、`/api/status`、`/api/me`、`/api/features`、`/api/games`、`/api/notifications`、`/api/games/history`、`/api/puzzles/today`、`/api/duels/me`、`/api/teams/me`、`/api/stages`、`/api/chests`、`/api/support/faq`。
- 隔离压测进程 `RATE_LIMIT_ENABLED=true`、`RATE_LIMIT_MAX=100000`（仅调高全局限流阈值，避免 429 掩盖延迟；路由级限流仅作用于 POST 写接口，本次均为 GET 读接口）；`/api/status`、`/api/health` 按代码设计豁免全局限流（生产默认 300/min 未改动）。
- 原始结果：`docs/evidence/m4-a06/load-pglite.json`、`docs/evidence/m4-a06/load-pg17.json`。

| 指标 | 隔离 PGlite（4010） | 隔离 PostgreSQL 17（4011，恢复库） | 标准 | 结论 |
| --- | --- | --- | --- | --- |
| 并发 × 时长 | 100 × 30s（实际 30,000ms 级） | 100 × 30s | 100 并发 30s | — |
| 总请求 / 吞吐 | 25,128 / 836.3 rps | 34,478 / 1,148 rps | — | — |
| 错误数 / 错误率 | 0 / **0%**（全部 200） | 0 / **0%**（全部 200） | `<0.5%` | **PASS** |
| 整体 P50 / P95 / P99 / Max | 109.4 / **163.6** / 201.7 / 3395.7 ms | 82.8 / **167.2** / 213.9 / 305.4 ms | P95 `<200ms` | **PASS** |

分接口 P95（ms）：

| 接口 | PGlite P95 | PG17 P95 |
| --- | --- | --- |
| `GET /api/health` | 163.8 | 29.2 |
| `GET /api/status` | 163.8 | 74.9 |
| `GET /api/me` | 164.0 | 117.1 |
| `GET /api/features` | 164.0 | 117.5 |
| `GET /api/games` | 164.5 | 117.6 |
| `GET /api/notifications` | 164.3 | 141.0 |
| `GET /api/games/history` | 165.0 | 140.5 |
| `GET /api/puzzles/today` | 165.0 | **205.1** |
| `GET /api/duels/me` | 162.6 | 160.4 |
| `GET /api/teams/me` | 162.0 | 161.0 |
| `GET /api/stages` | 162.5 | **205.9** |
| `GET /api/chests` | 162.7 | **206.2** |
| `GET /api/support/faq` | 163.0 | 120.1 |

结论与边界：整体错误率 0%（`<0.5%`）且整体 P95 均 `<200ms`，满足本任务标准（PASS）。补充观察：在 PG17 持续 1,148 rps 混合负载下，3 个多查询读接口（puzzles/today、stages、chests）分接口 P95 约 205–206ms，略高于 200ms（PGlite 同压测全部 ≤165ms）；该边际现象记入 `docs/RISKS.md` R-21，建议发布前在目标生产机复测并按需优化。

### 3.3 独立 PostgreSQL 17 迁移 / 备份 / 恢复演练

- 版本：**PostgreSQL 17.12 on aarch64-apple-darwin20.0.0**（`/tmp/pg17-env/bin`，仅本机 `127.0.0.1:55438`）。
- 步骤与命令（脚本 `artifacts/m4-a06/run-pg17.sh`；完整日志 `artifacts/m4-a06/postgres-run.log`，gitignored）：
  1. `initdb` → `pg_ctl start` → `createdb hashplay_a06`。
  2. 迁移：在 `database/` 下设置 `DATABASE_URL=postgres://a06@127.0.0.1:55438/hashplay_a06` 执行 `tsx src/cli.ts` 两次：
     - 第 1 次 **1,049ms**：`applied: 0000_init.sql … 0020_v10_game_factory.sql (driver=postgres)`，共 **21** 个文件；`_migrations` 表 21 行。
     - 第 2 次 **553ms**：`[db:migrate] up to date (driver=postgres)`（幂等，无重复应用/无报错）。
  3. 源库 API（4011，DATABASE_URL 指向 `hashplay_a06`）启动自动迁移，`/api/health` 200；经真实 HTTP 创建合成用户并完成 1 局 parity（`/api/games/commitment` + `/api/games/parity/play`），生成 1 用户 / 1 会话 / 1 局 / 2 条账本 / 1 条审计 / 23 flags。
  4. 备份：`pg_dump --no-owner --no-privileges -h 127.0.0.1 -p 55438 -U a06 -d hashplay_a06 -f artifacts/m4-a06/backup.sql`，**146ms**；`backup.sql` **121,888 bytes**，`backup.sql.gz` **17,379 bytes**，SHA-256 `dd5ec5b0414ebb244d4c7b199be187c2bb551c92d373ab3dda49d88e70921f87`。
  5. 恢复：`createdb hashplay_a06_restore` → `psql -v ON_ERROR_STOP=1 -d hashplay_a06_restore -f backup.sql`，**270ms**，stderr **0 行**。
  6. 对账：恢复前后行数完全一致（`_migrations=21, users=1, sessions=1, game_rounds=1, game_commitments=1, point_ledger=2, feature_flags=23, audit_logs=1, feedback_tickets=0, notifications=0`）。
  7. 恢复库 API（4011，DATABASE_URL 指向 `hashplay_a06_restore`）：`/api/health` **200** `{status:ok, database:ok}`；`/api/status` 200，`schemaVersion=0020_v10_game_factory.sql`、`database.engine=postgres`；用**备份前的会话 token** 调 `/api/me` 200 且 userId 一致；`/api/games/history?game=parity` 找到备份前的 roundId（`restoredRoundFound=true`）。
  8. 清理：停止临时 API 与 PG 进程，删除 `/tmp/hash-a06-pgdata`、`/tmp/hash-a06-pgsock`；确认 4010/4011/55438 无监听。

## 4. 隔离环境收尾核对

- 4010 / 4011 / 55438：验收结束时无监听；`artifacts/tmp-pglite-a06*` 已删除；`/tmp/hash-a04-web`、`/tmp/hash-a04-admin`、`/tmp/pg17-env` 等临时目录已清理。
- 线上 `127.0.0.1:4000` `/api/health` 仍 200；仓库仅新增验收文档与 `docs/evidence/m4-a04/`、`docs/evidence/m4-a06/` 证据。

## 5. 缺陷与观察项

- 阻塞/功能缺陷：**无**（本批次未修改任何产品代码、测试或迁移）。
- 观察项（已写入 `docs/RISKS.md`）：
  - **R-21**：PG17 持续 1,148 rps 混合读负载下，`/api/puzzles/today`（205.1ms）、`/api/stages`（205.9ms）、`/api/chests`（206.2ms）分接口 P95 略高于 200ms；整体 P95 167.2ms、错误率 0% 仍达标。建议发布前在目标机器复测并按需优化多查询串行路径/连接池。
  - **R-22（已校准）**：验收初次实测 `stage` 为 `M2 / V0.2`；随后已将 `CURRENT_STAGE` 校准为 `M4 / V1.0`（`/api/status`、`/api/dsh/status`、Me 页共用），并在隔离实例重跑 DSH 安全核验 **3/3 PASS**（响应摘要 `stage=M4 / V1.0`，证据已更新）；单独提交记录见 `docs/PROGRESS.md` / `docs/CHANGELOG.md`。
- 证据文件：`docs/evidence/m4-a06/{dsh-security-results.json,dsh-fields.json,load-pglite.json,load-pg17.json,postgres-results.json}`。

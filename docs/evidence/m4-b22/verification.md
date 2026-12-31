# M4-B22 安全与性能加固交付证据（未部署）

日期：2026-12-31（Asia/Phnom_Penh）。范围：Agent 01 的 M4-B22（查询索引、游标分页、sessions 清理、路由分级限流、CSP 收口、补齐 M2 verify 篡改测试、压测与依赖审计）；开发自测记录，不代表 Agent 03 独立验收；未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关，未部署、未 push。

## 实测结果

| 命令 | 真实结果 |
| --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/v10-b22.test.ts tests/v10-verify-tamper.test.ts` | 2 文件、**11 passed**（b22 5 + verify-tamper 6） |
| `pnpm_config_verify_deps_before_run=false pnpm test` | 68 文件、**683 passed / 0 failed / 0 skipped**（基线 632 + B17 7 + B18 5 + F10 23 + B19 5 + B22 11） |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace + 根 tsc 退出 0 |
| `pnpm_config_verify_deps_before_run=false pnpm exec tsx scripts/b22-load-check.ts` | 内存 PGlite：`GET /api/health` 100 并发错误 0 / 错误率 0.00% / P95 **14.5ms**；`GET /api/status` 100 并发错误 0 / 错误率 0.00% / P95 **168.9ms**，均 PASS（阈值 <0.5% 且 <200ms） |
| `pnpm_config_verify_deps_before_run=false pnpm audit --prod --json` | high **0** / critical **0** / moderate 1（`glob` via `@fastify/static`，非本批引入）/ low 0 / info 0 |

## 覆盖

- `database/migrations/0019_perf_indexes.sql`：7 个 `CREATE INDEX IF NOT EXISTS`（game_rounds 3、users 1、notifications 1、audit_logs 1、sessions 1）；无表结构变更；`tests/features-api.test.ts` 迁移计数同步 20 并纳入重复执行幂等验证。
- `apps/api/src/lib/pagination.ts` + `services/games.ts` + `routes/games.ts`：游标编解码（base64url `{t,id}`，非法 400 `VALIDATION_ERROR`）；`GET /api/games/history`、`GET /api/admin/games/rounds` 支持 `cursor` 与 `nextCursor`，按 `(created_at,id)` 严格递减；offset 模式兼容且下一页可切游标；并发插入不重复/不遗漏（测试覆盖）。
- `apps/api/src/lib/sessions-cleanup.ts` + `apps/api/src/cli/cleanup-sessions.ts` + `package.json` / `apps/api/package.json`：`pnpm sessions:cleanup`，`SESSION_REVOKED_RETENTION_DAYS`（0–3650 默认 7），事务内删除过期与超保留期已吊销会话，幂等；测试覆盖保留活跃/近期吊销会话且管理员不受影响。
- `apps/api/src/lib/route-rate-limits.ts` + `routes/{auth,admin,games,puzzles,stages,chests,duels,team-challenges}.ts`：路由级限流（adminLogin 10/min、authTelegram/authDev 30/min、gamesPlay/stagePlay/chestOpen 120/min、puzzleSubmit 30/min、duelCreate 60/min、teamCreate 30/min；认证路由以用户 ID 为 key）；测试验证第 11 次 admin login 429 `RATE_LIMITED` 且 `/api/status` 不受影响。
- `apps/api/src/app.ts`：helmet CSP 启用（`default-src 'self'`、`script-src 'self'`、`style-src 'self' 'unsafe-inline'`、`img-src 'self' data: blob: https:`、`connect-src 'self'`、`font-src 'self' data:`、`object-src 'none'`、`base-uri 'self'`、`form-action 'self'`、`frame-ancestors 'self' https://web.telegram.org https://*.telegram.org`、关闭 `upgrade-insecure-requests`）；测试覆盖 API 与（存在 dist 时）HTML 响应头、无 `unsafe-eval`。
- `tests/v10-verify-tamper.test.ts`（6）：篡改 `serverSeedHash`、`serverSeed`、`roll`、`hit`、`clientSeed` 分别触发 `hashMatches/rollMatches/resultMatches=false` 与 `valid=false`；`hash-racing` trace 篡改 `valid=false`。
- `scripts/b22-load-check.ts` + `package.json`：`pnpm perf:check`，默认内存 PGlite（可用 `BASE_URL` 指向隔离 4010 实例），输出错误率与 P95。
- 文档：`API_SPEC.md`（M4-B22 游标/分级限流/CSP/清理/压测）、`DATABASE.md`、`DECISIONS.md`（D-64）、`TASKS.md`、`ROADMAP.md`、`PROGRESS.md`、`CHANGELOG.md`、`ARCHITECTURE/RISKS/ACCEPTANCE` 更新 CSP 现状。

## 未做 / 边界

- 未部署到内测站（未迁移 `.pglite`、未改 `dist`/开关/线上 4000），未合并、未 push；`0019` 仅用于测试内存 PGlite。
- 压测为内存 PGlite / 单进程 inject，不代表正式 PostgreSQL + 反向代理全链路；正式压测与独立 PG 17 备份恢复演练归 M4-A06。
- `@fastify/static` 传递依赖 `glob` 1 个 moderate 漏洞未在本批处理（未新增/升级依赖，按验收仅要求 high/critical=0；升级依赖需单独评审 lockfile）。
- 会话清理未配置定时调度（仅提供 CLI 与脚本入口）。

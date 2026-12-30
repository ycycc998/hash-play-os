# M4-B19 DSH 只读监控接口交付证据（未部署）

日期：2026-12-31（Asia/Phnom_Penh）。范围：Agent 01 的 M4-B19 `GET /api/dsh/status`、`/api/status` 兼容字段、进程内滑窗统计与迁移 `0018_v10_dsh_status.sql`；开发自测记录，不代表 Agent 03 独立验收；未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关，未部署、未 push。

## 实测结果

| 命令 | 真实结果 |
| --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/v10-dsh.test.ts` | 1 文件、**5 passed** |
| `pnpm_config_verify_deps_before_run=false pnpm test` | 66 文件、**672 passed / 0 failed / 0 skipped**（基线 632 + B17 7 + B18 5 + F10 23 + B19 5） |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace + 根 tsc 退出 0 |

## 覆盖

- `database/migrations/0018_v10_dsh_status.sql`：仅幂等种子 `v10.dsh_status`（`requires_approval=false`、默认 false），无新表/新列。
- `apps/api/src/config.ts` + `.env.example`：`DSH_READONLY_TOKEN`（留空则任何 DSH 请求 401）。
- `apps/api/src/lib/metrics.ts`：`RequestMetrics` 进程内 300s 滑窗（只存匿名耗时/状态码，最多 5000 样本，P95 最近邻秩、5xx 计数）。
- `apps/api/src/lib/dsh.ts`：`getSchemaVersion`（`_migrations` 最新文件名，异常返回 null）、`getFeatureFlagStats`（总数 / 有效启用 / 待批准）、`getActivity24h`（24h 活跃用户 `last_seen_at` / 新增 `created_at` / `game_rounds` 局数 / 当前 `risk_alerts.status='open'` 未决数）。
- `apps/api/src/routes/dsh.ts`：先 Bearer 独立 token（SHA-256 + `timingSafeEqual`，用户/管理员会话 token 均 401 `DSH_UNAUTHORIZED`），再 flag（未生效 403 `DSH_DISABLED`）；豁免全局限流、自带 60 次/分钟限流（429 `RATE_LIMITED`）；`Cache-Control: no-store`；健康检查失败/查询异常 `503 {status:'degraded',database:'error',generatedAt}`；`database.pool` PostgreSQL 返回真实 `pg.Pool` `totalCount/idleCount/waitingCount`，PGlite 为 `null`。
- `apps/api/src/app.ts`：注册 `registerDshRoutes`、`onResponse` 记录 metrics、限流 allowList 增加 `/api/dsh/status`、`AppContext` 增加 `metrics`/`poolInfo`。
- `apps/api/src/routes/status.ts`：`/api/status` 兼容追加 `schemaVersion` 与 `featureFlagsEnabled`（不删改旧字段）。
- `packages/shared-types/src/index.ts` + web zh/en + admin errors/features-i18n：错误码 `DSH_UNAUTHORIZED`/`DSH_DISABLED`、路径 `dshStatus`、`DshStatusResponse` / `DshDegradedResponse`、`StatusResponse` 可选字段、`v10.dsh_status` 名称；`tests/features-api.test.ts` 同步迁移 19 / flag 22，`tests/v10-duel.test.ts` flag 列表 22。
- `tests/v10-dsh.test.ts`（5 it）：无/错/用户/管理员 token 401、有效 token flag 关 403；flag 开 200 的真实聚合值、`Cache-Control: no-store`、响应零 PII/密钥/pending seed 扫描（含不含 token/BOT_TOKEN/ADMIN_PASSWORD/DEV secret/telegramId/userId/serverSeed/passwordHash/authorization）；`/api/status` 兼容字段且不泄露 token；调用前后表行数不变；独立 app 下全局限流 5/min 仍可 60 次成功、第 61 次 429。

## 未做 / 边界

- 未部署到内测站（未迁移 `.pglite`、未改 `dist`/开关/线上 4000，未配置线上 `DSH_READONLY_TOKEN`），未合并、未 push。
- DB 挂掉 503 分支由代码路径实现，测试仅验证健康路径，未注入故障模拟；PostgreSQL `pg.Pool` 真实计数未在 PG 实例复跑（留待 M4-A06）。
- M4-B16、M4-B20–B22、M4-F09/F11、M4-A04 未做。

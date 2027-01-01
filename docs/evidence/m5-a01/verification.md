# M5-A01 共用基础独立验收证据

- 日期：2027-01-01（Asia/Phnom_Penh）；角色：Agent 03（独立复核，不采信开发自报数字）。
- 结论：**PASS**（PGlite 18/18、PostgreSQL 17.12 18/18、隔离 4010 真实 HTTP 45/45）。
- 隔离方式：全部在独立 PGlite 目录 `artifacts/tmp-pglite-m5a01*` 与 `/tmp/hash-m5-pg` 原生 PostgreSQL 17.12（仅绑 `127.0.0.1:55438`）执行；显式合成 env + `loadConfig`，不读取 `.env`，未触碰线上 4000 / `.pglite` / `dist` / 线上开关；结束后临时库与 PG17 实例已删除/停止。

## 1. 数据库侧（双库同脚本 `artifacts/m5-a/a01-db.ts`）

| 检查 | PGlite | PostgreSQL 17.12 |
| --- | --- | --- |
| 首次迁移按序应用 `0000..0022`（23 文件，含 `0021_v11_retention.sql`） | PASS | PASS |
| 同连接重复迁移（第二次）0 新增 | PASS（applied=0） | PASS（applied=0） |
| 重开连接重复迁移（第三次）0 新增 | PASS（applied=0） | PASS（applied=0） |
| `_migrations` 23 行与迁移文件一致（含 0021） | PASS | PASS |
| 6 个 `v11.*` flag 默认 `enabled=false` / `requires_approval=false` / 未批准 | PASS（6/6 false） | PASS（6/6 false） |
| `feature_flags` 总数 29 | PASS | PASS |
| 种子赛季 `v11_s1_free` draft + 7 任务合计 25 HP / 50 XP | PASS | PASS |
| 迁移不写任何用户数据（claims/streaks/privacy/prefs 均 0 行） | PASS | PASS |
| 0021 SQL 直接重复执行两次：无报错、flag 仍 6 个且已有状态保留、种子不重复 | PASS | PASS |
| 新增索引存在（`point_ledger_user_currency_created_idx` / `user_season_claims_season_idx` / `seasons_single_active_uq`） | PASS | PASS |
| CHECK：`seasons` 窗口/状态、`season_tasks` target 1–100 / HP 1–20 / XP 1–40 / metric / 唯一(season,code)、`user_streaks` 约束 | PASS | PASS |
| 唯一约束：同时最多 1 个 active 赛季、赛季 code 唯一 | PASS（DB 拒绝） | PASS（DB 拒绝） |
| 隐私默认 `leaderboard_opt_in=false`（可显式 upsert 为 true） | PASS | PASS |
| 通知偏好默认全开（task/social/season/system=true）；`system_enabled=false` 被 CHECK 拒绝 | PASS | PASS |
| `user_season_claims` 只追加：UPDATE / DELETE 被触发器 `user_season_claims_immutable` 拒绝 | PASS | PASS |

原始结果：`pglite-db.json`、`pg17-db.json`。

## 2. 真实 HTTP：默认关闭隔离与默认值（`artifacts/m5-a/a01-http.ts`）

- 隔离 4010 + `artifacts/tmp-pglite-m5a01-http`（运行后已删除）；**45/45 断言 PASS**，原始结果 `http-flags-defaults.json`。
- `/api/features`：6 个 `v11.*` 全部 `enabled=false`。
- 全部 M5 用户端接口（`GET/POST /api/seasons/current|me|:code/claim`、`GET /api/streak`、`GET /api/leaderboard`、`GET/PATCH /api/me/privacy`、`GET /api/featured/today`、`GET /api/collection`、`GET/PATCH /api/me/notification-prefs`）与管理端 `GET /api/admin/seasons`：未登录 `401 UNAUTHORIZED`、flag 关 `403 FEATURE_DISABLED`（错误结构含 `requestId`）。
- 仅隔离库开启 `v11.leaderboard`：`GET /api/me/privacy` 默认 `{ leaderboardOptIn: false }` 且不写库（0 行）；非法 PATCH（多余/缺失/非布尔）`400 PRIVACY_UPDATE_INVALID`；开启后写 `privacy_updated` 审计（meta 仅 `{leaderboardOptIn:true}`，无 telegramId/username）。
- 仅隔离库开启 `v11.notify_prefs`：`GET` 默认 `{task:true,social:true,season:true,system:true}` 且不写库；携带 `systemEnabled`（true/false）/空 body/多余字段/非布尔均 `400 VALIDATION_ERROR`；`PATCH {taskEnabled:false}` 后回读一致、`systemEnabled` 恒 true、写 `notification_prefs_updated` 审计（无敏感 PII）；管理员 token 访问用户接口 `401`。

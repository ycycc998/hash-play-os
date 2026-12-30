# M4-B15 验证记录（2026-12-30，隔离环境）

- 新增测试（vitest + PGlite，内存库）：`tests/v10-team.test.ts`（6）、`tests/v10-stages.test.ts`（7）、`tests/v10-chest.test.ts`（10），共 21 项。
- 定向实跑：`pnpm_config_verify_deps_before_run=false pnpm vitest run tests/v10-team.test.ts tests/v10-stages.test.ts tests/v10-chest.test.ts` → 3 文件 21 passed。
- 全量实跑：`pnpm_config_verify_deps_before_run=false pnpm test` → 55 文件 **582 passed / 0 failed / 0 skipped**（基线 561 + 本批 21；含既有 features-api/v10-duel 契约计数同步：flags 16→19、迁移 15→16）。
- 类型检查：`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。
- 隔离 HTTP 冒烟：`PORT=4010` + `PGLITE_DIR=artifacts/tmp-pglite-v10b15` 临时实例（`TELEGRAM_LIVE=0`、`HASH_PLAY_DEV_AUTH=1` 仅临时）**23/23 通过**：health、管理员登录、19 个 flag（3 个新 flag 默认 false/无需批准）、flag 关闭 403、super_admin 开启 3 个 flag、建队 201、`GET /api/teams/me`、5 关列表、`403 STAGE_LOCKED`、关卡挑战返回可复算字段、宝箱概率和 99 → 400、合法配置 200、公开概率表 GET、免费开箱 HP 奖励 200、未鉴权管理端 401；执行后已 SIGTERM 停止临时 API 进程并删除 pid 文件。
- 未触碰线上 4000 / `.pglite` / `.env` / `dist` / bot / 隧道，未开启任何线上开关，未 push。
- 本批覆盖：flag 关闭 403；入第二队被拒（`TEAM_ALREADY_IN_TEAM`）；并发加入仅 1 人成功；`STAGE_LOCKED`；宝箱概率和必须 100%（配置错误 400 + DB 触发器兜底）；并发开箱冷却/日限仅成功 1 次；只追加触发器（`user_stage_plays_immutable`、`user_chest_openings_immutable`）；幂等；奖励 HP/XP 固定并写 `point_ledger`；viewer 403 并写审计。

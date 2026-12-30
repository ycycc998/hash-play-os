# M4-B13 验证证据（Agent 01，2026-12-30，未部署）

## 1. 定向测试（新增 2 文件）

命令：`pnpm_config_verify_deps_before_run=false pnpm exec vitest run tests/v10-racing.test.ts tests/v10-puzzle.test.ts`

结果：`Test Files 2 passed (2)`，`Tests 18 passed (18)`（racing 10 项 + puzzle 8 项）。完整输出见 `targeted.txt`。

## 2. 全量测试

命令：`pnpm_config_verify_deps_before_run=false pnpm test`

结果：`Test Files 49 passed (49)`，`Tests 527 passed (527)`，0 failed / 0 skipped（基线 509 + 本批 18）。汇总见 `full-test-summary.md`。

## 3. 类型检查

命令：`pnpm_config_verify_deps_before_run=false pnpm typecheck`

结果：退出码 0（packages/game-engine、shared-types、point-engine、achievement-engine、database、apps/api、apps/web、apps/admin、apps/bot 全部 Done）。

## 4. 隔离 HTTP 冒烟（4010 + 独立 PGlite 目录）

- 进程：`PORT=4010 PGLITE_DIR=artifacts/tmp-pglite-v10b13 NODE_ENV=development HASH_PLAY_DEV_AUTH=1 ... ./node_modules/.bin/tsx apps/api/src/index.ts`（独立目录自动迁移 0000–0013，仅用于本次冒烟；结束后已停止 4010 临时进程，确认 4010 无监听、4000 `/api/health` 仍 200）。
- 25 项断言全部通过（`smoke-4010.txt`）：`/api/status` 200；15 个 flag 中 `v10.games.racing` / `v10.games.puzzle` 默认 false；flag 关时用户/管理端 403 `FEATURE_DISABLED`；flag 开 + 模块关 403 `GAME_DISABLED`；开启后 `hash-racing` play 的 roll/outcome 与独立 HMAC 复算一致，`/trace` `valid=true` 且 winner=outcome，`/verify` `valid=true`，幂等重试返回同一轮；`GET /api/puzzles/today` 无 `answer/answerHash` 且答案未出现在响应 JSON，错答计次、正答固定 3 HP / 8 XP、重复提交 409 `PUZZLE_ALREADY_SOLVED`；管理端出题 201 且响应无 `answerHash`、列表 2 条。
- 未触碰线上 4000 `.pglite`、`.env`、`dist`、bot、隧道与线上开关；未 push。

## 5. 红线与边界

- 赛车/解谜请求 schema 均为 strict，多余字段（含投注/赔率类字段）400 `VALIDATION_ERROR`；响应与测试均断言无 bet/odds/payout/stake/wager/jackpot/pool/deposit/withdraw 字段。
- 解谜定义与尝试记录均只存答案 SHA-256 哈希，无答案明文列；响应、审计 meta 均不含答案。
- 未做：M4-F07/F08 前端、M4-B14..B18、M4-A04 独立验收；未部署。

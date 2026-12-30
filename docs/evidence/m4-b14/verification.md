# M4-B14 验证证据（Agent 01，2026-12-30，未部署）

## 1. 定向测试（新增 + 契约同步）

命令：`pnpm_config_verify_deps_before_run=false pnpm exec vitest run tests/v10-duel.test.ts tests/features-api.test.ts`

结果：`Test Files 2 passed (2)`，`Tests 22 passed (22)`（`tests/v10-duel.test.ts` 9 项 + `tests/features-api.test.ts` 13 项）。输出见 `targeted.txt`。

## 2. 类型检查

命令：`pnpm_config_verify_deps_before_run=false pnpm typecheck`

结果：退出码 0。

## 3. 隔离 HTTP 冒烟（4010 + 独立 PGlite 目录）

- 进程：`PORT=4010 PGLITE_DIR=artifacts/tmp-pglite-v10b14 NODE_ENV=development HASH_PLAY_DEV_AUTH=1 ... ./node_modules/.bin/tsx apps/api/src/index.ts`（独立目录自动迁移 0000–0014；结束后已停止 4010 临时进程，4010 无监听、4000 `/api/health` 仍 200）。
- 22 项断言全部通过（`smoke-4010.txt`）：16 个 flag 且 `v10.games.duel` 默认 false；flag 关 403 `FEATURE_DISABLED`；开启后建房 201 且不泄 `serverSeed`；自战 400 `DUEL_SELF_NOT_ALLOWED`；加入 ready 不泄 seed；第三人 409 `DUEL_FULL`；非参与者 404 `DUEL_NOT_FOUND`；揭示 200 `verification.valid=true` 且独立 SHA256/HMAC 复算 roll/winner 一致；重复揭示幂等；双方各得固定 1 HP / 2 XP（无扣除/转移）；取消与已揭示 409；列表可见；strict 拒绝 `bet` 字段 400。
- 未触碰线上 4000 `.pglite`、`.env`、`dist`、bot、隧道与线上开关；未 push。

## 4. 全量测试

命令：`pnpm_config_verify_deps_before_run=false pnpm test`

结果（10:43 运行）：52 文件 **550 passed / 1 failed / 0 skipped**。唯一失败为并行进行的 Agent 02 M4-F07 前端未提交测试 `tests/web/v10-racing.test.tsx`（「低端/减少动态效果」断言 `data-reduced-motion`），属另一 chat 正在编辑的未提交前端文件，不在本批范围；本批新增 9 项与后端既有测试全部通过。

## 5. 红线与边界

- 无任何 HP 扣除或输赢转移：双方无论胜负/平局各得固定 +1 HP/+2 XP，幂等账本 `duel:<id>:<uid>:HP|XP`。
- 请求 schema strict，拒绝注册赌注/金额类多余字段；响应与测试断言无 bet/odds/payout/stake/wager/jackpot/pool/deposit/withdraw/transfer 字段。
- 未做：M4-F08 前端（另一 chat 并行）、M4-B15..B20、M4-A04 独立验收；未部署。

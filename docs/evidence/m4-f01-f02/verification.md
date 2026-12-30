# M4-F01 / M4-F02 前端交付与复核证据

交付提交：`10d850a`（web: useFeatureFlags + 三款新游戏门禁）、`d946f98`（admin: 功能开关管理页）、`5f4c418`（文档）。
复核日期：2026-12-30（Asia/Phnom_Penh）。仅开发自测/复核，不代表 Agent 03 独立验收；未触碰线上 4000、`.pglite`、`.env`、`dist`，未 push。

## 本次复核实测

| 命令 | 真实结果 | 证据 |
| --- | --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/web/features.test.tsx tests/web/games-v04.test.tsx tests/admin/features.test.tsx` | 3 文件、31 passed（12 / 8 / 11） | [targeted.txt](targeted.txt) |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/web/features.test.tsx tests/web/games-v04.test.tsx tests/web/games.test.tsx tests/web/web-app.test.tsx tests/admin/features.test.tsx tests/admin/admin-app.test.tsx tests/admin/games.test.tsx` | 7 文件、90 passed | [regression.txt](regression.txt) |
| `pnpm_config_verify_deps_before_run=false pnpm --filter web exec vite build --outDir /tmp/hash-f01-f02-web-dist --emptyOutDir` | 成功（581.32 kB / gzip 179.57 kB） | 输出到 `/tmp`，线上 dist 未变（index.html 2026-12-29 22:20） |
| `pnpm_config_verify_deps_before_run=false pnpm --filter admin exec vite build --outDir /tmp/hash-f01-f02-admin-dist --emptyOutDir` | 成功（573.64 kB / gzip 168.34 kB） | 同上 |
| `grep -rnE "提现\|兑换现金\|充值\|下注\|投注\|赔率\|奖金\|返佣" apps/web/src apps/admin/src` | 0 命中 | [banned-scan.txt](banned-scan.txt) |
| `pnpm_config_verify_deps_before_run=false pnpm --filter web typecheck` | 退出 0 | 见下方说明 |

## 全量测试与类型检查（如实记录）

当前工作区存在另一 chat 未提交的 V1.0 改动（`apps/api/src/routes/games.ts`、`apps/api/src/schemas.ts`、`apps/api/src/services/features.ts`、`apps/api/src/services/games.ts`、`database/src/schema.ts`、`packages/game-engine/src/index.ts`、`packages/shared-types/src/index.ts`、未跟踪 `database/migrations/0013_v10_social_factory.sql`），本次未触碰、未提交。

- `pnpm_config_verify_deps_before_run=false pnpm test`：47 文件 / 509 项，**504 passed / 5 failed**。
  - 2 项 `tests/features-api.test.ts`：新增 V1.0 flag 种子（15≠13）与迁移 `0013`（14≠13）超出既有断言。
  - 1 项 `tests/games-api.test.ts`：新增 `hash-racing` 模块使列表多 1 项。
  - 2 项 `tests/web/unit.test.ts`：新增错误码 `PUZZLE_NOT_FOUND` / `PUZZLE_ALREADY_SOLVED` 尚未同步 web zh/en 与 admin 中文文案。
- `pnpm_config_verify_deps_before_run=false pnpm typecheck`：除 `apps/admin/src/pages/GamesPage.tsx` 4 条因 `GameCode` 新增 `hash-racing` 但管理端游戏名称字典未同步的错误外全部通过；上述失败均属另一 chat 的 V1.0（M4-B13）改动，与 M4-F01/F02 三文件 31 项测试无关（详见 `docs/evidence/m4-f05-f06/verification.md` §3 同样归因）。

## 覆盖摘要

- `tests/web/features.test.tsx`（12）：六个 key 默认关闭；缺失/未知/非布尔/失败一律关闭；失败重试；登出、切换用户清空重取且未登录不发请求；大厅 flag 关闭不渲染三款新游戏入口且仅发 `/api/features` 与 `/api/games`；flag 开模块关显示不可用；双开才显示可点入口；直接打开新游戏页 flag 关闭不请求承诺；三款新游戏中英选项 key 对齐与禁词。
- `tests/web/games-v04.test.tsx`（8）：三款新游戏选项按 code 映射（hash-color 4 色 / lucky-wheel 8 扇区 / hash-flip 正反）、先 GET 承诺再 play、请求体含 `commitmentHash` 与幂等 key、网络重试复用同一请求体、`FEATURE_DISABLED` / `GAME_DISABLED` / `FEATURE_APPROVAL_REQUIRED` 提示、中英对齐。
- `tests/admin/features.test.tsx`（11）：真实 `GET /api/admin/features` 列表与未批准标识；operator/viewer 无写控件零写请求；super_admin 启用二次确认（取消不请求、确认 PATCH 严格 `{ enabled: true }`、以响应更新）；rewards 需先批准且批准不自动启用，再单独 PATCH；停用直接 PATCH；`FEATURE_APPROVAL_REQUIRED` / `ADMIN_FORBIDDEN` / `FEATURE_FLAG_NOT_FOUND` 失败不乐观更新并重取；加载失败重试；中英 key 对齐。

# M4-F07 前端交付证据（哈希赛车 + 每日哈希解谜；未部署）

日期：2026-12-30（Asia/Phnom_Penh）。范围：Agent 02 的 M4-F07 中**哈希赛车（`hash-racing`）与每日哈希解谜（`hash-puzzle`）Mini App 页面**；好友对战页依赖尚未交付的 M4-B14 后端，未做。开发自测记录，不代表 Agent 03 独立验收；未触碰线上 4000、`.pglite`、`.env`、`dist`，未 push。

## 实测结果

| 命令 | 真实结果 |
| --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/web/v10-racing.test.tsx tests/web/v10-puzzle.test.tsx` | 2 文件、**15 passed**（racing 6 / puzzle 9） |
| `pnpm_config_verify_deps_before_run=false pnpm test` | 52 文件、**551 passed / 0 failed / 0 skipped**（含同工作区另一 chat 未提交的 M4-B14 对战后端/测试） |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace + 根 tsc 退出 0 |
| `grep -rnE "提现\|兑换现金\|充值\|下注\|投注\|赔率\|奖金\|返佣" apps/web/src apps/admin/src` | 0 命中 |
| `pnpm_config_verify_deps_before_run=false pnpm --filter web exec vite build --outDir /tmp/hash-m4f07-web-dist --emptyOutDir` | 成功；输出到 `/tmp` 后已删除，线上 `apps/web/dist` 时间戳保持 2026-12-29 22:20 |

## 覆盖

- `apps/web/src/lib/features.ts`：`FEATURE_KEYS` 增加 `v10.games.racing` / `v10.games.puzzle`；`GAME_FEATURE_FLAGS` 增加 `hash-racing → v10.games.racing`（大厅与游戏页双开关门禁）。
- `apps/web/src/pages/GamesPage.tsx`：`hash-racing` 选项 `track_1..track_5`；结果后调用 `GET /api/games/racing/rounds/:id/trace` 展示 5 条赛道进度条（逐帧动画 12 步 × 60ms）与冠军/排名/最终分数；低端设备（`navigator.hardwareConcurrency <= 2`）或 `prefers-reduced-motion: reduce` 降级为静态 CSS 进度条并直接显示最终分数（`data-reduced-motion="true"`）；提供复算/验证链接 `/games/rounds/:id`；验证页在 `v10.games.racing` 开启时同步展示轨迹。
- `apps/web/src/pages/PuzzlesPage.tsx`（路由 `/puzzles`，受 `v10.games.puzzle` 门禁）：flag 关闭不请求任何业务接口；开启后读取 `GET /api/puzzles/today` 与 `/api/points/me`，展示日期/难度/题面 `promptKey`/公开参数（前缀、盐值、算法、范围）/奖励/剩余次数，不展示答案或答案哈希；提交严格 `{ answer }`（trim，前端拦截非 0–9999 整数，防双击），成功展示 3 HP/8 XP、刷新 PointsBalance 并广播积分变更；错答更新剩余次数；已解开/次数用尽/读取失败（重试）/409 `PUZZLE_ALREADY_SOLVED`、`PUZZLE_ATTEMPTS_EXHAUSTED`/429 `RATE_LIMITED`/404 `PUZZLE_NOT_FOUND` 均有对应中文与英文文案。
- `apps/web/src/pages/MePage.tsx`：「更多功能」新增解谜入口，仅 `v10.games.puzzle` 开启时渲染。
- i18n：web zh/en 新增 `games.racing.*` 与 `puzzles.*` 全部键，递归 key 对齐、占位符一致、无禁词。
- `tests/web/v10-racing.test.tsx`（6）：flag 关闭锁定零业务请求；flag 开启 5 赛道选项 + 先承诺后 play + 请求体 `option/commitmentHash/idempotencyKey` + trace 渲染与最终分数一致；低端/减少动态降级；`GAME_DISABLED` 提示且不请求轨迹；大厅 flag×模块双开关；大厅 flag 关闭隐藏入口。
- `tests/web/v10-puzzle.test.tsx`（9）：flag 关闭零业务请求；加载展示公开参数/奖励/次数并成功提交、刷新积分、防重复提交（POST 仅 1 次）；非法答案拦截；错答剩余次数；次数用尽态；`PUZZLE_ALREADY_SOLVED` 重取真实状态；`PUZZLE_ATTEMPTS_EXHAUSTED` / `RATE_LIMITED` 提示；`PUZZLE_NOT_FOUND` 读取失败与重试；「我的」入口按 flag 显隐；中英 key 对齐与禁词。

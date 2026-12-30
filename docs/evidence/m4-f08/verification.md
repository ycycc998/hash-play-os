# M4-F08（含 M4-F07 好友对战页收口）前端交付证据（未部署）

日期：2026-12-30（Asia/Phnom_Penh）。范围：Agent 02 的 M4-F08（团队挑战 / 哈希闯关 / 探索宝箱 Mini App 页面）与 M4-F07 剩余的**好友对战页 `/duel`**；开发自测记录，不代表 Agent 03 独立验收；未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关，未 push。

## 实测结果

| 命令 | 真实结果 |
| --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/web/v10-team.test.tsx tests/web/v10-stages.test.tsx tests/web/v10-chest.test.tsx tests/web/v10-duel.test.tsx` | 4 文件、**50 passed**（team 13 / stages 13 / chest 12 / duel 12） |
| `pnpm_config_verify_deps_before_run=false pnpm test` | 59 文件、**632 passed / 0 failed / 0 skipped**（基线 582 + 新 50） |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace + 根 tsc 退出 0 |
| `grep -rnE "提现\|兑换现金\|充值\|下注\|投注\|赔率\|奖金\|返佣\|押注\|赌注\|转账" apps/web/src apps/admin/src` | 0 命中 |
| `grep -rnE "付费\|购买" apps/web/src` | 仅 2 处，均为任务要求的「免费开箱，无付费入口」声明（zh 文案与 ChestPage 注释），无付费/购买入口 |
| `pnpm_config_verify_deps_before_run=false pnpm --filter web exec vite build --outDir /tmp/hash-m4f08-web-dist --emptyOutDir` | 成功；输出到 `/tmp` 后删除；主入口 476.68 kB，新增 4 个懒加载 chunk（TeamPage / StagesPage / ChestPage / DuelPage）；线上 `apps/web/dist/index.html` mtime 保持 2026-12-30 20:41:33 未变 |

## 覆盖

- `apps/web/src/lib/features.ts`：`FEATURE_KEYS` 增加 `v10.games.duel` / `v10.team_challenge` / `v10.hash_stages` / `v10.explore_chest`（缺失/未知/失败一律按关闭）。
- `apps/web/src/pages/TeamPage.tsx`（`/team`，受 `v10.team_challenge` 门禁）：未入队展示创建（名称 1–32 校验、人数 2–10）与按 8 位队伍码加入；已入队展示队伍码/成员列表（仅 displayName/角色/加入时间，不展示 telegramId）/挑战进度条/固定 HP·XP 奖励/领取/领取时间与离队；建队、加入、领取、离队前均二次确认；错误码 `TEAM_ALREADY_IN_TEAM`（入第二队被拒文案）/`TEAM_FULL`/`TEAM_NOT_FOUND`/`TASK_ALREADY_CLAIMED` 等映射并回读真实状态；请求锁防双击/并发；flag 关零业务请求。
- `apps/web/src/pages/StagesPage.tsx`（`/stages` + `/stages/:no`，受 `v10.hash_stages` 门禁）：列表顺序解锁（`unlocked=false` 置灰锁定态与 `STAGE_LOCKED` 提示、无进入按钮）、通关/已领取/最佳 Roll/每日限次/奖励；空态 0；列表领取通关奖励；挑战页展示 API 返回的规则版本、评估维度、可选结果与目标（`rule.options`/`rule.target`/`rule.summaryKey`）→ `POST /api/stages/:no/play`（幂等 key，网络/5xx 原样重试）→ 结果（Roll/命中/承诺哈希/揭示 seed/clientSeed/nonce）→ `GET /api/stages/plays/:id/verify` 公开复算（哈希/roll/结果/命中一致）→ 分享（Telegram share）→ 通关领取固定 HP/XP；`STAGE_LOCKED`、`STAGE_DAILY_LIMIT_REACHED`、每日剩余 0 禁用、未知关卡均有文案与回读。
- `apps/web/src/pages/ChestPage.tsx`（`/chest`，受 `v10.explore_chest` 门禁）：顶部「免费开箱，无付费入口」声明；每个宝箱完整渲染接口返回的公开概率表（奖励/类型 HP·XP·装饰/概率，合计严格按接口数据计算并显示 `概率合计 100%`，异常显示警告）、今日剩余次数、冷却倒计时（每秒刷新 `HH:MM:SS`，到点显示可免费开启）与下次可开启时间；点「免费开启」→ 二次确认 → `POST /api/chests/:code/open`（带 `idempotencyKey` + 当前 `commitmentHash`）→ 结果卡（HP/XP/内置装饰与已拥有提示、Roll）并用 `nextCommitment` 更新承诺；`CHEST_COOLDOWN` / `CHEST_DAILY_LIMIT_REACHED` / `COMMITMENT_MISMATCH`（回读新承诺再开）/ `COMMITMENT_REQUIRED` / `CHEST_DISABLED` / `CHEST_NOT_FOUND` 映射；网络/5xx 保留同一请求体与 idempotencyKey 原样重试；无任何购买/付费开箱按钮或字段；空态 0。
- `apps/web/src/pages/DuelPage.tsx`（`/duel`，受 `v10.games.duel` 门禁，收口 M4-F07）：建房（可选 seed）、按 8 位房间码或完整/相对对战链接加入（`/duel?code=` 预填）、等待对手（刷新状态/分享邀请/复制链接）、揭示结果 `POST /api/duels/:code/reveal`（双方 Roll、胜负/平局、公开复算验证三项、serverSeed/creatorSeed/opponentSeed、`/duel?id=` 复算链接与分享）、取消（仅创建者，二次确认）、过期/已取消状态、我的对战列表（空态 0）；固定参与奖励 +1 HP / +2 XP（双方相同，与输赢无关，无积分扣除或输赢转移）；`DUEL_NOT_FOUND` / `DUEL_FULL` / `DUEL_INVALID_STATE` / `DUEL_SELF_NOT_ALLOWED` / `FEATURE_DISABLED` 与非法输入映射；flag 关零业务请求。
- `apps/web/src/pages/GamesPage.tsx` + `apps/web/src/App.tsx`：游戏大厅增加 4 个 V1.0 入口（`entry-duel` / `entry-team` / `entry-stages` / `entry-chest`，各自 flag 开启才渲染）；路由 `/team`、`/stages`、`/stages/:no`、`/chest`、`/duel` 全部 `React.lazy` 懒加载。
- i18n：web zh/en 新增 `team.*`、`teamChallenges.*`、`stages.*`、`chests.*`、`duel.*`、`games.moreTitle` 共 260+ 键（含种子 nameKey `teamChallenges.team_rounds_*`、`stages.stage_01..05.*`、`chests.explore_*`、`chests.loot.*`），递归 key 对齐、占位符一致、非空；禁词扫描 0 命中。
- 测试：`tests/web/v10-team.test.tsx`（13）、`tests/web/v10-stages.test.tsx`（13）、`tests/web/v10-chest.test.tsx`（12）、`tests/web/v10-duel.test.tsx`（12），覆盖 flag 关不渲染不发请求、列表/空态/错误码、概率表来自 mock 且合计 100%、二次确认取消不发 POST、闯关锁态与 `STAGE_LOCKED`、团队入第二队被拒提示、对战建房/加入/揭示流程、入口 flag 显隐、幂等重试、禁词扫描与 i18n key 对齐。

## 未做 / 边界

- 未部署到内测站（未覆盖 `apps/*/dist`，未改线上 4000/开关/`.pglite`），未 push。
- 未改 `apps/api`、`database`、`packages` 后端逻辑；未执行后端迁移。
- 未发现后端契约 bug（按 API_SPEC 与 shared-types 实现）。
- Agent 03 独立验收未做；390×844 布局按现有 `max-w-[480px]` 外壳 + `min-w-0`/`flex-wrap`/`table-fixed`/`break-all` 约束审阅，未跑真实浏览器像素截图。

# M5-F03 / M5-F04 前端交付证据（未部署）

日期：2027-01-01（Asia/Phnom_Penh）。范围：Agent 02 的 **M5-F03**（Mini App 真实榜单页 `/leaderboard` + 首页/「我的」入口）与 **M5-F04**（「今日精选」卡片：大厅游戏列表上方 + 首页快捷入口区）。开发自测记录，不代表 Agent 03 独立验收；未触碰线上 4000、`.env`、`.pglite`、`dist`（验证后已还原）、bot、隧道与线上开关，未部署、未 push。

## 实测结果

| 命令 | 真实结果 |
| --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/web/v11-leaderboard.test.tsx tests/web/v11-featured.test.tsx` | 2 文件、**24 passed**（15 + 9） |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace（database / packages / apps/web / apps/admin / apps/api / apps/bot）与根 `tsc` 退出 0 |
| `pnpm_config_verify_deps_before_run=false pnpm build` | web 与 admin 构建成功（web 新增懒加载 chunk `LeaderboardPage-*.js` 与 `FeaturedTodayCard-*.js`）；`apps/web/dist`、`apps/admin/dist` 已从 `artifacts/tmp-dist-backup` 还原，还原前后 90 个文件 sha256 完全一致（diff 为空）；日志见 `build-log.txt` |
| `pnpm_config_verify_deps_before_run=false pnpm exec tsx scripts/m5-f03-f04-acceptance-browser.ts` | **PASS，116 项断言**（隔离 4010 + `artifacts/tmp-pglite-m5f3` + `/tmp/hash-m5f3-{web,admin}-dist`；运行结束自动关闭临时浏览器/API/PGlite 并删除临时库），输出见 `browser-report.txt` |
| `grep -rnE "提现\|兑换现金\|充值\|下注\|押注\|赔率\|奖金\|返现\|返佣\|投注" apps/web/src apps/admin/src` | **0 命中**（`banned-scan.txt`） |
| 全量 `pnpm_config_verify_deps_before_run=false pnpm test`（16:31 实跑，Agent 01 M5-B08/B09/B11 提交后） | **84 文件 820 passed / 0 failed / 0 skipped**（既有 776 基线 + 本批新增 24 + Agent 01 并行已提交 M5-B08/B09/B11 的 20 项）；完整输出见 `regression.txt` |

## 覆盖

- `apps/web/src/pages/LeaderboardPage.tsx`（`/leaderboard`，`App.tsx` 中 `React.lazy` 懒加载，受 `v11.leaderboard`）：
  - flag 关闭：显示 `leaderboard.unavailable`「该功能暂未开放」，**零业务请求**（仅 `/api/features`）；首页/「我的」不渲染入口、不请求 `/api/leaderboard`。
  - flag 开启：`GET /api/leaderboard?scope=friends|team`；顶部 `PageHeader`（真实数据说明）+ 双 tab 滑动分段控件（好友榜 / 团队榜，`translateX` 300ms 滑动指示，`role=tablist`/`tab` + `aria-selected`），切换时按 scope 重新请求。
  - 我的排名固定条（`leaderboard-me`，`glass-bar sticky`）：始终展示 API 返回的真实 `me.rank`（50 名外也显示 `#rank`）/ `me.score`（`tabular-nums`）/ `total`；`me.rank === null` 显示「未上榜」。
  - 未开启展示（`me.optIn === false`）：展示隐私引导卡（`leaderboard-privacy-guide`，说明卡 + `Switch`，`aria-checked` 来自 `me.optIn`）；开启/关闭调用 `PATCH /api/me/privacy` body 严格 `{ leaderboardOptIn: boolean }`（在途锁防双击），成功 toast 后重新拉取当前 scope 榜单（后端缓存即时清空）；失败展示 `errors.*` 映射文案（`PRIVACY_UPDATE_INVALID` 等）且开关保持原状态。
  - 榜单列表：行 = 名次渐变圆片（1 金 `bg-grad-gold` / 2 暖 `bg-grad-warm` / 3 冷 `bg-grad-cool`，其余中性）+ `displayName`（直接展示 API 字段，不拼接 username/telegramId）+ `xp`（`tabular-nums`）；本人行高亮 + 「我」徽章；空列表显示「暂无排名数据」空态。
  - 引导：好友榜仅自己时显示「邀请好友或开启展示」引导（按钮链 `/share`）；团队榜仅自己（`items` 仅自己、`total: 1`，未入队）显示「去团队挑战」引导（链接 `/team`）；已 opt-in 时仅显示相应引导；未 opt-in 的团队榜同时显示隐私引导与团队引导。
  - 周期与口径：`leaderboard-period` 展示 `periodStart`/`periodEnd` 按 UTC+7 格式（`YYYY-MM-DD HH:mm`）+ 口径说明「仅统计真实获得的 XP，不含管理员调整，不发放任何奖励」。
  - 读取错误（`LEADERBOARD_SCOPE_INVALID`、`FEATURE_DISABLED` 等）：`InlineError` 错误码文案 + 重试。
  - 说明：隐私引导条件按 M5_SPEC §7.1「若未开启隐私展示 → 显示说明卡 + 开关」实现为 `me.optIn === false`（覆盖交接要点「items 仅自己且 me.optIn === false」场景；未 opt-in 但榜单含已展示好友时同样提供开关）。
- 入口显隐：`HomePage.tsx` 快捷入口区按 `v11.leaderboard` 渲染 `HomeLinkCard`（`home-leaderboard-link` → `/leaderboard`，`leaderboard.weeklyBadge`）；`MePage.tsx`「更多功能」按 `v11.leaderboard` 渲染 `MoreRow`（`me-link-leaderboard` → `/leaderboard`）。
- `apps/web/src/components/FeaturedTodayCard.tsx`（受 `v11.featured`）+ `apps/web/src/lib/gameMeta.ts`（从 `GamesPage.tsx` 抽出 `GAME_META` 与 `gameMeta()`，玩法图标/渐变与大厅一致）：
  - flag 关闭：返回 `null`，不渲染、不请求 `/api/featured/today`（首页与大厅均验证）。
  - flag 开启：`GET /api/featured/today`；`gameCode === null`（或请求失败）整卡不渲染（无假入口）；卡片展示玩法图标块（`GAME_META`）+ 玩法名称（i18n `games.<code>.name`）+ 固定奖励说明 `featured.reward`（数值来自响应 `bonusHp/bonusXp`，非写死）+ `completedToday === true` 时显示「今日已完成」勾徽章；整卡为 `Link` → `/games/:code`，玩法页逻辑不变。
  - 位置：大厅 `GamesPage.tsx` 在游戏列表上方渲染（`featured-card`）；首页快捷入口区最上方渲染（`home-featured-card`）。
  - 刷新：监听 `POINTS_CHANGED_EVENT` 重新请求 `GET /api/featured/today`（重新进入大厅/首页亦重新挂载拉取）。
- i18n：web `locales/zh.ts` / `en.ts` 扩展 `leaderboard.*`（副标题、每周徽章、口径说明、我的排名、未上榜、我、XP 单位、总人数、tab 标签、隐私提示/保存中/已更新、好友引导、团队引导、去团队挑战、去邀请好友、未开放、刷新）与 `featured.reward`；zh/en key 全量对齐、占位符一致、禁词值扫描 0 命中（英文无 odds/bet/deposit/withdraw/prize/bonus 等词）。
- 测试：
  - `tests/web/v11-leaderboard.test.tsx`（15）：flag 关直链未开放零请求；flag 关首页/「我的」零入口零请求；flag 开入口链接；好友榜列表/梯度名次圆片/展示名/分数/我的排名条/周期 UTC+7/口径说明/无引导；切换好友/团队分段按 scope 请求；未 opt-in 隐私引导 + 开关（PATCH 严格 body、防双击、成功后回读并展示好友、保持隐私不展示未 opt-in 好友）；未 opt-in 但含已展示好友仍显示引导；`PRIVACY_UPDATE_INVALID` 错误文案且开关不变；团队未入队引导 `/team`；未 opt-in 团队榜双引导；Top50 外 `#me.rank`；已 opt-in 好友榜仅自己邀请引导；空列表空态；`LEADERBOARD_SCOPE_INVALID` 错误 + 重试；i18n 对齐与禁词。
  - `tests/web/v11-featured.test.tsx`（9）：flag 关首页/大厅零卡片零请求；首页卡片（图标/名称/+1 HP · +2 XP/链接 `/games/parity`/未完成无勾）；大厅卡片位于游戏列表上方；`completedToday=true` 已完成勾（链接 `/games/high-low`，奖励数值来自响应 `bonusHp/bonusXp` 非写死）；`gameCode=null` 整卡不渲染；点击进入 `/games/:code`；`POINTS_CHANGED_EVENT` 刷新出现已完成勾；接口失败不渲染假入口；i18n 对齐与禁词。
- 源码禁词扫描：`apps/web/src` 与 `apps/admin/src` 0 命中（另由 `tests/web/v11-seasons.test.tsx` 中的源码扫描测试覆盖）。

## 真实浏览器验收（隔离环境）

脚本 `scripts/m5-f03-f04-acceptance-browser.ts`：隔离端口 **4010** + `artifacts/tmp-pglite-m5f3`（跑 0021 迁移）+ `/tmp/hash-m5f3-{web,admin}-dist` 临时构建；真实 Chrome headless 390×844，**116/116 断言 PASS**，console error 0、无意外失败请求、无横向溢出、页面可见文本无禁词。

- flag 关闭（默认）：`/api/leaderboard?scope=friends` 与 `/api/featured/today` 均 403 `FEATURE_DISABLED`；首页无榜单入口/无精选卡片且不请求对应接口；`/games` 无精选卡片且不请求；直链 `/leaderboard` 显示「该功能暂未开放」且零 `/api/leaderboard` 请求。
- 仅在隔离库开启 `v11.leaderboard` / `v11.featured`：bob 绑定 alice 邀请码成为真实好友；alice 完成 2 局（含今日精选玩法 `parity` 首局）、bob 完成 3 局；`/api/featured/today` 返回 `gameCode: parity`、`bonusHp: 1`、`bonusXp: 2`，完成后 `completedToday: true`；榜单响应 `timezone: Asia/Phnom_Penh`、零 `telegramId/username/serverSeed`。
- 浅色 390×844：首页「今日精选」卡片（今日已完成勾、`+1 HP · +2 XP`、链接 `/games/parity`）+ 榜单入口；`/leaderboard` 初始未 opt-in → 隐私引导卡 + 开关（`aria-checked=false`）、榜单仅自己；点击开关 → `PATCH /api/me/privacy` 成功 toast「展示设置已更新」→ 隐私引导消失并切换为邀请好友引导（bob 尚未 opt-in 仍不出现，验证隐私生效）；bob opt-in 后刷新 → 显示真实 2 行（Bob 8 XP 第 1 名 gold 圆片、Alice 6 XP 第 2 名 warm 圆片 + 「我」徽章），我的排名条 `#2 / 6 XP / 共 2 人参与`，周期 `2026-12-28 00:00 至 2027-01-04 00:00（UTC+7）` 与口径说明；团队榜显示「去团队挑战」引导并链接 `/team`；`/games` 精选卡片位于 `game-card-parity` 之前并显示已完成勾；点击精选卡片跳转 `/games/parity`。
- 深色 390×844：`html.dark` 生效；`/leaderboard` 2 行真实数据 + 口径说明；首页精选卡片已完成勾；无溢出、无禁词、console error 0。
- 英文界面（english 用户）：`/leaderboard` 显示 `Leaderboard / Visibility / Show me on leaderboards / Only real earned XP is counted`；`/games` 精选卡片显示 `Today's pick / First completion today +1 HP · +2 XP` 且未完成时无已完成勾；无溢出、无禁词、console error 0。

截图（`docs/evidence/m5-f03-f04/`）：`web-home-featured-390-light.png`、`web-leaderboard-optin-390-light.png`、`web-leaderboard-390-light.png`、`web-games-featured-390-light.png`、`web-leaderboard-390-dark.png`、`web-home-featured-390-dark.png`。

## 未做 / 边界

- 未部署到内测站（未覆盖 `apps/*/dist`，未改线上 4000 / 开关 / `.pglite`），未 push；未改 `apps/api`、`database`、`packages/shared-types`（同工作区 Agent 01 的 M5-B08/B09/B11 改动未触碰、未提交）。
- Agent 03 独立验收（M5-A03）未做；本文件仅为 Agent 02 开发自测证据。
- M5-F05..F08 及后续切片（收藏页、通知设置、a11y 收尾）未做。
- 说明：16:21 首次全量实跑时同工作区 Agent 01 未提交的 `tests/m5-factory.test.ts`（M5-B11 进行中）曾出现 2 项失败；Agent 01 提交（`0fe4775` / `d4c9844`）后 16:31 复跑全量 **84 文件 820 passed / 0 failed**。

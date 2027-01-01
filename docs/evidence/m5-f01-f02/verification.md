# M5-F01 / M5-F02 前端交付证据（未部署）

日期：2027-01-01（Asia/Phnom_Penh）。范围：Agent 02 的 **M5-F01**（Mini App 赛季页 `/season` + 首页/「我的」入口 + 后台赛季管理页 `/admin/seasons`）与 **M5-F02**（首页连签胶囊 + 7 日连签日历 Sheet）。开发自测记录，不代表 Agent 03 独立验收；未触碰线上 4000、`.env`、`.pglite`、`dist`（验证后已还原）、bot、隧道与线上开关，未部署、未 push。

## 实测结果

| 命令 | 真实结果 |
| --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/web/v11-seasons.test.tsx tests/web/v11-streak.test.tsx tests/admin/v11-seasons.test.tsx tests/admin/v11-seasons-nav.test.tsx` | 4 文件、**47 passed**（16 + 15 + 13 + 3） |
| `pnpm_config_verify_deps_before_run=false pnpm test` | 79 文件、**776 passed / 0 failed / 0 skipped**（M5-B01..B04 基线 713 + 本批前端新增 47 + 同工作区并行 Agent 01 已提交 M5-B05..B07 的 16 项） |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace（database / packages / apps/web / apps/admin / apps/api / apps/bot）与根 `tsc` 退出 0 |
| `pnpm_config_verify_deps_before_run=false pnpm build` | web 与 admin 构建成功（web 新增懒加载 chunk `SeasonPage-*.js`；admin 新增 `SeasonsPage-*.js`）；构建产物复制到 `/tmp/hash-m5f1-{web,admin}-dist` 供隔离浏览器验收；`apps/web/dist`、`apps/admin/dist` 已从 `artifacts/tmp-dist-backup` 还原，还原前后 90 个文件 sha256 完全一致（diff 为空） |
| `pnpm_config_verify_deps_before_run=false pnpm exec tsx scripts/m5-f01-f02-acceptance-browser.ts` | **PASS，120 项断言**（隔离 4010 + `artifacts/tmp-pglite-m5f1` + `/tmp` 临时构建；运行结束自动关闭临时浏览器/API/PGlite 并删除临时库），输出见 `browser-report.txt` |
| `grep -rnE "提现\|兑换现金\|充值\|下注\|押注\|赔率\|奖金\|返现\|返佣\|投注" apps/web/src apps/admin/src` | **0 命中**（`banned-scan.txt`） |

## 覆盖

- `apps/web/src/lib/features.ts`：`FEATURE_KEYS` 增加 `v11.seasons` / `v11.streak` / `v11.leaderboard` / `v11.featured` / `v11.collection` / `v11.notify_prefs`（与 `V11_FEATURE_FLAGS` 对齐；缺失/未知/失败一律按关闭）。
- `apps/web/src/pages/SeasonPage.tsx`（`/season`，`React.lazy` 懒加载，受 `v11.seasons`）：
  - flag 关闭：显示 `seasons.unavailable`「该功能暂未开放」，**零业务请求**（仅 `/api/features`）；首页/「我的」不渲染入口、不请求赛季接口。
  - flag 开启：并行读取 `GET /api/seasons/current` 与 `GET /api/points/me`；`season === null` → 空态「暂无进行中的赛季」并读取 `GET /api/seasons/me` 展示历史（已结束只读；无历史显示 `seasons.historyEmpty`；全部为 0）。
  - 赛季头（`hero-card`）：名称、状态徽章（进行中 / 未开始 / 已结束）、起止时间 UTC+7、倒计时按 `endsAt - serverTime`（服务端时钟偏移 + 本地流逝，每秒刷新，未开始用 `startsAt`）、顶部真实 HP/XP（`AnimatedNumber`）。
  - 进度卡（`apple-grouped`）：`已完成 done / total`（真实 `completed` 计数）+ 已领合计 `+claimedHp HP · +claimedXp XP` + 原生 `<progress>`；已结束/未开始展示只读提示且全部任务只读。
  - 任务列表：按 `metric` 映射渐变图标块 + i18n 任务名/说明（种子 7 码 `s_play_5` / `s_play_15` / `s_signin_3` / `s_puzzle_1` / `s_duel_1` / `s_explore_1` / `s_play_25`）+ `progress/target` + `<progress>` + 奖励胶囊 `+rewardHp HP · +rewardXp XP` + 状态（未达标 / 已达标 / 可领取按钮 / 已领取 `success` 徽章）。
  - 领取：仅 `task.claimable === true` 可点；请求中 `lockRef` + 禁用全部领取按钮防双击；`POST /api/seasons/:code/claim` body 严格 `{ taskCode }`（按 API_SPEC `.strict()`，不附加额外字段；幂等由服务端账本键与只追加 claims 保证，失败后重试复用同一请求体）；成功用响应 `points` 刷新顶部 HP/XP、用响应 `task`/`season` 回填行与汇总、派发 `POINTS_CHANGED_EVENT`、toast `seasons.claimSuccess`；失败展示 `errors.*` 映射文案（`SEASON_TASK_NOT_COMPLETED` / `SEASON_ALREADY_CLAIMED` / `SEASON_ENDED` / `SEASON_NOT_FOUND` / `FEATURE_DISABLED` 等）并静默回读真实列表。
  - 契约说明：需求描述提到「同 idempotencyKey 重试复用」，但 `POST /api/seasons/:code/claim` 的 zod schema 为 `.strict()` 且只接受 `{ taskCode }`，无 `idempotencyKey` 字段（幂等键由服务端生成 `season:<code>:<task>:<uid>:HP|XP`）；前端按契约只发送 `{ taskCode }`，以在途锁防双击 + 失败后以相同 body 重试。
- 入口显隐：`HomePage.tsx` 快捷入口区按 `v11.seasons` 渲染 `HomeLinkCard`（`home-season-link` → `/season`，`seasons.freeBadge`）；`MePage.tsx`「更多功能」按 `v11.seasons` 渲染 `MoreRow`（`me-link-season` → `/season`）；`App.tsx` 新增懒加载路由 `/season`。
- `apps/web/src/components/StreakCapsule.tsx` + `apps/web/src/lib/v11.ts`（受 `v11.streak`）：
  - flag 关闭：返回 `null`，不渲染胶囊/日历，不请求 `/api/streak` 与 `/api/tasks`；既有每日签到 UI 与 `TasksPage` 保持不变（测试验证无 `streak` 字段的领取响应仍正常入账）。
  - 首页成长卡下方连签胶囊：`Flame` 图标（Lucide，无 emoji）+「已连续签到 N 天」+ 副行（今日已签到 / 今日可签到 · 第 cycleDay 天 / 共 7 天），数据来自 `GET /api/streak`（真实 `currentStreak`）；基础奖励来自 `GET /api/tasks` 的 `daily_signin.rewardHp/rewardXp`（不写死）。
  - 底部 Sheet（复用 `ui/dialog`）：`DialogTitle`「7 日连签」、当前连签/最长连续/循环进度、7 格日历三态（`data-state=claimed|today|future`，文字同时标注 已领 / 今日可领 / 未到，不只靠颜色）、每格基础奖励 `+2 HP / +10 XP`（来自任务 API）、第 7 日额外奖励标注「额外 +3 HP / +6 XP」+ 下方 `streak.bonus` 说明（`STREAK_BONUS` 来自 shared-types）；断签提示（`currentStreak=0` 且 `lastClaimDate` 非空）、新循环提示（`cycleDay=7` 且今日未领）、规则说明。
  - 日历算法（`computeStreakCalendar`，单测 + 组件测试覆盖）：`claimedToday=true` → 1..cycleDay 已领；未领且 `currentStreak>0` → 1..cycleDay 已领 + 下一天今日可领（cycleDay=7 时第 1 日为新一轮今日可领，2..7 为上一轮已领并显示新一轮提示）；`currentStreak=0` → 7 日全空仅第 1 日可领。
  - 领取：复用 `POST /api/tasks/daily_signin/claim`（`lockRef` + 禁用防双击）；成功先 toast 既有 `points.reward`（基础奖励），`streak.bonusGranted=true` 时补充 toast `streak.extraToast`（额外奖励）；断签后回 1（领取前 `currentStreak=0` 且 `lastClaimDate` 非空）toast `streak.reset`「连签已重置」；随后 `GET /api/streak` 刷新真实数字与日历（回读失败用响应增量兜底）；派发 `POINTS_CHANGED_EVENT`；错误码映射 `errors.*` 并回读状态。
- `apps/admin/src/pages/SeasonsPage.tsx` + `apps/admin/src/lib/v11.ts`（`/admin/seasons`，`React.lazy`，受 `v11.seasons`；`AdminLayout` 导航按 flag 显隐 + 标题映射）：
  - flag 关闭：`FeatureDisabledCard`「赛季管理未开启」，零业务请求；导航不渲染「赛季管理」。
  - 列表：`GET /api/admin/seasons?status=&page=&pageSize=20`（状态筛选 全部/草稿/进行中/已结束 + 分页，查询严格只带契约字段）；展示名称/编码、状态（`draft/active/ended`）、UTC+7 起止时间、任务数、真实统计（参与人数 / 领取次数 / 已发 HP·XP）。
  - 新建/编辑草稿：结构化表单（名称、可选编码、UTC+7 `datetime-local` 起止时间、1–10 条任务：编码/指标/目标/HP/XP/排序），提交前本地校验上限（任务 1–10、目标 1–100、HP 1–20、XP 1–40、时长 3–60 天、编码正则与唯一）；时间按 `+07:00` 转为带时区 ISO 8601 UTC 字符串；创建 `POST /api/admin/seasons`（空编码不发送 `code`），编辑仅草稿 `PATCH /api/admin/seasons/:id`（code 只读，整体提交 `{ name, startsAt, endsAt, tasks }`）；成功后更新列表、重置表单、展示 notice + toast。
  - 发布/结束：`ConfirmDialog` 二次确认（取消零写）；确认后 `POST .../publish` / `POST .../end` body `{}`，成功后更新行状态；失败关闭确认框并展示 `errorText` 映射（`SEASON_OVERLAP` → 与进行中的赛季时间重叠、`SEASON_INVALID_STATE` → 当前赛季状态不允许该操作、`SEASON_ALREADY_EXISTS` 等）并回读列表。
  - RBAC：`super_admin` / `operator` 可写；`viewer` 显示 `seasons-readonly-notice`、无表单/无编辑/发布/结束按钮、操作列「只读」、全程零写请求；无任何修改用户积分/账本/单局结果入口。
- i18n：web `locales/zh.ts` / `en.ts` 扩展 `seasons.*`（倒计时、UTC+7 时间范围、只读提示、历史、7 条任务名/说明等）与 `streak.*`（Sheet 标题、三态、额外奖励文案、断签/新循环提示、规则、最长连续等）；zh/en key 全量对齐（`tests/web/unit.test.ts` + 新测试断言），占位符一致，非空；禁词值扫描中英文均 0 命中（英文三态使用 `Claimed / Today / Future` 避免过长换行，且不使用 bonus/odds/bet/deposit/withdraw/prize 等词）。
- 测试：
  - `tests/web/v11-seasons.test.tsx`（16）：flag 关直链未开放零业务请求；flag 关首页/「我的」零入口零赛季请求；flag 开入口链接；空态 + 历史（有/无）；进行中赛季头/倒计时（UTC+7）/进度卡/任务三态/奖励胶囊；领取防双击仅 1 次 POST + 刷新任务/汇总/顶部 HP·XP + 广播积分变更 + toast；5 个错误码文案 + 回读；已结束只读；未开始只读；i18n 对齐与禁词；web+admin 源码禁词 0 命中扫描。
  - `tests/web/v11-streak.test.tsx`（15）：flag 关零胶囊零 `/api/streak` 请求；flag 关既有签到任务 UI/领取不变；flag 开胶囊位于成长卡之后 + 打开 Sheet；未领（1–3 已领、第 4 今日可领、5–7 未来、基础奖励 + 第 7 日额外标注）；今日已领；断签 0 天 + 提示；新用户；cycleDay=7 新一轮；领取成功（无额外）防双击 + 刷新数字/日历；第 7 日 `bonusGranted=true` 补充 toast；断签重置 toast；3 个错误码；i18n 对齐与禁词。
  - `tests/admin/v11-seasons.test.tsx`（13）：flag 关未开启零请求；列表/筛选/UTC+7/真实统计/操作按钮；分页；新建草稿（UTC+7→ISO 精确 body + 行出现 + 表单重置）；本地校验拦截；编辑草稿（预填/取消/PATCH）；发布二次确认（取消零写/确认更新）；`SEASON_OVERLAP` 映射 + 回读；结束二次确认 + 只读；`SEASON_INVALID_STATE` 映射；viewer 只读零写；错误码与审计动作标签；UTC+7 辅助函数。
  - `tests/admin/v11-seasons-nav.test.tsx`（3）：flag 关导航无入口 + 直链 `/admin/seasons` 未开启且零业务请求；flag 开直链加载空列表 + 导航入口；仪表盘导航可见入口。

## 真实浏览器验收（隔离环境）

脚本 `scripts/m5-f01-f02-acceptance-browser.ts`：隔离端口 **4010** + `artifacts/tmp-pglite-m5f1`（跑 0021 迁移）+ `/tmp/hash-m5f1-{web,admin}-dist` 临时构建；真实 Chrome headless（390×844；后台 1440×900），**120/120 断言 PASS**，console error 0、无意外失败请求、无横向溢出、页面可见文本无禁词。

- flag 关闭（默认）：首页无赛季入口/无连签胶囊，未请求 `/api/seasons/current` 与 `/api/streak`；直链 `/season` 显示未开放且零赛季业务请求；API 侧 `GET /api/seasons/current`、`GET /api/streak` 均 403 `FEATURE_DISABLED`。
- 仅在隔离库开启 `v11.seasons` / `v11.streak`，将种子赛季 `v11_s1_free` 调整为当前窗口并发布（隔离库，不触碰线上）；alice 通过真实 API 完成 5 次免费挑战使 `s_play_5` 达到 5/5。
- 浅色 390×844：首页赛季入口 + 连签胶囊「已连续签到 0 天」；`/season` 展示「免费赛季 S1 / 进行中 / 距结束 / UTC+7 时间范围 / 7 条任务（5/5 可领）/ +3 HP · +6 XP」；点击领取 → toast「已领取 +3 HP · +6 XP」、按钮变已领取、顶部 HP 刷新为真实 8 HP、进度卡「已领 +3 HP · +6 XP」、后端 `claimedCount=1` 且真实 HP +3；连签 Sheet 7 格、第 1 日今日可领、基础奖励 +2 HP/+10 XP、第 7 日「额外 +3 HP / +6 XP」；点击今日签到 → toast「已获得 +2 HP +10 XP」、刷新为「已连续签到 1 天」、第 1 日已领、按钮置灰「今日已签到」、后端 `currentStreak=1 / claimedToday=true` 且真实 HP +2。
- 深色 390×844（英文用户 english）：`html.dark` 生效；`/season` 英文文案（Free season / In progress / Ends in / Complete 5 free challenges / 0/5 / Completed 0 / 7）；连签 Sheet 英文三态（Day 1 Today / Day 2 Future / Day 7 extra +3 HP · +6 XP）；无溢出、无禁词、console error 0。
- 后台 1440：`/admin/seasons` 列表显示「免费赛季 S1 / v11_s1_free / 进行中 / UTC+7 起止时间 / 7 任务 / 参与 1 人 · 领取 1 次 · +3 HP · +6 XP」，super_admin 无只读提示、展示「结束赛季」按钮，无溢出、无禁词、console error 0。

截图（`docs/evidence/m5-f01-f02/`）：`web-season-390-light.png`、`web-season-claimed-390-light.png`、`web-streak-sheet-390-light.png`、`web-season-390-dark.png`、`web-streak-sheet-390-dark.png`、`admin-seasons-1440-light.png`。

## 未做 / 边界

- 未部署到内测站（未覆盖 `apps/*/dist`，未改线上 4000 / 开关 / `.pglite`），未 push；未修改 `apps/api`、`database`、`packages` 后端契约（本批未发现后端契约 bug；同工作区 Agent 01 的 M5-B05..B07 改动未触碰、未提交）。
- Agent 03 独立验收（M5-A01 / M5-A02）未做；本文件仅为 Agent 02 开发自测证据。
- M5-F03/F04 及后续切片（榜单页、今日精选卡片、收藏、通知偏好、a11y 收尾）未做。
- 已知 UI 细节：英文日历格较窄，三态文案已缩短为 `Claimed / Today / Future`；中文「第 1 天」等在 7 列 390px 下完整显示（截图可见）。

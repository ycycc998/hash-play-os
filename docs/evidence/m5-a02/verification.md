# M5-A02 免费赛季 + 7 日连签独立验收证据

- 日期：2027-01-01（Asia/Phnom_Penh）；角色：Agent 03（独立复核）。
- 结论：**PASS**（真实 HTTP 83/83；真实 Chrome 浏览器视图 67/67；禁词/隐私扫描见 `banned-scan.txt`）。
- 隔离方式：独立 4010 + `artifacts/tmp-pglite-m5a02`（HTTP）与 `artifacts/tmp-pglite-m5a-browser`（浏览器），`/tmp/hash-m5a-{web,admin}-dist` 构建；显式合成 env，不读取 `.env`，未触碰线上 4000 / `.pglite` / `dist` / 线上开关。

## 1. 真实 HTTP 断言（`artifacts/m5-a/a02-http.ts` → `http-results.json`）

| 分组 | 关键断言与实测 |
| --- | --- |
| FLAG_OFF | 新接口 `403 FEATURE_DISABLED`；既有 `daily_signin/claim` 仍 `200 granted {hp:2,xp:10}`、响应无 `streak` 键、不写 `user_streaks`（0 行）；同日重复 `409 TASK_ALREADY_CLAIMED`；账本 +2 HP / +10 XP 仅一次 |
| SEASON_SETUP_PROGRESS | 无已发布赛季 `{season:null,tasks:[]}`；7 任务合计 **25 HP / 50 XP**（≤ 上限）；alice 5 局后 `s_play_5` 进度 5/5 可领；7 项指标与独立 SQL 对账误差 0 |
| SEASON_CLAIM | 8 并发领取 → **1 次 200 / 7 次 409 `SEASON_ALREADY_CLAIMED`**；重复 409；未达标 `409 SEASON_TASK_NOT_COMPLETED`；未知任务 `404 SEASON_TASK_NOT_FOUND`；未知赛季 `404 SEASON_NOT_FOUND`；多余字段 `400 VALIDATION_ERROR`；未登录 401；`user_season_claims` 仅 1 行；账本 2 条幂等键 `season:v11_s1_free:s_play_5:<uid>:HP\|XP`；API=账户=SUM(账本) 全额对账 |
| SEASON_FULL_CAP | 全 7 任务领取合计 **25 HP / 50 XP**（≤ 上限）；`season_reward` 账本 14 行合计 25/50；`/api/seasons/me` totals `{claimedCount:7,claimedHp:25,claimedXp:50}`；账本/账户/API 全量对账 |
| SEASON_WINDOW | draft 领取 `403 SEASON_ENDED`；已有 active 再发布 `409 SEASON_OVERLAP`；结束赛季领取 403；无 active 时 current 返回最近 ended 且全部不可领；窗口起点之前的旧 5 局不计入（progress=0，独立 SQL game_rounds=5 仅窗口内 5 局）；未来（active 但未开始）赛季领取 `403 SEASON_ENDED` |
| STREAK | 初始状态全字段断言；6 并发同日签到 → **1 次 200 / 5 次 409** 仅 +2 HP/+10 XP；跨日推进 2→3 无额外；断签 GET 返回 `currentStreak:0`（只读不写库）且签到重置为 1、`longestStreak` 保持 8；第 7 日 6 并发 → **1 次 200 / 5 次 409**，`streak {currentStreak:7,cycleDay:7,bonusGranted:true,bonusHp:3,bonusXp:6}`，本日合计 +5 HP / +16 XP（基础 2/10 + 额外 3/6，额外 ≤ 3/6），账本 `streak7:<cycle_start=today-6>:<uid>:HP\|XP`；同日重复 409 不再发奖；第 8 天 `cycleDay:1` 无额外；第 14 天 `cycleDay:7` 再发 3/6，14 日额外合计 **6 HP / 12 XP**（≤ 6/12）；第 7 日账本/账户/API 对账一致 |
| PRIVACY_BANNED | 赛季/连签响应零 `telegramId`/`username`/`serverSeed`、无中文禁词 |

## 2. 真实 Chrome headless 390×844（`artifacts/m5-a/m5a-browser.ts` → `browser-results.json`，全量汇总 `browser-all.json` 166/166）

- 浅色 390×844（alice，中文）：首页赛季入口 `/season`、连签胶囊「已连续签到 0 天」；`/season` 头部（免费赛季 S1 / 进行中 / 距结束倒计时 / UTC+7）、7 任务、`s_play_5` 5/5；**双击领取**后仅 +3 HP / +6 XP 一次、按钮消失显示已领取、进度卡刷新；连签 Sheet 7 格、第 1 日今日可领、第 7 日额外 +3 HP / +6 XP、双击签到后后端 `currentStreak=1` 且仅 +2 HP / +10 XP；溢出 0、console error 0、可见文本中英文禁词 0、正文/辅助文案对比度均 ≥4.5。
- 深色 390×844（英文用户，`html.dark` 生效，i18n 对齐）：`/season`（Free season / In progress / Ends in、任务名英文、真实进度 0/5）、连签 Sheet（Day 1 Today / Day 7 extra +3 HP · +6 XP）；溢出 0、console error 0、禁词 0、对比度 ≥4.5。
- flag 关闭（共享断言）：首页/我的无入口无请求；`/season` 直链显示「该功能暂未开放」且零业务请求。
- 截图：`web-season-390-light.png`、`web-season-claimed-390-light.png`、`web-streak-sheet-390-light.png`、`web-season-390-dark.png`、`web-streak-sheet-390-dark.png`（已肉眼核验内容为真实数据）。

## 3. 禁词 / 隐私扫描（`banned-scan.txt`）

- `apps/web/src`、`apps/admin/src` 中文 10 禁词 **0 命中**；`apps/api/src` 仅 `services/team-challenges.ts:45` 内部敏感词黑名单常量行（非用户可见文案，沿用既有口径）。
- 英文源码词边界扫描：渲染值无 odds/bet/deposit/withdraw/prize/bonus；仅内部 i18n key 名 `streak.bonus` / testid `streak-bonus-note` 含该词（非用户可见文案，记录为观察项）。
- M5 后端服务/路由敏感字段扫描：仅注释与 `actorLabel: admin.username`（管理员审计，无用户 telegramId/username 返回面）。

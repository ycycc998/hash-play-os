# M5-A03 真实榜单 + 今日精选独立验收证据

- 日期：2027-01-01（Asia/Phnom_Penh）；角色：Agent 03（独立复核）。
- 结论：**PASS**（真实 HTTP 47/47；真实 Chrome 浏览器视图 68/68；零敏感字段）。
- 隔离方式：独立 4010 + `artifacts/tmp-pglite-m5a03`（HTTP）/`artifacts/tmp-pglite-m5a-browser`（浏览器），`/tmp/hash-m5a-{web,admin}-dist`；显式合成 env，不读取 `.env`，未触碰线上 4000 / `.pglite` / `dist` / 线上开关。

## 1. 榜单（`artifacts/m5-a/a03-http.ts` → `http-results.json`）

| 验收项 | 实测结果 |
| --- | --- |
| flag 关 | `GET /api/leaderboard`、`GET /api/featured/today` 均 `403 FEATURE_DISABLED` |
| 周期口径 | `periodStart=2026-12-27T17:00:00.000Z` ~ `periodEnd=2027-01-03T17:00:00.000Z`，与独立 UTC+7 周一 00:00 计算一致；`timezone=Asia/Phnom_Penh` |
| 独立 SQL 对账 | 独立查询 + 独立排序的 `(rank, score, userId)` 与 API **完全一致（误差 0）**；`total` 一致 |
| `admin_adjust` / 负数 / 周外 / HP | `admin_adjust +500` 不计入（bob 仍 30）；负 XP 由 DB CHECK 拒绝；周前/周后 XP 不计入；HP 账本不计入 |
| 范围与隐私 | 未 opt-in 的 carol 不出现在 alice 结果；非好友 dave 不出现；本人未 opt-in 仍可见自己（`isMe=true`，`me.optIn=false`）；未入队团队榜仅自己（`total=1`） |
| 并列规则 | 同分按最早入账升序（bob 30 早于 frank 30）；同最早时间按 userId 升序（george/henry 同分同时间，实际顺序与期望一致） |
| 展示名 | nickname 优先 `Bobby`；否则名+姓 `Franklin Stone`；均无则 `玩家`；不回退 username；响应不含 `m5a03_*` 用户名 |
| 响应零敏感 | 递归键名无 `telegramId/telegram_id/username/firstName/lastName/nickname/serverSeed` 等，文本无禁词 |
| 非法 scope | 未知 `global` / 缺失 / 多余参数 → `400 LEADERBOARD_SCOPE_INVALID` |
| 隐私开关即时生效 | erin 团队榜先缓存（alice 未 opt-in → 1 行）；alice PATCH 开启后 erin 立即看到 2 行（60s 缓存被清空）；关闭后立即回到 1 行 |
| 无奖励 | 榜单 GET 前后 `point_ledger` 行数与积分不变 |
| Top50 / 50 名外 | 55 名 opt-in 好友 + 自己 → `items=50`、`total=56`、`me.rank=56`、rank 连续 1..50、top=55、last=6；total 与独立 SQL 一致 |

## 2. 今日精选

| 验收项 | 实测结果 |
| --- | --- |
| 确定性轮换 | `sha256("featured:<UTC+7 日期>")` 首字节 % 3（`['parity','high-low','lucky-number']`）独立计算 = API 返回 `gameCode`（2027-01-01 → `parity`）；响应恰好 5 键 `{date,gameCode,bonusHp:1,bonusXp:2,completedToday}`；不同用户同日一致 |
| 跨日切换 | 服务层显式时间验证 2027-01-03 → `lucky-number`（独立 sha256 一致，与今日不同）；纯函数 14 个日期全部与独立 sha256 一致 |
| 不改既有结算 | flag 关基线：play 响应仅 `{round,nextCommitment}`、+1 HP/+2 XP、无 `featured_bonus`；flag 开：非精选玩法仅基础 +1/+2；精选首次本局 +2 HP/+4 XP（基础 1/2 + 精选 1/2）；响应字段不变；既有局 `/verify` `valid=true` |
| 额外奖励幂等 | `featured_bonus` 账本恰好 2 条 `+1 HP/+2 XP`，幂等键 `featured:<date>:<uid>:HP\|XP`、refType=featured、refId=date；同日再次完成不再发放；完成后 `completedToday=true` |
| 并发仅 1 次 | 6 个并发事务调用 `applyFeaturedBonusTx` → 恰好 **1 次 granted=true**，账本仅 2 条，积分净增 +1 HP/+2 XP |
| 无可用玩法 | 禁用全部可玩模块 → 200 `{gameCode:null,completedToday:false,...}`；恢复后回到今日精选 |
| 零敏感 | 响应无 telegramId/username/serverSeed、无禁词 |

## 3. 真实 Chrome headless 390×844（`browser-results.json`，全量 `../m5-a02/browser-all.json`）

- 浅色：`/leaderboard` 未 opt-in 显示隐私引导 + 开关 `aria-checked=false`、本人行可见且已 opt-in 好友 bob 可见（真实数据）；点击开关 → `PATCH /api/me/privacy` 成功、引导消失、2 行（Bob 6 XP 第 1 / Alice 38 XP 第 2「我」）；同队队友 bob 的团队榜在开关后立刻包含 alice（无需等 60s）；周期与口径说明「仅统计真实获得的 XP，不含管理员调整，不发放任何奖励」；页面无测试用户名；`/games` 精选卡位于游戏列表上方、已完成勾、`href=/games/parity`、点击进入玩法页（本轮承诺哈希区渲染）；首页精选卡 `+1 HP · +2 XP` 与已完成勾。
- 深色（英文）：首页精选卡 `Today's pick / First completion today +1 HP · +2 XP` 未完成无勾；`/leaderboard` `Leaderboard / Visibility / Show me on leaderboards / Friends / Team / 口径说明`；overflow 0、console error 0、中英文禁词 0、对比度 ≥4.5。
- flag 关闭（共享断言）：首页/大厅无精选卡与榜单入口、零业务请求；直链显示未开放。
- 截图：`web-leaderboard-privacy-390-light.png`、`web-leaderboard-390-light.png`、`web-leaderboard-390-dark.png`、`web-home-featured-390-light.png`、`web-home-featured-390-dark.png`、`web-games-featured-390-light.png`（已肉眼核验内容为真实数据）。

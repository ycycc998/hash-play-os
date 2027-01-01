# M5_SPEC · V1.1「免费赛季 · 真实榜单 · 连签留存」产品与技术规格

> 版本：2027-01-01 草案（未开工，未部署，所有新 flag 默认关闭）
> 基线：`main`（M4 / V1.0 完成态：迁移 `0020`、flags 23、tests 700/700、Aurora v2 设计系统）
> 角色：`Agent 01`（后端 + 引擎 + 数据库）、`Agent 02`（前端 + 后台）、`Agent 03`（独立验收）、`ALMA`（调度/ops）
> 配套任务清单：[M5_TASKS.md](M5_TASKS.md)；设计规范：[DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)

---

## 1. 定位与核心问题

V1.0 已具备完整的免费玩法（8 款挑战、每日解谜、好友对战、团队挑战、哈希闯关、探索宝箱）与 HP/XP、任务、成就、内置装饰、客服、风控、运营后台；但回访动力仍主要依赖「每日任务 + 单次挑战」，缺少中长期目标、社交比较与连续回访钩子。

**M5 只解决一个问题**：用**完全免费**的赛季循环、真实数据榜单与 7 日连签，把既有玩法/积分/装饰/社交串成长期留存闭环。

**M5 不做**（详见 §2）：商业化（会员/订阅/广告/第三方接入）、任何真实资金或投注、付费赛季/付费通行证、站内 IM/私聊、第三方 SDK、假数据/机器人。

**成功衡量（全部来自真实数据，不造假）**：
- D1 / D7 留存率（复用既有 `growth_funnel` 聚合）相对 V1.0 基线变化
- 连签 ≥3 天用户占比、7 日连签完成次数
- 赛季任务完成率、赛季任务领奖率
- 好友对战揭示局数、团队挑战参与人数、人均分享点击
- 以上指标由既有 `/api/admin/analytics/*` 与 DSH 只读扩展提供，不新增虚假统计

---

## 2. 全局红线与永久「不做」清单

1. **仅免费娱乐**：不得出现真实资金投注、充值、提现、返现、返佣、赔率、奖金、可交易奖励等词或功能；`apps/web/src` 与 `apps/admin/src` 禁词扫描必须 0 命中（现有扫描词表沿用：提现/兑换现金/充值/下注/押注/赔率/奖金/返现/返佣/投注）。
2. **积分不可变现**：HP/XP 仅平台内非现金娱乐积分，不可交易、不可转赠、不可兑换真实货币；M5 不新增任何 HP 扣除 / 转移 / 兑换接口。
3. **无假数据**：不展示虚假用户、虚假排名、虚假在线人数、机器人账号或占位分数；空态显示 0 / 空列表。
4. **默认关闭**：所有 M5 新表、新接口、新入口受 `v11.*` 功能开关控制，默认 `enabled=false`；关闭时后端返回 `403 FEATURE_DISABLED`、前端不渲染入口且不发业务请求。
5. **隐私最小化**：接口不返回 `telegramId`、完整 `username`、`serverSeed` 等敏感字段；榜单默认不展示，用户主动开启后才可见。
6. **商业化与第三方**：M4-B20（会员/订阅/广告）、M4-B21（第三方游戏接入）、M4-F11、M4-A05 保持独立队列，必须**创始人书面批准 + 法务/平台政策审核**，不进入 M5。
7. **不做事项（M5 范围外）**：
   - 付费赛季 / 付费通行证 / 赛季订阅；
   - 任何广告 SDK、第三方统计或外部脚本；
   - 站内即时聊天 / 私信 / 用户生成内容（通知保持模板化）；
   - 榜单排名奖励（避免类竞赛激励，M5 榜单仅展示）；
   - 正式域名 / 生产数据库 / Bot Token 重置（属发布门禁，见 §9.4，获批后按 OPS 流程执行）。

---

## 3. 版本切片总览与隔离原则

| 切片 | 内容 | 主要 Flag（默认 false） | 独立验收 |
| --- | --- | --- | --- |
| **M5.0 共用基础** | 迁移 `0021_v11_retention.sql`、flag 种子、shared-types 契约与错误码、i18n 底座、质量门禁脚本 | 全部 `v11.*` | M5-A01 |
| **M5.1 免费赛季 + 7 日连签** | 赛季任务/领取、连签状态与签到扩展、赛季页、连签日历 | `v11.seasons`、`v11.streak` | M5-A02 |
| **M5.2 真实榜单 + 今日精选** | 好友/团队周榜、隐私开关、榜单页、今日精选轮换与首局额外奖励 | `v11.leaderboard`、`v11.featured` | M5-A03 |
| **M5.3 收藏 / 通知偏好 / 后台运营** | 收藏聚合与页面、通知分类偏好、后台赛季管理、工厂模板扩展（P1 可选） | `v11.collection`、`v11.notify_prefs`、`v11.seasons` | M5-A04 |
| **M5.4 质量收尾与发布申请** | 可访问性/弱网、DSH 只读指标扩展、全量独立验收与 V1.1 上线申请 | — | M5-A05 |

**切片铁律（沿用 M4）**：
1. 每个切片独立验收；前一未通过不阻断已上线版本；全部新能力默认关闭、不影响 V1.0 现有行为。
2. 新表迁移只追加（`0021` 起），幂等重复执行；不改既有表语义（仅在必要时追加可空列或新表）。
3. 时间口径统一 `Asia/Phnom_Penh`（UTC+7，自然日 00:00 切日）。
4. 新数值一律采用**保守值**（见 §4），不引入通胀型奖励；所有奖励固定、上限明确、幂等键唯一。

---

## 4. 数值与奖励表（保守值，全部固定）

### 4.1 赛季（`v11.seasons`）

- **周期**：14 天一个赛季；`starts_at` 对齐周一 00:00（`Asia/Phnom_Penh`），`ends_at` 为次周周一 00:00 后第 14 天 00:00；同一时间**最多 1 个** `active` 赛季（重叠校验返回 `409 SEASON_OVERLAP`）。
- **状态机**：`draft` → `active` → `ended`；只有 `active` 且 `now ∈ [starts_at, ends_at)` 时可推进进度与领取。
- **进度来源（只读派生，不存进度计数器）**：由真实事实表实时聚合（`game_rounds`、`point_ledger`、`user_puzzle_attempts`/解谜成功记录、`duels` 揭示记录、团队/闯关/宝箱领取与开箱记录），不写冗余计数，避免漂移。
- **种子任务模板（7 条，均为固定 HP/XP 奖励，无装饰奖励）**：

| code | 任务（zh / en 文案由 i18n 提供） | 指标（派生自真实事实） | 目标 | 奖励 |
| --- | --- | --- | --- | --- |
| `s_play_5` | 赛季内完成 5 次免费挑战 | 赛季窗口内已结算 `game_rounds` 局数 | 5 | +3 HP / +6 XP |
| `s_play_15` | 赛季内完成 15 次免费挑战 | 同上 | 15 | +5 HP / +10 XP |
| `s_signin_3` | 赛季内完成 3 天每日签到 | 赛季窗口内 `daily_signin` 领取天数（按日去重） | 3 | +2 HP / +4 XP |
| `s_puzzle_1` | 赛季内解开 1 道每日哈希解谜 | 赛季窗口内解谜成功记录数 | 1 | +3 HP / +6 XP |
| `s_duel_1` | 赛季内完成 1 局好友对战揭示 | 赛季窗口内 `revealed` 且有参与奖励的好友对战数 | 1 | +3 HP / +6 XP |
| `s_explore_1` | 赛季内参与 1 次团队/闯关/宝箱 | 赛季窗口内团队领取、闯关挑战结算或宝箱开启任一记录 | 1 | +3 HP / +6 XP |
| `s_play_25` | 赛季内累计完成 25 次免费挑战 | 同 `s_play_5` | 25 | +6 HP / +12 XP |

- **赛季奖励上限**：单赛季单人全部任务合计 **≤ 25 HP / 50 XP**（约 1.8 HP/天），显著低于既有每日任务与挑战奖励总量；**无排名奖励、无装饰奖励、无付费解锁**。
- **领取幂等**：账本幂等键 `season:<season_code>:<task_code>:<uid>:HP` 与 `...:XP`；唯一约束 + 用户行锁，并发仅 1 次成功；重复领取返回 `409 SEASON_ALREADY_CLAIMED`。
- **领取前置**：`progress >= target`，否则 `409 SEASON_TASK_NOT_COMPLETED`；赛季不在窗口内返回 `403 SEASON_ENDED`；赛季不存在 `404 SEASON_NOT_FOUND`；任务不存在 `404 SEASON_TASK_NOT_FOUND`。
- **后台配置上限（强制校验）**：每赛季任务数 1–10；单任务奖励 `1 ≤ rewardHp ≤ 20`、`1 ≤ rewardXp ≤ 40`；赛季时长 3–60 天；`ends_at > starts_at`；未知指标/脚本/多余字段 `.strict()` 拒绝返回 `400 VALIDATION_ERROR`；后台不能改用户积分/单局结果/账本。

### 4.2 7 日连签（`v11.streak`）

- **不新增独立领取路径**：仍由既有 `POST /api/tasks/daily_signin/claim` 触发（唯一签到入口，天然避免重复发奖）；`v11.streak` 开启时在同事务内推进连签。
- **基础奖励不变**：每日签到基础奖励保持现状（+2 HP / +10 XP，幂等账本沿用原 `daily_signin` 规则）。
- **连签额外奖励（保守）**：第 7 天（连续签到第 7 日）额外发放 **+3 HP / +6 XP**，幂等键 `streak7:<cycle_start_date>:<uid>:HP|XP`；第 1–6 天无额外奖励；7 日为一个循环，第 8 天起进入下一循环第 1 天。
- **断签规则**：若上次签到日期不是「昨天」（`Asia/Phnom_Penh`），`currentStreak` 重置为 1；`longestStreak` 只增不减。
- **状态口径**：`GET /api/streak` 返回 `{ currentStreak, longestStreak, cycleDay(1–7), claimedToday, lastClaimDate, nextBonusDay: 7 }`；未开启 flag 返回 `403 FEATURE_DISABLED`。
- **响应扩展（增量、向后兼容）**：`daily_signin` claim 响应在 `v11.streak` 开启时追加 `streak: { currentStreak, cycleDay, bonusGranted: boolean, bonusHp, bonusXp }`；关闭时响应与 V1.0 完全一致。
- **奖励上限**：连签额外奖励每 7 天最多 **+3 HP / +6 XP**（平均 <0.5 HP/天）。

### 4.3 今日精选（`v11.featured`）

- **确定性轮换**：按 `Asia/Phnom_Penh` 自然日 `date` 计算 `sha256("featured:<date>")`，取首字节对「当前可玩游戏列表（`isGamePlayable` 且已结算可用）」长度取模；同一天所有实例结果一致，跨日自动切换，无随机性、无概率语义。
- **额外奖励（保守）**：当日首次完成精选玩法并结算的轮次，额外发放 **+1 HP / +2 XP**（与既有 `game_complete` 同量级），幂等键 `featured:<date>:<uid>:HP|XP`，每用户每日最多 1 次。
- **不改变结算**：不改 `game-engine` 的 roll/命中/承诺-揭示/复算逻辑，不改变既有 `game_complete` 日限；额外奖励仅是对真实已结算轮次的后置固定加分。
- **接口**：`GET /api/featured/today` 返回 `{ date, gameCode, bonusHp: 1, bonusXp: 2, completedToday }`；无可用游戏或 flag 关闭时 `gameCode: null` / `403 FEATURE_DISABLED`。

### 4.4 真实榜单与隐私（`v11.leaderboard`）

- **周期**：周榜，`Asia/Phnom_Penh` 周一 00:00 至周日 24:00。
- **指标**：本周内 `point_ledger` 中 `currency = 'XP' AND delta > 0 AND reason <> 'admin_adjust'` 的 `SUM(delta)`（真实入账才计入，管理员手工调整不计入）；同分并列规则：先达到该分数者在前（该分数最早入账时间升序），再按 `userId` 升序。
- **范围**：
  - `scope=friends`：绑定到我的好友（`invite_bindings.inviter_id = 我`）+ 我本人；
  - `scope=team`：与我同队的成员（`team_members`）+ 我本人；未入队时仅我本人（`items` 仅自己，前端显示引导）。
- **隐私（默认关闭）**：`user_privacy_settings.leaderboard_opt_in` 默认 `false`；未开启的用户不会出现在他人的榜单结果中（本人始终可见自己的排名与分数）。不返回 `telegramId`、`username`；展示名规则：`nickname` 优先，否则 `displayName`，均无则 `玩家`。
- **返回上限**：Top 50 + 我的排名（若在 50 名外单独给出 `me.rank`）；`total` 为参与该榜（opt-in 且范围匹配）的真实人数。
- **无奖励**：榜单不发放任何 HP/XP/装饰，不设“冲榜奖励”。
- **性能**：查询走既有账本索引并新增 `point_ledger(user_id, currency, created_at)` 部分/组合索引（如无覆盖）；同一用户 60 秒结果可在进程内短缓存（只缓存已计算分页结果，不缓存假数据）。

### 4.5 收藏（`v11.collection`）

- 只读聚合：已获得成就、已拥有内置装饰（来自既有 `user_cosmetics`）、已通关关卡数、历史已领取赛季任务数（仅计数，不新增可交易物、不发奖励、不生成新装饰）。

### 4.6 通知偏好（`v11.notify_prefs`）

- 分类：`task`（任务/奖励）、`social`（好友/对战/团队）、`season`（赛季/精选）、`system`（系统/客服/安全）。默认全部开启；`system` 固定开启不可关闭。
- 生效点：后端**创建站内通知时**按用户偏好过滤（不写库、不推送）；既有总开关 `notify_opt_in` 语义不变（关闭则全部站内通知仍按原逻辑处理）。
- 不新增 Bot 私信；不做免打扰时段（列为 backlog，不在 M5 范围）。

### 4.7 奖励总量核对（单人 / 14 天，上限）

| 来源 | 14 天最多 |
| --- | --- |
| 赛季 7 任务 | 25 HP / 50 XP |
| 连签额外（每 7 天 +3/+6） | 6 HP / 12 XP |
| 今日精选（每日 +1/+2） | 14 HP / 28 XP |
| **M5 新增合计** | **≤ 45 HP / 90 XP**（约 3.2 HP/天，与现有每日任务同量级，保守可控） |

---

## 5. 跨切片共用基础

### 5.1 迁移 `0021_v11_retention.sql`（只追加、幂等）

| 表 | 关键列 | 约束/说明 |
| --- | --- | --- |
| `seasons` | `id`, `code` UNIQUE, `name`, `starts_at`, `ends_at`, `status` (`draft`/`active`/`ended`), `created_by`, `created_at`, `updated_at` | CHECK `ends_at > starts_at`；服务层校验时长 3–60 天与唯一 active |
| `season_tasks` | `id`, `season_id` FK, `code`, `metric`（枚举：`game_rounds`/`daily_signin`/`puzzle_solved`/`duel_revealed`/`explore_activity`）, `target`, `reward_hp`, `reward_xp`, `sort_order` | UNIQUE(`season_id`,`code`)；CHECK target 1–100、reward_hp 1–20、reward_xp 1–40 |
| `user_season_claims` | `user_id`, `season_id`, `task_id`, `claimed_at` | PK(`user_id`,`task_id`)；仅追加（触发器禁止 UPDATE/DELETE） |
| `user_streaks` | `user_id` PK, `current_streak` DEFAULT 0, `longest_streak` DEFAULT 0, `last_claim_date` DATE, `updated_at` | CHECK `current_streak >= 0`、`longest_streak >= current_streak` |
| `user_privacy_settings` | `user_id` PK, `leaderboard_opt_in` BOOLEAN NOT NULL DEFAULT false, `updated_at` | 默认关闭 |
| `user_notification_prefs` | `user_id` PK, `task_enabled` DEFAULT true, `social_enabled` DEFAULT true, `season_enabled` DEFAULT true, `system_enabled` DEFAULT true, `updated_at` | `system_enabled` 服务层固定 true |

- 新增索引：`point_ledger(user_id, currency, created_at)`（若已有等价索引则复用并在迁移中 `IF NOT EXISTS`）；`user_season_claims(season_id)`。
- Seed：6 个 flag（`requires_approval=false`，全部 `enabled=false`）：
  `v11.seasons`、`v11.streak`、`v11.leaderboard`、`v11.featured`、`v11.collection`、`v11.notify_prefs`。
- 不新增默认启用数据、不写任何用户假数据。

### 5.2 API 总览（全部受对应 flag 门禁）

| 方法 | 路径 | Flag | 说明 |
| --- | --- | --- | --- |
| GET | `/api/seasons/current` | `v11.seasons` | 当前/最近赛季 + 任务 + 派生进度 + 已领取状态（无赛季返回 `{ season: null }`） |
| GET | `/api/seasons/me` | `v11.seasons` | 我参与过的赛季摘要与已领奖励合计 |
| POST | `/api/seasons/:code/claim` | `v11.seasons` | body `{ taskCode }`；幂等领取 |
| GET | `/api/streak` | `v11.streak` | 连签状态（见 §4.2） |
| POST | `/api/tasks/daily_signin/claim` | 既有 | flag 开时同事务推进连签并扩展响应字段 |
| GET | `/api/leaderboard?scope=friends\|team` | `v11.leaderboard` | 周榜 Top50 + 我的排名 |
| GET / PATCH | `/api/me/privacy` | `v11.leaderboard` | `{ leaderboardOptIn }` |
| GET | `/api/featured/today` | `v11.featured` | 今日精选玩法与是否已完成 |
| GET | `/api/collection` | `v11.collection` | 收藏/徽章墙聚合 |
| GET / PATCH | `/api/me/notification-prefs` | `v11.notify_prefs` | 通知分类偏好 |
| GET / POST / PATCH | `/api/admin/seasons`、`/api/admin/seasons/:id`、`/api/admin/seasons/:id/publish`、`/api/admin/seasons/:id/end` | `v11.seasons` | 后台赛季管理（RBAC + 审计 + 二次确认） |

- 路由限流沿用既有分级限流，并新增（保守）：赛季领取 60/min、`/api/me/privacy` 30/min、`/api/me/notification-prefs` 30/min、`/api/leaderboard` 60/min（按已认证用户）。
- 所有新写接口：`super_admin`/`operator` 可写，`viewer` 只读零写并写 `write_denied` 审计；全部写操作写 `audit_logs`（不含敏感 PII）。
- 错误码新增（并入 shared-types 并补 zh/en 文案）：`SEASON_NOT_FOUND`、`SEASON_ENDED`、`SEASON_OVERLAP`、`SEASON_TASK_NOT_FOUND`、`SEASON_TASK_NOT_COMPLETED`、`SEASON_ALREADY_CLAIMED`、`STREAK_DISABLED`?（统一用 `FEATURE_DISABLED`，不加冗余码）、`LEADERBOARD_SCOPE_INVALID`、`PRIVACY_UPDATE_INVALID`、`FEATURED_UNAVAILABLE`。

### 5.3 前端约定（Aurora v2）

- 全部新页面遵循 `docs/DESIGN_SYSTEM.md`：`PageHeader` 30px/700 + 渐变短横线、`apple-grouped` 分组卡、图标块用既有 `bg-grad-*`、按压 `apple-press`、列表 `stagger-item`、数字 `AnimatedNumber`、进度 `progress`/`ProgressRing`、`prefers-reduced-motion` 降级。
- 新路由全部 `React.lazy` 懒加载：
  - `/season`（`v11.seasons`）
  - `/leaderboard`（`v11.leaderboard`）
  - 收藏页并入「我的」→ `/collection`（`v11.collection`）
  - 后台 `/admin/seasons`（`v11.seasons`）
- 入口显隐：首页/「我的」入口按 `flags.enabled(...)` 渲染；flag 关闭不渲染、不请求。
- i18n：新增 `seasons.*`、`streak.*`、`leaderboard.*`、`featured.*`、`collection.*`、`notifyPrefs.*` 命名空间，zh/en key 全量对齐；禁词 0 命中；文案不出现「赢/输」类判定词。

---

## 6. M5.1 规格：免费赛季 + 7 日连签

### 6.1 赛季页 `/season`
- 顶部分段/头部：赛季名称、状态徽章（进行中/未开始/已结束）、倒计时（`ends_at - now`，到 00:00:00）。
- 赛季进度卡（`hero-card` 或 `apple-grouped`）：已完成任务数 / 总任务数 + 已领奖励合计（真实来自 API）。
- 任务列表：每条 = 图标块 + 名称 + 进度条（`progress`）+ `progress/target` + 奖励胶囊（`+N HP · +N XP`）+ 状态按钮（可领取 → 渐变主按钮；已领取 → `success` 徽章；未达标 → 灰态文本）。领取防双击、成功后刷新进度与顶部 HP/XP（`notifyPointsChanged`）。
- 空态：无进行中赛季展示「暂无进行中的赛季」+ 最近历史赛季；flag 关不渲染页面（受路由守卫/入口控制，直接访问显示未开放说明且零业务请求）。
- 历史：已结束赛季可查看完成任务与奖励合计（只读）。

### 6.2 连签日历
- 触发点：首页成长卡下方连签胶囊（`🔥?` 不使用 emoji，使用 Lucide 图标如 `Flame` + 文案「已连续签到 N 天」）或「任务中心」签到区；点击打开底部 Sheet 7 日日历。
- 7 日格：已领取（success 勾）、今日可领（渐变高亮）、未来（灰）；每格标注基础奖励与第 7 日额外奖励（`+3 HP · +6 XP`）。
- 领取动作复用 `POST /api/tasks/daily_signin/claim`；成功 toast 仍使用既有 `points.reward`；断签提示「连签已重置」；不新增任何扣费/解锁。
- `v11.streak` 关闭时：不显示连签胶囊与日历，既有签到任务行为与 V1.0 完全一致。

### 6.3 验收点（M5-A02）
- 并发领取同一赛季任务仅 1 次入账；重复领取 409；未达标 409；跨窗口 403；未知任务 404。
- 连签：同日重复签到 409；跨日推进；断签重置；第 7 日额外奖励仅 1 次；与 `daily_signin` 不重复发奖。
- Flag 关闭：接口 403 `FEATURE_DISABLED`，首页/我的无入口、无请求；开启后入口与页面出现。
- 390×844 浅/深色：无横向溢出、console error 0、对比度 ≥4.5、i18n 对齐、禁词 0。

---

## 7. M5.2 规格：真实榜单 + 今日精选

### 7.1 榜单页 `/leaderboard`
- 顶部 `PageHeader` + 双 tab 分段控件（好友榜 / 团队榜，复用滑动指示样式）。
- 我的排名固定条（不在 Top50 也展示 `#rank · 分数`）；若未开启隐私展示 → 显示说明卡 + 开关（`PATCH /api/me/privacy`），不展示任何他人姓名。
- 列表行：名次徽章（前 3 名用 gold/warm/cool 渐变圆片，其余中性圆片）+ 展示名 + 分数（`tabular-nums`）；不显示头像 URL（仅内置装饰 key 可映射既有 `CosmeticIcon`）。
- 空态：`items` 仅自己时给出「邀请好友或开启展示」引导；团队榜未入队时给出「去团队挑战」链接。
- 周期说明：展示本周起止时间（`Asia/Phnom_Penh`）与「仅统计真实获得的 XP，不含管理员调整」说明。

### 7.2 今日精选
- 大厅顶部（游戏列表上方）与首页快捷入口区：今日精选卡片（图标随 `GAME_META` 对应玩法、名称、固定奖励说明「今日首次完成 +1 HP · +2 XP」、已完成状态勾）。
- 点击进入对应 `/games/:code`；不改变玩法页逻辑；完成后回到大厅/首页显示已完成（刷新 `GET /api/featured/today` 或监听 `POINTS_CHANGED_EVENT`）。
- 无可用精选时整卡不渲染（不做假入口）。

### 7.3 验收点（M5-A03）
- 榜单与独立 SQL 对账误差 0；`admin_adjust` 不计入；并列规则确定；未 opt-in 用户不出现在他人结果；接口响应不含 `telegramId`/`username`。
- 精选轮换同一天确定性一致、跨日变化；额外奖励并发仅 1 次/日；不改变 `game_rounds` 结算与复算。
- Flag 关闭零请求零入口；390×844 浅/深色通过。

---

## 8. M5.3 规格：收藏 / 通知偏好 / 后台运营 / 模板扩展

### 8.1 收藏页 `/collection`
- 分组卡：成就（按已解锁/未解锁）、装饰（头像/头像框/徽章，复用 `CosmeticIcon`）、赛季（已通关/已领任务计数，若无数据不编造）。
- 只读展示，无交易/赠送入口；收集度 = 已拥有 / 目录总数（来自真实接口）。

### 8.2 通知偏好
- 「我的 → 通知设置」：保留既有通知总开关；下方 4 个分类开关（任务/社交/赛季/系统），系统类置灰提示不可关闭；保存调用 `PATCH /api/me/notification-prefs`，失败回滚并 toast 错误码文案。
- 验收：关闭分类后不创建该分类站内通知（后端测试）；既有通知测试不受影响；flag 关闭时 UI 不渲染且不发请求。

### 8.3 后台赛季管理 `/admin/seasons`
- 列表（draft/active/ended 筛选、分页）、创建/编辑草稿（名称、起止时间 UTC+7 展示、任务模板选择/固定奖励在 §4.1 上限内）、发布（二次确认、唯一 active 校验）、结束（二次确认）。
- RBAC：`super_admin`/`operator` 可写，`viewer` 只读零写；全部写操作写审计；无任何修改用户积分/单局结果/账本的能力。
- 统计（真实聚合）：参与人数、任务完成数、领取数。

### 8.4 游戏工厂模板扩展（M5-B11，P1 可选）
- 仅在排期允许时做：为 `game_factory` 新增 1 个白名单模板（建议 `range_split` 的多区间变体或扇区数可配的 `wheel_sector`），复用既有承诺-揭示与 `game-engine` 复算；参数 `.strict()` 校验 + 可达性模拟；发布新模块默认 `enabled=false`；不新增概率玩法、不触碰既有 roll 规则。未完成不阻塞 M5 其他交付。

---

## 9. M5.4 规格：质量收尾与发布

### 9.1 可访问性与弱网（M5-F08）
- 新页面：焦点可见、aria-label/current、触控目标 ≥44px、语义标题层级 h1/h2/h3、揭示动效 reduced-motion 降级。
- 全局：`ErrorBoundary` 兜底（渲染重试按钮，不白屏）、离线/弱网请求失败重试提示复用 `InlineError`、骨架屏一致。
- 自动验收：扩展 `scripts/design-v2-acceptance-browser.ts`（或新增 `scripts/m5-acceptance-browser.ts`）覆盖新路由（`/season`、`/leaderboard`、`/collection`）浅/深色 390×844 对比度 ≥4.5、溢出 0、console error 0。

### 9.2 DSH 只读指标扩展（M5-B12）
- `/api/dsh/status` 追加只读字段：`v11.seasonsActive`（0/1）、`v11.seasonClaims24h`、`v11.streakActiveUsers24h`、`v11.leaderboardOptInCount`；白名单零 PII/密钥；保持 401/403/200/503 语义与既有测试。

### 9.3 交付验收（M5-A05）
- 全量 `pnpm test`、`pnpm typecheck`、`pnpm build` 全绿；独立 PGlite + PostgreSQL 17 双验证；隔离 4010 真实 HTTP 复算/并发/越权/隐私扫描；真实 Chrome 390×844 浅/深色全路由；禁词扫描 web/admin 0 命中。
- 产出《M5 / V1.1 交付验收报告》与《V1.1 上线申请书》（含回滚方案：新 flag 全关即回退到 V1.0 行为；新增表不影响旧表）。

### 9.4 发布前置（M5-OPS02，需创始人书面批准后才执行）
- 承接 V1.0 发布门禁：Telegram 真机端到端验收（M3-A08 / M4-A07 真机，R-23）、Bot Token 重置（R-04）、生产环境各 flag 默认值逐项确认（R-25）、补做 M4-A03（V0.5 独立验收）、文档口径统一（R-24）、生产 PostgreSQL/域名（R03/R04）。
- 未经批准不执行正式发布、切域名、迁库、Token 重置、开关调整。

---

## 10. 新增错误码汇总（草案，待并入 `packages/shared-types`）

| 错误码 | HTTP | 场景 |
| --- | --- | --- |
| `SEASON_NOT_FOUND` | 404 | 指定 season code 不存在 |
| `SEASON_ENDED` | 403 | 赛季未开始/已结束，禁止领取 |
| `SEASON_OVERLAP` | 409 | 发布赛季时与已有 active 赛季时间重叠 |
| `SEASON_TASK_NOT_FOUND` | 404 | 赛季任务 code 不存在 |
| `SEASON_TASK_NOT_COMPLETED` | 409 | 未达标领取 |
| `SEASON_ALREADY_CLAIMED` | 409 | 重复领取 |
| `LEADERBOARD_SCOPE_INVALID` | 400 | scope 非 `friends`/`team` |
| `PRIVACY_UPDATE_INVALID` | 400 | 隐私设置字段非法/多余字段 |
| `FEATURED_UNAVAILABLE` | 404 | 今日无可用精选玩法（前端按空态处理） |

（flag 关闭统一返回既有 `403 FEATURE_DISABLED`；未登录 `401`；权限不足 `403 FORBIDDEN`。）

---

## 11. 测试与验收基线要求（沿用现有规模并递增）

- 每个新后端模块至少：单测/集成测试（并发幂等、跨日界、flag 门禁、隐私/越权、审计）、与独立 SQL 对账；PGlite 全量 + 隔离 PG17 迁移幂等验证。
- 每个新前端页面至少：flag 关闭零请求、空态 0、错误码文案、防双击、zh/en key 对齐与禁词、390×844 浅/深色无溢出。
- 不删除、不放宽既有 700 项测试；新测试文件命名沿用 `tests/web/v11-*.test.tsx`、`tests/admin/v11-*.test.tsx`、`tests/v11-*.test.ts`。
- 任何新文案上线前跑禁词扫描（中文 10 词 + 英文 odds/bet/deposit/withdraw/prize/bonus 等）。

---

## 12. 待创始人确认事项（已按保守值给出默认）

| # | 事项 | 默认保守方案 |
| --- | --- | --- |
| 1 | M5 是否启动及与 V1.0 发布门禁关系 | 并行隔离开发，flag 全默认关闭，不影响内测站；发布门禁仍为正式上线前提 |
| 2 | 赛季周期与奖励数值 | 14 天/赛季；7 任务总奖励 ≤25 HP / 50 XP；单任务上限 20 HP / 40 XP |
| 3 | 连签规则 | 复用每日签到入口；仅第 7 日额外 +3 HP / +6 XP；断签重置 |
| 4 | 今日精选 | 按日期确定性轮换；每日首次完成 +1 HP / +2 XP |
| 5 | 榜单隐私与奖励 | 默认 opt-in 关闭；周榜 XP；Top50 + 我的排名；无排名奖励 |
| 6 | 收藏与通知偏好 | 收藏只读聚合；通知 3 类可关 + 系统类固定开启；不做免打扰时段 |

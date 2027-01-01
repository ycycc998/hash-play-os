# M5_TASKS · V1.1「免费赛季 · 真实榜单 · 连签留存」任务拆分清单

> 对应规格：[M5_SPEC.md](M5_SPEC.md)
> 角色：`Agent 01`（后端 + 引擎 + 数据库）、`Agent 02`（前端 + 后台）、`Agent 03`（独立验收）、`ALMA`（调度/ops）
> **状态说明**：本表为规划清单（待派工，未开工），不替代 `docs/TASKS.md`；进入 M5 实施后按切片迁入 `docs/TASKS.md` 执行跟踪。
> 基线：M4 / V1.0（迁移 `0020`、flags 23、tests 700/700、Aurora v2 设计系统）；M5 新迁移从 `0021` 起。
>
> **切片铁律**：
> 1. **每个切片独立验收**：M5.0 → M5.1 → M5.2 → M5.3 → M5.4 逐切片闭环，前一未通过不阻断已上线版本。
> 2. **功能开关默认关闭**：所有新表/路由/入口受 `feature_flags` 控制（`v11.*` 默认 `enabled=false`）；关闭时后端 `403 FEATURE_DISABLED`、前端隐藏入口且不发业务请求。
> 3. **保守数值**（见 M5_SPEC §4）：赛季 14 天、7 任务合计 ≤25 HP / 50 XP；连签仅第 7 日额外 +3 HP / +6 XP；今日精选 +1 HP / +2 XP 每日 1 次；榜单无奖励、默认 opt-in 关闭；M5 新增奖励上限 ≤45 HP / 90 XP 每人每 14 天。
> 4. **红线不变**：无真实资金/投注/赔率/充值/提现/返现/可交易奖励；无假数据/机器人；无付费赛季/通行证；无广告或第三方 SDK；商业化（M4-B20/B21/F11/A05）需创始人书面批准 + 法务/平台政策审核，不进入 M5。

---

## 0. 共用基础 M5.0（率先落地，默认全关）

| ID | 任务 | 负责角色 | 前置依赖 | 优先级 | 是否需创始人批准 | 验收标准 |
| --- | --- | --- | --- | --- | --- | --- |
| M5-B01 | 迁移 `0021_v11_retention.sql`：`seasons`、`season_tasks`、`user_season_claims`（只追加触发器）、`user_streaks`、`user_privacy_settings`、`user_notification_prefs` + 索引（`point_ledger(user_id,currency,created_at)` IF NOT EXISTS）+ 6 个 `v11.*` flag 种子（默认 false，`requires_approval=false`） | Agent 01 | M4 基线 | P0 | 否（flag 默认关） | 迁移幂等重复执行；CHECK/唯一键/触发器完备（target 1–100、reward 1–20/1–40、`ends_at > starts_at`）；`features-api` 迁移计数与 flag 数同步更新；不写任何用户数据 |
| M5-B02 | `packages/shared-types` 契约（赛季/榜单/隐私/精选/连签/收藏/通知偏好 DTO 与 API_PATHS）、新增错误码（`SEASON_NOT_FOUND`/`SEASON_ENDED`/`SEASON_OVERLAP`/`SEASON_TASK_NOT_FOUND`/`SEASON_TASK_NOT_COMPLETED`/`SEASON_ALREADY_CLAIMED`/`LEADERBOARD_SCOPE_INVALID`/`PRIVACY_UPDATE_INVALID`/`FEATURED_UNAVAILABLE`）与 zh/en 错误文案；i18n 新命名空间底座（`seasons.*`/`streak.*`/`leaderboard.*`/`featured.*`/`collection.*`/`notifyPrefs.*`） | Agent 01 / Agent 02 | M5-B01 | P0 | 否 | 类型检查通过；zh/en key 全量对齐；禁词 0 命中；既有测试不受影响 |
| M5-OPS01 | 质量门禁一键脚本：`typecheck` + `test` + `build` + 禁词扫描 + 390×844 浅/深色浏览器验收 + 迁移幂等检查 | ALMA | — | P0 | 否 | 单命令可复现；任一项失败退出非 0；不触碰线上 4000 / `.env` / `.pglite` / 开关 |
| M5-A01 | M5.0 共用基础独立测试：PGlite + PostgreSQL 17 双验证迁移幂等、触发器、错误码 403 隔离、隐私默认值（opt-in=false、通知偏好默认开、system 不可关） | Agent 03 | M5-B01, M5-B02 | P0 | 否 | 双库断言全绿；证据归档 `docs/evidence/m5-a01/` |

---

## 1. M5.1 切片：免费赛季 + 7 日连签（V1.1 核心）

> 独立上线口径：仅免费娱乐与固定 HP/XP 奖励；无排名奖励、无装饰奖励、无付费解锁。

| ID | 任务 | 负责角色 | 前置依赖 | 优先级 | 是否需创始人批准 | 验收标准 |
| --- | --- | --- | --- | --- | --- | --- |
| M5-B03 | 赛季 API：`GET /api/seasons/current`、`GET /api/seasons/me`、`POST /api/seasons/:code/claim`（受 `v11.seasons`；进度由真实事实表只读派生；领取写幂等账本 `season:<code>:<task>:<uid>:HP\|XP` + `user_season_claims`） | Agent 01 | M5-B01, M5-B02 | P0 | 否（flag 默认关） | 并发领取仅 1 次成功；重复 409 `SEASON_ALREADY_CLAIMED`；未达标 409 `SEASON_TASK_NOT_COMPLETED`；窗口外 403 `SEASON_ENDED`；未知 404；跨日界（Asia/Phnom_Penh）正确；进度与独立 SQL 对账误差 0；无任何扣费/解锁字段 |
| M5-B04 | 连签：`GET /api/streak`（受 `v11.streak`）+ 扩展既有 `POST /api/tasks/daily_signin/claim` 同事务推进 `user_streaks` 并在第 7 日额外发放 +3 HP / +6 XP（幂等键 `streak7:<cycle_start_date>:<uid>:HP\|XP`），响应增量追加 `streak` 字段（关闭 flag 时响应与 V1.0 完全一致） | Agent 01 | M5-B01, M5-B02 | P0 | 否 | 同日重复 409；跨日推进；断签重置为 1 且 `longest_streak` 只增不减；第 7 日额外奖励仅 1 次；与 `daily_signin` 不重复发奖；flag 关时既有签到测试全绿 |
| M5-F01 | Mini App 赛季页 `/season`（`React.lazy`）：赛季头/状态/倒计时、进度卡、任务列表（进度条 + 奖励胶囊 + 领取按钮防双击）、空态「暂无进行中的赛季」、历史赛季只读；首页/「我的」入口按 `v11.seasons` 显隐；领奖后刷新顶部 HP/XP | Agent 02 | M5-B03 | P0 | 否 | flag 关零请求零入口；直接访问显示未开放说明且零业务请求；390×844 浅/深色无溢出；Aurora v2 组件规范；zh/en 对齐 |
| M5-F02 | 连签日历组件：首页成长卡下方连签胶囊（`Flame` 图标 + 「已连续签到 N 天」）+ 底部 Sheet 7 日日历（已领/今日可领/未来三态、第 7 日额外奖励标注、断签提示）；领取复用 `daily_signin/claim` | Agent 02 | M5-B04 | P0 | 否 | flag 关不渲染胶囊与日历、既有签到 UI 不变；领取成功刷新数字与日历；防双击；reduced-motion 降级 |
| M5-A02 | M5.1 独立验收：并发幂等、跨日/跨窗口、flag 关闭隔离、奖励总量上限核对（≤25 HP / 50 XP 赛季、≤3 HP / 6 XP 连签额外）、禁词/隐私扫描、真实 Chrome 390×844 浅/深色 | Agent 03 | M5-B03, M5-B04, M5-F01, M5-F02 | P0 | 否 | 全量 test/typecheck/build 绿；隔离 4010 + 临时库 HTTP 断言；证据归档 `docs/evidence/m5-a02/` |

---

## 2. M5.2 切片：真实榜单 + 今日精选

| ID | 任务 | 负责角色 | 前置依赖 | 优先级 | 是否需创始人批准 | 验收标准 |
| --- | --- | --- | --- | --- | --- | --- |
| M5-B05 | 榜单聚合 API：`GET /api/leaderboard?scope=friends\|team`（受 `v11.leaderboard`）：周榜（周一起 UTC+7）sum(`point_ledger.currency=XP AND delta>0 AND reason<>'admin_adjust'`)；好友范围 = 我邀请的好友 + 我；团队范围 = 同队成员 + 我；默认仅 opt-in 用户可见（本人始终可见自己）；Top50 + 我的排名；并列按最早入账时间、userId 升序；60s 进程内短缓存 | Agent 01 | M5-B01, M5-B06 | P0 | 否 | 与独立 SQL 对账误差 0；`admin_adjust` 不计入；未 opt-in 不出现在他人结果；响应零 `telegramId`/`username`；未知 scope 400 `LEADERBOARD_SCOPE_INVALID`；无任何榜单奖励发放 |
| M5-B06 | 隐私设置 API：`GET/PATCH /api/me/privacy`（受 `v11.leaderboard`），`leaderboard_opt_in` 默认 false，`.strict()` 校验，写 `privacy_updated` 审计（不含敏感信息） | Agent 01 | M5-B01 | P0 | 否 | 默认关闭；切换即时生效于榜单查询；多余字段 400；未登录 401 |
| M5-F03 | 榜单页 `/leaderboard`（`React.lazy`）：好友/团队滑动分段、我的排名固定条、Top50 列表（名次渐变圆片 + 展示名 + 分数 `tabular-nums`）、未开启隐私时的引导卡 + 开关（PATCH）、团队未入队引导、周期与口径说明；首页/我的入口按 flag 显隐 | Agent 02 | M5-B05, M5-B06 | P0 | 否 | 未 opt-in 时仅见自己 + 引导；空态合理；flag 关零请求；390×844 浅/深色无溢出；对比度 ≥4.5 |
| M5-B07 | 今日精选 API：`GET /api/featured/today`（受 `v11.featured`）：`sha256("featured:<date>")` 确定性轮换（仅启用且可玩玩法）；当日首次结算该玩法额外 +1 HP / +2 XP（幂等键 `featured:<date>:<uid>:HP\|XP`，每日 1 次）；不改 `game-engine` 与既有结算/日限 | Agent 01 | M5-B01, M5-B02 | P0 | 否 | 同日确定性一致、跨日切换；并发仅 1 次发放；既有 `game_rounds` 结算与复算测试全绿；无可用玩法返回 `gameCode: null` |
| M5-F04 | 「今日精选」卡片：大厅游戏列表上方 + 首页快捷入口区（玩法图标/名称、固定奖励说明、已完成勾）；点击进入 `/games/:code`；无精选时整卡不渲染 | Agent 02 | M5-B07 | P0 | 否 | flag 关零请求零入口；完成后状态刷新；390×844 浅/深色无溢出；不存在假入口 |
| M5-A03 | M5.2 独立验收：榜单对账、隐私扫描（他人看不到未 opt-in 用户）、并列规则、精选轮换确定性、额外奖励并发、flag 隔离、浏览器验收 | Agent 03 | M5-B05..B07, M5-F03, M5-F04 | P0 | 否 | 断言全绿；证据归档 `docs/evidence/m5-a03/` |

---

## 3. M5.3 切片：收藏 / 通知偏好 / 后台运营（+ 工厂模板扩展可选）

| ID | 任务 | 负责角色 | 前置依赖 | 优先级 | 是否需创始人批准 | 验收标准 |
| --- | --- | --- | --- | --- | --- | --- |
| M5-B08 | 收藏聚合 API：`GET /api/collection`（受 `v11.collection`）：只读聚合已获成就、已拥有内置装饰（`user_cosmetics`）、已通关关卡数、历史赛季已领任务计数 | Agent 01 | M5-B01, M5-B03 | P1 | 否 | 只读不写库；不新增可交易物/不发奖励；空数据返回 0/[]；零敏感字段 |
| M5-F05 | 收藏/徽章墙页 `/collection`（入口在「我的」，flag 显隐）：成就、装饰（复用 `CosmeticIcon`）、赛季三组卡片与收集度；无交易/赠送入口 | Agent 02 | M5-B08 | P1 | 否 | flag 关零请求零入口；空态为 0；390×844 浅/深色通过 |
| M5-B09 | 通知偏好 API：`GET/PATCH /api/me/notification-prefs`（受 `v11.notify_prefs`）；后端创建站内通知时按 `task/social/season/system` 偏好过滤（`system` 固定开启不可关）；既有总开关 `notify_opt_in` 语义不变 | Agent 01 | M5-B01 | P1 | 否 | 关闭分类后不创建对应站内通知；系统类不可关（400/忽略并保持 true）；既有通知测试全绿；不新增 Bot 私信 |
| M5-F06 | 「我的 → 通知设置」分类开关 UI：保留既有总开关，新增 4 类开关（系统类置灰说明），保存失败回滚并 toast | Agent 02 | M5-B09 | P1 | 否 | flag 关不渲染且零请求；开关防连点；zh/en 对齐 |
| M5-B10 | 后台赛季管理 API：`GET/POST /api/admin/seasons`、`PATCH /api/admin/seasons/:id`、`POST .../:id/publish`、`POST .../:id/end`（受 `v11.seasons`）：`.strict()` 校验、上限（任务 1–10、单任务 1–20 HP / 1–40 XP、时长 3–60 天、唯一 active → 409 `SEASON_OVERLAP`）、RBAC（super_admin/operator 写，viewer 403 + 审计 `admin.season.write_denied`）、写审计、真实统计（参与/完成/领取） | Agent 01 | M5-B03 | P1 | 否 | viewer 零写；审计不含敏感信息；无修改用户积分/单局结果接口；非法参数 400；幂等发布冲突 409 |
| M5-F07 | 后台赛季页 `/admin/seasons`（`React.lazy`，`v11.seasons` 门禁 + 导航按 flag 显隐）：列表筛选/分页、创建/编辑草稿、发布/结束二次确认、统计展示（零模拟值） | Agent 02 | M5-B10 | P1 | 否 | viewer 只读零写；operator 无发布/结束权限提示（按既有 RBAC 约定）；错误码映射；1440 宽度无溢出 |
| M5-B11 | （P2 可选，不阻塞主线）游戏工厂新增 1 个白名单模板（`range_split` 多区间变体或可配扇区 `wheel_sector`）：`.strict()` 校验 + 1000 样本可达性模拟、复用承诺-揭示与复算、发布模块默认 `enabled=false` | Agent 01 | M5-B01 | P2 | 否（默认停用） | 模拟与复算测试全绿；既有 `game_rounds` 复算不受影响；无新概率/押注语义 |
| M5-A04 | M5.3 独立验收：RBAC/审计/越权、通知过滤、收藏只读、后台校验上限、XSS/纯文本、禁词、全路由浏览器（浅/深色 390×844 + 后台 1440） | Agent 03 | M5-B08..B11, M5-F05..F07 | P1 | 否 | 断言全绿；证据归档 `docs/evidence/m5-a04/` |

---

## 4. M5.4 切片：质量收尾与发布申请

| ID | 任务 | 负责角色 | 前置依赖 | 优先级 | 是否需创始人批准 | 验收标准 |
| --- | --- | --- | --- | --- | --- | --- |
| M5-F08 | 可访问性与弱网：全局 `ErrorBoundary`（重试不白屏）、新页面焦点/aria/触控 ≥44px/标题层级、离线重试复用 `InlineError`、骨架一致；扩展浏览器验收覆盖 `/season`、`/leaderboard`、`/collection`（浅/深色对比度 ≥4.5、溢出 0、console error 0） | Agent 02 | M5-F01, M5-F03, M5-F05 | P0 | 否 | 新路由全部纳入自动验收；reduced-motion 内容可见；证据更新至 `docs/evidence/` |
| M5-B12 | DSH 只读指标扩展：`/api/dsh/status` 追加 `v11.seasonsActive`、`v11.seasonClaims24h`、`v11.streakActiveUsers24h`、`v11.leaderboardOptInCount`（白名单零 PII/密钥）；慢查询日志 | Agent 01 | M5-B03, M5-B05 | P1 | 否 | 401/403/200/503 语义与既有测试不变；响应零敏感字段；字段白名单更新文档 |
| M5-A05 | 全量回归 + 独立验收 + 交付文档：全量 `pnpm test` / `pnpm typecheck` / `pnpm build`、PG17 迁移幂等、隔离 4010 HTTP 断言、禁词/隐私扫描、更新《M5 / V1.1 交付验收报告》与《V1.1 上线申请书》+ 回滚方案（关闭全部 `v11.*` 即回到 V1.0 行为） | Agent 03 | 全部 M5 任务 | P0 | 否（发布需另行批准） | 报告与证据归档；不宣称未执行项通过；未获批准不部署/不改线上开关 |
| M5-OPS02 | 发布前置受控执行（**获批后才做**）：承接 V1.0 门禁——Telegram 真机端到端（M3-A08 / M4-A07 真机，R-23）、Bot Token 重置（R-04）、生产环境各 flag 默认值逐项确认（R-25）、补做 M4-A03（V0.5 独立验收）、文档口径统一（R-24）、生产 PostgreSQL/域名（R03/R04） | ALMA | 创始人书面批准 | P0 | **是** | 按受控流程备份/部署/验证；不擅自改 `.env`/开关/正式环境 |

---

## 5. 任务数量与角色统计

| 角色 | 任务数 | 明细 |
| --- | --- | --- |
| Agent 01（后端/数据库） | 12 | M5-B01–B12 |
| Agent 02（前端/后台） | 8 | M5-F01–F08 |
| Agent 03（独立验收） | 5 | M5-A01–A05 |
| ALMA（ops/门禁） | 2 | M5-OPS01、M5-OPS02 |
| **合计** | **27** | M5.0 4 项 / M5.1 5 项 / M5.2 6 项 / M5.3 8 项 / M5.4 4 项 |

**实施顺序（批次）**：
1. **批次 1**：M5.0 共用基础 + M5.1 赛季/连签 → M5-A01/A02 独立验收 → 默认关闭合入
2. **批次 2**：M5.2 榜单/隐私/今日精选 → M5-A03 独立验收
3. **批次 3**：M5.3 收藏/通知偏好/后台赛季/M5-B11（可选）→ M5-A04 独立验收
4. **批次 4**：M5.4 a11y/弱网 + DSH 扩展 + M5-A05 全量验收 → 《V1.1 上线申请书》→ 待创始人批准后 M5-OPS02

**开工前置（建议并行，不阻塞隔离开发）**：
- V1.0 发布门禁：R-23 真机验收、R-04 Token 重置、R-25 生产 flag 默认值、M4-A03 补做、R-24 文档口径
- 创始人确认：M5 启动范围、§4 保守数值（赛季 14 天 / 连签第 7 日 +3 HP +6 XP / 精选 +1 HP +2 XP / 榜单无奖励默认 opt-in 关闭）

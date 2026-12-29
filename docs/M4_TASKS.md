# M4_TASKS · V0.4 → V1.0 任务拆分清单

> 对应规格：[M4_SPEC.md](file:///Users/herry/Documents/Alma/2026-12-29/chat-my7lbv6b/hash-play-os/docs/M4_SPEC.md)
> 角色：`Agent 01`（后端 + 引擎）、`Agent 02`（前端 + 后台）、`Agent 03`（独立验收）
> **状态说明**：本表为规划清单（待派工），不替代 `docs/TASKS.md`（避免与正在执行的 M3 验收 A07/A08/A09 冲突）；待进入 M4 后按切片迁入执行跟踪。
>
> **切片铁律**：
> 1. **每个切片独立验收**：V0.4 → V0.5 → V1.0 逐切片闭环，前一未通过不阻断已上线版本。
> 2. **功能开关默认关闭**：所有新表/路由/入口均受 `feature_flags` 控制（默认 `enabled=false`），关闭时后端返回 `403 FEATURE_DISABLED`、前端隐藏入口，**未完成不影响已验收版本**。
> 3. **红线不变**：无真钱投注/充值/提现/可交易奖励；无按输赢或下级损失返佣；无可兑现积分；无伪造数据；商业化（会员/订阅/广告）及第三方接入必须 **「需创始人批准 + 法律与平台政策审核后启用，默认关闭」**。

---

## 0. 跨切片共用基础（随 V0.4 率先落地，默认全关）

| ID | 任务 | 负责角色 | 前置依赖 | 优先级 | 是否需创始人批准 | 验收标准 |
| --- | --- | --- | --- | --- | --- | --- |
| M4-B01 | `feature_flags` 迁移（`0003_feature_flags.sql`）、守卫中间件与 `/api/features` + `/api/admin/features` API（含审批门禁与 `super_admin` 审计） | Agent 01 | M3 `A07/A08/A09` 通过 | P0 | 否（审批项开关本身默认关） | 迁移幂等重复执行；`requires_approval=true` 且无审批记录时置 `enabled=true` 返回 `403`；`viewer`/`operator` 写返回 `403` 并写 `audit_logs` |
| M4-B02 | 扩展 `NotificationType` 枚举并修复 `services/notifications.ts` 的 `toNotificationItem` 透传（复用现有 `notifications` 表） | Agent 01 | M4-B01 | P0 | 否 | 既有 `friend_joined`/`system` 兼容；新增 `achievement_unlocked`、`reward_redeemed`、`campaign_notice`、`duel_invite`、`support_reply`、`risk_notice` 正常读写且不发 Bot 私信 |
| M4-B03 | `packages/achievement-engine` 纯 TS 无 IO 成就评估引擎 + 单元测试 | Agent 01 | M4-B01 | P0 | 否 | 零第三方依赖、纯函数评估真实指标；边界/重复触发/空输入测试全绿；`typecheck` 通过 |
| M4-F01 | 前端 `useFeatureFlags()` 钩子与后台功能开关管理页（含「需批准」标识与 `super_admin` 写控制） | Agent 02 | M4-B01 | P0 | 否 | 按 [M4-F01 规格与验收清单](M4_F01_SPEC.md) 完成用户态关闭隔离、后台 RBAC/审批/确认、错误恢复、双语与移动端验收 |
| M4-A01 | 共用基础独立测试（迁移幂等、未批准开关拦截、通知枚举兼容、成就引擎单测） | Agent 03 | M4-B01..B03, M4-F01 | P0 | 否 | PGlite + 独立 PG 双验证通过；审计日志与错误码 assertions 全绿 |

---

## 1. V0.4 切片：更多免费游戏 + 成就 / 头像框 / 徽章 / 内部权益兑换

> **独立上线口径**：仅包含免费娱乐与平台内非现金装饰/权益；所有 Flag 验收通过且经上线确认后可单独发布 V0.4。

| ID | 任务 | 负责角色 | 前置依赖 | 优先级 | 是否需创始人批准 | 验收标准 |
| --- | --- | --- | --- | --- | --- | --- |
| M4-B04 | 扩展 `packages/game-engine` 支持 `hash-color`（4 色）、`lucky-wheel`（8 扇区）、`hash-flip`（正反面）及 `0004` 种子（默认 `enabled=false`） | Agent 01 | M4-B01 | P0 | 否 | `roll % 4` / `roll % 8` / `roll < 5000` 边界与独立 Node crypto 复算全一致；原有 3 款零回归；`game_complete` 日限仍为 5 次 |
| M4-B05 | 成就表（`achievement_definitions` / `user_achievements`）、历史真实数据对齐、`/api/achievements` + `/claim` + 后台启停 API | Agent 01 | M4-B02, M4-B03 | P0 | 否 | 并发领取幂等（第 2 次 409）；GET 对齐事实不写库；发放写 `point_ledger` 与 `achievement_unlocked` 通知 |
| M4-B06 | 头像/头像框/徽章表（`cosmetic_items` / `user_cosmetics` + `users` 可空列）与 `/api/profile/cosmetics`、`PATCH /api/me/cosmetics`、后台管理 API | Agent 01 | M4-B01 | P1 | 否 | 未拥有佩戴返回 `403 COSMETIC_NOT_OWNED`；禁收外部 URL；好友列表返回脱敏装饰键且不含 `telegramId` |
| M4-B07 | 内部权益兑换表（`reward_items` / `reward_redemptions` 只追加触发器）与 `/api/rewards`、`/redeem`、`/history`、后台 CRUD API | Agent 01 | M4-B02, M4-B06 | P0 | 否（上线前确认无实物/卡券） | DB CHECK 锁定 `grant_type ∈ (cosmetic,title,event_pass)`；并发兑换不超卖、HP 不变负、XP 不变；幂等重试不重复扣 HP；直写 UPDATE/DELETE 触发器报错 |
| M4-F02 | Mini App 大厅接入哈希猜色、幸运转盘、哈希翻牌页（复用事前承诺/幂等重试/验证详情/分享卡片） | Agent 02 | M4-B04, M4-F01 | P0 | 否 | 先 GET commitment 再 play；网络重试复原请求体与 key；无赔率/奖金/投注禁用词；390×844 浅深色无溢出 |
| M4-F03 | Mini App 成就页与个人中心头像/头像框/徽章展示及佩戴页（好友列表同步展示对方装饰） | Agent 02 | M4-B05, M4-B06 | P1 | 否 | 仅用白名单内置 SVG；未拥有不可佩戴；成就领取后刷新顶部 HP/XP/徽章；中英双语对齐 |
| M4-F04 | Mini App 内部权益兑换商城与记录页 + 后台成就/装饰/权益管理页（含 RBAC 只读与非现金提示） | Agent 02 | M4-B07 | P0 | 否 | 显式标注「平台内非现金虚拟权益，不可交易/不可退换现金」；二次确认兑换防双击；`viewer` 只读；禁词扫描 0 命中 |
| M4-A02 | V0.4 切片独立验收（新 3 游戏复算、成就/兑换并发幂等、装饰权限、禁词/隐私扫描、4010 隔离浏览器 + 真机抽检） | Agent 03 | M4-B04..B07, M4-F02..F04 | P0 | 否（发布需另行批准） | 独立重跑全量 test/typecheck/build（备份恢复 `dist`）；核验 Flag 关闭态安全隔离；产出 V0.4 验收小节，不含虚假数据 |

---

## 2. V0.5 切片：轻量 CRM / 标签 / 渠道分析 / 活动 / 消息自动化 / 反馈 / 运营统计

> **独立上线口径**：全部受 `v05.*` Feature Flag 控制（默认关闭），全部统计来自真实 DB 聚合；不依赖 V1.0 即可独立上线。

| ID | 任务 | 负责角色 | 前置依赖 | 优先级 | 是否需创始人批准 | 验收标准 |
| --- | --- | --- | --- | --- | --- | --- |
| M4-B08 | 迁移 `0005_v05_crm_ops.sql`：标签/备注、活动/参与、消息模板/发送批次、用户反馈工单、日指标快照表 | Agent 01 | M4-A02 | P1 | 否 | 幂等重复执行；无敏感隐私/支付列；索引覆盖时间与用户筛选 |
| M4-B09 | 轻量 CRM API（`/api/admin/tags`、`PUT /api/admin/users/:id/tags`、备注、按标签/等级筛选） | Agent 01 | M4-B08 | P1 | 否 | 分页筛选准确；无完整 `telegramId` 泄露；`viewer` 403 并审计 |
| M4-B10 | 渠道分析增强与运营统计看板 API（`/api/admin/analytics/channels`、`overview`：DAU/WAU/留存/HP 通胀比） | Agent 01 | M4-B08 | P0 | 否 | 查询时间跨度强制 ≤90 天；与库内原始 SQL 对账误差为 0；空库返回 0/空数组；标注 UTC+7 口径 |
| M4-B11 | 活动配置 API（`/api/campaigns`、`join`、`/api/admin/campaigns`）与消息自动化 API（模板 + 幂等批量写 `notifications`） | Agent 01 | M4-B02, M4-B08 | P1 | 否（商业化活动须审批） | 活动奖励限固定 HP/XP/装饰；过期拒领；推送尊重 `notify_opt_in`、单批 ≤5000、同 `idempotencyKey` 不重复发送 |
| M4-B12 | 用户反馈 API（`POST /api/feedback`、`GET /api/feedback/me`、`/api/admin/feedback` 回复触发 `support_reply` 通知） | Agent 01 | M4-B02, M4-B08 | P1 | 否 | 限流 5 条/小时；内容纯文本存储；跨用户不可读；回复写审计与站内通知 |
| M4-F05 | 后台轻量 CRM 标签/备注 UI + 渠道趋势图与运营统计看板 UI（零模拟值） | Agent 02 | M4-B09, M4-B10 | P0 | 否 | 无数据时清晰显示空态/0；备注表单提示禁填证件/手机号；`viewer` 只读；中英对齐 |
| M4-F06 | Mini App 活动卡片/参与页 + 用户反馈提交/历史页；后台活动配置、消息模板派发与反馈处理页 | Agent 02 | M4-B11, M4-B12 | P1 | 否 | 反馈防 XSS；派发前显示受众人数确认弹窗；活动过期态清晰；390×844 无横向溢出 |
| M4-A03 | V0.5 切片独立验收（SQL 指标对账、标签 RBAC、消息幂等与免打扰、反馈越权/XSS/限流） | Agent 03 | M4-B08..B12, M4-F05..F06 | P0 | 否（发布需另行批准） | 独立复核 0 伪造数据与权限隔离；全量 test/typecheck 通过；产出 V0.5 验收小节 |

---

## 3. V1.0 切片：扩展玩法 + 商业化预留 + 治理/生态 + 性能安全 + 完整交付验收

> **独立上线口径**：扩展玩法与治理能力可按子 Flag 灰度开启；**会员权益、合规订阅服务、广告管理、第三方接入四项一律需创始人书面批准 + 法务与平台政策审核后才允许开启（默认 `enabled=false`）**。

### 3.1 后端与引擎（Agent 01）

| ID | 任务 | 负责角色 | 前置依赖 | 优先级 | 是否需创始人批准 | 验收标准 |
| --- | --- | --- | --- | --- | --- | --- |
| M4-B13 | 迁移 `0006_v10_social_factory.sql` + 哈希赛车（`hash-racing` + `/trace`）与哈希解谜（`hash-puzzle`）API | Agent 01 | M4-A03 | P1 | 否 | 赛车轨迹前后端复算一致；解谜响应不含答案明文且限尝试次数；仅固定 HP/XP |
| M4-B14 | 好友对战（`duel`）API：建房、双 seed 揭示、取消、超时过期与同对手日限 | Agent 01 | M4-B13 | P1 | 否 | 禁自战；并发加入仅 1 人成功；无任何 HP 扣除或输赢转移；揭示结果可独立复算 |
| M4-B15 | 团队挑战（`team-challenge`）、哈希闯关（`hash-stages`）、探索宝箱（`explore-chest`）API | Agent 01 | M4-B13 | P1/P2 | 否（宝箱禁付费开箱） | 单人限 1 队防套利；未通关前关返回 `403 STAGE_LOCKED`；宝箱概率和严格 100% 且冷却/日限行锁强校验；全免费 |
| M4-B16 | 游戏工厂配置器（`game-factory`）草稿/模板校验/发布 API（仅白名单模板，禁任意脚本执行） | Agent 01 | M4-B13 | P2 | 否（发布限 `super_admin`） | 非法脚本/原型污染/非等分参数返回 400；发布生成不可变 `game_rule_versions` 且不影响历史局复算 |
| M4-B17 | 迁移 `0007_v10_governance_monetization.sql` + 客服中心多轮工单 API（演进自 V0.5 反馈表） | Agent 01 | M4-B12 | P1 | 否 | 跨用户 403/404；关闭工单拒收消息（409）；回复写 `support_reply` 通知与审计 |
| M4-B18 | 风控审计 API（`risk_rules` / `risk_alerts` 自动识别高频邀请/冲突/异常尝试，默认仅告警不自动封禁） | Agent 01 | M4-B17 | P0 | 否 | 合成异常事件真实触发告警；处置写 `audit_logs`；无多余隐私指纹；`viewer` 只读 |
| M4-B19 | DSH 只读监控接口 `GET /api/dsh/status`（`DSH_READONLY_TOKEN` + 进程内滑窗延迟/5xx + 迁移动态）+ `GET /api/status` 可选兼容字段 | Agent 01 | M4-B01, M4-B18 | P0 | 否（上线前配只读 token） | 无/错 token 返回 401；响应不含密钥/PII/`serverSeed`；DB 异常返回 503；指标均为真实采样 |
| M4-B20 | 会员权益（`membership`）、合规订阅（`subscription`）、广告管理（`ads`）框架与默认关门禁 API | Agent 01 | M4-B01, M4-B17 | P2 | **是（需批准 + 法务与平台政策审核，默认关闭）** | 未批准/Flag 关闭时所有接口返回 `403`；不接真实支付 SDK/扣款密钥；会员权益不影响游戏 `deriveRoll`/`evaluate` |
| M4-B21 | 第三方游戏接入规范落地骨架（`third_party_apps` / 一次性票据 / HMAC 回调限额，严禁资金/扣分） | Agent 01 | M4-B01, M4-B17 | P2 | **是（需批准 + 供应商安全/合规审核，默认关闭）** | 非白名单 origin 拒绝；错签/过期票据 401；单应用日发 HP 封顶；无扣分/提现接口 |
| M4-B22 | 安全与性能后端专项：查询索引优化、游标分页可选方案、过期 `sessions` 清理脚本、路由分级限流、CSP 收口、补齐 M2 `verify` 篡改 false 分支集成测试 | Agent 01 | M4-B18, M4-B19 | P0 | 否（若购新资源另批） | 100 并发压测错误率 `<0.5%`、P95 `<200ms`；`pnpm audit --prod` 高危/严重 0；M2 篡改用例全绿 |

### 3.2 前端与后台（Agent 02）

| ID | 任务 | 负责角色 | 前置依赖 | 优先级 | 是否需创始人批准 | 验收标准 |
| --- | --- | --- | --- | --- | --- | --- |
| M4-F07 | Mini App 哈希赛车（含低端降级进度条）、哈希解谜、好友对战页 | Agent 02 | M4-B13, M4-B14 | P1 | 否 | 动画结果与服务端一致；对战无任何赌注/转账文案；支持复算链接与中英双语 |
| M4-F08 | Mini App 团队挑战、哈希闯关、探索宝箱页（公开概率表与免费提示） | Agent 02 | M4-B15 | P1/P2 | 否 | 宝箱展示 100% 公开概率与冷却倒计时；明确无付费开箱入口；390×844 无溢出 |
| M4-F09 | 后台游戏工厂配置器 UI（模板表单、校验预览、仅 `super_admin` 可发布） | Agent 02 | M4-B16 | P2 | 否 | 无脚本输入框；发布前二次确认；`operator`/`viewer` 不可发布 |
| M4-F10 | Mini App 客服多轮工单 + FAQ 页；后台客服工作台与风控告警处置页 | Agent 02 | M4-B17, M4-B18 | P0 | 否 | 纯文本渲染防 XSS；告警处置留原因；`viewer` 只读；中英 key 对齐 |
| M4-F11 | 后台会员/订阅/广告/第三方接入占位与受控开关页（未批准时仅展示「需审批，默认关闭」，不加载任何外部 SDK） | Agent 02 | M4-B20, M4-B21 | P2 | **是（需批准 + 法务与平台政策审核，默认关闭）** | Flag 关闭时 Mini App 零商业化/广告容器与第三方脚本；后台清晰标识审批状态 |
| M4-F12 | 前端性能优化：路由级懒加载代码分割（消除 Vite >500 kB chunk 提醒）、首屏体积检查与暗色/浅色视觉回归 | Agent 02 | M4-F07..F11 | P0 | 否 | `pnpm build` 无 >500 kB 主包警告；390×844 浅深色横向溢出 0、console error 0 |

### 3.3 独立验收与发布门禁（Agent 03）

| ID | 任务 | 负责角色 | 前置依赖 | 优先级 | 是否需创始人批准 | 验收标准 |
| --- | --- | --- | --- | --- | --- | --- |
| M4-A04 | V1.0 扩展玩法、客服与风控独立验收（并发/复算/越权/XSS/禁词扫描） | Agent 03 | M4-B13..B18, M4-F07..F10 | P0 | 否 | 全量自动化测试与隔离浏览器验收通过；缺陷闭环或明确列阻塞 |
| M4-A05 | 商业化默认关闭与第三方安全红线审查（未获批时所有入口/SDK/API 必须关闭与 403） | Agent 03 | M4-B20, M4-B21, M4-F11 | P0 | **是（审查结论呈创始人）** | 实测未批准 Flag 全为 `false`；零真实支付密钥/外部广告 SDK；许可证与依赖审计更新 |
| M4-A06 | DSH 接口安全核验、性能压测与独立 PostgreSQL 17 备份恢复演练 | Agent 03 | M4-B19, M4-B22, M4-F12 | P0 | 否 | 错 token 401、响应零敏感字段；压测指标达标；`pg_dump`/`psql` 全量恢复后 `/api/health` 200 |
| M4-A07 | V1.0 完整交付验收（Telegram iOS/Android 真机端到端 + 全仓回归 + 红线复核 + 上线申请书） | Agent 03 | M4-A04, M4-A05, M4-A06 | P0 | **是（正式发布与切域名/生产库需创始人批准）** | 真机证据齐全（缺设备标 `BLOCKED`）；全量 test/typecheck/build 全绿；汇总《V1.0 交付验收报告》与回滚方案 |

---

## 4. 任务数量与角色统计

| 切片 | Agent 01 | Agent 02 | Agent 03 | 合计 |
| --- | --- | --- | --- | --- |
| 共用基础 | 3 | 1 | 1 | 5 |
| V0.4 切片 | 4 | 3 | 1 | 8 |
| V0.5 切片 | 5 | 2 | 1 | 8 |
| V1.0 切片 | 10 | 6 | 4 | 20 |
| **总计** | **22** | **12** | **7** | **41** |

> 需创始人批准（商业化/第三方/正式发布）：`M4-B20`、`M4-B21`、`M4-F11`、`M4-A05`、`M4-A07`（以及所有切片的实际生产上线动作）。

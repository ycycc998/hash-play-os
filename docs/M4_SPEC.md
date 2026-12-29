# M4_SPEC · V0.4 → V1.0 产品与技术规格

> 角色：产品 + 技术规格（Agent 01 / 02 / 03 上游契约）
> 范围：仅规格文档，不改代码、不装依赖、不触碰运行中服务（v0.2.0 / 4000 / `.pglite` / `@hashtoy_bot`）。
> 状态：草案（前置为 M3 独立验收 A07 / A08 / A09 收口）。所有 M4 新能力**默认通过 Feature Flag 关闭**，未完成不影响已验收版本。

---

## 1. 全局红线（永久「不做」清单）

1. **严禁真实资金链路**：不做真实资金投注、充值、提现、法币/加密货币钱包、支付通道（未经独立审批）、可交易或可兑现奖励。
2. **严禁涉赌佣金**：不得根据游戏输赢、命中率或下级用户损失计算佣金、返利或分层抽成。
3. **严禁可兑现积分**：HP 仅为平台内部非现金娱乐权益积分，不可转赠、不可交易、不可兑换现金或实物变现；XP 只增不减。
4. **严禁伪造数据**：所有在线人数、活动参与、渠道统计、排行榜、告警、DSH 监控值必须源自真实数据库查询；无数据返回 `0` / `[]` / `null`。
5. **商业化审批门禁**：会员权益、合规订阅服务、广告管理一律标记 **「需创始人批准 + 法律与平台政策审核后启用，默认关闭」**。未获书面批准及法务审核前，Feature Flag 必须为 `false`，前端不得暴露购买/广告位入口，后端拒绝写入/启用并返回 `403`。
6. **架构边界**：延续模块化单体 + Drizzle ORM + PostgreSQL 17（本地/测试 PGlite 同 SQL）+ 现有鉴权与 RBAC，不无故引入微服务、K8s 或外部重型队列。
7. **隐私与安全**：管理端仅返回掩码 `telegramId`（`12****89`）；pending `serverSeed` 永不返回 API 或写入日志；第三方接入绝不透传原始 `initData`、会话 token 或他人隐私。

---

## 2. 版本切片总览与隔离原则

- **V0.4（更多免费游戏 + 成就/徽章/头像框/内部权益兑换）**：扩充可验证免费小游戏、成长收藏与纯内部 HP 权益兑换，提升留存。
- **V0.5（轻量 CRM / 运营增长闭环）**：用户标签、渠道分析增强、活动配置、消息自动化（复用 `notifications`）、用户反馈、运营统计看板。
- **V1.0（完整版：扩展玩法 + 商业化预留 + 治理/生态 + 性能安全 + 完整交付验收）**：社交/闯关/解谜/工厂配置器玩法，受控商业化框架（默认关），客服/风控/DSH/第三方规范，安全压测与完整交付验收。

**隔离原则**：每个切片独立迁移 SQL、独立 Feature Flag、独立验收报告；未开启 Flag 时路由返回 `403 FEATURE_DISABLED` 或对前端隐藏入口，不影响 M1–M3 及上一已验收切片。

---

## 3. 跨切片共用基础

### 3.1 功能开关（Feature Flags）
- **迁移草案**：`0003_feature_flags.sql`（幂等）。
- **表草案 `feature_flags`**：
  - `key` text PK（如 `v04.games.extra`、`v04.achievements`、`v04.cosmetics`、`v04.rewards_redeem`、`v05.crm`、`v05.campaigns`、`v05.feedback`、`v10.games.racing`、`v10.games.duel`、`v10.games.team`、`v10.games.puzzle`、`v10.games.stages`、`v10.games.chest`、`v10.factory`、`v10.membership`、`v10.subscription`、`v10.ads`、`v10.support`、`v10.risk`、`v10.dsh_status`、`v10.third_party`）
  - `enabled` boolean NOT NULL DEFAULT `false`
  - `requires_approval` boolean NOT NULL DEFAULT `false`（商业化/敏感能力置 `true`）
  - `approved_at` timestamptz NULL、`approved_by` text NULL、`approval_note` text NULL
  - `description` text NOT NULL、`rollout_percent` integer NOT NULL DEFAULT `0`（0–100，预留灰度）、`updated_at` timestamptz NOT NULL DEFAULT `now()`
- **API 草案**：
  - `GET /api/features`（用户态或公开精简视图）：返回 `{ flags: Record<string, boolean> }`，仅含客户端可见开关，不暴露审批备注。
  - `GET /api/admin/features`（全管理员）：返回完整定义、审批状态、更新时间。
  - `PATCH /api/admin/features/:key`（仅 `super_admin`；`viewer`/`operator` 403 并审计）：`{ enabled, rolloutPercent?, approvalNote? }`。若 `requires_approval = true` 且 `approved_at IS NULL`，置 `enabled=true` 返回 `403 FORBIDDEN`（须先经创始人批准并写入审批记录）；写 `audit_logs`（`admin.feature.updated` / `admin.feature.write_denied`）。
- **错误码**：`FEATURE_DISABLED` (403)、`FEATURE_FLAG_NOT_FOUND` (404)、`ADMIN_FORBIDDEN` (403)。

### 3.2 成就引擎（纯 TS 无 IO）
- **位置建议**：复用 `packages/point-engine` 风格，新增轻量无依赖包 `packages/achievement-engine`（或先作为 `packages/point-engine/src/achievements.ts` 子模块；推荐独立小包 `packages/achievement-engine` 以隔离测试与职责，零第三方依赖）。
- **职责**：纯函数评估用户真实聚合事实（`roundsCount`、`inviteCount`、`level`、`streakDays`、`distinctGamesPlayed`、`puzzleSolvedCount`），输出新解锁的成就 code 与幂等奖励清单；不含 IO/DB/随机数。
- **周期口径**：沿用 D-30（`Asia/Phnom_Penh` UTC+7）。

### 3.3 活动配置（Campaigns）
- **表草案**：`campaigns`（`id` uuid PK、`code` unique、`title_key`、`description_key`、`type` ∈ `notice|task_boost|checkin_event|challenge_event`、`rules_json`、`start_at`、`end_at`、`status` ∈ `draft|active|paused|ended`、`created_by`、`updated_at`）与 `campaign_participations`（`(campaign_id, user_id)` PK、`progress`、`reward_claimed_at`、`joined_at`）。
- **约束**：活动奖励只能发固定 HP / XP / 徽章 / 头像框，严禁现金或按输赢返佣；无 `active` 审批不得上线商业化活动。

### 3.4 消息中心（复用现有 `notifications` 表）
- **现状核对**：`database/src/schema.ts` 已有 `notifications(id, user_id, type, data, read_at, created_at)`；但 `apps/api/src/services/notifications.ts` 当前把非 `'system'` 的 `type` 一律归一为 `'friend_joined'`。
- **演进方案**：**不新建消息主表**，复用 `notifications`，在 `shared-types` 将 `NotificationType` 扩展为：
  `friend_joined | system | achievement_unlocked | reward_redeemed | campaign_notice | duel_invite | support_reply | risk_notice`
  同时修复 `toNotificationItem` 保留合法枚举值；新增可选 `notification_rules` 表（V0.5）存自动化触发模板，写入时仍落入 `notifications`，遵守 `users.notify_opt_in`（系统安全/风控/客服回复可豁免营销开关）。继续严守 D-07：**不通过 Bot 发好友动态私信**。

### 3.5 DSH 只读监控接口方案对比与建议
- **选项 A**：仅扩展现有 `GET /api/status`（公开免鉴权）。
  - *缺点*：功能开关状态、延迟/错误率、告警计数、迁移版本等运维指标暴露在公网无鉴权端点会扩大信息泄露面，且容易破坏 DSH 旧消费方 schema。
- **选项 B（推荐）**：**保持 `GET /api/status` 轻量公开与向后兼容**（仅可选补充 `schemaVersion`、`featureFlagsEnabledCount` 两个聚合数），**新增 `GET /api/dsh/status`（受 Feature Flag `v10.dsh_status` 与独立只读 `DSH_READONLY_TOKEN` 鉴权控制，默认关闭）**。详见第 6.13 节。

---

## 4. V0.4 切片规格：免费新游戏 + 成就 / 头像框 / 徽章 / 内部权益兑换

> **原则**：零现金属性、全部受 Feature Flag 控制（默认 `false`）、游戏结果仅娱乐判定 + 固定 `game_complete`（+1 HP / +2 XP，日限 5 次跨游戏共享，按 `roundId` 幂等）。

### 4.1 V0.4 三款新增免费哈希游戏（复用 `game-engine` / `game_rounds`）
| 项 | 哈希猜色 (`hash-color`) | 幸运转盘 (`lucky-wheel`) | 哈希翻牌 (`hash-flip`) |
| --- | --- | --- | --- |
| 功能描述 | 基于现有承诺-揭示算法猜 4 色 | 基于现有承诺-揭示算法转 8 扇区 | 基于现有承诺-揭示算法猜正反面 |
| 用户价值 | 丰富轻娱乐玩法，提高日留存 | 强视觉反馈免费娱乐转盘 | 极简一击即玩体验 |
| 优先级 | P0 | P0 | P0 |
| 付费/合规 | 免费无资金；不需商业化审批（随 V0.4 上线审批） | 同左；禁作赔率/抽奖变现 | 同左 |
| 依赖现有模块 | `packages/game-engine`、`routes/games.ts`、`services/games.ts`、`game_commitments`、`game_rounds` | 同左 | 同左 |
| 规则推导（v1） | `options: ['red','blue','green','yellow']`；`roll % 4` 映射四色（`10000 % 4 = 0`） | `options: ['s0'..'s7']`；`roll % 8` 映射 8 扇区（`10000 % 8 = 0`） | `options: ['heads','tails']`；`roll < 5000 ? 'heads' : 'tails'` |
| 数据结构草案 | `0004` 向 `game_modules` / `game_rule_versions` 追加 3 条种子（默认 `enabled=false`） | 同左 | 同左 |
| API 草案 | 复用 `GET /api/games`、`GET /api/games/commitment`、`POST /api/games/:code/play`、`GET /api/games/rounds/:id/verify`；扩展 `GameCode` 枚举 | 同左 | 同左 |
| 错误码 | 既有 `GAME_DISABLED` / `COMMITMENT_REQUIRED` / `COMMITMENT_MISMATCH` / `IDEMPOTENCY_CONFLICT` / `VALIDATION_ERROR` | 同左 | 同左 |
| 验收标准 | 1. 复算与 `evaluate` 边界 0/4999/5000/9999 全一致；2. 共享承诺与分游戏 `nonce`；3. `game_complete` 日限仍为 5 次；4. 后台可启停且 `viewer` 只读留审计；5. 前端无赔率/奖金文案 | 同左 | 同左 |
| 风险 | 高频刷 `game_complete` 已由日限 5 兜底；须防止新增 `code` 绕过 `GAME_CODES` 白名单 | 视觉动画不得误导用户以为有现金奖池 | 与 `high-low` 语义相近，需 UI 区分 |

### 4.2 用户成就（`achievements`）
- **功能描述**：按累计真实行为（首次/累计挑战、全游戏打卡、邀请有效好友、连续签到、达成等级）解锁成就并可领取一次性 HP / XP / 徽章奖励。
- **用户价值**：中长期成长目标与荣誉反馈。
- **优先级**：P0。
- **是否涉及付费/合规**：否（免费成长荣誉；默认 Flag 关闭，随 V0.4 验收开启）。
- **依赖现有模块**：`point-engine`、`point_ledger`、`user_task_progress`、`game_rounds`、`invite_bindings`、`notifications`。
- **数据结构草案**（`0004`）：
  - `achievement_definitions`：`code` PK、`name_key`、`description_key`、`metric`（枚举）、`target` int、`reward_hp` int、`reward_xp` int、`reward_badge_code` text NULL、`enabled` bool、`sort_order` int、`updated_at`
  - `user_achievements`：`(user_id, achievement_code)` PK、`progress` int、`unlocked_at` timestamptz NULL、`claimed_at` timestamptz NULL、`updated_at`
- **API 草案**：
  - `GET /api/achievements`（用户）：`{ items: AchievementItem[] }`（含 `progress, target, unlocked, claimed, rewardHp, rewardXp, rewardBadgeCode`）。
  - `POST /api/achievements/:code/claim`（用户）：事务内锁 `users` 行、写 `point_ledger`（幂等 key `ach:<code`>）、授予徽章、发 `achievement_unlocked` 通知 → `{ achievement, points, granted }`。
  - `GET /api/admin/achievements` / `PATCH /api/admin/achievements/:code`（`super_admin`/`operator` 写，审计 `admin.achievement.updated`）。
  - 错误码：`FEATURE_DISABLED`(403)、`ACHIEVEMENT_NOT_FOUND`(404)、`ACHIEVEMENT_NOT_UNLOCKED`(400)、`ACHIEVEMENT_ALREADY_CLAIMED`(409)。
- **验收标准**：1. 历史真实用户读取时按事实表对齐进度且 GET 不写库；2. 并发 claim 仅成功一次（409）；3. 解锁通知尊重 `notify_opt_in`；4. 账本幂等不重发。
- **风险**：聚合查询随 `game_rounds` 增长变慢，需依赖 `(user_id, created_at)` 或增量更新计数器。

### 4.3 头像及头像框（`avatars` / `avatar-frames`）与虚拟徽章（`badges`）
- **功能描述**：提供内置静态/SVG 头像、头像框与虚拟徽章库；支持用户通过等级、成就、内部权益兑换获得并佩戴，在个人中心与好友列表展示（不含上传任意外部图片）。
- **用户价值**：个性化身份与社交荣誉展示。
- **优先级**：P1（基础展示与佩戴 P1，复杂动效 P2）。
- **是否涉及付费/合规**：否（纯平台内非现金装饰；**不可交易、不可转赠、不可变现**）。
- **依赖现有模块**：`users`、`apps/web` 个人中心/好友列表、静态资源托管。
- **数据结构草案**（`0004`）：
  - `cosmetic_items`：`code` PK、`kind` ∈ `avatar|frame|badge`、`name_key`、`asset_key`（内置资源白名单键）、`rarity` ∈ `common|rare|epic`、`obtain_type` ∈ `default|level|achievement|redeem|campaign`、`enabled` bool、`sort_order` int
  - `user_cosmetics`：`(user_id, cosmetic_code)` PK、`source` text、`source_ref` text NULL、`acquired_at` timestamptz
  - `users` 新增可空列：`avatar_code` text、`frame_code` text、`badge_code` text（引用 `cosmetic_items.code`）
- **API 草案**：
  - `GET /api/profile/cosmetics`（用户）：返回可用与已拥有列表及当前佩戴状态。
  - `PATCH /api/me/cosmetics`（用户）：`{ avatarCode?, frameCode?, badgeCode? }`，校验已拥有后更新；传 `null` 卸下。
  - `GET /api/admin/cosmetics` / `PATCH /api/admin/cosmetics/:code`（启停与审计）。
  - 错误码：`FEATURE_DISABLED`(403)、`COSMETIC_NOT_FOUND`(404)、`COSMETIC_NOT_OWNED`(403)、`VALIDATION_ERROR`(400)。
- **验收标准**：1. 未拥有物品无法佩戴（403）；2. 禁收外部 URL 防 XSS/SSRF；3. 好友列表正确返回脱敏对方装饰键（无 `telegramId`）；4. 禁用物品不影响已拥有者回退默认。
- **风险**：前端 SVG 资源体积膨胀；须严格使用白名单内置素材。

### 4.4 内部权益兑换（`rewards-redeem`）
- **功能描述**：允许用户消耗自有 HP 兑换平台内部虚拟权益（头像框、头像、徽章、装饰称号、活动入场券标记），**绝对不包含现金、卡密、实物变现或可转移资产**。
- **用户价值**：赋予 HP 正向消耗出口，形成「任务/娱乐 → HP → 装饰/虚拟权益」闭环。
- **优先级**：P0。
- **是否涉及付费/合规**：不涉及真实资金；但文案须显式标注「仅供平台内非现金虚拟权益，不可交易/不可退换现金」，默认值守开关 `v04.rewards_redeem = false`（需确认不含实物/卡券后启用）。
- **依赖现有模块**：`point-engine`（`applyLedgerDelta`）、`point_accounts`、`point_ledger`、`user_cosmetics`、`notifications`。
- **数据结构草案**（`0004`）：
  - `reward_items`：`code` PK、`name_key`、`description_key`、`cost_hp` int CHECK (`cost_hp > 0`)、`grant_type` ∈ `cosmetic|title|event_pass`、`grant_ref` text、`total_stock` int NULL、`remaining_stock` int NULL、`per_user_limit` int NULL、`enabled` bool、`sort_order` int、`updated_at`
  - `reward_redemptions`：`id` uuid PK、`user_id` FK、`reward_code` FK、`cost_hp` int、`idempotency_key` text、`status` ∈ `completed`、`created_at`；唯一索引 `(user_id, idempotency_key)`；触发器禁止 UPDATE/DELETE（只追加）。
- **API 草案**：
  - `GET /api/rewards`（用户）：上架权益列表、剩余库存、个人已兑次数。
  - `POST /api/rewards/:code/redeem`（用户）：`{ idempotencyKey }` → 事务内锁 `users` 行 + 锁 `reward_items` 行 → 校验库存/限购/HP 余额 → 写负向 HP `point_ledger`（不动 XP！）→ 写 `reward_redemptions` → 发放 `user_cosmetics` → 写 `reward_redeemed` 通知 → `{ redemption, points, granted }`。
  - `GET /api/rewards/history?page&pageSize`（用户）：本人兑换记录分页。
  - `GET /api/admin/rewards` / `POST /api/admin/rewards` / `PATCH /api/admin/rewards/:code`（`super_admin`/`operator`，审计 `admin.reward.*`；严禁 `grant_type` 设为 cash/voucher/crypto）。
  - 错误码：`FEATURE_DISABLED`(403)、`REWARD_NOT_FOUND`(404)、`REWARD_DISABLED`(403)、`REWARD_OUT_OF_STOCK`(409)、`REWARD_LIMIT_REACHED`(409)、`INSUFFICIENT_POINTS`(400)、`IDEMPOTENCY_CONFLICT`(409)。
- **验收标准**：1. 并发兑换不超卖、HP 不变负；2. 幂等重试返回原记录不重复扣 HP；3. XP 保持不变；4. 账本与兑换记录均不可改删；5. 全前端禁词扫描无「提现/兑现/现金/卡券」。
- **风险**：库存热行锁争用（V0.4 量级低，行锁足够）；若将来误配实物奖品将越红线，数据库 CHECK 约束锁定 `grant_type` 枚举。

---

## 5. V0.5 切片规格：轻量 CRM 与运营增长工具

> 所有能力受 `v05.*` Feature Flag 控制，默认关闭；统计数据全部真实 SQL 聚合，零模拟值。

| 模块 | 功能描述与用户价值 | 优先级 / 审批 | 依赖模块 | 数据结构草案（`0005`） | API 草案 & 关键字段 / 错误码 | 验收标准 / 风险 |
| --- | --- | --- | --- | --- | --- | --- |
| 轻量 CRM 与用户标签 | 管理员给用户打标签（如 `seed_user`、`active_player`），支持按标签/等级/注册时间筛选与备注（不含敏感隐私）。提升运营分层效率。 | P1 / 否（内部运营） | `admins`、`users`、`audit_logs` | `user_tags`（`code` PK、`label`、`color`）；`user_tag_links`（`(user_id, tag_code)` PK、`created_by`、`created_at`）；`user_notes`（`id`、`user_id`、`admin_id`、`note`、`created_at`） | `GET/POST /api/admin/tags`；`PUT /api/admin/users/:id/tags`（`{ tagCodes }`）；`POST /api/admin/users/:id/notes`；`GET /api/admin/users?tag=&minLevel=&maxLevel=`。错误：`VALIDATION_ERROR`/`USER_NOT_FOUND`/`ADMIN_FORBIDDEN` | 分页/筛选结果准确；`viewer` 只读且 403 留审计；无完整 `telegramId` 泄露。风险：备注写入 PII，需界面提示禁填手机号/证件。 |
| 渠道分析增强 | 在现有 4 渠道绑定统计基础上增加按日趋势、绑定→首玩转化率、7 日留存（真实计算）。 | P1 / 否 | `invite_bindings`、`game_rounds`、`events` | 复用既有表 + `events` 按需记录 `session_start`/`game_play`；增加 `(created_at, channel)` 复合索引 | `GET /api/admin/analytics/channels?from=&to=&granularity=day` → `{ series, funnel, retention }`。错误：`VALIDATION_ERROR`(400，跨度>90天) | 留存/转化与原始 SQL 对账一致；空库返回 0/空数组。风险：大时间范围全表扫，强制 `<=90` 天上限。 |
| 活动配置与参与 | 后台创建定时活动（公告/任务加成/签到周/挑战周），前端展示活动卡片与真实进度。 | P1 / 否（商业化活动须审批） | `point-engine`、`notifications`、`task_definitions` | `campaigns`、`campaign_participations`（见 3.3 节） | `GET /api/campaigns`；`POST /api/campaigns/:code/join`；`GET/POST/PATCH /api/admin/campaigns`。错误：`CAMPAIGN_NOT_FOUND`(404)、`CAMPAIGN_INACTIVE`(403)、`CAMPAIGN_ALREADY_JOINED`(409) | 过期自动拒领；奖励写幂等账本；禁设现金/赔率字段。风险：时区混淆，统一 `Asia/Phnom_Penh` 展示、UTC 存储。 |
| 消息自动化 | 按规则模板向满足条件的站内用户写入 `notifications`（如等级达成、活动上线、即将过期提醒）。严禁 Bot 私信轰炸。 | P1 / 否 | `notifications`、`users`、`audit_logs` | `notification_templates`（`code` PK、`type`、`title_key`、`params_schema`、`enabled`）；`notification_dispatches`（批量发送幂等日志与数量） | `GET/POST /api/admin/notifications/templates`；`POST /api/admin/notifications/dispatch`（`{ templateCode, targetFilter, idempotencyKey }`，仅 `super_admin`/`operator`）。错误：`FEATURE_DISABLED`(403)、`IDEMPOTENCY_CONFLICT`(409) | 尊重 `notify_opt_in`；同一 `idempotencyKey` 不重复推送；返回真实 `enqueuedCount`。风险：全量人群大事务阻塞，限制单次批处理上限（如 ≤5000，分批写入）。 |
| 用户反馈 | 用户提交问题/建议并查看处理状态，后台回复并触发站内 `support_reply` 通知。 | P1 / 否 | `users`、`notifications`、`admins` | `feedback_tickets`（`id`、`user_id`、`category` ∈ `bug|suggestion|account|other`、`content`、`status` ∈ `open|in_progress|resolved|closed`、`reply`、`replied_by`、`created_at`、`updated_at`） | `POST /api/feedback`、`GET /api/feedback/me`；`GET /api/admin/feedback`、`PATCH /api/admin/feedback/:id`。错误：`VALIDATION_ERROR`(400)、`NOT_FOUND`(404)、`RATE_LIMITED`(429) | 内容纯文本转义防 XSS；用户仅看本人；限频防灌水（5 条/小时）。风险：与 V1.0 客服中心重叠，V0.5 表结构直接演进为客服工单。 |
| 运营统计看板 | 汇总 DAU/WAU、次日/7日留存、游戏局数分布、HP 发放/消耗比（通胀监控）、任务完成率。 | P0 / 否 | `users`、`game_rounds`、`point_ledger`、`user_task_progress` | 必要索引优化 + 可选只读汇总快照表 `daily_metrics_snapshots(date, metric_key, value_json)`（每日计算缓存，保留源头重算脚本） | `GET /api/admin/analytics/overview?from=&to=` → 真实聚合指标与 HP 净增。错误：`VALIDATION_ERROR`(400)、`UNAUTHORIZED`(401) | 与库内原始行对账误差为 0；明确标注口径与时区 UTC+7。风险：实时重算慢，超过阈值启用日快照。 |

---

## 6. V1.0 完整版逐项规格（覆盖原总指令第 10 节全部 16 项）

> 所有 V1.0 功能默认受 `v10.*` Feature Flag 控制（默认 `false`）。

### 6.1 哈希赛车（`hash-racing`）
- **功能描述**：多道哈希竞速动画挑战，基于现有承诺-揭示模型为 4–6 条虚拟赛道生成确定性名次序列，用户免费选择支持赛道预测冠亚，**无资金押注、无赔率奖池**。
- **用户价值**：比单次数字更有视觉张力和娱乐性。
- **优先级**：P1。
- **是否涉及付费/合规**：否（免费娱乐；若未来引入门票付费或竞猜变现则越红线/需重写审批，**不做**）。
- **依赖现有模块**：`packages/game-engine`、`game_commitments`、`game_rounds`、`point-engine`。
- **数据结构草案**（`0006`）：复用 `game_modules`（追加 `hash-racing`）、`game_rounds`（`outcome` 存冠军赛道 ID，详情轨迹由公开 `serverSeed/clientSeed/nonce` 确定性复算）。
- **API 草案**：复用 `/api/games/:code/play`；新增 `GET /api/games/racing/rounds/:id/trace` 返回可复算各赛道进度帧。错误码同 M2（`GAME_DISABLED`/`COMMITMENT_MISMATCH`）。
- **验收标准**：1. 同一组 `(serverSeed, clientSeed, nonce)` 在服务端与前端离线复算得到完全相同排名与轨迹；2. 动画结束值与 DB `roll/outcome` 一致；3. 仅发放固定 `game_complete` HP/XP（受日限）。
- **风险**：SVG/Canvas 动画在低端 Telegram WebView 掉帧；须支持降级为轻量 CSS 进度条。

### 6.2 好友对战（`duel`）
- **功能描述**：用户生成邀请码/房号向好友发起一对一免费哈希挑战赛（同局共享双方 seed 组合 `hmac(serverSeed, seedA + ':' + seedB + ':' + nonce)`），比较得分高下，仅计娱乐战绩与固定参与 HP/XP。
- **用户价值**：激活老拉新关系链与好友互动回流。
- **优先级**：P1。
- **是否涉及付费/合规**：否（**严禁赌注托管、输赢扣 HP 转移给对方**，避免变相赌博）。
- **依赖现有模块**：`game-engine`、`invite_bindings`、`notifications`（`duel_invite`）。
- **数据结构草案**（`0006`）：`duel_matches`（`id`、`code` unique、`game_code`、`creator_id`、`opponent_id` NULL、`status` ∈ `waiting|ready|revealed|expired|cancelled`、`server_seed`、`server_seed_hash`、`creator_seed`、`opponent_seed`、`creator_roll`、`opponent_roll`、`winner_id` NULL、`expires_at`、`revealed_at`）。
- **API 草案**：`POST /api/duels`（创建）、`POST /api/duels/:code/join`（加入）、`POST /api/duels/:code/cancel`、`GET /api/duels/:id`、`GET /api/duels/me`。错误：`FEATURE_DISABLED`(403)、`DUEL_NOT_FOUND`(404)、`DUEL_FULL`(409)、`DUEL_SELF_NOT_ALLOWED`(400)、`DUEL_INVALID_STATE`(409)。
- **验收标准**：1. 不可加入自己创建的房间；2. 并发加入仅 1 人成功（`FOR UPDATE`）；3. 双方均无 HP 扣除或输赢转移；4. 揭示后任意一方可独立复算双方 roll；5. 超时未加入自动失效。
- **风险**：串通刷战绩成就，需对同一对手 pair 加每日有效战绩计数上限。

### 6.3 团队挑战（`team-challenge`）
- **功能描述**：轻量小队（如 3–10 人）协作完成周期性免费挑战目标（如全队本周累计完成 50 次游戏/签到），达标后成员各自领取固定小额 HP / 徽章，**非层级返佣、不按队员输赢分成**。
- **用户价值**：社群裂变与群聊组织留存。
- **优先级**：P2。
- **是否涉及付费/合规**：否（需在规则文案与校验中杜绝多级分销/抽成语义）。
- **依赖现有模块**：`users`、`task_definitions`、`point-engine`、`notifications`。
- **数据结构草案**（`0006`）：`teams`（`id`、`code` unique、`name`、`owner_id`、`max_members`、`status`、`created_at`）；`team_members`（`(team_id, user_id)` PK、`role` ∈ `owner|member`、`joined_at`）；`team_challenge_progress`（`(team_id, task_code, period_key)` PK、`progress`、`target`、`completed_at`）。
- **API 草案**：`POST /api/teams`、`POST /api/teams/:code/join`、`POST /api/teams/:id/leave`、`GET /api/teams/me`、`POST /api/teams/:id/challenges/:code/claim`。错误：`TEAM_NOT_FOUND`(404)、`TEAM_FULL`(409)、`TEAM_ALREADY_JOINED`(409)、`TASK_NOT_COMPLETED`(400)。
- **验收标准**：1. 单人限入 1 队防多开套利；2. 达标后每位成员仅可领取 1 次（幂等）；3. 队名敏感词校验与长度限制。
- **风险**：小号成团刷固定奖励，须限制新建账号冷却期或每日队任务总奖励上限。

### 6.4 哈希解谜（`hash-puzzle`）
- **功能描述**：每日发布确定性哈希逻辑谜题（如从公开提示与哈希前缀线索推理规则选项或目标区间，纯智力娱乐），答对计成就与固定每日 HP/XP。
- **用户价值**：低门槛益智内容，区分纯随机点击玩法。
- **优先级**：P1。
- **是否涉及付费/合规**：否。
- **依赖现有模块**：`game-engine`、`point-engine`、`task_definitions`。
- **数据结构草案**（`0006`）：`puzzle_definitions`（`id`、`period_key` unique、`difficulty`、`prompt_key`、`params_json`、`answer_hash`、`reward_hp`、`reward_xp`、`enabled`）；`user_puzzle_attempts`（`id`、`user_id`、`puzzle_id`、`submitted_answer`、`solved`、`attempt_no`、`created_at`）。
- **API 草案**：`GET /api/puzzles/today`（不含 `answer_hash` 明文答案）、`POST /api/puzzles/:id/submit`（`{ answer }`，限日尝试次数）。错误：`PUZZLE_ALREADY_SOLVED`(409)、`VALIDATION_ERROR`(400)、`RATE_LIMITED`(429)。
- **验收标准**：1. 响应绝不包含答案明文；2. 每日最多解开 1 次并幂等发奖；3. 错答有尝试次数限制（防暴力枚举）。
- **风险**：群聊剧透答案，接受作为社群自传播行为（低额固定奖励可控）。

### 6.5 哈希闯关（`hash-stages`）
- **功能描述**：单人关卡序列（第 1..N 关），每关预设公开哈希校验条件或益智目标，解锁下一关并获得章节徽章与一次性里程碑 XP。
- **用户价值**：提供清晰的线性进度感与长线回访动力。
- **优先级**：P2。
- **是否涉及付费/合规**：否。
- **依赖现有模块**：`game-engine`、`achievement-engine`、`cosmetic_items`、`point-engine`。
- **数据结构草案**（`0006`）：`stage_definitions`（`stage_no` PK、`code` unique、`rule_json`、`reward_hp`、`reward_xp`、`reward_badge_code`、`enabled`）；`user_stage_progress`（`(user_id, stage_no)` PK、`best_score`、`cleared_at`、`claimed_at`）。
- **API 草案**：`GET /api/stages`、`POST /api/stages/:no/play`、`POST /api/stages/:no/claim`。错误：`STAGE_LOCKED`(403)、`FEATURE_DISABLED`(403)、`VALIDATION_ERROR`(400)。
- **验收标准**：1. 未通关前置关卡调用下一关返回 `403 STAGE_LOCKED`；2. 一次性通关奖励不可重复领取；3. 关卡条件可复算。
- **风险**：关卡配置越界导致无法通关，须提供单元测试覆盖每关可解性。

### 6.6 探索宝箱（`explore-chest`）
- **功能描述**：基于公开承诺-揭示哈希算法，每日/按活跃冷却开启免费探索宝箱，掉落内容**严格限定为固定范围的非现金小额 HP / 装饰碎片 / 头像框 / 徽章**（公示全部概率表）。
- **用户价值**：仪式感惊喜反馈，带动每日回访。
- **优先级**：P1。
- **是否涉及付费/合规**：**禁止付费购钥/付费开箱（规避盲盒与赌博监管）**；仅允许纯免费冷却或活跃任务获箱，默认关闭 `v10.games.chest = false`。
- **依赖现有模块**：`game-engine`（承诺-揭示）、`point-engine`、`user_cosmetics`。
- **数据结构草案**（`0006`）：`chest_pools`（`code` PK、`name_key`、`loot_table_json`、`cooldown_seconds`、`daily_limit`、`enabled`）；`user_chest_openings`（`id`、`user_id`、`pool_code`、`server_seed`、`server_seed_hash`、`roll`、`reward_json`、`idempotency_key`、`created_at`）。
- **API 草案**：`GET /api/chests`（含公开概率与冷却时间）、`POST /api/chests/:code/open`（`{ commitmentHash, idempotencyKey }`）。错误：`CHEST_COOLDOWN`(409)、`CHEST_DAILY_LIMIT_REACHED`(409)、`COMMITMENT_MISMATCH`(409)。
- **验收标准**：1. 概率表总和严格 100% 且对用户公开；2. 冷却与日限在用户行锁内强校验；3. 掉落物不含现金/可交易物；4. 每次开箱均可离线复算。
- **风险**：若监管或平台政策将其视作变相盲盒，可随时通过 Feature Flag 一键关闭。

### 6.7 游戏工厂配置器（`game-factory`）
- **功能描述**：运营后台可视化组装新挑战模块的**参数化元数据**（基于引擎已白名单注册的推导模板：模数分桶 / 区间 / 扇区 / 文案 key / 排序 / 启停 / 规则版本草稿）。**严禁任意 JS/脚本执行、严禁自定义赔率暗箱或单用户控盘**。
- **用户价值**：加快新轻娱乐活动玩法的运营上线速度，减少硬编码。
- **优先级**：P2。
- **是否涉及付费/合规**：敏感配置（涉及规则版本激活需 `super_admin` 二次确认与审计）；默认关闭 `v10.factory = false`。
- **依赖现有模块**：`game_modules`、`game_rule_versions`、`game-engine`、`audit_logs`。
- **数据结构草案**（`0006`）：`game_factory_drafts`（`id`、`game_code`、`template_type` ∈ `mod_bucket|range_split|wheel_sector|coin_flip`、`params_json`、`status` ∈ `draft|validated|published|archived`、`created_by`、`approved_by`、`created_at`、`updated_at`）。
- **API 草案**：`GET/POST /api/admin/factory/drafts`、`POST /api/admin/factory/drafts/:id/validate`（服务端 zod + 模板校验）、`POST /api/admin/factory/drafts/:id/publish`（仅 `super_admin` 且写 `audit_logs`）。错误：`FACTORY_CONFIG_INVALID`(400)、`FACTORY_MODULE_EXISTS`(409)、`ADMIN_FORBIDDEN`(403)。
- **验收标准**：1. 传非法脚本/原型链键/非等分违规字段被拒（400）；2. `operator`/`viewer` 不可发布；3. 发布后自动生成不可篡改 `game_rule_versions` 快照且不破坏历史局复算。
- **风险**：错误模板导致上线故障，必须先经 `validate` 模拟 1000 样本边界校验并通过 `super_admin` 确认。

### 6.8 会员权益（`membership`）
- **功能描述**：定义会员等级权益框架（仅限非现金权益：专属头像框/徽章、额外每日外观切换槽、客服优先标签、无广告体验）。**严禁加成赢率、严禁提高可兑换收益、严禁下级抽成**。
- **用户价值**：为未来合规商业化预留清晰权益模型。
- **优先级**：P2。
- **是否涉及付费/合规**：**需创始人批准 + 法律与平台政策审核后启用，默认关闭**（`v10.membership = false`，`requires_approval = true`）。
- **依赖现有模块**：`feature_flags`、`users`、`cosmetic_items`、`audit_logs`。
- **数据结构草案**（`0007`）：`membership_plans`（`code` PK、`tier`、`perks_json`、`enabled` bool default `false`）；`user_memberships`（`id`、`user_id`、`plan_code`、`status` ∈ `active|expired|cancelled`、`starts_at`、`ends_at`、`source` ∈ `manual_grant|approved_subscription`）。
- **API 草案**：`GET /api/membership/me`（Flag 关闭返回 403）、`GET /api/admin/membership/plans`、`POST /api/admin/membership/grants`（仅 `super_admin`，写审计）。错误：`FEATURE_DISABLED`(403)、`MEMBERSHIP_NOT_ACTIVE`(403)。
- **验收标准**：1. Flag 关闭且未审批时无法启用；2. 任何权益字段不得影响 `game-engine` 的 `deriveRoll`/`evaluate`；3. 到期自动降回免费状态且保留历史装饰说明。
- **风险**：涉赌/诱导消费合规风险，严格限制权益仅为体验/外观层。

### 6.9 合规订阅服务（`subscription`）
- **功能描述**：仅作为未来可能接入合规数字订阅（如 Telegram Stars 或经法务批准的第三方订阅）的抽象订单与回调状态机骨架。**本阶段不接任何真实支付网关、不存银行卡/钱包地址**。
- **用户价值**：为商业化演进提供安全可扩展接口层，避免日后侵入核心表。
- **优先级**：P2。
- **是否涉及付费/合规**：**需创始人批准 + 法律与平台政策审核后启用，默认关闭**（`v10.subscription = false`，`requires_approval = true`）。
- **依赖现有模块**：`feature_flags`、`membership_plans`、`audit_logs`。
- **数据结构草案**（`0007`）：`subscription_orders`（`id`、`user_id`、`plan_code`、`provider`、`provider_ref` unique、`status` ∈ `pending|active|refunded|cancelled|expired`、`period_start`、`period_end`、`idempotency_key`、`created_at`）。
- **API 草案**：预留 `GET /api/subscriptions/plans`、`GET /api/subscriptions/me`、`POST /api/subscriptions/webhook/:provider`（HMAC 验签 + 幂等）；未获批准统一返回 `403 SUBSCRIPTION_DISABLED`。
- **验收标准**：1. 未获批准/Flag 关闭时所有接口返回 403；2. 无任何真实扣款密钥或测试支付弹窗暴露给用户；3. 退款/取消 webhook 状态机有单测与幂等测试。
- **风险**：平台抽成政策（如 Telegram Stars 规范）、税务与退款纠纷，必须独立法务评审后才可进入实施。

### 6.10 广告管理（`ads`）
- **功能描述**：管理站内合规广告位配置（如激励视频/横幅占位开关、每日频次上限、地域/语言定向、合规免责声明），**禁止伪造展示量、禁止诱导点击、严禁接入灰产/赌博广告素材**。
- **用户价值**：为非直充型轻娱乐产品预留合规变现通道。
- **优先级**：P2。
- **是否涉及付费/合规**：**需创始人批准 + 法律与平台政策审核后启用，默认关闭**（`v10.ads = false`，`requires_approval = true`）。
- **依赖现有模块**：`feature_flags`、`audit_logs`、`apps/admin`。
- **数据结构草案**（`0007`）：`ad_placements`（`code` PK、`slot_type` ∈ `banner|rewarded_placeholder|interstitial`、`provider`、`daily_cap` int、`enabled` bool default `false`、`config_json`、`updated_at`）；`ad_events`（`id`、`user_id`、`placement_code`、`event_type` ∈ `impression|complete|skip`、`created_at`）。
- **API 草案**：`GET /api/ads/placements`（未批准返回空或 403 `AD_PLACEMENT_DISABLED`）、`GET/PATCH /api/admin/ads/placements/:code`、`GET /api/admin/ads/stats`。错误：`AD_PLACEMENT_DISABLED`(403)、`FEATURE_DISABLED`(403)。
- **验收标准**：1. Flag 关闭时前端不渲染任何广告容器且不加载第三方广告 SDK；2. 后台可一键全局关停广告位；3. 频次上限与事件统计基于真实记录。
- **风险**：第三方广告 SDK 引入隐私追踪（GDPR/地区隐私）与恶意弹窗，必须白名单 CSP + 隐私声明审核。

### 6.11 客服中心（`support`）
- **功能描述**：在 V0.5 用户反馈表基础上演进为多轮对话式工单中心（用户提交→分类→分派运营→多轮回复→解决/关闭→满意度评价），并附 FAQ 静态帮助页。
- **用户价值**：及时处理登录、绑定、积分账本疑问，降低流失与误投诉。
- **优先级**：P1。
- **是否涉及付费/合规**：否（需遵守隐私最小化，不要求用户上传身份证/银行卡）。
- **依赖现有模块**：V0.5 `feedback_tickets`、`notifications`（`support_reply`）、`admins`。
- **数据结构草案**（`0007`）：在 `feedback_tickets` 上扩展 `assigned_admin_id`、`priority` ∈ `low|normal|high`、`rating` int NULL；新增 `ticket_messages`（`id`、`ticket_id` FK、`sender_type` ∈ `user|admin|system`、`sender_id`、`body` text、`created_at`）。
- **API 草案**：`GET /api/support/faq`；`POST /api/support/tickets`、`GET /api/support/tickets/:id`、`POST /api/support/tickets/:id/messages`、`POST /api/support/tickets/:id/rate`；`GET /api/admin/support/tickets`、`POST /api/admin/support/tickets/:id/reply`、`PATCH /api/admin/support/tickets/:id`。错误：`TICKET_NOT_FOUND`(404)、`TICKET_CLOSED`(409)、`FORBIDDEN`(403)。
- **验收标准**：1. 跨用户访问工单返回 404/403；2. 后台回复即时生成 `support_reply` 站内通知；3. 纯文本渲染防 XSS；4. 关闭工单不可继续追加消息（409）。
- **风险**：恶意灌水占用运营人力，延续限流 + 字符上限（≤1000 字）+ 敏感词过滤。

### 6.12 风控审计（`risk-audit`）
- **功能描述**：自动化异常行为识别与处置流（高频刷邀请、同 IP 短时批量建号、异常幂等冲突飙升、高频异常尝试解谜、后台越权写拒绝），生成只追加风控告警并关联现有封禁与 `audit_logs`。
- **用户价值**：保护邀请真实性与 HP 体系公平，降低薅羊毛与脚本攻击。
- **优先级**：P0（V1.0 上线前必选）。
- **是否涉及付费/合规**：否（安全治理必选；封禁等高危动作默认人工复核，`auto_ban` 默认关闭）。
- **依赖现有模块**：`audit_logs`、`invite_events`、`point_ledger`、`sessions`、`users`。
- **数据结构草案**（`0007`）：`risk_rules`（`code` PK、`threshold_json`、`severity` ∈ `low|medium|high`、`action` ∈ `alert_only|flag_review`、`enabled` bool、`updated_at`）；`risk_alerts`（`id`、`user_id` NULL、`rule_code` FK、`severity`、`evidence_json`、`status` ∈ `open|confirmed|dismissed`、`handled_by`、`handled_at`、`created_at`）。
- **API 草案**：`GET /api/admin/risk/rules`、`PATCH /api/admin/risk/rules/:code`（`super_admin`）；`GET /api/admin/risk/alerts?status=&severity=&page=`、`PATCH /api/admin/risk/alerts/:id`（标记确认/误报，留审计）。错误：`RISK_RULE_NOT_FOUND`(404)、`RISK_ALERT_NOT_FOUND`(404)、`ADMIN_FORBIDDEN`(403)。
- **验收标准**：1. 模拟高频邀请/冲突事件可触发真实告警行；2. 告警处置写入 `audit_logs`；3. 不存完整明文 IP 以外的多余指纹隐私，遵守脱敏；4. `viewer` 仅可查看。
- **风险**：误伤正常 NAT/共享网络用户，默认策略只告警不自动封禁。

### 6.13 DSH 只读监控接口（`dsh-status`）
- **功能描述**：在保留公开轻量 `GET /api/status` 不变的基础上，新增 `GET /api/dsh/status` 专供 DSH 监控台拉取：应用版本、当前阶段、`schemaVersion`（最新 `_migrations`）、数据库健康与连接池状态、API P95 延迟与 5xx 计数（内存滑窗真实统计）、Feature Flags 启用数与审批待办数、近 24h 活跃/新增/游戏局数/风控未决告警数、Telegram 连接模式。**零 PII、零密钥、零 pending seed、零写操作**。
- **用户价值**：让创始人/值班运维在 DSH 一屏掌握线上真实运行健康与风险。
- **优先级**：P0。
- **是否涉及付费/合规**：否（需独立只读凭据保护敏感运行指标，默认 `v10.dsh_status = false` 直到配置 `DSH_READONLY_TOKEN`）。
- **依赖现有模块**：`routes/status.ts`、`lib/status.ts`、`feature_flags`、`risk_alerts`、`_migrations`。
- **数据结构草案**：无需新表（仅在 Fastify hook 维护轻量进程内滑窗请求计数/耗时直方图）。
- **API 草案**：
  - `GET /api/dsh/status`：请求头 `Authorization: Bearer <DSH_READONLY_TOKEN>`（恒定时间比较），豁免普通限流但加专属低限流（60/min）；无 token 或错配返回 `401 DSH_UNAUTHORIZED`，未启用返回 `403 DSH_DISABLED`。
  - 兼容补充：现有 `GET /api/status` 可选增加 `schemaVersion?: string`、`featureFlagsEnabled?: number`（不删改旧字段）。
- **验收标准**：1. 错/无 token 401；2. 响应扫描不含任何环境变量密钥、`serverSeed`、`telegramId`、`userId`；3. 所有计数源自真实 DB 或进程内真实请求直方图；4. DB 挂掉返回 503 `degraded`。
- **风险**：Token 泄露暴露业务体量指标，需支持环境变量热轮换与反向代理 IP 白名单。

### 6.14 第三方游戏接入规范（`third-party-games`）
- **功能描述**：制定受控外部轻娱乐小游戏的接入契约（仅文档 + 最小沙箱鉴权骨架）：iframe 沙箱策略（`sandbox` + `CSP` 严格白名单）、短时一次性启动票据（不包含平台会话 token 与 `initData`）、回调仅支持上报「完成一次娱乐局」以触发固定限额 HP/XP，**严禁第三方读写用户资金/充值/提现或任意扣分**。
- **用户价值**：为 V1.0 之后引入合规生态内容建立安全边界。
- **优先级**：P2。
- **是否涉及付费/合规**：**需创始人批准 + 供应商合规/安全审核后启用，默认关闭**（`v10.third_party = false`，`requires_approval = true`）。
- **依赖现有模块**：`feature_flags`、`point-engine`、`audit_logs`、HTTP 安全头（CSP）。
- **数据结构草案**（`0007`）：`third_party_apps`（`code` PK、`name`、`origin_url`、`secret_hash`、`enabled` bool default `false`、`daily_hp_cap` int、`allowed_scopes` text[]、`created_at`）；`third_party_launch_tickets`（`ticket_hash` PK、`app_code`、`user_id`、`expires_at`、`used_at`）。
- **API 草案**：`POST /api/third-party/:code/launch`（签发 5 分钟一次性票据）；`POST /api/third-party/:code/callback`（HMAC 验签 + `idempotencyKey`，仅上报完成事件）。错误：`THIRD_PARTY_NOT_ALLOWED`(403)、`THIRD_PARTY_SIGNATURE_INVALID`(401)、`FEATURE_DISABLED`(403)。
- **验收标准**：1. 未在白名单 origin 拒绝加载；2. 签名错/过期票据 401；3. 单应用单日 HP 发放封顶；4. 明确无扣分/资金接口。
- **风险**：第三方 iframe 诱导跳转到外部灰产/赌博站，需强制沙箱属性、人工审核与随时一键熔断开关。

### 6.15 安全与性能优化
- **功能描述**：
  - **性能**：优化 `apps/web` 首包（代码分割消除 Vite >500 kB 提醒）、热查询索引复核与 `EXPLAIN`、分页改游标可选方案（解决 M2 验收遗留并发插入翻页漂移）、`sessions` 过期清理脚本、静态资源 gzip/brotli 与长缓存策略、PostgreSQL 连接池参数调优。
  - **安全**：生产 CSP 严格收口、依赖漏洞 `pnpm audit` 复检、许可证复核（更新 `LICENSE_AUDIT.md`）、API 速率按用户与路由分级、审计日志防篡改与定期归档方案、备份恢复全链路演练（PostgreSQL `pg_dump`/`psql` + `rollback.sh`）。
- **用户价值**：保障多游戏与增长并发下的稳定性、低延迟（移动端 3G 首屏可接受、P95 API < 200ms）与安全性。
- **优先级**：P0（V1.0 上线前必选）。
- **是否涉及付费/合规**：否（涉及正式服务器/CDN/监控资源费用时另行审批）。
- **依赖现有模块**：全仓、`deploy/`、`scripts/`、PostgreSQL 17。
- **数据结构草案**：无新增业务表；新增必要复合索引及 `sessions` 定期清理任务（不碰业务事实表）。
- **API 草案**：无新对外业务接口；内部增加请求耗时/5xx 采样供 `GET /api/dsh/status` 读取。
- **验收标准**：1. `apps/web` 生产构建主包体积 `< 500 kB`（无 chunk 警告）；2. 核心接口 100 并发压测错误率 `< 0.5%`、P95 `< 200ms`；3. `pnpm audit --prod` 高危/严重漏洞 `0`；4. 独立 PostgreSQL 完整备份恢复演练通过；5. 既有 M2 遗留的「服务端 verify 篡改各字段 false 分支集成测试」补齐。
- **风险**：过早引入 Redis/微服务反而增加故障面；优先压榨单实例 PostgreSQL 索引与连接池。

### 6.16 完整交付验收（V1.0 Release Gate）
- **功能描述**：汇总 V0.4、V0.5、V1.0 全部功能回归、红线合规复检、PostgreSQL 17 独立实例验收、iOS/Android Telegram 真机端到端验收、备份回滚演练、中英双语/暗色主题/390×844 适配复核、商业化默认关闭验证与上线申请书。
- **用户价值**：确保对外正式发布可验证、可回滚、零红线违规。
- **优先级**：P0。
- **是否涉及付费/合规**：**正式上线与正式域名/生产 DB 切换需创始人书面批准**。
- **依赖现有模块**：全部前置切片及 `docs/ACCEPTANCE.md` / `docs/ROLLBACK.md` / `docs/LAUNCH_APPLICATION.md`。
- **数据结构草案**：无。
- **API 草案**：无；校验 `/api/health`、`/api/status`、`/api/dsh/status` 真实反映发布 tag 与版本。
- **验收标准**：1. 全量单元/集成/前端/PG 测试全绿；2. 全仓禁词与秘密扫描 0 命中；3. 所有未获批商业化 Feature Flag 实测为 `false` 且接口 403；4. 独立备份恢复演练通过；5. 形成《V1.0 验收报告》与回滚清单并获创始人确认。
- **风险**：真机设备或独立 PG 环境缺失时必须标 `BLOCKED`，严禁以模拟器或 PGlite 冒充通过。

---

## 7. M4 新增错误码汇总草案（待并入 `packages/shared-types`）

| 错误码 | HTTP | 说明 |
| --- | --- | --- |
| `FEATURE_DISABLED` / `FEATURE_FLAG_NOT_FOUND` | 403 / 404 | 功能开关关闭或不存在 |
| `ACHIEVEMENT_NOT_FOUND` / `ACHIEVEMENT_NOT_UNLOCKED` / `ACHIEVEMENT_ALREADY_CLAIMED` | 404 / 400 / 409 | 成就状态异常 |
| `COSMETIC_NOT_FOUND` / `COSMETIC_NOT_OWNED` | 404 / 403 | 装饰物品不存在或未拥有 |
| `REWARD_NOT_FOUND` / `REWARD_DISABLED` / `REWARD_OUT_OF_STOCK` / `REWARD_LIMIT_REACHED` | 404 / 403 / 409 / 409 | 内部权益兑换校验失败 |
| `CAMPAIGN_NOT_FOUND` / `CAMPAIGN_INACTIVE` / `CAMPAIGN_ALREADY_JOINED` | 404 / 403 / 409 | 活动状态异常 |
| `DUEL_NOT_FOUND` / `DUEL_FULL` / `DUEL_INVALID_STATE` / `DUEL_SELF_NOT_ALLOWED` | 404 / 409 / 409 / 400 | 好友对战校验失败 |
| `TEAM_NOT_FOUND` / `TEAM_FULL` / `TEAM_ALREADY_JOINED` | 404 / 409 / 409 | 团队挑战校验失败 |
| `STAGE_LOCKED` / `PUZZLE_ALREADY_SOLVED` | 403 / 409 | 闯关与解谜校验失败 |
| `CHEST_COOLDOWN` / `CHEST_DAILY_LIMIT_REACHED` | 409 / 409 | 宝箱冷却/日限 |
| `FACTORY_CONFIG_INVALID` / `FACTORY_MODULE_EXISTS` | 400 / 409 | 游戏工厂配置校验失败 |
| `MEMBERSHIP_NOT_ACTIVE` / `SUBSCRIPTION_DISABLED` / `AD_PLACEMENT_DISABLED` | 403 / 403 / 403 | 商业化能力默认关闭/未激活 |
| `TICKET_NOT_FOUND` / `TICKET_CLOSED` | 404 / 409 | 客服工单状态异常 |
| `RISK_RULE_NOT_FOUND` / `RISK_ALERT_NOT_FOUND` | 404 / 404 | 风控配置/告警不存在 |
| `THIRD_PARTY_NOT_ALLOWED` / `THIRD_PARTY_SIGNATURE_INVALID` | 403 / 401 | 第三方接入拒绝 |
| `DSH_UNAUTHORIZED` / `DSH_DISABLED` | 401 / 403 | DSH 只读接口鉴权或未启用 |

> **实施提示**：上述错误码与 `docs/M4_TASKS.md` 均以 `docs/M4_SPEC.md` 为准；每个切片启动前由 Agent 01 先在 `packages/shared-types` 落地对应子集，禁止一次性堆入未实现字段。

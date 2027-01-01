# ARCHITECTURE · HASH PLAY OS V0.1

## 总览：模块化单体
一个 pnpm workspace，一个部署单元（单域名同源）。**不引入**微服务、K8s、消息队列、CRM、AI 框架。

```
Telegram 用户 ──Telegram WebView──▶ https://<隧道或正式域名>            ┌──────────── Fastify :4000 ────────────┐
                                        │  (Cloudflare Tunnel / Caddy)  │  helmet · CORS · 限流 · body 上限     │
                                        ▼                               │  /api/*        → API 路由             │
                              http://127.0.0.1:4000 ◀──────────────────┤  /             → apps/web/dist (SPA)  │
                                                                        │  /admin        → apps/admin/dist(SPA) │
Telegram Bot API ◀──长轮询── apps/bot (grammY)                          └───────────────────────┬───────────────┘
                                                                                              │ Drizzle ORM
                                                                                              ▼
                                                                                PostgreSQL 17（生产）
                                                                                PGlite（本地/测试，同 schema）
```

## 目录结构
| 路径 | 作用 |
| --- | --- |
| `apps/api` | Fastify + TypeScript(ESM)。routes / services / lib / schemas |
| `apps/bot` | grammY 机器人 @hashtoy_bot，长轮询；无 token / 未开 TELEGRAM_LIVE 时优雅退出 |
| `apps/web` | （Agent 02）Mini App，构建到 `apps/web/dist`，由 Fastify 在 `/` 托管 |
| `apps/admin` | （Agent 02）管理后台，构建到 `apps/admin/dist`，由 Fastify 在 `/admin/` 托管 |
| `database` | Drizzle schema、迁移 SQL、`connectDb` / `createDb` 工厂、迁移 CLI |
| `packages/shared-types` | 前后端共享：API_PATHS、ERROR_CODES、DTO、枚举、邀请码正则 |
| `deploy` | docker-compose.yml、Caddyfile、.env.example、tunnel.sh、backup.sh、rollback.sh |
| `tests` | vitest 集成测试（PGlite + `app.inject`，真实走路由） |
| `docs` | 本目录全部文档 |
| `scripts` | write-test-summary.mjs（测试摘要输出到 artifacts/） |

## API 内部分层
- `routes/*`：只做 HTTP 解析（zod schema `parseOrThrow`）与响应拼装，错误抛 `AppError(status, code, message)`。
- `services/*`：业务规则（登录注册、邀请绑定、通知、管理后台统计），全部走 Drizzle 查询。
- `lib/*`：crypto（HMAC/SHA-256/scrypt/恒定时间比较）、telegram-auth（initData 校验 + dev 签名）、session（不透明 token，只存哈希）、guards（requireUser/requireAdmin/requireAdminRole）、qr、status（解析 TASKS.md 与 vitest 摘要）、audit、user-view（对外公开字段）。
- `app.ts`：`createApp()` 组装——helmet、CORS 白名单、全局限流（/api/status 与 /api/health 豁免）、body 上限、统一错误处理、静态托管与 SPA 回退。

## 鉴权设计
- **用户**：`POST /api/auth/telegram` 校验 initData → 建号/更新 → 发不透明 token（`Authorization: Bearer`）。`sessions` 表只存 `sha256(token)`，可吊销（登出、封禁时全部吊销）。
- **管理员**：独立的 `admins` 表与 `subject_type='admin'` 会话，用户名 + scrypt 密码（Node 内置，无原生依赖）。角色 `super_admin` / `operator` / `viewer`：viewer 只读，写操作（封禁）403 `ADMIN_FORBIDDEN`。
- 用户 token 不能访问管理接口；管理员 token 也不能访问用户接口。

## 安全基线
| 项 | 做法 |
| --- | --- |
| initData 校验 | `secret = HMAC_SHA256("WebAppData", bot_token)`；`HMAC_SHA256(secret, data_check_string)` 与 hash 恒定时间比较；auth_date 默认 1 小时过期 |
| 密钥管理 | BOT_TOKEN / ADMIN_PASSWORD / DEV_AUTH_SECRET 只从环境变量读取；`.env` 进 `.gitignore`，提供 `.env.example`；日志 redact Authorization/Cookie |
| dev 登录 | 仅 `HASH_PLAY_DEV_AUTH=1` 且 `NODE_ENV!==production` 时注册 `/api/auth/dev`（HMAC 签名 + 5 分钟窗口），否则路由不存在（404） |
| 邀请反作弊 | 服务层校验 + 数据库约束/触发器（首绑不可改、自邀、循环、绑定表只追加） |
| HTTP | helmet 安全头、@fastify/rate-limit、CORS 白名单、bodyLimit 64KB、统一 `{ code, message, requestId }`，不返回堆栈 |
| 隐私 | 管理后台只返回掩码 telegram_id（`12****89`）+ username；好友列表不返回对方 telegramId |
| 审计 | `audit_logs`：admin.seeded / admin.login / admin.login_failed / admin.user.status_changed / invite.bound |
| 反向代理 | 经 Cloudflare 隧道或 Caddy 时 `TRUST_PROXY=1`，限流按真实客户端 IP 计数 |

## 同源托管
- 构建后 `apps/web/dist/index.html` 存在时，Fastify 提供 `/` 与 `/assets/*`；未知 GET 请求（Accept 含 text/html 且非 `/api/*`）回退到 Mini App 的 index.html。
- `apps/admin/dist/index.html` 存在时，`/admin/*` 静态资源与回退到后台 index.html。
- `/api/*` 永不回退 HTML，未知路由始终 JSON 404。
- `/assets/*` 带 `cache-control: public, max-age=31536000, immutable`；HTML 为 `no-cache`。
- 目录不存在（前端未构建）时自动跳过，API 正常提供服务。

## 数据流（邀请绑定）
1. `POST /api/auth/telegram` { initData } → 取 `user.id`、`start_param`（`ref_<CODE>` 或 `<CODE>`）→ 校验签名/时效。
2. 按 telegram_id 查用户：不存在 → 生成唯一邀请码建号；存在 → 更新资料，拒绝被封禁用户。
3. 若带 ref：格式/存在性校验（无效→`ignored`，不报错）→ 自邀 → 已绑定 → 循环（沿 invited_by 向上追溯）→ 事务内更新 `users.invited_by`、写 `invite_bindings`、`invite_events`、`audit_logs`，邀请人 `notify_opt_in=true` 时写一条 `notifications`。
4. 返回 `{ token, expiresAt, isNewUser, user, inviteBinding }`。

## 可观测 / DSH 只读接入
- `GET /api/status`：版本、阶段、TASKS.md 任务计数、测试摘要（artifacts/vitest-results.json）、uptime、telegram 连接状态（connected/mode）、数据库健康与引擎、lastRelease（未发布为 null）。不含任何密钥。
- `GET /api/health`：轻量健康检查，503 表示数据库不可用。

## 技术栈与版本
Fastify 5.12.10 · @fastify/helmet 13.2.1 · @fastify/cors 11.4.3 · @fastify/rate-limit 11.3.1 · @fastify/static 11.0.0 · zod 4.6.7 · qrcode 1.5.4 · grammY 1.48.1 · Drizzle ORM 0.45.4 · pg 8.23.1 · @electric-sql/pglite 0.6.4 · TypeScript 5.9.3 · tsx 4.23.16 · vitest 4.1.12。许可证见 LICENSE_AUDIT.md。

## M2 游戏后端

新增 `packages/game-engine`（`@hash-play/game-engine`）：无 IO、无状态的 TypeScript 函数 `commitment / deriveRoll / evaluate / ruleDefinition`，仅依赖 `node:crypto`。三款免费挑战共用派生 v1，不含资金或奖励模型。API 的 `routes/games.ts` 做 zod/鉴权/RBAC，`services/games.ts` 处理事务、承诺轮换、幂等、历史/验证、真实统计。迁移见 DATABASE.md，前端契约见 API_SPEC.md。

随机 seed 由服务层生成，引擎只复算传入值；先 GET 公开承诺，再 POST 揭示并返回下一承诺。DB 行锁保证跨游戏承诺只消费一次，幂等重试可恢复同一结果。规则与历史只追加，无任意规则执行或单次结果管理入口。模块启停与规则版本追加写入既有 audit_logs。

## M3 积分与任务后端

新增 `packages/point-engine`（`@hash-play/point-engine`）：纯 TypeScript、无 IO、无外部依赖，封装 `LEVEL_THRESHOLDS`、`POINT_SOURCES`、`applyLedgerDelta`、`computeLevel`、`validateDelta`、`getDailyPeriodKey`、`getDayStartUtc`、`getTaskPeriodKey`、`canClaimTask`。

API 层：`routes/points.ts` 负责 zod 参数校验、鉴权、RBAC（含 viewer 写拒绝审计）；`services/points.ts` 处理账本只追加写入、余额/等级同步、任务进度与领取事务、挑战/邀请/昵称事件钩子以及管理端真实聚合统计。`games.ts`（`play`）、`invite.ts`（`attemptBindInvite`）、`users.ts`（`updateUserSettings`）在各自事务/更新流程内联动任务进度与固定小额 `game_complete` 奖励。无提现、兑换、钱包或返佣逻辑，未引入队列/微服务/新依赖。

## M4 第一批：开关与成就纯引擎

`services/features.ts` 负责开关读取、有效状态、审批/更新事务与审计；`lib/feature-flags.ts` 的 `makeFeatureFlagGuard(db)(key)` 提供路由 preHandler。新游戏 play 鉴权后先执行动态 flag guard，服务事务内再持 flag 共享锁，确保并发关闭生效。新能力无开关或未开启均拒绝；批准型开关必须同时具有批准人及时间。开关管理不受业务 flag 控制，否则默认关闭后无法管理。

`packages/achievement-engine`（`@hash-play/achievement-engine`）：纯 TS，无 IO、随机数、第三方依赖。`evaluateAchievements(metrics, definitions, alreadyUnlocked?)` 支持 roundsCount / inviteCount / level / streakDays / distinctGamesPlayed / puzzleSolvedCount / hp / xp；缺失指标为 0，非法计数、目标或重复 code 拒绝。只返回新达标 code、实际 progress、target 和固定奖励计划（含 `ach:<code>` 幂等 key），不修改输入或发放。调用方须从真实表聚合指标，并持久化解锁集合；引擎的纯函数本身不提供跨请求状态与数据库幂等。成就业务接入留在 B05，由该层检查 `v04.achievements`，连续签到日界沿用 D-30。

game-engine 的派生不变，仅扩展三种 canonical options/outcome，服务层复用原承诺/历史/积分事务。通知扩展只改共享枚举、库 CHECK 和合法类型透传，无 Bot 推送或新任务调度器。

## M4 第二批：成就 / 装饰 / 内部权益（B05–B07）

- `routes/achievements.ts`、`routes/cosmetics.ts`、`routes/rewards.ts` 只做 zod 严格参数解析、鉴权 preHandler 与响应拼装；业务在 `services/achievements.ts`、`services/cosmetics.ts`、`services/rewards.ts`。`app.ts` 注册三组路由。
- 开关门禁：用户端路由均挂 `makeFeatureFlagGuard(db)(key)`（`v04.achievements` / `v04.cosmetics` / `v04.rewards`），并在领取/佩戴/兑换事务内再 `assertFeatureEnabled` 持共享锁复查；`v04.rewards` 需批准，未批准即使 `enabled=true` 也返回 `FEATURE_APPROVAL_REQUIRED`。管理端读取列表不挂业务 flag，便于关闭态配置。
- 管理写守卫：新增 `lib/admin-write.ts` 的 `makeAdminWriteGuard`，仅 `super_admin` / `operator` 可写，`viewer` 先持久化拒绝审计（`admin.achievement.write_denied` / `admin.cosmetic.write_denied` / `admin.reward.write_denied`）再返回 `403 ADMIN_FORBIDDEN`；成功后写 `admin.achievement.*` / `admin.cosmetic.*` / `admin.user.cosmetic_granted` / `admin.reward.*` 审计。
- 成就：`services/achievements.ts` 从真实表聚合指标（`game_rounds`、`users.invited_by`、`point_accounts`、`point_ledger` 正向 HP），`GET` 纯读取不写库；`claimAchievement` 在事务内锁 `users` 行，经导出复用的 `recordLedgerEntryTx`（`services/points.ts`）写 HP/XP 账本，幂等发徽章到 `user_cosmetics`，写 `achievement_unlocked` 通知（尊重 `notify_opt_in`）。
- 装饰：内置白名单 `COSMETIC_ASSET_KEYS`（shared-types）；`effectiveEquipped` 统一计算有效佩戴，物品禁用/类型不符/不存在回退 `null` 且不清除 `users` 已选列；`getUserEquipped` 在 `v04.cosmetics` 关闭时返回全 `null`，供 `GET /api/me` 使用；`services/invite.ts` 的 `listInvitedFriends` 按 flag 附带好友脱敏 `cosmetics`（不含 `telegramId`）。
- 内部权益：`redeemReward` 事务内持 flag 共享锁 → 锁 `users` 行 → 幂等预检 → 锁 `reward_items` 行 → 限购/条件扣减库存 → `recordLedgerEntryTx` 扣 HP（XP 不变、余额非负）→ 写只追加 `reward_redemptions` → 发 `cosmetic` 或记录 `title`/`event_pass` 凭据 → 写 `reward_redeemed` 通知。`reward_redemptions_immutable` 触发器错误在 `errors.ts` 的 `mapDbError` 映射为 `409 BAD_REQUEST`。
- 红线：三组接口只涉及平台内非现金 HP/XP、内置装饰与虚拟权益记录，无提现/兑换现金/充值/下注/赔率/返佣字段或路由。

## M4 前端第二批：成就 / 装饰 / 内部权益（F03–F04）

- Mini App 路由（`apps/web/src/App.tsx`）：新增 `/achievements`（`AchievementsPage`）、`/rewards` 与 `/rewards/history`（`RewardsPage`，商城与记录 tab）。`AppShell` 底部导航按 `useFeatureFlags()` 动态增删「成就」（`v04.achievements`）与「权益」（`v04.rewards`）入口，flag 关闭时不渲染入口；`MePage` 的「更多功能」同样按对应 flag 显示链接。
- `AchievementsPage`：flag 开启后并行读取 `GET /api/achievements` 与 `GET /api/points/me`，顶部复用 `PointsBalance` 展示 HP/XP；领取 `POST /api/achievements/:code/claim` 带同步锁防双击，成功后用响应 `points` 回填顶部、按 `achievement` 更新行并重新读取成就列表刷新徽章状态。新增 `lib/points.ts` 的 `POINTS_CHANGED_EVENT` 广播（领取/兑换后派发），首页/积分页 `PointsSummary` 监听后重取真实积分。
- 装饰展示：`MePage` 在 `v04.cosmetics` 开启时挂载 `CosmeticsSection`（读取 `GET /api/cosmetics`，单槽位 `PATCH /api/me/cosmetics` 佩戴或 `null` 卸下，仅 owned 可选、请求串行防双击）；`CosmeticIcon` 仅对 `COSMETIC_ASSET_KEYS` 白名单内的键渲染内联 SVG，未知键/外部 URL 直接返回 `null`，页面不发任何图片请求。`FriendRow` 仅展示 `/api/invites` 返回的脱敏 `cosmetics` 键，不展示 `telegramId`。
- `RewardsPage`：flag 开启时显示非现金声明、读取 `GET /api/rewards` 与 `GET /api/points/me`；兑换前二次确认并同步锁防双击，按权益 code 维护待重试 `idempotencyKey`（网络/5xx 失败保留复用，成功或确定性 4xx 清除），`POST /api/rewards/:code/redeem` 严格提交 `{ idempotencyKey }`；按响应 `points` 刷新顶部、`replayed` 时不重复累计次数且提示幂等确认；`GET /api/rewards/history?page&pageSize=20` 支持加载更多追加。中英 i18n `achievements` / `cosmetics` / `rewards` 命名空间对齐。
- 管理后台路由（`apps/admin/src/App.tsx` + `AdminLayout` 导航）：新增 `/achievements`、`/cosmetics`、`/rewards`，对应 `AchievementsPage` / `CosmeticsPage` / `RewardsPage`。三页读取管理端接口不受业务 flag 门禁；写操作（启停、创建、发放）仅在 `canWrite(role)` 为 `super_admin` / `operator` 时渲染并全部经 `ConfirmDialog` 二次确认；`viewer` 只读且不发非 GET 请求。装饰创建 `assetKey` 通过白名单下拉选择并随类型联动；权益页含兑换记录 `page/pageSize/rewardCode/userId` 筛选与分页。错误码沿用 `admin/lib/errors.ts` 中文映射。
- 本批未修改 `apps/api`、`database`、`packages/shared-types` 既有逻辑。

## V0.5 第一批：轻量 CRM 与渠道/运营分析（B08–B10）

- 迁移：`database/migrations/0012_v05_crm_ops.sql` 一次建齐 10 张表（标签/关联/备注、活动/参与、消息模板/派发、反馈工单/回复、日指标快照）与 4 个默认关闭 flag；Drizzle 映射追加在 `database/src/schema.ts`。
- 路由：`routes/admin-crm.ts`（`/api/admin/tags*`、`/api/admin/users/:id/tags`、`/api/admin/users/:id/notes`）与 `routes/admin-analytics.ts`（`/api/admin/analytics/channels|overview`），在 `app.ts` 注册；`routes/admin.ts` 的 `GET /api/admin/users` 仅增量支持 `tag/level/minLevel/maxLevel`（携带新参数且 flag 关闭时 403）。
- 门禁与 RBAC：新接口统一 `preHandler: [requireAdmin, makeFeatureFlagGuard(db)(flag), makeAdminWriteGuard(...)]`（只读不挂写守卫）。`v05.crm` / `v05.analytics` 关闭返回 `403 FEATURE_DISABLED`；写操作仅 `super_admin`/`operator`，`viewer` 先写 `admin.crm.write_denied` 审计再 403。`viewer` 可读全部 CRM 与分析接口。
- CRM 服务（`services/crm.ts`）：标签 code 由名称派生（ASCII slug / 非 ASCII 回退 `tag_<hex>`）；`PUT` 覆盖式写 `user_tag_links` 并与 `admin.user.tags_updated` 审计同事务；备注只存 `user_notes.body` 纯文本，审计只记 `noteId/length`；`services/admin.ts` 列表/详情批量补充 `level/tags`（flag 关闭时 `tags/notes` 为空数组，既有字段与分页结构不变）。
- 分析服务（`services/analytics.ts`）：复用 `services/growth-funnel.ts` 的 `resolveFunnelRange`（UTC+7 自然日、默认 7 天、强制 ≤90 天）；渠道分析按 `invite_bindings.channel` 粗渠道 + `unattributed` 分桶，按日填充零值；`overview` 直接 SQL 聚合 `events`/`game_rounds`/`users.last_seen_at`（DAU/WAU）、`point_ledger`/`point_accounts`（HP 通胀比）、`user_task_progress`（任务领取）；`computeRetention` 由 channels/overview 共用。全部为 Drizzle `sql` 参数化只读查询，无新表、无模拟数据。
- CORS 方法追加 `PUT` 以支持后台标签覆盖写；共享类型新增 API_PATHS、CRM/分析响应类型与 `TAG_NOT_FOUND` / `TAG_ALREADY_EXISTS` 错误码，并同步 admin/web 中英文案与审计动作标签。

## V0.5 第二批：活动配置、消息自动化与用户反馈（B11–B12）

- 路由：`routes/campaigns.ts`（用户 `GET /api/campaigns`、`POST /api/campaigns/:code/join`；管理端 `GET/POST /api/admin/campaigns`、`PATCH /api/admin/campaigns/:code`、`GET/POST /api/admin/notifications/templates`、`POST /api/admin/notifications/dispatch`）与 `routes/feedback.ts`（用户 `POST /api/feedback`、`GET /api/feedback/me`；管理端 `GET /api/admin/feedback`、`PATCH /api/admin/feedback/:id`），在 `app.ts` 注册。
- 门禁与 RBAC：用户接口 `[requireUser, featureFlag]`，管理端 `[requireAdmin, featureFlag, makeAdminWriteGuard]`；`v05.campaigns` 覆盖活动与消息自动化，`v05.feedback` 覆盖反馈；`viewer` 只读，写先持久化拒绝审计再 403。
- 活动服务（`services/campaigns.ts`）：状态按 `starts_at/ends_at` 实时计算（不存状态列）；参与事务先锁 `users` 行，插入 `campaign_participations`（唯一冲突 → `CAMPAIGN_ALREADY_JOINED`），按固定 HP/XP/装饰发奖并写幂等账本 `campaign:<code>:HP|XP`，装饰写 `user_cosmetics` onConflictDoNothing；仅固定奖励，strict schema 拒绝现金/赔率等多余字段。
- 消息自动化：复用 `notifications` 表（`campaign_notice`），不新建消息主表；模板 `audience_filter` 仅支持等级范围；派发事务先以 `message_dispatches.idempotency_key` 唯一索引占位幂等键，再按 `status='active'` + 等级筛选 + `notify_opt_in=true` 分批（每批 1000，单批上限 5000）写入 `notifications`，并记录真实 `total/enqueuedCount/skippedCount`。
- 反馈服务（`services/feedback.ts`）：正文/回复纯文本校验；用户提交按库内 `feedback_tickets` 近 1 小时计数限频 5 条/小时；用户列表仅查本人并附带回复；后台列表 join `users` 返回 `userDisplayName`（不含 `telegramId`）且不返回完整 `telegramId`；回复写入 `feedback_replies`、更新工单状态并写 `support_reply` 通知（审计不复制正文）。

## V1.0 第一批：哈希赛车与每日哈希解谜（M4-B13）

- 迁移：`database/migrations/0013_v10_social_factory.sql` 追加 `hash-racing` 模块与规则快照（默认关闭），新建 `puzzle_definitions`、`user_puzzle_attempts` 与索引，种子 `v10.games.racing` / `v10.games.puzzle`（默认 `enabled=false`）；Drizzle 映射追加在 `database/src/schema.ts`。
- 哈希赛车引擎（`packages/game-engine/src/index.ts`，纯函数无 IO）：`RACING_TRACKS`（track_1..track_5）、`RACING_STEPS=12`、`deriveRacingTrace(serverSeed, clientSeed, nonce)`。复用 `deriveRoll`（`hmac-sha256-first8-mod10000-v1`）得到 `roll` 与冠军 `RACING_TRACKS[roll%5]`；每条赛道每步增益由 `HMAC_SHA256(serverSeed, clientSeed:nonce:racing:step:trackIndex)` 首字节 `% 10` 累计，冠军末帧 `+1000`；按 `score` 降序、`trackIndex` 升序稳定排名。`evaluate('hash-racing', option, roll)` 的 `outcome` 与轨迹冠军一致，第三方可用任意语言按同一公式离线复算。
- 赛车服务/路由：`services/games.ts` 复用既有 `play` 事务（承诺-揭示、用户行锁、幂等、`game_complete` 跨游戏每日 5 次、任务进度与激活事件），模块开关 `gameModules.enabled` 与 flag `v10.games.racing` 双层校验；新增 `racingTrace(db, userId, id)` 返回 `RacingTraceResponse`，`verify` 对赛车额外复算轨迹冠军与 `hit/outcome`，篡改轮次 `valid=false`；`routes/games.ts` 新增 `GET /api/games/racing/rounds/:id/trace`（`requireUser` + flag 守卫）。
- 解谜引擎（`packages/game-engine`）：`PUZZLE_ALGORITHM='sha256-prefix-v1'`、`PUZZLE_MAX_ATTEMPTS=5`、`PUZZLE_REWARD_HP=3`、`PUZZLE_REWARD_XP=8`、`normalizePuzzleAnswer`、`puzzleAnswerHash(periodKey, answer)=sha256(periodKey + ":" + answer)`、`buildDailyPuzzle(periodKey)`（确定性找最小可行解并返回题目参数，`answer` 仅在内存用于计算哈希，不落库）。
- 解谜服务/路由：`services/puzzles.ts` 负责日期（`point-engine.getDailyPeriodKey`，UTC+7）、当日题目惰性生成、`GET /api/puzzles/today`（只读本人尝试统计）、`POST /api/puzzles/:id/submit`（用户行锁事务内校验已解出/次数/限频 → 写尝试（存答案哈希）→ 正确时经 `recordLedgerEntryTx` 写幂等账本 `puzzle:<id>:HP|XP` → 返回最新积分）、管理端 `listAdminPuzzles` / `createAdminPuzzle`（只存答案哈希 + 审计）/ `updateAdminPuzzle`（启停 + 审计）；`routes/puzzles.ts` 注册用户与管理端路由，统一受 `v10.games.puzzle` 门禁，写操作经 `makeAdminWriteGuard`（viewer 先持久审计 `admin.puzzle.write_denied` 再 403）。
- 红线：两组功能仅免费娱乐与固定平台内 HP/XP；无投注/赔率/奖池/充值/提现/可交易字段；请求 schema 均为 strict，多余字段直接 `400 VALIDATION_ERROR`。

## V1.0 第二批：好友对战（M4-B14）

- 迁移：`database/migrations/0014_v10_duel.sql` 新建 `duel_matches`（状态机 `waiting/ready/revealed/expired/cancelled`）与固化种子/结果/终态的触发器，种子开关 `v10.games.duel` 默认关闭；Drizzle 映射与 `DuelMatchRow` 追加在 `database/src/schema.ts`。
- 引擎：`packages/game-engine` 新增纯函数 `deriveDuelRolls(serverSeed, creatorSeed, opponentSeed, nonce=0)`：`creatorRoll = deriveRoll(serverSeed, `${creatorSeed}:${opponentSeed}`, 0)`、`opponentRoll = deriveRoll(serverSeed, `${opponentSeed}:${creatorSeed}`, 0)`（复用 `hmac-sha256-first8-mod10000-v1`），高分胜、相等 `draw`；`DUEL_NONCE=0`。
- 服务/路由：`services/duels.ts` 与 `routes/duels.ts`（在 `app.ts` 注册，统一 `requireUser` + `v10.games.duel` flag 守卫）。`createDuel` 生成 32 字节 `serverSeed` 与其承诺哈希、24h TTL；`joinDuel` 在对局行 `FOR UPDATE` 内将 `waiting → ready`（并发仅 1 人成功，其余 `DUEL_FULL`），校验禁自战与同对手当日上限，写 `duel_invite` 通知；`revealDuel` 锁对局行与双方用户行（按 id 排序），计算 roll/winner，按 `DUEL_PAIR_DAILY_LIMIT=3` 为双方写固定 +1 HP/+2 XP 幂等账本（`duel:<id>:<uid>:HP|XP`，reason `duel_participation`，与输赢无关、无扣除/转移），返回 `verification` 供双方离线复算；`cancelDuel` 仅创建者可取消 `waiting/ready`；`getDuel`/`listMyDuels` 仅参与者可见，揭示前不返回 `serverSeed`/seed，超时按 `expires_at` 自动呈现 `expired` 并在写操作时持久化。
- 红线：无任何 HP 扣除或输赢转移；请求 schema 严格拒绝赌注/金额字段；同对手每日 3 局上限防串通刷战绩。

## V1.0 第三批：团队挑战、哈希闯关与探索宝箱（M4-B15）

- 迁移：`database/migrations/0015_v10_team_stages_chest.sql` 新建 11 张表（`teams`、`team_members`、`team_challenge_definitions/progress/claims`、`stage_definitions`、`user_stage_progress/plays`、`chest_pools`、`chest_commitments`、`user_chest_openings`），含 `team_members_user_uq` 单人单队唯一索引、`user_stage_plays_immutable` / `user_chest_openings_immutable` 只追加触发器、`chest_pools_loot_guard` 概率表校验触发器；种子 2 项团队挑战、5 关闯关、2 个宝箱池与 3 个默认关闭 flag；Drizzle 映射追加在 `database/src/schema.ts`。
- 引擎（`packages/game-engine/src/index.ts`）：新增纯函数 `deriveChestRoll(serverSeed, clientSeed, nonce=0)`（复用 `deriveRoll`）与 `pickChestLoot(lootTable, roll)`（按 `probability*100` 整数累计，强制合计 100，无浮点）；闯关直接复用既有 `commitment/deriveRoll/evaluate`，规则评估限定在 `parity/high-low/lucky-number/hash-color/lucky-wheel/hash-flip`。
- 服务/路由：
  - `services/team-challenges.ts` + `routes/team-challenges.ts`（`/api/teams*`、`/api/admin/team-challenges*`）：建队/加入/离开/领取均在事务内按「队伍行 → 用户行」顺序加锁；进度实时聚合 `game_rounds`（`round.created_at >= member.joined_at`），不写计数器；领取写 `team_challenge_claims` 与 `team_challenge_progress` 快照并写固定 HP/XP 幂等账本；`GET /api/teams/me` 输出队员显示名（`displayNameForUser`），不含 `telegramId`。
  - `services/stages.ts` + `routes/stages.ts`（`/api/stages*`、`/api/admin/stages*`）：用户行锁串行化挑战，幂等重放优先；顺序解锁检查启用关卡链，未解锁 `403 STAGE_LOCKED`；`nonce` 按用户+关卡累计；`/api/stages/plays/:id/verify` 独立复算 `hashMatches/rollMatches/outcomeMatches/hitMatches`；领取一次性固定 HP/XP 幂等账本。
  - `services/chests.ts` + `routes/chests.ts`（`/api/chests*`、`/api/admin/chests*`）：公开概率表 DTO；`chest_commitments` 用户级承诺-揭示（成功开箱轮换，失败不消耗）；用户行锁内校验幂等 → 冷却 → 日限 → 承诺；抽中写只追加 `user_chest_openings`、固定 HP/XP 账本或幂等 `user_cosmetics`；管理端 `PATCH` 校验概率和严格 100%（400）并双写 `chest_pools_loot_guard` 兜底；无任何付费开箱字段。
- 门禁与 RBAC：新接口统一受对应 flag 守卫（关闭返回 `403 FEATURE_DISABLED`，用户端/管理端一致）；用户 token 与 admin token 严格隔离；管理端写经 `makeAdminWriteGuard`，`viewer` 先持久化 `admin.team_challenge|stage|chest.write_denied` 再 403；成功更新分别审计 `admin.team_challenge.updated` / `admin.stage.updated` / `admin.chest.updated`（含 before/after，宝箱含概率表快照）。
- 共享类型：`API_PATHS`、11 个新错误码、团队/闯关/宝箱 DTO 与常量写入 `packages/shared-types`；web zh/en 与 admin 错误码字典、admin 功能开关名称同步；`routes` 在 `app.ts` 注册。

## V1.1 M5 第一批：共用基础 + 免费赛季 + 7 日连签（M5-B01–B04）

- 迁移：`database/migrations/0021_v11_retention.sql` 新建 `seasons`、`season_tasks`、`user_season_claims`（只追加触发器 `user_season_claims_immutable`）、`user_streaks`、`user_privacy_settings`、`user_notification_prefs` 与索引 `point_ledger(user_id, currency, created_at)`、`user_season_claims(season_id)`；种子 6 个 `v11.*` 开关（默认 false、`requires_approval=false`）、1 个 draft 示例赛季（14 天）+ 7 条任务（合计 25 HP / 50 XP）。Drizzle 映射与行类型追加在 `database/src/schema.ts`。
- 共享契约（`packages/shared-types`）：`V11_FEATURE_FLAGS`、赛季/连签/隐私/榜单/精选/收藏/通知偏好 DTO 与 `API_PATHS`（`/api/seasons/*`、`/api/streak`、`/api/admin/seasons*` 及 M5.2/M5.3 预留路径）、11 个新错误码；web zh/en 错误文案与 6 个 i18n 命名空间底座（`seasons/streak/leaderboard/featured/collection/notifyPrefs`）、admin 错误码字典/开关名/审计动作标签同步。
- 赛季服务（`services/seasons.ts` + `routes/seasons.ts`）：`GET /api/seasons/current`、`GET /api/seasons/me`、`POST /api/seasons/:code/claim` 统一 `requireUser + makeFeatureFlagGuard('v11.seasons')`，领取路由 `seasonClaim` 限流 60/min（按用户）。进度只读派生自真实事实表（`game_rounds`、`user_task_progress(daily_signin)`、`user_puzzle_attempts`、`point_ledger(duel_participation)`、`team_challenge_claims`/`user_stage_plays`/`user_chest_openings`），窗口 `[starts_at, ends_at)`，不写进度计数器。领取在事务内锁 `users` 行 → 校验窗口/任务/已领/进度 → 只追加 `user_season_claims` → `recordLedgerEntryTx` 写幂等账本 `season:<code>:<task>:<uid>:HP|XP`（reason `season_reward`）；并发仅 1 次成功，重复 409 `SEASON_ALREADY_CLAIMED`。
- 管理端赛季（M5-B10 随本批落地，受 `v11.seasons`）：`GET/POST /api/admin/seasons`、`PATCH /api/admin/seasons/:id`、`POST .../:id/publish`、`POST .../:id/end`；`requireAdmin` + flag 守卫 + `makeAdminWriteGuard`（viewer 先写 `admin.season.write_denied` 再 403）；`.strict()` 校验 + 上限（任务 1–10、target 1–100、reward 1–20/1–40、时长 3–60 天）+ 唯一 active（服务层校验 + 部分唯一索引兜底 → 409 `SEASON_OVERLAP`）；成功写 `admin.season.created/updated/published/ended` 审计（不含 PII）；真实统计（去重参与人数 / 领取数 / 已发 HP/XP）。后台无修改用户积分/账本/单局结果能力。
- 连签（`services/streak.ts` + `routes/streak.ts` + `services/points.ts` 扩展）：`GET /api/streak`（`requireUser + v11.streak`）只读返回 `{ currentStreak, longestStreak, cycleDay, claimedToday, lastClaimDate, nextBonusDay }`，过期连签只读显示 0 不写库；既有 `POST /api/tasks/daily_signin/claim` 在 `v11.streak` 开启时于同一事务内推进 `user_streaks`，第 7/14… 日额外 +3 HP / +6 XP（幂等键 `streak7:<cycle_start_date>:<uid>:HP|XP`，reason `streak_bonus`），响应增量追加 `streak`；关闭时响应与 V1.0 完全一致且不写 `user_streaks`。日期口径复用 `point-engine.getDailyPeriodKey`（Asia/Phnom_Penh，UTC+7）。
- 红线：仅免费娱乐与固定平台内 HP/XP；无付费赛季、排名奖励、装饰奖励、可交易字段；无假数据（未参与返回 0/空列表）；无新增依赖。

# DATABASE · 表结构与约束

> `0024_v10_membership.sql`（M4-B20，幂等）：`membership_plans`、`user_memberships`、`subscription_orders`（`(provider, provider_ref)` 与 `(provider, idempotency_key)` 唯一）；种子 flag `v10.membership`、`v10.subscription`（默认关闭、需审批）。

- 生产：PostgreSQL 17（`DATABASE_URL`，docker-compose 用 `postgres:17-alpine`）。
- 本地/测试：PGlite（`@electric-sql/pglite`），与生产**同一份迁移 SQL**（PostgreSQL 方言）。
- 迁移文件：`database/migrations/0000_init.sql`（幂等，`IF NOT EXISTS`）；`database/src/migrate.ts` 按文件名顺序执行并记录到 `_migrations`。
- 所有时间列为 `timestamptz`；主键 `uuid`，默认 `gen_random_uuid()`。
- 执行迁移：`pnpm --filter @hash-play/database migrate`（本地 PGlite 目录 `.pglite`）；API 启动时也会自动迁移。

## 表一览
| 表 | 作用 | 关键约束 |
| --- | --- | --- |
| `users` | 平台用户 + 邀请关系 | `telegram_id` 唯一；`invite_code` 唯一且格式 `^[A-Z0-9]{8}$`；`status ∈ (active,banned)`；`language_code ∈ (zh,en)`；`invited_by <> id`；`nickname` 1–32 字符或 NULL |
| `invite_bindings` | 邀请绑定事实（只追加） | `invitee_id` 唯一（一人只能被绑一次）；`invitee_id <> inviter_id`；`channel` 四值枚举 |
| `invite_events` | 邀请事件流水（统计/审计） | `type ∈ (bind_attempt, bind_success, bind_rejected)` |
| `sessions` | 用户/管理员会话（可吊销） | `token_hash` 唯一；`subject_type ∈ (user,admin)` |
| `admins` | 管理后台账号 | `username` 唯一；`role ∈ (super_admin,operator,viewer)`；`status ∈ (active,disabled)` |
| `audit_logs` | 审计日志 | `actor_type ∈ (admin,user,system)`；按 `action`、`created_at` 索引 |
| `notifications` | 站内通知 | `user_id` 外键；按 `(user_id, created_at)`、`(user_id, read_at)` 索引 |
| `events` | 可选埋点（V0.1 未写入） | 按 `name` 索引 |

## users 字段说明
| 列 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid PK | 平台 USER ID（对外展示 `user.id`） |
| telegram_id | bigint UNIQUE | Telegram 数字 ID，唯一身份依据（换 username 仍是同一人） |
| username / first_name / last_name / nickname | text | 每次登录更新前三者；nickname 由用户在个人中心设置，优先作为 displayName |
| language_code | text | 归一化为 `zh` / `en` |
| status | text | `active` / `banned` |
| invite_code | text UNIQUE | 专属邀请码，8 位大写字母+数字，随机生成并检查冲突 |
| invited_by | uuid FK→users.id | 邀请人；首次绑定时写入，**之后不可更改** |
| invite_bound_at | timestamptz | 绑定时间 |
| notify_opt_in | boolean | 站内通知开关（默认 true）；关闭后不再为新好友生成通知 |
| avatar_cosmetic / frame_cosmetic / badge_cosmetic | text NULL（迁移 0010 新增，FK `cosmetic_items.code`） | M4-B06 当前佩戴装饰键；展示时若物品禁用/类型不符回退 `null`，不清除已选键 |
| created_at / last_seen_at / last_login_at | timestamptz | 时间戳 |

## 反作弊：服务层 + 数据库双保险
服务层（`apps/api/src/services/invite.ts` `attemptBindInvite`）依次校验：ref 格式/存在性（无效→ignored）→ 同一 telegram_id/自邀 → 已绑定 → 循环（沿 `invited_by` 向上追溯）。

数据库层兜底（触发器，绕过服务层直接写库也会被拒）：
| 触发器 | 触发 | 抛出的异常文本 | 服务层映射 |
| --- | --- | --- | --- |
| `users_invite_binding_guard` | `users` INSERT / UPDATE OF `invited_by` | `invite_binding_immutable`（已绑定后修改 invited_by 或 invite_bound_at） | `INVITE_ALREADY_BOUND` |
| 同上 | 同上 | `invite_self_not_allowed`（`invited_by = id`） | `INVITE_SELF_NOT_ALLOWED` |
| 同上 | 同上 | `invite_cycle_detected`（A→B→A） | `INVITE_CYCLE_DETECTED` |
| `invite_bindings_immutable` | `invite_bindings` UPDATE / DELETE | `invite_binding_immutable` | `INVITE_ALREADY_BOUND` |
| 唯一索引 `invite_bindings_invitee_uq` | 同一 invitee 第二次插入 | `duplicate key ... invite_bindings_invitee_uq` | `INVITE_ALREADY_BOUND` |
| 唯一索引 `users_invite_code_uq` / `users_telegram_id_uq` | 重复邀请码/teg id | `duplicate key` | 由建号流程处理（onConflictDoNothing / 重新生成） |

触发器同时把 `invite_bound_at` 补为 `now()`（若写入 `invited_by` 时未带时间）。`mapDbError()`（`apps/api/src/errors.ts`）负责把 Drizzle 包装后的 PG 错误还原成业务错误码。

> 说明：测试 `tests/admin-system.test.ts` 的「数据库层双保险」用例直接 `UPDATE/DELETE` 绕过服务层，验证上述触发器确实生效。

## 本地 vs 生产
| | 本地/测试 | 生产 |
| --- | --- | --- |
| 驱动 | PGlite（目录 `.pglite` 或 `memory://`） | `pg.Pool`（node-postgres） |
| 选择逻辑 | `DATABASE_URL` 为空 → PGlite | 设置 `DATABASE_URL` → PostgreSQL |
| 工厂 | `connectDb()` / `createDb(client, driver)`（`database/src/index.ts`） | 同一个函数 |

## 备份与恢复
见 ROLLBACK.md：PostgreSQL 用 `pg_dump`/`psql`，PGlite 用目录打包；脚本 `deploy/backup.sh`、`deploy/rollback.sh`。

## 数据保留
- `sessions` 过期/吊销后不自动删除（V0.1 不做清理任务），可后续加定时清理。
- 不存任何支付、资金、身份证件类字段（红线）。

## M2 游戏表（迁移 `0001_games.sql`）

| 表 | 主键 / 重要字段 | 约束与用途 |
| --- | --- | --- |
| game_modules | code PK；name、enabled、rules_version、sort_order、updated_at | 迁移初始化三款模块；无用户级结果配置 |
| game_rule_versions | (game_code, version) PK；rules_json、created_at | FK game_modules；版本>0；规则快照只追加，触发器拒绝 UPDATE/DELETE |
| game_commitments | user_id PK/FK users；server_seed、server_seed_hash、created_at | 用户共用的下一轮承诺；未消费 seed 仅存在服务端，不返回 API |
| user_game_state | (user_id, game_code) PK；nonce、client_seed | FK users/game_modules；nonce≥0，各游戏从 0 开始 |
| game_rounds | id UUID PK；user_id、game_code、rules_version、option、roll、hit、client_seed、server_seed、server_seed_hash、nonce、status、idempotency_key、created_at、revealed_at | FK users、复合 FK 规则版本；roll 0–9999、nonce≥0、status 固定 revealed；用户+幂等key唯一（NULL 可多条）；用户+游戏+nonce唯一；用户时间索引用于历史；只追加 |

承诺单独存储，不创建空结果的 committed round；play 在同一事务完成揭示轮次写入、nonce+1、承诺轮换。用户行 `FOR UPDATE` 保证同用户并发不重复消费；模块 `FOR SHARE` 与后台启停更新互斥。数据库事务/行锁同时兼容 PostgreSQL 与 PGlite。访问记录时服务层固定加 user_id 条件；数据库本身不启用 RLS。

seed 存储为明文 hex，待用 seed 不写日志/不经后台返回。采用此方案避免新增密钥配置；部署应使用受控数据库权限和磁盘/备份加密。拥有数据库读取权限的人可看到待用 seed，此方案不防御数据库泄露。新表迁移未应用到当前运行中的 `.pglite`；下次经批准部署启动时由现有迁移机制应用，不能在服务运行期间对其手工执行迁移。

## M3 积分与任务表（迁移 `0002_points.sql`）

PostgreSQL 17 方言（兼容 PGlite），全程 `IF NOT EXISTS` / `CREATE OR REPLACE FUNCTION` / `DROP TRIGGER IF EXISTS` / `ON CONFLICT DO NOTHING`，可重复幂等执行。

| 表 | 主键 / 重要字段 | 约束与用途 |
| --- | --- | --- |
| `point_accounts` | `user_id` PK/FK `users`；`hp_balance`、`xp`、`level`、`updated_at` | `hp_balance >= 0`、`xp >= 0`、`level >= 1`；无现金/钱包/充值字段 |
| `point_ledger` | `id` UUID PK；`user_id` FK；`currency`、`delta`、`reason`、`ref_type`、`ref_id`、`idempotency_key`、`created_at` | `currency IN ('HP','XP')`、`delta <> 0`、`currency <> 'XP' OR delta > 0`；唯一索引 `(user_id, idempotency_key)`；索引 `(user_id, created_at DESC, id DESC)`；触发器 `point_ledger_immutable` 禁止 UPDATE/DELETE（只追加） |
| `task_definitions` | `code` PK；`name`、`name_key`、`description_key`、`kind`、`target`、`reward_hp`、`reward_xp`、`daily_limit`、`enabled`、`sort_order`、`version`、`updated_at` | `kind IN ('newbie','daily','achievement')`；初始种子 5 条任务（`ON CONFLICT DO NOTHING`） |
| `user_task_progress` | `(user_id, task_code, period_key)` PK；`progress`、`target`、`claimed_at`、`updated_at` | FK `users` / `task_definitions`；每日任务 `period_key` 为 `Asia/Phnom_Penh` 日期 `YYYY-MM-DD`，新手/成就为 `lifetime` |

事务与并发：领取任务、游戏完成发奖与管理员调整均在事务内先 `SELECT ... FROM users WHERE id = $1 FOR UPDATE` 串行化同用户写操作，再先插 `point_ledger`（依靠 `(user_id, idempotency_key)` 唯一约束防重）并同步更新 `point_accounts` 与 `user_task_progress`。迁移 `0002_points.sql` 未应用到当前运行中的 `.pglite`。

## M4 第一批迁移（未应用到运行库）

| 文件 | 变更 | 幂等方式 |
| --- | --- | --- |
| `0003_feature_flags.sql` | 新增 feature_flags；扩展 notifications_type_chk 为八种站内消息 | CREATE IF NOT EXISTS / ON CONFLICT DO NOTHING / DROP CONSTRAINT IF EXISTS 后重建 |
| `0004_v04_games.sql` | 新三款 game_modules（默认 false、v1）与不可变规则快照 | ON CONFLICT DO NOTHING |

`feature_flags`：`key text PK`、`description text NOT NULL`、`enabled boolean NOT NULL DEFAULT false`、`requires_approval boolean NOT NULL DEFAULT false`、`approved_by text NULL`、`approved_at timestamptz NULL`、`updated_at timestamptz NOT NULL DEFAULT now()`；审批人/时间必须同空或同非空。六个 `v04.*` 种子与权限详见 API_SPEC；rewards 必须批准。重复执行保留已有启用与批准状态，不强制重置。审计复用 audit_logs，批准与更新和审计同事务；拒绝审计需提交。

新游戏种子：hash-color / lucky-wheel / hash-flip，sort_order 4/5/6；规则快照与引擎 canonical options 一致；原三款及账本约束不变。play 先锁用户，再共享锁 flag，再共享锁模块，管理端更新对应行时互斥。

本批不包含 B05–B07 成就/装饰/兑换表，后续必须使用新的迁移序号，**不得回写已经交付的 0004**。测试使用独立内存 PGlite 与 `artifacts/tmp-pglite-v04`；未对 `.pglite` 运行迁移。

## M4 第二批迁移（`0009`–`0011`，B05–B07，未应用到运行库）

三个文件均为 PostgreSQL 17 方言（兼容 PGlite），全程 `CREATE TABLE/INDEX IF NOT EXISTS`、`ALTER TABLE ... ADD COLUMN IF NOT EXISTS`、`CREATE OR REPLACE FUNCTION`、`DROP TRIGGER IF EXISTS`、`ON CONFLICT DO NOTHING`，重复执行幂等且保留已有配置、库存与兑换记录。未回写 0000–0008。

| 文件 | 变更 |
| --- | --- |
| `0009_v04_achievements.sql` | 新增 `achievement_definitions`、`user_achievements`；种子 7 条成就 |
| `0010_v04_cosmetics.sql` | 新增 `cosmetic_items`、`user_cosmetics`；`users` 增加 `avatar_cosmetic / frame_cosmetic / badge_cosmetic` 三列（可空，FK → `cosmetic_items.code`）；种子 14 条内置装饰 |
| `0011_v04_rewards.sql` | 新增 `reward_items`、`reward_redemptions`（只追加触发器）；种子 4 条内部虚拟权益 |

### B05 成就表（0009）

| 表 | 主键 / 字段 | 约束与用途 |
| --- | --- | --- |
| `achievement_definitions` | `code` PK；`name`、`name_key`、`description_key`、`metric_key`、`threshold`、`reward_hp`、`reward_xp`、`badge_key`、`enabled`、`sort_order`、`version`、`updated_at` | `metric_key IN (roundsCount, inviteCount, level, streakDays, distinctGamesPlayed, puzzleSolvedCount, hp, xp)`；`threshold > 0`；`reward_hp >= 0`、`reward_xp >= 0`；`version > 0`；奖励仅平台内非现金 HP/XP 与内置徽章键 |
| `user_achievements` | `(user_id, achievement_code)` PK；`unlocked_at`、`claimed_at`、`period_key` | FK `users` / `achievement_definitions`；`period_key = 'lifetime'`；`claimed_at IS NULL OR unlocked_at IS NOT NULL`；索引 `(user_id)` |

种子（`ON CONFLICT DO NOTHING`）：`first_round`、`rounds_10`、`rounds_50`、`invite_1`、`level_2`、`hp_100`、`explorer_3`。`GET /api/achievements` 只读聚合真实事实表，不写 `user_achievements`；领取时在用户行锁内写入/更新并写账本（幂等键 `ach:<code>:HP` / `ach:<code>:XP`）。

### B06 装饰表（0010）

| 表 | 主键 / 字段 | 约束与用途 |
| --- | --- | --- |
| `cosmetic_items` | `code` PK；`type`、`name`、`name_key`、`asset_key`、`enabled`、`sort_order`、`updated_at` | `type IN (avatar, frame, badge)`；`code` / `asset_key` 格式 `^[a-z0-9_]{1,64}$`；索引 `(type, asset_key)`、`(type, sort_order)`；不存外部 URL，白名单由 shared-types `COSMETIC_ASSET_KEYS` 强制 |
| `user_cosmetics` | `(user_id, cosmetic_code)` PK；`acquired_at` | FK `users` / `cosmetic_items`；索引 `(cosmetic_code)` |

种子 14 条（avatar 4 / frame 4 / badge 6），`asset_key` 与 `COSMETIC_ASSET_KEYS` 一致。佩戴状态存 `users.avatar_cosmetic / frame_cosmetic / badge_cosmetic`（可空表示默认外观），不建独立佩戴表。

### B07 内部权益表（0011）

| 表 | 主键 / 字段 | 约束与用途 |
| --- | --- | --- |
| `reward_items` | `code` PK；`name`、`name_key`、`description_key`、`cost_hp`、`grant_type`、`grant_ref`、`stock`、`per_user_limit`、`enabled`、`sort_order`、`updated_at` | `code` 格式 `^[a-z0-9_]{1,64}$`；`cost_hp > 0`；`grant_type IN ('cosmetic','title','event_pass')`；`grant_ref` 非空；`stock IS NULL OR stock >= 0`；`per_user_limit IS NULL OR per_user_limit > 0`；索引 `(enabled, sort_order, code)`；无现金/卡密/实物字段 |
| `reward_redemptions` | `id` uuid PK；`user_id`、`reward_code`、`cost_hp`、`grant_type`、`grant_ref`、`status`、`idempotency_key`、`created_at` | FK `users` / `reward_items`；`cost_hp > 0`；`grant_type` 同上三值 CHECK；`status = 'completed'`；`idempotency_key` 长度 1–128；唯一索引 `(user_id, idempotency_key)`；索引 `(user_id, created_at)`、`(reward_code, user_id)`；触发器 `reward_redemptions_immutable` 禁止 UPDATE/DELETE（只追加），异常文本 `reward_redemptions_immutable` 由 `mapDbError` 映射为 `409 BAD_REQUEST` |

种子 4 条（`ON CONFLICT DO NOTHING`）：`reward_avatar_nova`、`reward_frame_bronze`、`reward_title_veteran`、`reward_event_pass_weekly`。`title` / `event_pass` 仅在 `reward_redemptions` 记录 `grant_type + grant_ref` 凭据，不另建表；库存用单列 `stock` 条件扣减（`WHERE stock > 0`）防超卖。

本地验证仅用独立 PGlite（`artifacts/tmp-pglite-v04b` 或测试内存库），未对运行中 `.pglite` 执行迁移。

## M4 第三批迁移（`0012_v05_crm_ops.sql`，B08–B10，未应用到运行库）

PostgreSQL 17 方言（兼容 PGlite），全程 `CREATE TABLE/INDEX IF NOT EXISTS` / `ON CONFLICT DO NOTHING`，重复执行幂等且保留既有数据。未回写 0000–0011。**无任何敏感隐私列（手机号/证件/地址/支付/钱包/卡密）与资金字段**；备注与反馈正文仅纯文本（`char_length` 1–2000 锁定）。

| 表 | 主键 / 字段 | 约束与索引 |
| --- | --- | --- |
| `user_tags` | `code` PK；`name`、`color`、`created_at` | `code ~ '^[a-z0-9_]{1,64}$'`；`name` 1–32 唯一（`user_tags_name_uq`）；`color` 可空 1–32 |
| `user_tag_links` | `(user_id, tag_code)` PK；`assigned_by`、`created_at` | FK `users` / `user_tags` / `admins`（`tag_code` 与 `user_id` 级联删除）；索引 `(tag_code, created_at DESC)`、`(user_id, created_at DESC)` |
| `user_notes` | `id` uuid PK；`user_id`、`author_admin_id`、`body`、`created_at` | 只存文本列；`body` 1–2000；索引 `(user_id, created_at DESC, id DESC)`、`(author_admin_id, created_at DESC)` |
| `campaigns` | `code` PK；`name`、`name_key`、`description_key`、`starts_at`、`ends_at`、`reward_hp`、`reward_xp`、`reward_cosmetic_code` 可空 FK `cosmetic_items(code)`、`enabled`、`created_at` | `code` 格式同标签；`ends_at > starts_at`；奖励 HP/XP ≥0（仅平台内固定奖励与内置装饰）；默认 `enabled=false`；索引 `(enabled, starts_at, ends_at)`、`created_at DESC` |
| `campaign_participations` | `(user_id, campaign_id)` PK；`joined_at`、`claimed_at` 可空 | FK `users` / `campaigns(code)` 级联；`claimed_at IS NULL OR claimed_at >= joined_at`；索引 `(campaign_id, joined_at DESC)`、`(user_id, joined_at DESC)` |
| `message_templates` | `code` PK；`title_key`、`body`、`audience_filter` jsonb、`created_at` | `code` 格式；`title_key` 1–128；`body` 1–2000；`audience_filter` 必须为 JSON object；索引 `created_at DESC` |
| `message_dispatches` | `id` uuid PK；`template_code`、`admin_id`、`idempotency_key`、`total`、`enqueued_count`、`skipped_count`、`created_at` | FK `message_templates` / `admins`；`idempotency_key` 1–128 唯一（`message_dispatches_idempotency_uq`）；计数非负；索引 `(template_code, created_at DESC)`、`(admin_id, created_at DESC)` |
| `feedback_tickets` | `id` uuid PK；`user_id`、`body`、`status`、`created_at`、`updated_at` | `body` 1–2000；`status IN ('open','replied','closed')`；索引 `(user_id, created_at DESC)`、`(status, created_at DESC)`、`created_at DESC` |
| `feedback_replies` | `id` uuid PK；`ticket_id`、`admin_id`、`body`、`created_at` | FK `feedback_tickets`（级联）/ `admins`；`body` 1–2000；索引 `(ticket_id, created_at ASC)` |
| `daily_metrics_snapshots` | `(date, metric_key)` PK；`value_json` jsonb、`created_at` | `metric_key` 1–64；可选只读缓存，源头始终可重算 |

新增开关种子（全部默认 `enabled=false`、`requires_approval=false`）：`v05.crm`、`v05.analytics`、`v05.campaigns`、`v05.feedback`。`v05.campaigns` 若涉及商业化活动仍须另行审批（见 D-46）。

本地验证仅用独立 PGlite（测试内存库与 `artifacts/tmp-pglite-v05b` 隔离目录），未对运行中 `.pglite` 执行迁移。

## M4 第四批迁移（`0013_v10_social_factory.sql`，M4-B13，未应用到运行库）

PostgreSQL 17 方言（兼容 PGlite），全程 `IF NOT EXISTS` / `ON CONFLICT DO NOTHING` 幂等；不改写 0000–0012。无投注/赔率/奖池/充值/提现/可交易奖励字段；`puzzle_definitions` 不存答案明文，`user_puzzle_attempts.submitted_answer` 仅存归一化答案的 `sha256(period_key + ':' + answer)` 64 位小写 hex。

| 对象 | 主键 / 字段 | 约束与用途 |
| --- | --- | --- |
| `game_modules` 种子 | `hash-racing`（`sort_order=7`，默认 `enabled=false`） | 仅 flag `v10.games.racing` 开启后才可游玩；`game_rule_versions` 追加 `('hash-racing', 1)` 规则快照（`options: track_1..track_5`） |
| `puzzle_definitions` | `id` uuid PK；`period_key`、`difficulty`、`prompt_key`、`params_json` jsonb、`answer_hash`、`reward_hp`、`reward_xp`、`enabled`、`created_at` | `period_key` 格式 `YYYY-MM-DD` 唯一（`puzzle_definitions_period_key_uq`）；`difficulty IN (easy,normal,hard)`；`prompt_key` 1–128；`answer_hash` 64 位小写 hex；奖励非负整数；`params_json` 必须为 JSON object；索引 `(enabled, period_key DESC)` |
| `user_puzzle_attempts` | `id` uuid PK；`user_id` FK `users`、`puzzle_id` FK `puzzle_definitions`、`submitted_answer`、`solved`、`attempt_no`、`created_at` | `attempt_no > 0`；`submitted_answer` 1–64（实际为 64 位答案哈希）；唯一索引 `(user_id, puzzle_id, attempt_no)`、每人每题仅 1 条 `solved=true` 的部分唯一索引 `user_puzzle_attempts_solved_uq`；索引 `(user_id, created_at DESC)`、`(puzzle_id, created_at DESC)` |

新增开关种子（`ON CONFLICT DO NOTHING`，均 `requires_approval=false`、默认 `enabled=false`）：`v10.games.racing`、`v10.games.puzzle`。

本地验证仅用测试内存 PGlite 与 `artifacts/tmp-pglite-v10b13` 隔离目录（4010 临时实例），未对运行中 `.pglite` 执行迁移。

## M4 第五批迁移（`0014_v10_duel.sql`，M4-B14，未应用到运行库）

PostgreSQL 17 方言（兼容 PGlite），`CREATE TABLE/INDEX IF NOT EXISTS` / `ON CONFLICT DO NOTHING` 幂等；不改写 0000–0013。无投注/赔率/奖池/充值/提现/可交易奖励字段。

| 对象 | 主键 / 字段 | 约束与索引 |
| --- | --- | --- |
| `duel_matches` | `id` uuid PK；`code`、`game_code`（固定 `duel`）、`creator_id` FK `users`、`opponent_id` 可空 FK `users`、`status`、`server_seed`、`server_seed_hash`、`creator_seed`、`opponent_seed` 可空、`creator_roll`/`opponent_roll` 可空、`winner_id` 可空 FK `users`、`expires_at`、`revealed_at` 可空、`created_at` | `code` 4–32 位大写字母数字唯一（`duel_matches_code_uq`）；`status IN (waiting,ready,revealed,expired,cancelled)`；`opponent_id <> creator_id`；roll 0–9999；`server_seed_hash` 64 位小写 hex；seed 1–128；`revealed` 必须已加入且含双方 seed/roll/revealed_at；索引 `(creator_id, created_at DESC)`、`(opponent_id, created_at DESC)`、`(status, expires_at)`、`(creator_id, opponent_id, revealed_at DESC)`；触发器 `duel_matches_seeds_immutable`：种子/创建者/对手身份/房间码不可改，终态（revealed/expired/cancelled）不可迁移，`revealed` 后结果（roll/winner/revealed_at）不可改 |

新增开关种子：`v10.games.duel`（`requires_approval=false`，默认 `enabled=false`）。

本地验证仅用测试内存 PGlite 与 `artifacts/tmp-pglite-v10b14` 隔离目录（4010 临时实例），未对运行中 `.pglite` 执行迁移。

## M4 第六批迁移（`0015_v10_team_stages_chest.sql`，M4-B15，未应用到运行库）

PostgreSQL 17 方言（兼容 PGlite），全程 `CREATE TABLE/INDEX IF NOT EXISTS` / `CREATE OR REPLACE FUNCTION` / `DROP TRIGGER IF EXISTS` / `ON CONFLICT DO NOTHING` 幂等；不改写 0000–0014。无投注/赔率/奖池/充值/提现/可交易奖励字段；奖励仅固定平台内 HP/XP 与内置装饰键；无付费开箱字段。

### 团队挑战表

| 表 | 主键 / 字段 | 约束与索引 |
| --- | --- | --- |
| `teams` | `id` uuid PK；`code` 8 位 `[A-Z0-9]`；`name`、`owner_id` FK `users`、`max_members`（默认 5）、`status`、`created_at` | `code ~ '^[A-Z0-9]{8}$'` 唯一（`teams_code_uq`）；`name` 长度 1–32；`max_members BETWEEN 2 AND 10`；`status IN (active, disbanded)`；索引 `(owner_id)`、`(status, created_at DESC)` |
| `team_members` | `(team_id, user_id)` PK；`role`、`joined_at` | FK `teams`（级联）/ `users`；`role IN (owner, member)`；**唯一索引 `team_members_user_uq (user_id)` 强制单人仅属于 1 支队伍**；索引 `(team_id, joined_at, user_id)` |
| `team_challenge_definitions` | `code` PK；`name_key`、`description_key`、`metric`（固定 `game_rounds`）、`target > 0`、`reward_hp/xp >= 0`、`enabled`、`sort_order`、`created_at` | `code ~ '^[a-z0-9_]{1,64}$'`；种子 `team_rounds_10`（10 次，+5 HP/+10 XP）、`team_rounds_30`（30 次，+10 HP/+20 XP） |
| `team_challenge_progress` | `(team_id, challenge_code, period_key)` PK；`progress >= 0`、`target > 0`、`completed_at`、`updated_at` | FK `teams`（级联）/ `team_challenge_definitions`；领取时记录达成快照与 `completed_at`；实际进度始终按真实 `game_rounds` 聚合 |
| `team_challenge_claims` | `(team_id, challenge_code, period_key, user_id)` PK；`claimed_at`、`granted_hp/xp >= 0` | FK `teams` / `team_challenge_definitions` / `users`；主键保证每成员每挑战仅领取一次；索引 `(user_id, claimed_at DESC)` |

团队进度口径：当前队员各自 `team_members.joined_at` 之后完成的 `game_rounds` 计数（不含入队前历史轮次）；周期键固定 `lifetime`。财务/套利：`team_members_user_uq` + 事务内队伍/用户行锁防并发入第二队；奖励账本幂等键 `team:<teamId>:<code>:<userId>:HP|XP`（reason `team_challenge_reward`）。队长离开时转让给最早加入成员，无成员则 `status=disbanded`。

### 哈希闯关表

| 表 | 主键 / 字段 | 约束与索引 |
| --- | --- | --- |
| `stage_definitions` | `stage_no` int PK；`code` 唯一、`name_key`、`description_key`、`rule_json` jsonb、`rules_version > 0`、`reward_hp/xp >= 0`、`enabled`、`created_at` | `stage_no > 0`；`code ~ '^[a-z0-9_]{1,64}$'`；`rule_json` 为 object；5 条种子（`stage_01_parity_even` … `stage_05_flip_heads`，奖励 2/5、3/6、4/8、5/10、6/12，`dailyPlayLimit=3`） |
| `user_stage_progress` | `(user_id, stage_no)` PK；`best_roll`（0–9999 或 NULL）、`cleared_at`、`claimed_at`、`updated_at` | FK `users` 级联 / `stage_definitions`；`claimed_at IS NULL OR cleared_at IS NOT NULL` |
| `user_stage_plays` | `id` uuid PK；`user_id`、`stage_no`、`rules_version`、`evaluation`、`target`、`client_seed`（1–128）、`server_seed`/`server_seed_hash`（64 位小写 hex）、`nonce >= 0`、`roll` 0–9999、`outcome`、`hit`、`idempotency_key` 可空、`created_at` | FK `users` / `stage_definitions`；唯一索引 `(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL`（`user_stage_plays_idempotency_uq`）、`(user_id, stage_no, nonce)`（`user_stage_plays_nonce_uq`）；索引 `(user_id, stage_no, created_at DESC)`；**触发器 `user_stage_plays_immutable` 禁止 UPDATE/DELETE（只追加）**，异常文本 `user_stage_plays_immutable` 由 `mapDbError` 映射 409 `BAD_REQUEST` |

闯关复算与 M2 一致：`commitment(serverSeed)=sha256`、`roll=HMAC_SHA256(serverSeed, clientSeed:nonce) 前 8 hex % 10000`；`nonce` 为该用户该关累计挑战数；`outcome` 由 `evaluate(rule.evaluation, target, roll)` 计算。顺序解锁基于启用关卡升序；每关每日（Asia/Phnom_Penh）挑战上限取 `rule_json.dailyPlayLimit`。领取写幂等账本 `stage:<stageNo>:<userId>:HP|XP`（reason `stage_reward`，refType `stage`）。

### 探索宝箱表

| 表 | 主键 / 字段 | 约束与索引 |
| --- | --- | --- |
| `chest_pools` | `code` PK；`name_key`、`description_key`、`loot_table_json` jsonb、`cooldown_seconds >= 0`、`daily_limit >= 1`、`enabled`（默认 false）、`sort_order`、`updated_at` | `code ~ '^[a-z0-9_]{1,64}$'`；`loot_table_json` 为 JSON array；**触发器 `chest_pools_loot_guard` + 函数 `chest_loot_table_valid` 校验每档 `probability` 为 1–100 整数且合计严格等于 100、`kind IN (hp,xp,cosmetic)`、hp/xp 需正整数 `amount`、cosmetic 需合法 `cosmeticCode`，违者抛 `chest_loot_table_invalid`**；种子 `explore_basic`（3600s / 日限 3；hp 2 55% + xp 5 30% + badge_first_challenge 10% + frame_bronze 5%）、`explore_frame`（86400s / 日限 1；hp 3 50% + xp 8 30% + frame_silver 20%），均 `enabled=false` |
| `chest_commitments` | `user_id` PK FK `users` 级联；`server_seed`、`server_seed_hash`（64 位小写 hex）、`created_at` | 用户级待用承诺（pending seed 仅服务端保存，不返回 API）；成功开箱后消耗并轮换 |
| `user_chest_openings` | `id` uuid PK；`user_id`、`pool_code` FK `chest_pools`、`server_seed`/`server_seed_hash`、`client_seed`（1–128）、`nonce`（固定 0）、`roll` 0–9999、`loot_code`、`reward_json`（object）、`idempotency_key`（1–128）、`created_at` | FK `users` / `chest_pools`；唯一索引 `(user_id, idempotency_key)`（`user_chest_openings_idempotency_uq`）；索引 `(user_id, pool_code, created_at DESC)`、`(user_id, created_at DESC)`；**触发器 `user_chest_openings_immutable` 禁止 UPDATE/DELETE（只追加）**，异常文本 `user_chest_openings_immutable` → 409 `BAD_REQUEST` |

宝箱事务在用户行 `FOR UPDATE` 内依次校验幂等、冷却（同用户同宝箱最近开箱 + `cooldown_seconds`）、日限（Asia/Phnom_Penh 当日）与承诺；抽中 `roll = deriveRoll(serverSeed, clientSeed, 0)`，按概率表顺序累计 `probability*100` 命中档位；hp/xp 写幂等账本 `chest:<openingId>:HP|XP`（reason `chest_open`，refType `chest_opening`），cosmetic 幂等写 `user_cosmetics`。无任何付费/价格/钥匙字段。

新增开关种子（`ON CONFLICT DO NOTHING`，均 `requires_approval=false`、默认 `enabled=false`）：`v10.team_challenge`、`v10.hash_stages`、`v10.explore_chest`。本批未新增 `game_modules` / `game_rule_versions` 种子。

本地验证仅用测试内存 PGlite 与 `artifacts/tmp-pglite-v10b15` 隔离目录（4010 临时实例），未对运行中 `.pglite` 执行迁移。

## M4 第七批迁移（`0016_v10_support_tickets.sql`，M4-B17，未应用到运行库）

PostgreSQL 17 方言（兼容 PGlite），`ADD COLUMN IF NOT EXISTS` / `CREATE TABLE/INDEX IF NOT EXISTS` / `ON CONFLICT DO NOTHING` 幂等；不改写 0000–0015；无支付/证件/隐私字段。

| 对象 | 主键 / 字段 | 约束与索引 |
| --- | --- | --- |
| `feedback_tickets` 扩展 | 追加 `assigned_admin_id` uuid 可空 FK `admins`、`priority` text 默认 `normal`、`category` text 默认 `general`、`rating` integer 可空 | CHECK `priority IN (low,normal,high)`、`category IN (general,account,invite,points,game,other)`、`rating IS NULL OR rating BETWEEN 1 AND 5`；索引 `(priority, created_at DESC)`、`(assigned_admin_id, created_at DESC)`；`status` 沿用 `open/replied/closed` |
| `ticket_messages` | `id` uuid PK；`ticket_id` FK `feedback_tickets`（级联）、`sender_type`、`sender_id` uuid、`body`、`created_at` | `sender_type IN (user,admin,system)`；`char_length(body) BETWEEN 1 AND 1000`；索引 `(ticket_id, created_at ASC, id ASC)` |

迁移将历史 `feedback_tickets.body` 回填为 `ticket_messages` 首条用户消息，并将历史 `feedback_replies` 回填为 `admin` 消息（`NOT EXISTS` 幂等）。新增开关种子 `v10.support`（`requires_approval=false`，默认 `enabled=false`）。本地验证仅用测试内存 PGlite，未对运行中 `.pglite` 执行迁移。

## M4 第八批迁移（`0017_v10_risk_audit.sql`，M4-B18，未应用到运行库）

PostgreSQL 17 方言（兼容 PGlite），`CREATE TABLE/INDEX IF NOT EXISTS` / `ON CONFLICT DO NOTHING` 幂等；不改写 0000–0016；无支付/隐私证件字段。

| 对象 | 主键 / 字段 | 约束与索引 |
| --- | --- | --- |
| `risk_rules` | `code` PK；`threshold_json` jsonb、`severity`、`action`（默认 `alert_only`）、`enabled`（默认 true）、`updated_at` | `code ~ '^[a-z0-9_]{1,64}$'`；`jsonb_typeof(threshold_json)='object'`；`severity IN (low,medium,high)`；`action IN (alert_only,flag_review)`；种子 `high_frequency_invite` / `invite_rejected_burst` / `puzzle_abuse` / `admin_write_denied_burst`（均 `alert_only`） |
| `risk_alerts` | `id` uuid PK；`user_id` 可空 FK `users`、`rule_code` FK `risk_rules`、`severity`、`evidence_json` jsonb、`status`（默认 `open`）、`handled_by` 可空 FK `admins`、`handled_at` 可空、`created_at` | `severity IN (low,medium,high)`；`status IN (open,confirmed,dismissed)`；`evidence_json` object；`risk_alerts_handled_chk` 约束 open 无处理人/处理时间、confirmed/dismissed 必须有；索引 `(status, created_at DESC, id DESC)`、`(severity, created_at DESC)`、`(user_id, created_at DESC)`、`(rule_code, user_id, created_at DESC)` |

新增开关种子 `v10.risk`（`requires_approval=false`，默认 `enabled=false`）。本地验证仅用测试内存 PGlite，未对运行中 `.pglite` 执行迁移。

## M4 第九批迁移（`0018_v10_dsh_status.sql`，M4-B19，未应用到运行库）

无新表/无新列：仅幂等种子开关 `v10.dsh_status`（`requires_approval=false`，默认 `enabled=false`），`ON CONFLICT (key) DO NOTHING`。`/api/dsh/status` 只读现有 `_migrations`、`feature_flags`、`users`、`game_rounds`、`risk_alerts` 表与进程内滑窗统计；不写库。本地验证仅用测试内存 PGlite，未对运行中 `.pglite` 执行迁移。

## M4 第十批迁移（`0019_perf_indexes.sql`，M4-B22，未应用到运行库）

PostgreSQL 17 方言（兼容 PGlite），仅 `CREATE INDEX IF NOT EXISTS`，不改表结构/数据，不回写 0000–0018：
- `game_rounds (user_id, created_at DESC, id DESC)`、`game_rounds (user_id, game_code, created_at DESC, id DESC)`、`game_rounds (created_at DESC)`（历史/游标分页/24h 统计）
- `users (last_seen_at DESC)`（DSH 24h 活跃统计）
- `notifications (user_id, created_at DESC, id DESC)`、`audit_logs (created_at DESC, id DESC)`（列表稳定排序/游标）
- `sessions (expires_at, id)`（过期会话清理）

无新增 flag。本地验证仅用测试内存 PGlite，未对运行中 `.pglite` 执行迁移。

## M4 第十一批迁移（`0020_v10_game_factory.sql`，M4-B16，未应用到运行库）

PostgreSQL 17 方言（兼容 PGlite），`CREATE TABLE/INDEX IF NOT EXISTS` / `ON CONFLICT DO NOTHING` 幂等；不改写 0000–0019。无脚本/代码存储列，无赔率/资金字段。

| 对象 | 主键 / 字段 | 约束与索引 |
| --- | --- | --- |
| `game_factory_drafts` | `id` uuid PK；`game_code`、`template_type`、`params_json` jsonb、`status`（默认 `draft`）、`created_by` FK `admins`、`approved_by` 可空 FK `admins`、`created_at`、`updated_at` | `game_code ~ '^[a-z][a-z0-9_]{2,31}$'`；`template_type IN (mod_bucket,range_split,wheel_sector,coin_flip)`；`status IN (draft,validated,published,archived)`；`params_json` object；索引 `(status, created_at DESC)`、`(game_code)` |

新增开关种子 `v10.factory`（`requires_approval=false`，默认 `enabled=false`）。发布仅复用既有 `game_modules` / `game_rule_versions`（只追加触发器 `game_history_immutable` 保持不变）。本地验证仅用测试内存 PGlite，未对运行中 `.pglite` 执行迁移。

## M5 第一批迁移（`0021_v11_retention.sql`，M5-B01，未应用到运行库）

PostgreSQL 17 方言（兼容 PGlite），`CREATE TABLE/INDEX IF NOT EXISTS` / `CREATE OR REPLACE FUNCTION` / `ON CONFLICT DO NOTHING` 幂等，可重复执行；不改写 0000–0020。红线：仅免费娱乐与固定平台内 HP/XP；无付费赛季、排名奖励、真实资金或可交易字段。时间口径统一 `Asia/Phnom_Penh`（UTC+7），时间列均为 `timestamptz` 存绝对时刻。

| 表 | 主键 / 字段 | 约束与索引 |
| --- | --- | --- |
| `seasons` | `id` uuid PK；`code` UNIQUE、`name`、`starts_at`、`ends_at`、`status`（默认 `draft`）、`created_by` 可空 FK `admins`、`created_at`、`updated_at` | `code ~ '^[a-z0-9_]{2,32}$'`；`name` 1–64；`status IN (draft, active, ended)`；`ends_at > starts_at`；唯一索引 `seasons_code_uq (code)`；部分唯一索引 `seasons_single_active_uq (status) WHERE status='active'`（同一时间最多 1 个 active）；索引 `(status, starts_at DESC)` |
| `season_tasks` | `id` uuid PK；`season_id` FK `seasons`（级联）、`code`、`metric`、`target`、`reward_hp`、`reward_xp`、`sort_order`、`created_at` | `code ~ '^[a-z0-9_]{2,64}$'`；`metric IN (game_rounds, daily_signin, puzzle_solved, duel_revealed, explore_activity)`；`target BETWEEN 1 AND 100`；`reward_hp BETWEEN 1 AND 20`；`reward_xp BETWEEN 1 AND 40`；`sort_order >= 0`；UNIQUE `season_tasks_season_code_uq (season_id, code)`；索引 `(season_id, sort_order, code)` |
| `user_season_claims` | `(user_id, task_id)` PK；`season_id` FK `seasons`、`claimed_at` | FK `users`/`seasons`/`season_tasks`；**只追加触发器 `user_season_claims_immutable`（BEFORE UPDATE OR DELETE，`check_violation`，`mapDbError` → `409 BAD_REQUEST`）**；索引 `user_season_claims_season_idx (season_id)`、`user_season_claims_user_claimed_idx (user_id, claimed_at DESC)` |
| `user_streaks` | `user_id` PK FK `users`；`current_streak`（默认 0）、`longest_streak`（默认 0）、`last_claim_date` date、`updated_at` | `current_streak >= 0`；`longest_streak >= 0 AND longest_streak >= current_streak` |
| `user_privacy_settings` | `user_id` PK FK `users`；`leaderboard_opt_in`（默认 `false`）、`updated_at` | 默认不展示在他人榜单（M5.2 使用） |
| `user_notification_prefs` | `user_id` PK FK `users`；`task_enabled` / `social_enabled` / `season_enabled` / `system_enabled`（均默认 `true`）、`updated_at` | `CHECK (system_enabled = true)`：系统类固定开启（服务层同样固定 true） |

新增索引：`point_ledger_user_currency_created_idx (user_id, currency, created_at)`（`IF NOT EXISTS`；既有 `point_ledger_user_created_idx` 不含 currency，供 M5.2 榜单聚合使用）。

种子（全部幂等，`ON CONFLICT DO NOTHING`，不写任何用户数据）：
- 6 个功能开关（`requires_approval=false`，默认 `enabled=false`）：`v11.seasons`、`v11.streak`、`v11.leaderboard`、`v11.featured`、`v11.collection`、`v11.notify_prefs`。
- 1 个示例免费赛季 `v11_s1_free`（「免费赛季 S1」，`status='draft'`，未发布、不对用户可见；周期 14 天：`2027-01-04 00:00 +07` 至 `2027-01-18 00:00 +07`，starts_at 对齐周一 00:00）。
- 7 条赛季任务（合计 **+25 HP / +50 XP**，保守上限；无装饰/排名奖励）：`s_play_5`（game_rounds 5，+3/+6）、`s_play_15`（15，+5/+10）、`s_signin_3`（daily_signin 3，+2/+4）、`s_puzzle_1`（puzzle_solved 1，+3/+6）、`s_duel_1`（duel_revealed 1，+3/+6）、`s_explore_1`（explore_activity 1，+3/+6）、`s_play_25`（25，+6/+12）。

同步：Drizzle 映射追加 `seasons` / `seasonTasks` / `userSeasonClaims` / `userStreaks` / `userPrivacySettings` / `userNotificationPrefs`（`database/src/schema.ts`）。章节进度只读派生不落表：`services/seasons.ts` 从 `game_rounds` / `user_task_progress`（daily_signin）/ `user_puzzle_attempts` / `point_ledger`（`duel_participation`）/ `team_challenge_claims` / `user_stage_plays` / `user_chest_openings` 实时聚合。连签：`user_streaks` 仅在 `v11.streak` 开启且 `daily_signin` 领取成功时于同事务推进；第 7/14… 日额外奖励写 `point_ledger`（幂等键 `streak7:<cycle_start_date>:<uid>:HP|XP`，reason `streak_bonus`）。本地验证仅用测试内存 PGlite，未对运行中 `.pglite` 执行迁移。

## M5-B11 迁移（`0022_v11_factory_template.sql`，M5-B11，未应用到运行库）

- 仅放宽 `game_factory_drafts_template_chk`：`DROP CONSTRAINT IF EXISTS` 后重建为 `CHECK (template_type IN ('mod_bucket', 'range_split', 'wheel_sector', 'coin_flip', 'range_split_multi'))`（追加白名单模板 `range_split_multi`）。
- 只追加、幂等（可重复执行）；不新增表/列/索引/flag/种子，不写任何用户数据，不改动 `game_modules`、`game_rule_versions` 或既有 0000–0021 迁移。
- 既有 `game_factory_drafts` 行（4 种旧模板）与 `game_rule_versions` 快照不受影响；新模板发布仍写 `game_modules(enabled=false)` 与不可变 `game_rule_versions` 快照。
- 本地验证仅用测试内存 PGlite，未对运行中 `.pglite` 执行迁移。

## M4-B21 迁移（`0023_v10_third_party.sql`，未应用到运行库）

PostgreSQL 17 方言（兼容 PGlite），全程 `CREATE TABLE/INDEX IF NOT EXISTS`、`CREATE OR REPLACE FUNCTION`、`DROP TRIGGER IF EXISTS`、`ON CONFLICT DO NOTHING` 幂等；不改写 0000–0022。无任何资金/充值/提现/扣分/隐私列。

| 表 | 主键 / 字段 | 约束与用途 |
| --- | --- | --- |
| `third_party_apps` | `code` PK；`name`、`name_key`、`origin_url`、`secret_hash`、`icon_key`、`sort_order`、`enabled`（默认 `false`）、`daily_hp_cap`（默认 `0`）、`allowed_scopes`、`created_by`/`approved_by`/`approved_at`/`created_at`/`updated_at` | `code ~ '^[a-z][a-z0-9_]{1,31}$'`；`origin_url` 仅 `https://host[:port]` 且禁 `localhost`；`secret_hash` 64 位小写 hex（只存 SHA-256 哈希）；`daily_hp_cap BETWEEN 0 AND 20`；`allowed_scopes <@ ARRAY['session_completed']`；`approved_by`/`approved_at` 同空或同非空；索引 `(enabled, sort_order, code)` |
| `third_party_tickets` | `id` uuid PK；`app_code` FK、`user_id` FK、`nonce`（存 `sha256(ticket)` 64 位小写 hex，UNIQUE）、`expires_at`、`used_at`、`created_at` | 一次性短时票据（300s），不存明文 ticket；`expires_at > created_at`；索引 `(app_code, user_id, created_at DESC)` |
| `third_party_rounds` | `id` uuid PK；`app_code`、`user_id`、`ticket_id`、`game_round_external_id`、`idempotency_key`、`nonce`、`status`（`granted`/`capped`）、`granted_hp`/`granted_xp`、`created_at` | 唯一 `(app_code, idempotency_key)` 与 `(app_code, nonce)`；`granted_hp 0..20`、`granted_xp 0..40`；**触发器 `third_party_rounds_immutable` 禁止 UPDATE/DELETE（只追加）**，`mapDbError` 映射 409 `BAD_REQUEST` |

种子：`feature_flags` 新增 `v10.third_party`（`enabled=false`、`requires_approval=true`、`ON CONFLICT DO NOTHING`）。本地验证仅用内存 PGlite 与 `artifacts/tmp-pglite-m4b21`（4010），未对运行中 `.pglite` 执行迁移。


> `0025_v10_member_cosmetics.sql`：`cosmetic_items.member_only boolean NOT NULL DEFAULT false`（会员专属装饰，见 D-84）。

## M4-B20 广告迁移（`0026_v10_ads.sql`，未应用到运行库）

幂等、只追加，不改写 0000–0025。

| 表 | 字段 | 约束 |
| --- | --- | --- |
| `ad_placements` | `code` PK、`slot_type`、`provider`（默认 `none`）、`daily_cap`（默认 `0`）、`enabled`（默认 `false`）、`config_json`、`updated_at` | `code ~ '^[a-z][a-z0-9_]{1,31}$'`；`slot_type` ∈ `banner`/`rewarded_placeholder`/`interstitial`；`provider` 同 code 格式；`daily_cap` 0–100 |
| `ad_events` | `id` uuid PK、`user_id` FK users、`placement_code` FK、`event_type`、`created_at` | `event_type` ∈ `impression`/`complete`/`skip`；触发器 `ad_events_immutable` 禁止 UPDATE/DELETE；索引 `(user_id, placement_code, created_at)`、`(placement_code, created_at)` |

种子：3 个停用占位广告位；flag `v10.ads`（`enabled=false`、`requires_approval=true`）。仅在内存 PGlite 与隔离 4010 临时目录验证。

- `ad_placements.updated_by`（uuid，可空，引用 `admins`）：最后修改人；种子行为 `NULL`。同在 0026 内以 `ADD COLUMN IF NOT EXISTS` 添加（0026 未对任何持久库执行过）。

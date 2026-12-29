# DATABASE · 表结构与约束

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

## M4 第二批迁移（`0009`–`0011`，未应用到运行库）

全部兼容 PostgreSQL 17 与 PGlite，`IF NOT EXISTS` / `ON CONFLICT (code) DO NOTHING` / `CREATE OR REPLACE FUNCTION`，可重复执行且不覆盖已有配置、库存与兑换记录；未修改 0000–0008。

| 文件 | 新增对象 | 要点 |
| --- | --- | --- |
| `0009_v04_achievements.sql` | `achievement_definitions`、`user_achievements` | 定义表 `code` PK，`metric_key` CHECK 限八种指标，`threshold > 0`，奖励仅非负 HP/XP 与 `badge_key`；进度表 `(user_id, achievement_code)` PK，`period_key` 恒为 `lifetime`，`claimed_at` 非空必须有 `unlocked_at`；种子 7 条 |
| `0010_v04_cosmetics.sql` | `cosmetic_items`、`user_cosmetics`；`users` 新增 `avatar_cosmetic / frame_cosmetic / badge_cosmetic` | `type IN ('avatar','frame','badge')`，`code/asset_key` 仅 `[a-z0-9_]`（禁止外部 URL）；`users` 三列可空并 `REFERENCES cosmetic_items(code)`；用户拥有表 `(user_id, cosmetic_code)` PK；种子 14 条内置装饰，与 `COSMETIC_ASSET_KEYS` 一一对应 |
| `0011_v04_rewards.sql` | `reward_items`、`reward_redemptions`、触发器 `reward_redemptions_immutable` | `cost_hp > 0`，`grant_type IN ('cosmetic','title','event_pass')`，`stock`/`per_user_limit` 可空表示不限；兑换记录 `id uuid` PK，`(user_id, idempotency_key)` 唯一索引，`status` 仅 `completed`；BEFORE UPDATE OR DELETE 触发器抛 `reward_redemptions_immutable`（`errors.ts` 映射为 409 `BAD_REQUEST`）；种子 4 条内部虚拟权益 |

无现金、钱包、充值、提现、卡密或可交易字段；`title` / `event_pass` 不另建权益表，凭据即只追加的 `reward_redemptions` 行（`grant_type + grant_ref`）。兑换事务持 flag 共享锁、锁 `users` 行与 `reward_items` 行后条件扣减库存并写负向 HP 账本。测试用内存 PGlite；未对 `.pglite` 运行迁移。

## M4 第二批迁移（B05–B07，未应用到运行库）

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

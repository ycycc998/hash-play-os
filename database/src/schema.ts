import {
  date,
  integer,
  foreignKey,
  primaryKey,
  bigint,
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

const now = sql`now()`;

/** 平台用户：telegram_id 唯一决定身份，invite_code 为个人专属邀请码 */
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    telegramId: bigint('telegram_id', { mode: 'number' }).notNull(),
    username: text('username'),
    firstName: text('first_name').notNull().default(''),
    lastName: text('last_name'),
    nickname: text('nickname'),
    languageCode: text('language_code').notNull().default('zh'),
    /** 用户在应用内手动选过语言；为 true 时 Telegram 登录不覆盖 languageCode */
    languageManual: boolean('language_manual').notNull().default(false),
    status: text('status').notNull().default('active'),
    inviteCode: text('invite_code').notNull(),
    invitedBy: uuid('invited_by').references((): AnyPgColumn => users.id),
    inviteBoundAt: timestamp('invite_bound_at', { withTimezone: true }),
    notifyOptIn: boolean('notify_opt_in').notNull().default(true),
    /** M4-B06 当前佩戴装饰键（可空；禁用物品展示时回退为 null） */
    avatarCosmetic: text('avatar_cosmetic'),
    frameCosmetic: text('frame_cosmetic'),
    badgeCosmetic: text('badge_cosmetic'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    uniqueIndex('users_telegram_id_uq').on(t.telegramId),
    uniqueIndex('users_invite_code_uq').on(t.inviteCode),
    index('users_invited_by_idx').on(t.invitedBy),
    index('users_created_at_idx').on(t.createdAt),
  ],
);

/** 邀请绑定关系：只追加；每个 invitee 只能绑定一次 */
export const inviteBindings = pgTable(
  'invite_bindings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    inviteeId: uuid('invitee_id')
      .notNull()
      .references(() => users.id),
    inviterId: uuid('inviter_id')
      .notNull()
      .references(() => users.id),
    inviteCode: text('invite_code').notNull(),
    channel: text('channel').notNull().default('telegram'),
    /** V0.5 增长归因：startapp payload 里的细分渠道（dm/group/channel/story/qr/inl/other），老数据为 NULL */
    shareChannel: text('share_channel'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    uniqueIndex('invite_bindings_invitee_uq').on(t.inviteeId),
    index('invite_bindings_inviter_idx').on(t.inviterId),
    index('invite_bindings_channel_idx').on(t.channel),
    index('invite_bindings_created_at_idx').on(t.createdAt),
  ],
);

/** 邀请事件流水：绑定成功 / 拒绝 / 忽略，用于渠道统计与反作弊审计 */
export const inviteEvents = pgTable(
  'invite_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    type: text('type').notNull(),
    inviteCode: text('invite_code'),
    userId: uuid('user_id').references(() => users.id),
    inviterId: uuid('inviter_id').references(() => users.id),
    channel: text('channel').notNull().default('telegram'),
    meta: jsonb('meta').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    index('invite_events_code_idx').on(t.inviteCode),
    index('invite_events_type_idx').on(t.type),
    index('invite_events_user_idx').on(t.userId),
  ],
);

/** 会话：用户与管理员共用；只存不透明 token 的 SHA-256，可即时吊销 */
export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    subjectType: text('subject_type').notNull(),
    subjectId: uuid('subject_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    uniqueIndex('sessions_token_hash_uq').on(t.tokenHash),
    index('sessions_subject_idx').on(t.subjectType, t.subjectId),
    index('sessions_expires_idx').on(t.expiresAt),
  ],
);

/** 管理后台账号（RBAC 字段预留：super_admin | operator | viewer） */
export const admins = pgTable(
  'admins',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    username: text('username').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role').notNull().default('super_admin'),
    status: text('status').notNull().default('active'),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [uniqueIndex('admins_username_uq').on(t.username)],
);

/** 审计日志：管理员操作、邀请绑定、系统事件 */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    actorType: text('actor_type').notNull(),
    actorId: text('actor_id'),
    actorLabel: text('actor_label'),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    meta: jsonb('meta').$type<Record<string, unknown> | null>(),
    ip: text('ip'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [index('audit_logs_action_idx').on(t.action), index('audit_logs_created_at_idx').on(t.createdAt)],
);

/** 站内通知（新增好友 / 系统） */
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    type: text('type').notNull(),
    data: jsonb('data').$type<Record<string, unknown>>().notNull(),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    index('notifications_user_idx').on(t.userId, t.createdAt),
    index('notifications_unread_idx').on(t.userId, t.readAt),
  ],
);

/** 可选埋点（不存敏感信息） */
export const events = pgTable(
  'events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id),
    name: text('name').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [index('events_name_idx').on(t.name)],
);

/** M2 免费挑战；pending seed 绝不通过列表/后台返回。 */
export const gameModules = pgTable('game_modules', {
  code: text('code').primaryKey(), name: text('name').notNull(), enabled: boolean('enabled').notNull().default(true),
  rulesVersion: integer('rules_version').notNull().default(1), sortOrder: integer('sort_order').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
});
export const gameRuleVersions = pgTable('game_rule_versions', {
  gameCode: text('game_code').notNull().references(() => gameModules.code), version: integer('version').notNull(),
  rulesJson: jsonb('rules_json').$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
}, t => [primaryKey({ columns: [t.gameCode, t.version] })]);
/** V1.0 M4-B16：游戏工厂配置器草稿（白名单模板校验后发布为不可变 game_rule_versions） */
export const gameFactoryDrafts = pgTable(
  'game_factory_drafts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    gameCode: text('game_code').notNull(),
    templateType: text('template_type').notNull(),
    paramsJson: jsonb('params_json').$type<Record<string, unknown>>().notNull(),
    status: text('status').notNull().default('draft'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => admins.id),
    approvedBy: uuid('approved_by').references(() => admins.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    index('game_factory_drafts_status_created_idx').on(t.status, t.createdAt),
    index('game_factory_drafts_code_idx').on(t.gameCode),
  ],
);

/** V1.0 M4-B21：第三方游戏应用（secret 只存 sha256 哈希；默认关闭且需审批；仅免费娱乐） */
export const thirdPartyApps = pgTable('third_party_apps', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  originUrl: text('origin_url').notNull(),
  secretHash: text('secret_hash').notNull(),
  iconKey: text('icon_key').notNull().default('third_party'),
  sortOrder: integer('sort_order').notNull().default(100),
  enabled: boolean('enabled').notNull().default(false),
  dailyHpCap: integer('daily_hp_cap').notNull().default(0),
  allowedScopes: text('allowed_scopes').array().notNull().default(sql`'{}'::text[]`),
  createdBy: uuid('created_by').references(() => admins.id),
  approvedBy: uuid('approved_by').references(() => admins.id),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
});
/** 一次性启动票据：只存 sha256(ticket) 哈希（nonce 列），不存明文 ticket */
export const thirdPartyTickets = pgTable('third_party_tickets', {
  id: uuid('id').primaryKey().defaultRandom(),
  appCode: text('app_code').notNull().references(() => thirdPartyApps.code),
  userId: uuid('user_id').notNull().references(() => users.id),
  nonce: text('nonce').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
});
/** 第三方完成局回调记录：只追加（触发器禁止 UPDATE/DELETE）；(app_code, idempotency_key) 幂等 */
export const thirdPartyRounds = pgTable('third_party_rounds', {
  id: uuid('id').primaryKey().defaultRandom(),
  appCode: text('app_code').notNull().references(() => thirdPartyApps.code),
  userId: uuid('user_id').notNull().references(() => users.id),
  ticketId: uuid('ticket_id').notNull().references(() => thirdPartyTickets.id),
  gameRoundExternalId: text('game_round_external_id').notNull(),
  idempotencyKey: text('idempotency_key').notNull(),
  nonce: text('nonce').notNull(),
  status: text('status').notNull(),
  grantedHp: integer('granted_hp').notNull().default(0),
  grantedXp: integer('granted_xp').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
});

export const membershipPlans = pgTable('membership_plans', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  tier: integer('tier').notNull(),
  perks: jsonb('perks_json').notNull().default(sql`'{}'::jsonb`),
  enabled: boolean('enabled').notNull().default(false),
  createdBy: uuid('created_by').references(() => admins.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
});
export const subscriptionOrders = pgTable('subscription_orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id),
  planCode: text('plan_code').notNull().references(() => membershipPlans.code),
  provider: text('provider').notNull(),
  providerRef: text('provider_ref').notNull(),
  status: text('status').notNull(),
  periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
  periodEnd: timestamp('period_end', { withTimezone: true }).notNull(),
  idempotencyKey: text('idempotency_key').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
});
export const userMemberships = pgTable('user_memberships', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id),
  planCode: text('plan_code').notNull().references(() => membershipPlans.code),
  status: text('status').notNull().default('active'),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  source: text('source').notNull(),
  orderId: uuid('order_id').references(() => subscriptionOrders.id),
  grantedBy: uuid('granted_by').references(() => admins.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
});

export const adPlacements = pgTable('ad_placements', {
  code: text('code').primaryKey(),
  slotType: text('slot_type').notNull(),
  provider: text('provider').notNull().default('none'),
  dailyCap: integer('daily_cap').notNull().default(0),
  enabled: boolean('enabled').notNull().default(false),
  config: jsonb('config_json').notNull().default(sql`'{}'::jsonb`),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
  updatedBy: uuid('updated_by').references(() => admins.id),
});
export const adEvents = pgTable('ad_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id),
  placementCode: text('placement_code').notNull().references(() => adPlacements.code),
  eventType: text('event_type').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
});

export const gameCommitments = pgTable('game_commitments', {
  userId: uuid('user_id').primaryKey().references(() => users.id), serverSeed: text('server_seed').notNull(),
  serverSeedHash: text('server_seed_hash').notNull(), createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
});
export const userGameState = pgTable('user_game_state', {
  userId: uuid('user_id').notNull().references(() => users.id), gameCode: text('game_code').notNull().references(() => gameModules.code),
  nonce: integer('nonce').notNull().default(0), clientSeed: text('client_seed').notNull(),
}, t => [primaryKey({ columns: [t.userId, t.gameCode] })]);
export const gameRounds = pgTable('game_rounds', {
  id: uuid('id').primaryKey().defaultRandom(), userId: uuid('user_id').notNull().references(() => users.id),
  gameCode: text('game_code').notNull(), rulesVersion: integer('rules_version').notNull(),
  option: text('option').notNull(), roll: integer('roll').notNull(), hit: boolean('hit').notNull(),
  clientSeed: text('client_seed').notNull(), serverSeed: text('server_seed').notNull(), serverSeedHash: text('server_seed_hash').notNull(),
  nonce: integer('nonce').notNull(), status: text('status').notNull().default('revealed'), idempotencyKey: text('idempotency_key'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  revealedAt: timestamp('revealed_at', { withTimezone: true }).notNull().default(now),
}, t => [foreignKey({ columns: [t.gameCode, t.rulesVersion], foreignColumns: [gameRuleVersions.gameCode, gameRuleVersions.version] }),
  uniqueIndex('game_rounds_idempotency_uq').on(t.userId, t.idempotencyKey),
  uniqueIndex('game_rounds_nonce_uq').on(t.userId, t.gameCode, t.nonce), index('game_rounds_history_idx').on(t.userId, t.createdAt)]);

/** M3 娱乐积分（HP）、成长经验（XP）、统一账本与任务系统 */
export const pointAccounts = pgTable('point_accounts', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id),
  hpBalance: integer('hp_balance').notNull().default(0),
  xp: integer('xp').notNull().default(0),
  level: integer('level').notNull().default(1),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
});

export const pointLedger = pgTable(
  'point_ledger',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    currency: text('currency').notNull(),
    delta: integer('delta').notNull(),
    reason: text('reason').notNull(),
    refType: text('ref_type'),
    refId: text('ref_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    uniqueIndex('point_ledger_user_idempotency_uq').on(t.userId, t.idempotencyKey),
    index('point_ledger_user_created_idx').on(t.userId, t.createdAt),
    index('point_ledger_created_idx').on(t.createdAt),
  ],
);

export const taskDefinitions = pgTable('task_definitions', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  descriptionKey: text('description_key').notNull(),
  kind: text('kind').notNull(),
  target: integer('target').notNull().default(1),
  rewardHp: integer('reward_hp').notNull().default(0),
  rewardXp: integer('reward_xp').notNull().default(0),
  dailyLimit: integer('daily_limit'),
  enabled: boolean('enabled').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  version: integer('version').notNull().default(1),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
});

export const userTaskProgress = pgTable(
  'user_task_progress',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    taskCode: text('task_code')
      .notNull()
      .references(() => taskDefinitions.code),
    periodKey: text('period_key').notNull(),
    progress: integer('progress').notNull().default(0),
    target: integer('target').notNull().default(1),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.taskCode, t.periodKey] }),
    index('user_task_progress_user_idx').on(t.userId, t.periodKey),
  ],
);

export const featureFlags = pgTable('feature_flags', {
  key: text('key').primaryKey(),
  description: text('description').notNull(),
  enabled: boolean('enabled').notNull().default(false),
  requiresApproval: boolean('requires_approval').notNull().default(false),
  approvedBy: text('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
});

/** V0.5 增长激励：只追加（触发器禁止 UPDATE/DELETE）；冲正以新的 reversal 行表达 */
export const growthRewards = pgTable(
  'growth_rewards',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    inviterId: uuid('inviter_id')
      .notNull()
      .references(() => users.id),
    inviteeId: uuid('invitee_id')
      .notNull()
      .references(() => users.id),
    kind: text('kind').notNull(),
    amountHp: integer('amount_hp').notNull(),
    amountXp: integer('amount_xp').notNull(),
    status: text('status').notNull(),
    reason: text('reason'),
    roundId: uuid('round_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    uniqueIndex('growth_rewards_inviter_invitee_kind_uq').on(t.inviterId, t.inviteeId, t.kind),
    index('growth_rewards_inviter_created_idx').on(t.inviterId, t.createdAt),
    index('growth_rewards_invitee_idx').on(t.inviteeId),
  ],
);

/** M4-B05 成就定义与用户领取状态 */
export const achievementDefinitions = pgTable('achievement_definitions', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  descriptionKey: text('description_key').notNull(),
  metricKey: text('metric_key').notNull(),
  threshold: integer('threshold').notNull(),
  rewardHp: integer('reward_hp').notNull().default(0),
  rewardXp: integer('reward_xp').notNull().default(0),
  badgeKey: text('badge_key'),
  enabled: boolean('enabled').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  version: integer('version').notNull().default(1),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
});
export const userAchievements = pgTable(
  'user_achievements',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    achievementCode: text('achievement_code')
      .notNull()
      .references(() => achievementDefinitions.code),
    unlockedAt: timestamp('unlocked_at', { withTimezone: true }),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    periodKey: text('period_key').notNull().default('lifetime'),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.achievementCode] }),
    index('user_achievements_user_idx').on(t.userId),
  ],
);

/** M4-B06 虚拟装饰目录与用户拥有关系（仅内置白名单资源键） */
export const cosmeticItems = pgTable('cosmetic_items', {
  code: text('code').primaryKey(),
  type: text('type').notNull(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  assetKey: text('asset_key').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  memberOnly: boolean('member_only').notNull().default(false),
});
export const userCosmetics = pgTable(
  'user_cosmetics',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    cosmeticCode: text('cosmetic_code')
      .notNull()
      .references(() => cosmeticItems.code),
    acquiredAt: timestamp('acquired_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.cosmeticCode] }),
    index('user_cosmetics_cosmetic_idx').on(t.cosmeticCode),
  ],
);

/** M4-B07 内部虚拟权益与只追加兑换记录 */
export const rewardItems = pgTable('reward_items', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  descriptionKey: text('description_key').notNull(),
  costHp: integer('cost_hp').notNull(),
  grantType: text('grant_type').notNull(),
  grantRef: text('grant_ref').notNull(),
  stock: integer('stock'),
  perUserLimit: integer('per_user_limit'),
  enabled: boolean('enabled').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
});
export const rewardRedemptions = pgTable(
  'reward_redemptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    rewardCode: text('reward_code')
      .notNull()
      .references(() => rewardItems.code),
    costHp: integer('cost_hp').notNull(),
    grantType: text('grant_type').notNull(),
    grantRef: text('grant_ref').notNull(),
    status: text('status').notNull().default('completed'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    uniqueIndex('reward_redemptions_user_idempotency_uq').on(t.userId, t.idempotencyKey),
    index('reward_redemptions_user_created_idx').on(t.userId, t.createdAt),
    index('reward_redemptions_reward_idx').on(t.rewardCode, t.userId),
  ],
);

/** V0.5 M4-B08：轻量 CRM 标签字典与用户关联 */
export const userTags = pgTable(
  'user_tags',
  {
    code: text('code').primaryKey(),
    name: text('name').notNull(),
    color: text('color'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [uniqueIndex('user_tags_name_uq').on(t.name)],
);
export const userTagLinks = pgTable(
  'user_tag_links',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    tagCode: text('tag_code')
      .notNull()
      .references(() => userTags.code),
    assignedBy: uuid('assigned_by').references(() => admins.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.tagCode] }),
    index('user_tag_links_tag_created_idx').on(t.tagCode, t.createdAt),
    index('user_tag_links_user_created_idx').on(t.userId, t.createdAt),
  ],
);

/** V0.5 M4-B08：用户备注（只存纯文本，不存隐私列） */
export const userNotes = pgTable(
  'user_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    authorAdminId: uuid('author_admin_id')
      .notNull()
      .references(() => admins.id),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    index('user_notes_user_created_idx').on(t.userId, t.createdAt),
    index('user_notes_admin_created_idx').on(t.authorAdminId, t.createdAt),
  ],
);

/** V0.5 M4-B08：活动配置与参与（M4-B11 消费；仅固定 HP/XP/内置装饰） */
export const campaigns = pgTable('campaigns', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  nameKey: text('name_key'),
  descriptionKey: text('description_key'),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull().default(now),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  rewardHp: integer('reward_hp').notNull().default(0),
  rewardXp: integer('reward_xp').notNull().default(0),
  rewardCosmeticCode: text('reward_cosmetic_code').references(() => cosmeticItems.code),
  enabled: boolean('enabled').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
});
export const campaignParticipations = pgTable(
  'campaign_participations',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.code),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().default(now),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.campaignId] }),
    index('campaign_participations_campaign_joined_idx').on(t.campaignId, t.joinedAt),
    index('campaign_participations_user_joined_idx').on(t.userId, t.joinedAt),
  ],
);

/** V0.5 M4-B08：消息模板与幂等派发批次（M4-B11 消费） */
export const messageTemplates = pgTable('message_templates', {
  code: text('code').primaryKey(),
  titleKey: text('title_key').notNull(),
  body: text('body').notNull(),
  audienceFilter: jsonb('audience_filter').$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
});
export const messageDispatches = pgTable(
  'message_dispatches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    templateCode: text('template_code')
      .notNull()
      .references(() => messageTemplates.code),
    adminId: uuid('admin_id')
      .notNull()
      .references(() => admins.id),
    idempotencyKey: text('idempotency_key').notNull(),
    total: integer('total').notNull().default(0),
    enqueuedCount: integer('enqueued_count').notNull().default(0),
    skippedCount: integer('skipped_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    uniqueIndex('message_dispatches_idempotency_uq').on(t.idempotencyKey),
    index('message_dispatches_template_created_idx').on(t.templateCode, t.createdAt),
    index('message_dispatches_admin_created_idx').on(t.adminId, t.createdAt),
  ],
);

/** V0.5 M4-B08：用户反馈工单与回复（M4-B12 消费） */
export const feedbackTickets = pgTable(
  'feedback_tickets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    body: text('body').notNull(),
    status: text('status').notNull().default('open'),
    assignedAdminId: uuid('assigned_admin_id').references(() => admins.id),
    priority: text('priority').notNull().default('normal'),
    category: text('category').notNull().default('general'),
    rating: integer('rating'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    index('feedback_tickets_user_created_idx').on(t.userId, t.createdAt),
    index('feedback_tickets_status_created_idx').on(t.status, t.createdAt),
  ],
);
export const feedbackReplies = pgTable(
  'feedback_replies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ticketId: uuid('ticket_id')
      .notNull()
      .references(() => feedbackTickets.id),
    adminId: uuid('admin_id')
      .notNull()
      .references(() => admins.id),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [index('feedback_replies_ticket_created_idx').on(t.ticketId, t.createdAt)],
);

/** V1.0 M4-B18：风控规则（全部默认仅告警；受 v10.risk 门禁） */
export const riskRules = pgTable('risk_rules', {
  code: text('code').primaryKey(),
  thresholdJson: jsonb('threshold_json').$type<Record<string, number>>().notNull(),
  severity: text('severity').notNull(),
  action: text('action').notNull().default('alert_only'),
  enabled: boolean('enabled').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
});

/** V1.0 M4-B18：风控告警（只追加检测结果；处置写 status/handled_by/handled_at + 审计） */
export const riskAlerts = pgTable(
  'risk_alerts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id),
    ruleCode: text('rule_code')
      .notNull()
      .references(() => riskRules.code),
    severity: text('severity').notNull(),
    evidenceJson: jsonb('evidence_json').$type<Record<string, unknown>>().notNull(),
    status: text('status').notNull().default('open'),
    handledBy: uuid('handled_by').references(() => admins.id),
    handledAt: timestamp('handled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    index('risk_alerts_status_created_idx').on(t.status, t.createdAt),
    index('risk_alerts_severity_created_idx').on(t.severity, t.createdAt),
    index('risk_alerts_user_created_idx').on(t.userId, t.createdAt),
    index('risk_alerts_rule_user_created_idx').on(t.ruleCode, t.userId, t.createdAt),
  ],
);

/** V1.0 M4-B17：客服工单多轮消息（用户 / 客服 / 系统；纯文本 ≤1000 字） */
export const ticketMessages = pgTable(
  'ticket_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ticketId: uuid('ticket_id')
      .notNull()
      .references(() => feedbackTickets.id),
    senderType: text('sender_type').notNull(),
    senderId: uuid('sender_id').notNull(),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [index('ticket_messages_ticket_created_idx').on(t.ticketId, t.createdAt)],
);

/** V0.5 M4-B08：日指标快照（可选只读缓存） */
export const dailyMetricsSnapshots = pgTable(
  'daily_metrics_snapshots',
  {
    date: date('date', { mode: 'string' }).notNull(),
    metricKey: text('metric_key').notNull(),
    valueJson: jsonb('value_json').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [primaryKey({ columns: [t.date, t.metricKey] })],
);

/** V1.0 M4-B13：每日哈希解谜定义与用户尝试记录（仅固定 HP/XP 奖励） */
export const puzzleDefinitions = pgTable(
  'puzzle_definitions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    periodKey: text('period_key').notNull(),
    difficulty: text('difficulty').notNull().default('normal'),
    promptKey: text('prompt_key').notNull(),
    paramsJson: jsonb('params_json').$type<Record<string, unknown>>().notNull(),
    answerHash: text('answer_hash').notNull(),
    rewardHp: integer('reward_hp').notNull().default(0),
    rewardXp: integer('reward_xp').notNull().default(0),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [uniqueIndex('puzzle_definitions_period_key_uq').on(t.periodKey)],
);
export const userPuzzleAttempts = pgTable(
  'user_puzzle_attempts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    puzzleId: uuid('puzzle_id')
      .notNull()
      .references(() => puzzleDefinitions.id),
    submittedAnswer: text('submitted_answer').notNull(),
    solved: boolean('solved').notNull().default(false),
    attemptNo: integer('attempt_no').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    uniqueIndex('user_puzzle_attempts_user_puzzle_attempt_uq').on(t.userId, t.puzzleId, t.attemptNo),
    index('user_puzzle_attempts_user_created_idx').on(t.userId, t.createdAt),
    index('user_puzzle_attempts_puzzle_idx').on(t.puzzleId, t.createdAt),
  ],
);

/** V1.0 M4-B14：好友对战（免费娱乐；双 seed 揭示，无 HP 扣除或输赢转移） */
export const duelMatches = pgTable(
  'duel_matches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    gameCode: text('game_code').notNull().default('duel'),
    creatorId: uuid('creator_id')
      .notNull()
      .references(() => users.id),
    opponentId: uuid('opponent_id').references(() => users.id),
    status: text('status').notNull().default('waiting'),
    serverSeed: text('server_seed').notNull(),
    serverSeedHash: text('server_seed_hash').notNull(),
    creatorSeed: text('creator_seed').notNull(),
    opponentSeed: text('opponent_seed'),
    creatorRoll: integer('creator_roll'),
    opponentRoll: integer('opponent_roll'),
    winnerId: uuid('winner_id').references(() => users.id),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revealedAt: timestamp('revealed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    uniqueIndex('duel_matches_code_uq').on(t.code),
    index('duel_matches_creator_idx').on(t.creatorId, t.createdAt),
    index('duel_matches_opponent_idx').on(t.opponentId, t.createdAt),
    index('duel_matches_status_expires_idx').on(t.status, t.expiresAt),
    index('duel_matches_pair_revealed_idx').on(t.creatorId, t.opponentId, t.revealedAt),
  ],
);

/** V1.0 M4-B15：团队挑战（单人限 1 队；进度按真实 game_rounds 聚合；仅固定 HP/XP） */
export const teams = pgTable(
  'teams',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id),
    maxMembers: integer('max_members').notNull().default(5),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    uniqueIndex('teams_code_uq').on(t.code),
    index('teams_owner_idx').on(t.ownerId),
    index('teams_status_idx').on(t.status, t.createdAt),
  ],
);
export const teamMembers = pgTable(
  'team_members',
  {
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    role: text('role').notNull().default('member'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    primaryKey({ columns: [t.teamId, t.userId] }),
    uniqueIndex('team_members_user_uq').on(t.userId),
    index('team_members_team_joined_idx').on(t.teamId, t.joinedAt, t.userId),
  ],
);
export const teamChallengeDefinitions = pgTable('team_challenge_definitions', {
  code: text('code').primaryKey(),
  nameKey: text('name_key').notNull(),
  descriptionKey: text('description_key').notNull(),
  metric: text('metric').notNull().default('game_rounds'),
  target: integer('target').notNull(),
  rewardHp: integer('reward_hp').notNull().default(0),
  rewardXp: integer('reward_xp').notNull().default(0),
  enabled: boolean('enabled').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
});
export const teamChallengeProgress = pgTable(
  'team_challenge_progress',
  {
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id),
    challengeCode: text('challenge_code')
      .notNull()
      .references(() => teamChallengeDefinitions.code),
    periodKey: text('period_key').notNull().default('lifetime'),
    progress: integer('progress').notNull().default(0),
    target: integer('target').notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.challengeCode, t.periodKey] })],
);
export const teamChallengeClaims = pgTable(
  'team_challenge_claims',
  {
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id),
    challengeCode: text('challenge_code')
      .notNull()
      .references(() => teamChallengeDefinitions.code),
    periodKey: text('period_key').notNull().default('lifetime'),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    claimedAt: timestamp('claimed_at', { withTimezone: true }).notNull().default(now),
    grantedHp: integer('granted_hp').notNull().default(0),
    grantedXp: integer('granted_xp').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.teamId, t.challengeCode, t.periodKey, t.userId] }),
    index('team_challenge_claims_user_idx').on(t.userId, t.claimedAt),
  ],
);

/** V1.0 M4-B15：哈希闯关（关卡定义、用户进度与只追加挑战记录） */
export const stageDefinitions = pgTable(
  'stage_definitions',
  {
    stageNo: integer('stage_no').primaryKey(),
    code: text('code').notNull(),
    nameKey: text('name_key').notNull(),
    descriptionKey: text('description_key').notNull(),
    ruleJson: jsonb('rule_json').$type<Record<string, unknown>>().notNull(),
    rulesVersion: integer('rules_version').notNull().default(1),
    rewardHp: integer('reward_hp').notNull().default(0),
    rewardXp: integer('reward_xp').notNull().default(0),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [uniqueIndex('stage_definitions_code_uq').on(t.code)],
);
export const userStageProgress = pgTable(
  'user_stage_progress',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    stageNo: integer('stage_no')
      .notNull()
      .references(() => stageDefinitions.stageNo),
    bestRoll: integer('best_roll'),
    clearedAt: timestamp('cleared_at', { withTimezone: true }),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [primaryKey({ columns: [t.userId, t.stageNo] })],
);
export const userStagePlays = pgTable(
  'user_stage_plays',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    stageNo: integer('stage_no')
      .notNull()
      .references(() => stageDefinitions.stageNo),
    rulesVersion: integer('rules_version').notNull().default(1),
    evaluation: text('evaluation').notNull(),
    target: text('target').notNull(),
    clientSeed: text('client_seed').notNull(),
    serverSeed: text('server_seed').notNull(),
    serverSeedHash: text('server_seed_hash').notNull(),
    nonce: integer('nonce').notNull(),
    roll: integer('roll').notNull(),
    outcome: text('outcome').notNull(),
    hit: boolean('hit').notNull(),
    idempotencyKey: text('idempotency_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    uniqueIndex('user_stage_plays_idempotency_uq').on(t.userId, t.idempotencyKey),
    uniqueIndex('user_stage_plays_nonce_uq').on(t.userId, t.stageNo, t.nonce),
    index('user_stage_plays_user_stage_created_idx').on(t.userId, t.stageNo, t.createdAt),
  ],
);

/** V1.0 M4-B15：探索宝箱（公开概率表；仅免费冷却/日限；抽取记录只追加） */
export const chestPools = pgTable('chest_pools', {
  code: text('code').primaryKey(),
  nameKey: text('name_key').notNull(),
  descriptionKey: text('description_key').notNull(),
  lootTableJson: jsonb('loot_table_json').$type<unknown[]>().notNull(),
  cooldownSeconds: integer('cooldown_seconds').notNull().default(3600),
  dailyLimit: integer('daily_limit').notNull().default(3),
  enabled: boolean('enabled').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
});
export const chestCommitments = pgTable('chest_commitments', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id),
  serverSeed: text('server_seed').notNull(),
  serverSeedHash: text('server_seed_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
});
export const userChestOpenings = pgTable(
  'user_chest_openings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    poolCode: text('pool_code')
      .notNull()
      .references(() => chestPools.code),
    serverSeed: text('server_seed').notNull(),
    serverSeedHash: text('server_seed_hash').notNull(),
    clientSeed: text('client_seed').notNull(),
    nonce: integer('nonce').notNull().default(0),
    roll: integer('roll').notNull(),
    lootCode: text('loot_code').notNull(),
    rewardJson: jsonb('reward_json').$type<Record<string, unknown>>().notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    uniqueIndex('user_chest_openings_idempotency_uq').on(t.userId, t.idempotencyKey),
    index('user_chest_openings_user_pool_created_idx').on(t.userId, t.poolCode, t.createdAt),
    index('user_chest_openings_user_created_idx').on(t.userId, t.createdAt),
  ],
);

/** V1.1 M5-B01：免费赛季（0021）。周期 14 天，同一时间最多 1 个 active；仅固定 HP/XP 奖励。 */
export const seasons = pgTable(
  'seasons',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    status: text('status').notNull().default('draft'),
    createdBy: uuid('created_by').references(() => admins.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    uniqueIndex('seasons_code_uq').on(t.code),
    index('seasons_status_starts_idx').on(t.status, t.startsAt),
  ],
);

export const seasonTasks = pgTable(
  'season_tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    seasonId: uuid('season_id')
      .notNull()
      .references(() => seasons.id),
    code: text('code').notNull(),
    metric: text('metric').notNull(),
    target: integer('target').notNull(),
    rewardHp: integer('reward_hp').notNull(),
    rewardXp: integer('reward_xp').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    uniqueIndex('season_tasks_season_code_uq').on(t.seasonId, t.code),
    index('season_tasks_season_sort_idx').on(t.seasonId, t.sortOrder, t.code),
  ],
);

/** 赛季任务领取记录：只追加（触发器 user_season_claims_immutable 禁止 UPDATE/DELETE） */
export const userSeasonClaims = pgTable(
  'user_season_claims',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    seasonId: uuid('season_id')
      .notNull()
      .references(() => seasons.id),
    taskId: uuid('task_id')
      .notNull()
      .references(() => seasonTasks.id),
    claimedAt: timestamp('claimed_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.taskId] }),
    index('user_season_claims_season_idx').on(t.seasonId),
    index('user_season_claims_user_claimed_idx').on(t.userId, t.claimedAt),
  ],
);

/** V1.1 7 日连签状态（按 Asia/Phnom_Penh 自然日推进；断签重置 current，longest 只增不减） */
export const userStreaks = pgTable('user_streaks', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id),
  currentStreak: integer('current_streak').notNull().default(0),
  longestStreak: integer('longest_streak').notNull().default(0),
  lastClaimDate: date('last_claim_date'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
});

/** V1.1 隐私设置（榜单默认不展示：leaderboard_opt_in 默认 false） */
export const userPrivacySettings = pgTable('user_privacy_settings', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id),
  leaderboardOptIn: boolean('leaderboard_opt_in').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
});

/** V1.1 通知分类偏好（默认全开；system_enabled 固定 true） */
export const userNotificationPrefs = pgTable('user_notification_prefs', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id),
  taskEnabled: boolean('task_enabled').notNull().default(true),
  socialEnabled: boolean('social_enabled').notNull().default(true),
  seasonEnabled: boolean('season_enabled').notNull().default(true),
  systemEnabled: boolean('system_enabled').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(now),
});

export const schema = {
  featureFlags,
  seasons,
  seasonTasks,
  userSeasonClaims,
  userStreaks,
  userPrivacySettings,
  userNotificationPrefs,
  teams,
  teamMembers,
  teamChallengeDefinitions,
  teamChallengeProgress,
  teamChallengeClaims,
  stageDefinitions,
  userStageProgress,
  userStagePlays,
  chestPools,
  chestCommitments,
  userChestOpenings,
  growthRewards,
  userTags,
  userTagLinks,
  userNotes,
  campaigns,
  campaignParticipations,
  messageTemplates,
  messageDispatches,
  feedbackTickets,
  feedbackReplies,
  ticketMessages,
  riskRules,
  riskAlerts,
  dailyMetricsSnapshots,
  puzzleDefinitions,
  userPuzzleAttempts,
  duelMatches,
  achievementDefinitions,
  userAchievements,
  cosmeticItems,
  userCosmetics,
  rewardItems,
  rewardRedemptions,
  gameModules, gameRuleVersions, gameFactoryDrafts, thirdPartyApps, thirdPartyTickets, thirdPartyRounds, gameCommitments, userGameState, gameRounds,
  pointAccounts, pointLedger, taskDefinitions, userTaskProgress,
  users,
  inviteBindings,
  inviteEvents,
  sessions,
  admins,
  auditLogs,
  notifications,
  events,
};

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
export type InviteBindingRow = typeof inviteBindings.$inferSelect;
export type InviteEventRow = typeof inviteEvents.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
export type AdminRow = typeof admins.$inferSelect;
export type AuditLogRow = typeof auditLogs.$inferSelect;
export type NotificationRow = typeof notifications.$inferSelect;
export type PointAccountRow = typeof pointAccounts.$inferSelect;
export type PointLedgerRow = typeof pointLedger.$inferSelect;
export type TaskDefinitionRow = typeof taskDefinitions.$inferSelect;
export type UserTaskProgressRow = typeof userTaskProgress.$inferSelect;
export type GrowthRewardRow = typeof growthRewards.$inferSelect;
export type AchievementDefinitionRow = typeof achievementDefinitions.$inferSelect;
export type UserAchievementRow = typeof userAchievements.$inferSelect;
export type CosmeticItemRow = typeof cosmeticItems.$inferSelect;
export type UserCosmeticRow = typeof userCosmetics.$inferSelect;
export type RewardItemRow = typeof rewardItems.$inferSelect;
export type RewardRedemptionRow = typeof rewardRedemptions.$inferSelect;
export type UserTagRow = typeof userTags.$inferSelect;
export type UserTagLinkRow = typeof userTagLinks.$inferSelect;
export type UserNoteRow = typeof userNotes.$inferSelect;
export type CampaignRow = typeof campaigns.$inferSelect;
export type CampaignParticipationRow = typeof campaignParticipations.$inferSelect;
export type MessageTemplateRow = typeof messageTemplates.$inferSelect;
export type MessageDispatchRow = typeof messageDispatches.$inferSelect;
export type FeedbackTicketRow = typeof feedbackTickets.$inferSelect;
export type FeedbackReplyRow = typeof feedbackReplies.$inferSelect;
export type TicketMessageRow = typeof ticketMessages.$inferSelect;
export type RiskRuleRow = typeof riskRules.$inferSelect;
export type RiskAlertRow = typeof riskAlerts.$inferSelect;
export type PuzzleDefinitionRow = typeof puzzleDefinitions.$inferSelect;
export type UserPuzzleAttemptRow = typeof userPuzzleAttempts.$inferSelect;
export type DuelMatchRow = typeof duelMatches.$inferSelect;
export type TeamRow = typeof teams.$inferSelect;
export type TeamMemberRow = typeof teamMembers.$inferSelect;
export type TeamChallengeDefinitionRow = typeof teamChallengeDefinitions.$inferSelect;
export type TeamChallengeProgressRow = typeof teamChallengeProgress.$inferSelect;
export type TeamChallengeClaimRow = typeof teamChallengeClaims.$inferSelect;
export type StageDefinitionRow = typeof stageDefinitions.$inferSelect;
export type UserStageProgressRow = typeof userStageProgress.$inferSelect;
export type UserStagePlayRow = typeof userStagePlays.$inferSelect;
export type ChestPoolRow = typeof chestPools.$inferSelect;
export type ChestCommitmentRow = typeof chestCommitments.$inferSelect;
export type UserChestOpeningRow = typeof userChestOpenings.$inferSelect;
export type GameFactoryDraftRow = typeof gameFactoryDrafts.$inferSelect;
export type ThirdPartyAppRow = typeof thirdPartyApps.$inferSelect;
export type ThirdPartyTicketRow = typeof thirdPartyTickets.$inferSelect;
export type ThirdPartyRoundRow = typeof thirdPartyRounds.$inferSelect;
export type SeasonRow = typeof seasons.$inferSelect;
export type NewSeasonRow = typeof seasons.$inferInsert;
export type SeasonTaskRow = typeof seasonTasks.$inferSelect;
export type NewSeasonTaskRow = typeof seasonTasks.$inferInsert;
export type UserSeasonClaimRow = typeof userSeasonClaims.$inferSelect;
export type UserStreakRow = typeof userStreaks.$inferSelect;
export type UserPrivacySettingRow = typeof userPrivacySettings.$inferSelect;
export type UserNotificationPrefRow = typeof userNotificationPrefs.$inferSelect;
export type AdminRole = 'super_admin' | 'operator' | 'viewer';

/**
 * @hash-play/shared-types
 * 前后端共享的类型、常量、错误码与 API 路径。
 * 后端只返回错误码 code + 英文调试 message，界面文案由前端 i18next 负责。
 */

export const APP_VERSION = '1.1.0';
export const CURRENT_STAGE = 'M5 / V1.1';

// ---------- 邀请码 ----------
export const INVITE_CODE_LENGTH = 8;
export const INVITE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_REGEX = /^[A-Z0-9]{8}$/;

// ---------- 枚举 ----------
export const INVITE_CHANNELS = ['telegram', 'share_link', 'direct', 'unknown'] as const;
export type InviteChannel = (typeof INVITE_CHANNELS)[number];
export type LanguageCode = 'zh' | 'en';
export type UserStatus = 'active' | 'banned';
export type AdminRole = 'super_admin' | 'operator' | 'viewer';
export type AdminStatus = 'active' | 'disabled';
export const NOTIFICATION_TYPES = ['friend_joined', 'system', 'achievement_unlocked', 'reward_redeemed', 'campaign_notice', 'duel_invite', 'support_reply', 'risk_notice'] as const;
export type NotificationType = typeof NOTIFICATION_TYPES[number];

// ---------- 错误码 ----------
export const ERROR_CODES = {
  FEATURE_DISABLED: 'FEATURE_DISABLED',
  FEATURE_APPROVAL_REQUIRED: 'FEATURE_APPROVAL_REQUIRED',
  FEATURE_FLAG_NOT_FOUND: 'FEATURE_FLAG_NOT_FOUND',
  GAME_DISABLED: 'GAME_DISABLED',
  COMMITMENT_REQUIRED: 'COMMITMENT_REQUIRED',
  COMMITMENT_MISMATCH: 'COMMITMENT_MISMATCH',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  INSUFFICIENT_POINTS: 'INSUFFICIENT_POINTS',
  INVALID_POINT_DELTA: 'INVALID_POINT_DELTA',
  XP_DECREASE_NOT_ALLOWED: 'XP_DECREASE_NOT_ALLOWED',
  TASK_NOT_FOUND: 'TASK_NOT_FOUND',
  TASK_DISABLED: 'TASK_DISABLED',
  TASK_NOT_COMPLETED: 'TASK_NOT_COMPLETED',
  TASK_ALREADY_CLAIMED: 'TASK_ALREADY_CLAIMED',
  TASK_DAILY_LIMIT_REACHED: 'TASK_DAILY_LIMIT_REACHED',
  ACHIEVEMENT_NOT_FOUND: 'ACHIEVEMENT_NOT_FOUND',
  ACHIEVEMENT_NOT_UNLOCKED: 'ACHIEVEMENT_NOT_UNLOCKED',
  ACHIEVEMENT_ALREADY_CLAIMED: 'ACHIEVEMENT_ALREADY_CLAIMED',
  COSMETIC_NOT_FOUND: 'COSMETIC_NOT_FOUND',
  COSMETIC_NOT_OWNED: 'COSMETIC_NOT_OWNED',
  COSMETIC_ALREADY_EXISTS: 'COSMETIC_ALREADY_EXISTS',
  REWARD_NOT_FOUND: 'REWARD_NOT_FOUND',
  REWARD_DISABLED: 'REWARD_DISABLED',
  REWARD_OUT_OF_STOCK: 'REWARD_OUT_OF_STOCK',
  REWARD_LIMIT_REACHED: 'REWARD_LIMIT_REACHED',
  REWARD_ALREADY_EXISTS: 'REWARD_ALREADY_EXISTS',
  TAG_NOT_FOUND: 'TAG_NOT_FOUND',
  TAG_ALREADY_EXISTS: 'TAG_ALREADY_EXISTS',
  CAMPAIGN_NOT_FOUND: 'CAMPAIGN_NOT_FOUND',
  CAMPAIGN_INACTIVE: 'CAMPAIGN_INACTIVE',
  CAMPAIGN_ALREADY_JOINED: 'CAMPAIGN_ALREADY_JOINED',
  TEMPLATE_NOT_FOUND: 'TEMPLATE_NOT_FOUND',
  TEMPLATE_ALREADY_EXISTS: 'TEMPLATE_ALREADY_EXISTS',
  FEEDBACK_NOT_FOUND: 'FEEDBACK_NOT_FOUND',
  PUZZLE_NOT_FOUND: 'PUZZLE_NOT_FOUND',
  PUZZLE_ALREADY_SOLVED: 'PUZZLE_ALREADY_SOLVED',
  PUZZLE_ATTEMPTS_EXHAUSTED: 'PUZZLE_ATTEMPTS_EXHAUSTED',
  DUEL_NOT_FOUND: 'DUEL_NOT_FOUND',
  DUEL_FULL: 'DUEL_FULL',
  DUEL_INVALID_STATE: 'DUEL_INVALID_STATE',
  DUEL_SELF_NOT_ALLOWED: 'DUEL_SELF_NOT_ALLOWED',
  TEAM_NOT_FOUND: 'TEAM_NOT_FOUND',
  TEAM_FULL: 'TEAM_FULL',
  TEAM_ALREADY_JOINED: 'TEAM_ALREADY_JOINED',
  TEAM_ALREADY_IN_TEAM: 'TEAM_ALREADY_IN_TEAM',
  STAGE_NOT_FOUND: 'STAGE_NOT_FOUND',
  STAGE_LOCKED: 'STAGE_LOCKED',
  STAGE_DAILY_LIMIT_REACHED: 'STAGE_DAILY_LIMIT_REACHED',
  CHEST_NOT_FOUND: 'CHEST_NOT_FOUND',
  CHEST_DISABLED: 'CHEST_DISABLED',
  CHEST_COOLDOWN: 'CHEST_COOLDOWN',
  CHEST_DAILY_LIMIT_REACHED: 'CHEST_DAILY_LIMIT_REACHED',
  TICKET_NOT_FOUND: 'TICKET_NOT_FOUND',
  TICKET_CLOSED: 'TICKET_CLOSED',
  RISK_RULE_NOT_FOUND: 'RISK_RULE_NOT_FOUND',
  RISK_ALERT_NOT_FOUND: 'RISK_ALERT_NOT_FOUND',
  THIRD_PARTY_NOT_ALLOWED: 'THIRD_PARTY_NOT_ALLOWED',
  THIRD_PARTY_SIGNATURE_INVALID: 'THIRD_PARTY_SIGNATURE_INVALID',
  MEMBERSHIP_NOT_ACTIVE: 'MEMBERSHIP_NOT_ACTIVE',
  MEMBERSHIP_ALREADY_ACTIVE: 'MEMBERSHIP_ALREADY_ACTIVE',
  MEMBERSHIP_PLAN_UNAVAILABLE: 'MEMBERSHIP_PLAN_UNAVAILABLE',
  SUBSCRIPTION_DISABLED: 'SUBSCRIPTION_DISABLED',
  AD_PLACEMENT_DISABLED: 'AD_PLACEMENT_DISABLED',
  AD_DAILY_CAP_REACHED: 'AD_DAILY_CAP_REACHED',
  AD_DISCLAIMER_REQUIRED: 'AD_DISCLAIMER_REQUIRED',
  SUBSCRIPTION_SIGNATURE_INVALID: 'SUBSCRIPTION_SIGNATURE_INVALID',
  SUBSCRIPTION_INVALID_STATE: 'SUBSCRIPTION_INVALID_STATE',
  DSH_UNAUTHORIZED: 'DSH_UNAUTHORIZED',
  DSH_DISABLED: 'DSH_DISABLED',
  FACTORY_CONFIG_INVALID: 'FACTORY_CONFIG_INVALID',
  FACTORY_MODULE_EXISTS: 'FACTORY_MODULE_EXISTS',
  SEASON_NOT_FOUND: 'SEASON_NOT_FOUND',
  SEASON_ENDED: 'SEASON_ENDED',
  SEASON_OVERLAP: 'SEASON_OVERLAP',
  SEASON_TASK_NOT_FOUND: 'SEASON_TASK_NOT_FOUND',
  SEASON_TASK_NOT_COMPLETED: 'SEASON_TASK_NOT_COMPLETED',
  SEASON_ALREADY_CLAIMED: 'SEASON_ALREADY_CLAIMED',
  SEASON_ALREADY_EXISTS: 'SEASON_ALREADY_EXISTS',
  SEASON_INVALID_STATE: 'SEASON_INVALID_STATE',
  LEADERBOARD_SCOPE_INVALID: 'LEADERBOARD_SCOPE_INVALID',
  PRIVACY_UPDATE_INVALID: 'PRIVACY_UPDATE_INVALID',
  FEATURED_UNAVAILABLE: 'FEATURED_UNAVAILABLE',
  BAD_REQUEST: 'BAD_REQUEST',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  NOT_FOUND: 'NOT_FOUND',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  RATE_LIMITED: 'RATE_LIMITED',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  TELEGRAM_NOT_CONFIGURED: 'TELEGRAM_NOT_CONFIGURED',
  USER_BANNED: 'USER_BANNED',
  USER_NOT_FOUND: 'USER_NOT_FOUND',
  INVALID_INIT_DATA: 'INVALID_INIT_DATA',
  INIT_DATA_EXPIRED: 'INIT_DATA_EXPIRED',
  INVALID_DEV_AUTH: 'INVALID_DEV_AUTH',
  DEV_AUTH_DISABLED: 'DEV_AUTH_DISABLED',
  INVITE_NOT_FOUND: 'INVITE_NOT_FOUND',
  INVITE_SELF_NOT_ALLOWED: 'INVITE_SELF_NOT_ALLOWED',
  INVITE_ALREADY_BOUND: 'INVITE_ALREADY_BOUND',
  INVITE_CYCLE_DETECTED: 'INVITE_CYCLE_DETECTED',
  INVITE_FORBIDDEN: 'INVITE_FORBIDDEN',
  ADMIN_INVALID_CREDENTIALS: 'ADMIN_INVALID_CREDENTIALS',
  ADMIN_FORBIDDEN: 'ADMIN_FORBIDDEN',
  ADMIN_ACCOUNT_DISABLED: 'ADMIN_ACCOUNT_DISABLED',
  ADMIN_NOT_CONFIGURED: 'ADMIN_NOT_CONFIGURED',
} as const;
export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

/** 统一错误响应：HTTP 状态码 + 本结构，不返回堆栈 */
export interface ApiErrorBody {
  code: ErrorCode | string;
  message: string;
  requestId: string;
}

// ---------- API 路径（唯一事实来源，写入 docs/API_SPEC.md） ----------
export const API_PATHS = {
  features: '/api/features',
  adminFeatures: '/api/admin/features',
  adminFeature: '/api/admin/features/:key',
  adminFeatureApprove: '/api/admin/features/:key/approve',
  games: '/api/games',
  gamesCommitment: '/api/games/commitment',
  gamesPlay: '/api/games/:code/play',
  gamesHistory: '/api/games/history',
  gamesVerify: '/api/games/rounds/:id/verify',
  gamesRacingTrace: '/api/games/racing/rounds/:id/trace',
  puzzlesToday: '/api/puzzles/today',
  puzzleSubmit: '/api/puzzles/:id/submit',
  adminPuzzles: '/api/admin/puzzles',
  adminPuzzle: '/api/admin/puzzles/:id',
  duels: '/api/duels',
  duelJoin: '/api/duels/:code/join',
  duelCancel: '/api/duels/:code/cancel',
  duelReveal: '/api/duels/:code/reveal',
  duel: '/api/duels/:id',
  duelsMe: '/api/duels/me',
  teams: '/api/teams',
  teamJoin: '/api/teams/:code/join',
  teamLeave: '/api/teams/:id/leave',
  teamsMe: '/api/teams/me',
  teamChallengeClaim: '/api/teams/:id/challenges/:code/claim',
  stages: '/api/stages',
  stagePlay: '/api/stages/:no/play',
  stageClaim: '/api/stages/:no/claim',
  stagePlayVerify: '/api/stages/plays/:id/verify',
  chests: '/api/chests',
  chestCommitment: '/api/chests/commitment',
  chestOpen: '/api/chests/:code/open',
  adminTeamChallenges: '/api/admin/team-challenges',
  adminTeamChallenge: '/api/admin/team-challenges/:code',
  adminStages: '/api/admin/stages',
  adminStage: '/api/admin/stages/:no',
  adminChests: '/api/admin/chests',
  adminChest: '/api/admin/chests/:code',
  adminGames: '/api/admin/games',
  adminGame: '/api/admin/games/:code',
  adminGameRounds: '/api/admin/games/rounds',
  adminGameRuleVersion: '/api/admin/games/:code/rule-version',
  pointsMe: '/api/points/me',
  pointsHistory: '/api/points/history',
  tasks: '/api/tasks',
  taskClaim: '/api/tasks/:code/claim',
  adminPointsOverview: '/api/admin/points/overview',
  adminPointsLedger: '/api/admin/points/ledger',
  adminPointsAdjust: '/api/admin/points/adjust',
  adminTasks: '/api/admin/tasks',
  adminTask: '/api/admin/tasks/:code',
  achievements: '/api/achievements',
  achievementClaim: '/api/achievements/:code/claim',
  adminAchievements: '/api/admin/achievements',
  adminAchievement: '/api/admin/achievements/:code',
  cosmetics: '/api/cosmetics',
  profileCosmetics: '/api/profile/cosmetics',
  meCosmetics: '/api/me/cosmetics',
  adminCosmetics: '/api/admin/cosmetics',
  adminCosmetic: '/api/admin/cosmetics/:code',
  adminUserCosmetics: '/api/admin/users/:id/cosmetics',
  rewards: '/api/rewards',
  rewardRedeem: '/api/rewards/:code/redeem',
  rewardsHistory: '/api/rewards/history',
  adminRewards: '/api/admin/rewards',
  adminReward: '/api/admin/rewards/:code',
  adminRewardRedemptions: '/api/admin/rewards/redemptions',
  health: '/api/health',
  status: '/api/status',
  dshStatus: '/api/dsh/status',
  authTelegram: '/api/auth/telegram',
  authDev: '/api/auth/dev',
  authLogout: '/api/auth/logout',
  me: '/api/me',
  meSettings: '/api/me/settings',
  inviteMe: '/api/invite/me',
  inviteQr: '/api/invite/qr.svg',
  inviteQrPng: '/api/invite/qr.png',
  inviteBind: '/api/invite/bind',
  events: '/api/events',
  invites: '/api/invites',
  notifications: '/api/notifications',
  notificationsRead: '/api/notifications/read',
  adminLogin: '/api/admin/login',
  adminLogout: '/api/admin/logout',
  adminDashboard: '/api/admin/dashboard',
  adminUsers: '/api/admin/users',
  adminUser: '/api/admin/users/:id',
  adminUserStatus: '/api/admin/users/:id/status',
  adminTags: '/api/admin/tags',
  adminTag: '/api/admin/tags/:code',
  adminUserTags: '/api/admin/users/:id/tags',
  adminUserNotes: '/api/admin/users/:id/notes',
  campaigns: '/api/campaigns',
  campaignJoin: '/api/campaigns/:code/join',
  adminCampaigns: '/api/admin/campaigns',
  adminCampaign: '/api/admin/campaigns/:code',
  adminNotificationTemplates: '/api/admin/notifications/templates',
  adminNotificationDispatch: '/api/admin/notifications/dispatch',
  feedback: '/api/feedback',
  feedbackMe: '/api/feedback/me',
  adminFeedback: '/api/admin/feedback',
  adminFeedbackTicket: '/api/admin/feedback/:id',
  supportFaq: '/api/support/faq',
  supportTickets: '/api/support/tickets',
  supportTicket: '/api/support/tickets/:id',
  supportTicketMessages: '/api/support/tickets/:id/messages',
  supportTicketRate: '/api/support/tickets/:id/rate',
  adminSupportTickets: '/api/admin/support/tickets',
  adminSupportTicket: '/api/admin/support/tickets/:id',
  adminSupportTicketReply: '/api/admin/support/tickets/:id/reply',
  adminRiskRules: '/api/admin/risk/rules',
  adminRiskRule: '/api/admin/risk/rules/:code',
  adminRiskAlerts: '/api/admin/risk/alerts',
  adminRiskAlert: '/api/admin/risk/alerts/:id',
  adminRiskScan: '/api/admin/risk/scan',
  adminFactoryDrafts: '/api/admin/factory/drafts',
  adminFactoryDraft: '/api/admin/factory/drafts/:id',
  adminFactoryDraftValidate: '/api/admin/factory/drafts/:id/validate',
  adminFactoryDraftPublish: '/api/admin/factory/drafts/:id/publish',
  seasonsCurrent: '/api/seasons/current',
  seasonsMe: '/api/seasons/me',
  seasonClaim: '/api/seasons/:code/claim',
  streak: '/api/streak',
  leaderboard: '/api/leaderboard',
  mePrivacy: '/api/me/privacy',
  featuredToday: '/api/featured/today',
  collection: '/api/collection',
  meNotificationPrefs: '/api/me/notification-prefs',
  adminSeasons: '/api/admin/seasons',
  adminSeason: '/api/admin/seasons/:id',
  adminSeasonPublish: '/api/admin/seasons/:id/publish',
  adminSeasonEnd: '/api/admin/seasons/:id/end',
  adminInviteChannels: '/api/admin/invite-channels',
  adminAnalyticsFunnel: '/api/admin/analytics/funnel',
  adminAnalyticsChannels: '/api/admin/analytics/channels',
  adminAnalyticsOverview: '/api/admin/analytics/overview',
  adminAuditLogs: '/api/admin/audit-logs',
  // M4-B21 第三方游戏接入（v10.third_party，默认关闭且需审批）
  thirdPartyTicket: '/api/third-party/apps/:code/ticket',
  thirdPartyLaunch: '/api/third-party/apps/:code/launch',
  thirdPartyCallback: '/api/third-party/apps/:code/callback',
  adsPlacements: '/api/ads/placements',
  adsEvents: '/api/ads/events',
  adminAdPlacements: '/api/admin/ads/placements',
  adminAdPlacement: '/api/admin/ads/placements/:code',
  adminAdStats: '/api/admin/ads/stats',
  adminAdKillSwitch: '/api/admin/ads/kill-switch',
  membershipMe: '/api/membership/me',
  adminMembershipPlans: '/api/admin/membership/plans',
  adminMembershipPlan: '/api/admin/membership/plans/:code',
  adminMembershipGrants: '/api/admin/membership/grants',
  adminMembershipGrantCancel: '/api/admin/membership/grants/:id/cancel',
  subscriptionPlans: '/api/subscriptions/plans',
  subscriptionMe: '/api/subscriptions/me',
  subscriptionWebhook: '/api/subscriptions/webhook/:provider',
  adminSubscriptionOrders: '/api/admin/subscriptions/orders',
  adminThirdPartyApps: '/api/admin/third-party-apps',
  adminThirdPartyApp: '/api/admin/third-party-apps/:code',
  adminThirdPartyAppApprove: '/api/admin/third-party-apps/:code/approve',
  adminThirdPartyAppRotateSecret: '/api/admin/third-party-apps/:code/rotate-secret',
} as const;

// ---------- 用户 ----------
export interface UserPublic {
  id: string;
  telegramId: number;
  username: string | null;
  firstName: string;
  lastName: string | null;
  nickname: string | null;
  /** nickname > First Last > username > Player-xxxx，由后端统一计算 */
  displayName: string;
  languageCode: LanguageCode;
  status: UserStatus;
  inviteCode: string;
  invitedBy: string | null;
  inviteBoundAt: string | null;
  notifyOptIn: boolean;
  createdAt: string;
  lastSeenAt: string;
}

export interface InviteBindingResult {
  status: 'bound' | 'ignored' | 'rejected';
  reason?: ErrorCode;
  inviterUserId?: string;
}

export interface AuthTelegramRequest {
  initData: string;
  ref?: string;
  channel?: InviteChannel;
}

/** 仅 HASH_PLAY_DEV_AUTH=1 且非 production 时可用；signature = HMAC_SHA256(DEV_AUTH_SECRET, `hash-play-dev-auth:${telegramId}:${timestamp}`) */
export interface AuthDevRequest {
  telegramId: number;
  username?: string;
  firstName?: string;
  lastName?: string;
  languageCode?: string;
  ref?: string;
  channel?: InviteChannel;
  timestamp: number;
  signature: string;
}

/** 被邀请人首次绑定成功后的首屏预览：只给邀请人昵称首字 + 邀请码，不返回 telegram_id */
export interface InviterPreview {
  nameInitial: string;
  code: string;
}

export interface AuthTelegramResponse {
  token: string;
  expiresAt: string;
  isNewUser: boolean;
  user: UserPublic;
  inviteBinding: InviteBindingResult;
  /** 仅当本次登录首次绑定成功时返回；其余情况为 null 或缺省 */
  inviterPreview?: InviterPreview | null;
}

// ---------- 邀请 / 好友 ----------
export interface InviteStats {
  total: number;
  active: number;
  banned: number;
  last7Days: number;
}

export interface InviteOverview {
  code: string;
  link: string;
  qrUrl: string;
  stats: InviteStats;
}

export interface InviteFriendItem {
  userId: string;
  displayName: string;
  username: string | null;
  joinedAt: string;
  status: UserStatus;
  channel: InviteChannel;
  /** 好友当前佩戴的脱敏装饰键（v04.cosmetics 关闭时全为 null；不含 telegramId） */
  cosmetics?: EquippedCosmetics;
}

export interface InviteBindRequest {
  code: string;
  channel?: InviteChannel;
}

export interface InviteBindResponse {
  binding: InviteBindingResult;
  user: UserPublic;
}

// ---------- 个人中心 ----------
export interface MeResponse {
  user: UserPublic;
  invite: InviteOverview;
  /** 本人当前佩戴的装饰键（v04.cosmetics 关闭时全为 null） */
  cosmetics?: EquippedCosmetics;
}

export interface UpdateSettingsRequest {
  notifyOptIn?: boolean;
  languageCode?: LanguageCode;
  nickname?: string | null;
}

export interface UserResponse {
  user: UserPublic;
}

// ---------- 通知 ----------
export interface NotificationItem {
  id: string;
  type: NotificationType;
  data: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationsResponse {
  items: NotificationItem[];
  unreadCount: number;
}

export interface MarkNotificationsReadRequest {
  /** 不传或空数组表示全部标记已读 */
  ids?: string[];
}

export interface MarkNotificationsReadResponse {
  updated: number;
  unreadCount: number;
}

// ---------- 通用分页 ----------
export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  /** 游标分页（可选）：由服务端返回下一页游标；null 表示没有更多 */
  nextCursor?: string | null;
}

// ---------- 只读监控 ----------
export interface StatusResponse {
  version: string;
  stage: string;
  tasks: TaskSummary;
  tests: TestsSummary;
  uptimeSeconds: number;
  telegram: { connected: boolean; botUsername: string; mode: string };
  database: { healthy: boolean; engine: 'postgres' | 'pglite' | 'unknown' };
  lastRelease: { tag: string | null; publishedAt: string | null };
  generatedAt: string;
  /** V1.0 M4-B19：最新已应用迁移文件名（只读；无迁移记录时为 null） */
  schemaVersion?: string | null;
  /** V1.0 M4-B19：有效启用的功能开关数量（含审批门禁判断） */
  featureFlagsEnabled?: number;
}

// ---------- V1.0 DSH 只读监控（M4-B19，受 v10.dsh_status + DSH_READONLY_TOKEN 控制）----------
export interface DshStatusMetrics {
  windowSeconds: number;
  requestCount: number;
  p95LatencyMs: number;
  error5xxCount: number;
}
/** V1.1 M5-B12：DSH 只读指标扩展（匿名聚合计数，字段白名单见 docs/API_SPEC.md） */
export interface DshV11Metrics {
  seasonsActive: number;
  seasonClaims24h: number;
  streakActiveUsers24h: number;
  leaderboardOptInCount: number;
}
export interface DshStatusResponse {
  status: 'ok';
  version: string;
  stage: string;
  schemaVersion: string | null;
  uptimeSeconds: number;
  database: {
    healthy: boolean;
    engine: 'postgres' | 'pglite' | 'unknown';
    pool: { totalCount: number; idleCount: number; waitingCount: number } | null;
  };
  metrics: DshStatusMetrics;
  featureFlags: { total: number; enabled: number; pendingApproval: number };
  activity24h: { activeUsers: number; newUsers: number; gameRounds: number; openRiskAlerts: number };
  v11: DshV11Metrics;
  telegram: { mode: string; connected: boolean; botUsername: string };
  generatedAt: string;
}
export interface DshDegradedResponse {
  status: 'degraded';
  database: 'error';
  generatedAt: string;
}

export interface TaskSummary {
  total: number;
  done: number;
  inProgress: number;
  failed: number;
  blocked: number;
  todo: number;
}

export interface TestsSummary {
  available: boolean;
  total: number;
  passed: number;
  failed: number;
  generatedAt: string | null;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  service: 'hash-play-api';
  version: string;
  database: 'ok' | 'error';
  timestamp: string;
}

// ---------- 管理后台 ----------
export interface AdminSessionInfo {
  id: string;
  username: string;
  role: AdminRole;
}

export interface AdminLoginRequest {
  username: string;
  password: string;
}

export interface AdminLoginResponse {
  token: string;
  expiresAt: string;
  admin: AdminSessionInfo;
}

export interface AdminDashboardResponse {
  totalUsers: number;
  activeUsers: number;
  bannedUsers: number;
  boundInvites: number;
  todayNewUsers: number;
  todayBindings: number;
  /** 已绑定邀请的用户 / 总用户，百分比，保留两位小数 */
  inviteConversionRate: number;
  channels: Array<{ channel: string; bindings: number }>;
  generatedAt: string;
}

export interface AdminUserListItem {
  id: string;
  displayName: string;
  username: string | null;
  telegramIdMasked: string;
  status: UserStatus;
  inviteCode: string;
  invitedBy: string | null;
  invitedCount: number;
  createdAt: string;
  lastSeenAt: string;
  /** 当前等级（来自 point_accounts，无账户时为 1） */
  level: number;
  /** 用户标签 code 列表（v05.crm 关闭时恒为空数组；按 code 升序） */
  tags: string[];
}

export interface AdminUserDetail extends AdminUserListItem {
  languageCode: LanguageCode;
  nickname: string | null;
  notifyOptIn: boolean;
  inviteBoundAt: string | null;
  invitedByDisplayName: string | null;
  channel: InviteChannel | null;
  /** 最近备注（按时间倒序，最多 50 条；v05.crm 关闭时为空数组） */
  notes: AdminUserNoteItem[];
}

export interface UpdateUserStatusRequest {
  status: UserStatus;
  reason?: string;
}

export interface AdminUserResponse {
  user: AdminUserListItem;
}

export interface AdminUserDetailResponse {
  user: AdminUserDetail;
}

export interface AdminInviteChannelItem {
  channel: InviteChannel;
  bindings: number;
  last7Days: number;
  /** 占全部绑定数的百分比，保留两位小数 */
  share: number;
}

export interface AdminInviteChannelsResponse {
  items: AdminInviteChannelItem[];
  total: number;
}

// ---------- V0.5 轻量 CRM（M4-B09，受 v05.crm 控制）----------
export interface AdminTagItem {
  code: string;
  name: string;
  color: string | null;
  /** 关联用户数（真实 count） */
  userCount: number;
  createdAt: string;
}
export interface AdminTagsResponse {
  items: AdminTagItem[];
}
export interface CreateAdminTagRequest {
  name: string;
}
export interface AdminTagResponse {
  tag: AdminTagItem;
}
export interface DeleteAdminTagResponse {
  deleted: true;
  code: string;
  removedLinks: number;
}
export interface SetUserTagsRequest {
  /** 覆盖式设置该用户的全部标签 code */
  tags: string[];
}
export interface AdminUserTagsResponse {
  userId: string;
  tags: string[];
}
export interface AdminUserNoteItem {
  id: string;
  userId: string;
  authorAdminId: string;
  authorLabel: string | null;
  body: string;
  createdAt: string;
}
export interface AdminUserNotesResponse {
  items: AdminUserNoteItem[];
}
export interface CreateAdminUserNoteRequest {
  body: string;
}
export interface AdminUserNoteResponse {
  note: AdminUserNoteItem;
}

// ---------- V0.5 渠道分析与运营统计（M4-B10，受 v05.analytics 控制）----------
export type AnalyticsGranularity = 'day';
export interface AnalyticsRetentionMetric {
  cohortUsers: number;
  retainedUsers: number;
  /** retainedUsers / cohortUsers 百分比，两位小数；cohort 为 0 时为 0 */
  rate: number;
}
export interface AnalyticsRetention {
  day1: AnalyticsRetentionMetric;
  day7: AnalyticsRetentionMetric;
}
export interface ChannelSeriesPoint {
  date: string;
  newUsers: number;
  bindings: number;
  activations: number;
  conversionRate: number;
}
export interface ChannelSeriesDay extends ChannelSeriesPoint {
  channels: Array<ChannelSeriesPoint & { channel: string }>;
}
export interface ChannelFunnelRow {
  channel: string;
  newUsers: number;
  bindings: number;
  activations: number;
  conversionRate: number;
}
export interface AdminAnalyticsChannelsResponse {
  from: string;
  to: string;
  days: number;
  granularity: AnalyticsGranularity;
  timezone: 'Asia/Phnom_Penh';
  utcOffsetMinutes: 420;
  series: ChannelSeriesDay[];
  funnel: ChannelFunnelRow[];
  retention: AnalyticsRetention;
  totals: { newUsers: number; bindings: number; activations: number; conversionRate: number };
  generatedAt: string;
}
export interface OverviewDauPoint {
  date: string;
  activeUsers: number;
}
export interface OverviewGamesByCode {
  gameCode: string;
  rounds: number;
}
export interface AdminAnalyticsOverviewResponse {
  from: string;
  to: string;
  days: number;
  timezone: 'Asia/Phnom_Penh';
  utcOffsetMinutes: 420;
  newUsers: number;
  bindings: number;
  activeUsers: number;
  /** 区间内每日活跃用户数的平均值（两位小数）；无数据为 0 */
  dauAverage: number;
  /** 截至 to 日（含）的最近 7 个 Asia/Phnom_Penh 自然日内去重活跃用户数 */
  wau: number;
  dauSeries: OverviewDauPoint[];
  retention: AnalyticsRetention;
  gameRounds: number;
  gamePlayers: number;
  gamesByCode: OverviewGamesByCode[];
  hp: {
    /** 全时段正向 HP 账本累计 */
    grantedTotal: number;
    grantedInRange: number;
    spentInRange: number;
    netInRange: number;
    circulatingBalance: number;
    activeUsers: number;
    /** grantedTotal / activeUsers，两位小数；activeUsers 为 0 时为 0 */
    inflationRatio: number;
    /** circulatingBalance / activeUsers，两位小数；activeUsers 为 0 时为 0 */
    balancePerActive: number;
  };
  taskClaimsInRange: number;
  generatedAt: string;
}

// ---------- V0.5 活动配置与参与（M4-B11，受 v05.campaigns 控制）----------
export const CAMPAIGN_STATUSES = ['upcoming', 'active', 'ended'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];
export interface CampaignItem {
  code: string;
  name: string;
  nameKey: string | null;
  descriptionKey: string | null;
  startsAt: string;
  endsAt: string;
  rewardHp: number;
  rewardXp: number;
  rewardCosmeticCode: string | null;
  /** 由服务端按当前时间与 starts_at/ends_at 计算，不存库 */
  status: CampaignStatus;
  joined: boolean;
  joinedAt: string | null;
  claimedAt: string | null;
}
export interface CampaignsResponse {
  items: CampaignItem[];
}
export interface CampaignJoinResponse {
  campaign: CampaignItem;
  points: PointsMeResponse;
  granted: { hp: number; xp: number; cosmeticCode: string | null };
}
export interface AdminCampaignItem extends CampaignItem {
  enabled: boolean;
  participantCount: number;
  claimedCount: number;
  createdAt: string;
}
export interface AdminCampaignsResponse {
  items: AdminCampaignItem[];
}
export interface AdminCampaignResponse {
  campaign: AdminCampaignItem;
}
export interface CreateCampaignRequest {
  code: string;
  name: string;
  nameKey?: string | null;
  descriptionKey?: string | null;
  startsAt: string;
  endsAt: string;
  rewardHp?: number;
  rewardXp?: number;
  rewardCosmeticCode?: string | null;
  enabled?: boolean;
}
export interface UpdateCampaignRequest {
  name?: string;
  nameKey?: string | null;
  descriptionKey?: string | null;
  startsAt?: string;
  endsAt?: string;
  rewardHp?: number;
  rewardXp?: number;
  rewardCosmeticCode?: string | null;
  enabled?: boolean;
}

// ---------- V0.5 消息自动化（M4-B11，受 v05.campaigns 控制；仅写站内 notifications）----------
export interface MessageAudienceFilter {
  levelMin?: number;
  levelMax?: number;
}
export interface MessageTemplateItem {
  code: string;
  titleKey: string;
  body: string;
  audienceFilter: MessageAudienceFilter;
  createdAt: string;
}
export interface MessageTemplatesResponse {
  items: MessageTemplateItem[];
}
export interface CreateMessageTemplateRequest {
  code: string;
  titleKey: string;
  body: string;
  audienceFilter?: MessageAudienceFilter;
}
export interface MessageTemplateResponse {
  template: MessageTemplateItem;
}
export interface NotificationDispatchItem {
  id: string;
  templateCode: string;
  adminId: string;
  idempotencyKey: string;
  total: number;
  enqueuedCount: number;
  skippedCount: number;
  createdAt: string;
}
export interface DispatchNotificationRequest {
  templateCode: string;
  idempotencyKey: string;
  targetFilter?: MessageAudienceFilter;
}
export interface DispatchNotificationResponse {
  dispatch: NotificationDispatchItem;
}

// ---------- V0.5 用户反馈（M4-B12，受 v05.feedback 控制）----------
export const FEEDBACK_STATUSES = ['open', 'replied', 'closed'] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];
export interface FeedbackReplyItem {
  id: string;
  ticketId: string;
  adminId: string;
  body: string;
  createdAt: string;
}
export interface FeedbackTicketItem {
  id: string;
  body: string;
  status: FeedbackStatus;
  createdAt: string;
  updatedAt: string;
  replies: FeedbackReplyItem[];
}
export interface FeedbackMeResponse {
  items: FeedbackTicketItem[];
}
export interface CreateFeedbackRequest {
  body: string;
}
export interface CreateFeedbackResponse {
  ticket: FeedbackTicketItem;
}
export interface AdminFeedbackTicketItem extends FeedbackTicketItem {
  userId: string;
  userDisplayName: string;
}
export interface AdminFeedbackResponse {
  items: AdminFeedbackTicketItem[];
  page: number;
  pageSize: number;
  total: number;
}
export interface UpdateAdminFeedbackRequest {
  status?: FeedbackStatus;
  reply?: string;
}
export interface AdminFeedbackTicketResponse {
  ticket: AdminFeedbackTicketItem;
}

// ---------- V0.5 增长漏斗（M4-B10 / G06）----------
/** 漏斗窗口事件名（顺序即漏斗顺序） */
export type GrowthFunnelWindowName =
  | 'landing_view'
  | 'auth_success'
  | 'invite_bound'
  | 'activation_first'
  | 'share_click';

export interface GrowthFunnelWindow {
  name: GrowthFunnelWindowName;
  /** 真实事件计数；没有数据为 0 */
  count: number;
}

export interface GrowthFunnelChannelRow {
  /** 细分渠道（来自 startapp 的 --<渠道>，老数据为 other / 未细分） */
  shareChannel: string;
  /** 前端上报的落地页曝光数（payload.channel 归属）；没有为 0 */
  opens: number;
  /** 该渠道带来的首次绑定数（事实表 invite_bindings.share_channel） */
  signups: number;
  /** 该渠道绑定用户中完成首局（激活）的人数（事实表 game_rounds / events） */
  activations: number;
  /** activations / signups 的百分比，两位小数；signups 为 0 时为 0 */
  activationRate: number;
}

export interface GrowthFunnelRewards {
  granted: number;
  pendingReview: number;
  reversed: number;
  denied: number;
}

export interface GrowthFunnelResponse {
  from: string;
  to: string;
  days: number;
  timezone: 'Asia/Phnom_Penh';
  windows: GrowthFunnelWindow[];
  byChannel: GrowthFunnelChannelRow[];
  /** 老数据/未归因（share_channel 为 NULL）的绑定数，单列不混入渠道 */
  unattributedSignups: number;
  rewards: GrowthFunnelRewards;
  generatedAt: string;
}

export interface AdminAuditLogItem {
  id: string;
  actorType: string;
  actorId: string | null;
  actorLabel: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  meta: Record<string, unknown> | null;
  ip: string | null;
  createdAt: string;
}

// ---------- 工具函数 ----------
export function maskTelegramId(telegramId: number | string): string {
  const s = String(telegramId);
  if (s.length <= 4) return '****';
  return `${s.slice(0, 2)}****${s.slice(-2)}`;
}

export function normalizeInviteCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const v = input.trim().toUpperCase();
  return INVITE_CODE_REGEX.test(v) ? v : null;
}

export function normalizeChannel(input: unknown): InviteChannel {
  return typeof input === 'string' && (INVITE_CHANNELS as readonly string[]).includes(input)
    ? (input as InviteChannel)
    : 'unknown';
}

// ---------- M2 免费娱乐挑战 ----------
export type GameCode = 'parity' | 'high-low' | 'lucky-number' | 'hash-color' | 'lucky-wheel' | 'hash-flip' | 'hash-racing';
export interface GameRules { derivation: string; options: string[]; summaryKey: string }
/** 大厅游戏提供方（M4-B21 插件接口）：内置玩法 or 第三方接入应用 */
export type GameProvider = 'builtin' | 'third_party';
/** 打开方式：route = 前端路由 /games/:code；ticket = 用一次性票据在 iframe 沙盒打开 */
export type GameEntry = 'route' | 'ticket';
export type GameCategory = 'classic' | 'hash' | 'third_party';
export interface GameModule {
  code: GameCode | string; name: string; nameKey: string; enabled: boolean; rulesVersion: number; sortOrder: number; rules: GameRules;
  /** M4-B21 追加字段（向后兼容，旧字段语义不变） */
  provider: GameProvider;
  entry: GameEntry;
  category: GameCategory;
  /** i18n 角标 key（第三方为 games.badge.thirdParty；内置为 null） */
  badgeKey: string | null;
  /** 前端图标键：内置 = 游戏 code；第三方 = 运营配置的 iconKey */
  iconKey: string;
}
export interface GamesResponse { items: GameModule[] }
export interface PlayGameRequest {
  option: string; clientSeed?: string; idempotencyKey?: string;
  /** 建议传大厅保存的承诺 hash，拒绝过期承诺。 */
  commitmentHash?: string;
}
export interface GameRound {
  id: string; gameCode: GameCode; rulesVersion: number; option: string; outcome: string; roll: number; hit: boolean;
  clientSeed: string; serverSeed: string; serverSeedHash: string; nonce: number; status: 'revealed';
  createdAt: string; revealedAt: string;
}
export interface GameCommitmentResponse {
  serverSeedHash: string; createdAt: string; previousRound: GameRound | null;
}
export interface PlayGameResponse { round: GameRound; nextCommitment: { serverSeedHash: string; createdAt: string } }
export interface GameVerificationResponse {
  round: GameRound; rules: GameRules; computedRoll: number; hashMatches: boolean; rollMatches: boolean; resultMatches: boolean; valid: boolean;
}
export interface AdminGameModule extends GameModule { code: GameCode; rounds: number; hits: number }
export interface UpdateGameModuleRequest { enabled: boolean }
/** 仅可追加已实现算法的同义规则快照；不激活，不接受可执行逻辑或自定义概率。 */
export interface CreateGameRuleVersionRequest { version: number; rules: GameRules }
export interface GameRuleVersionResponse { gameCode: GameCode; version: number; rules: GameRules; active: false }
export interface AdminGameRound extends GameRound { userId: string }

// ---------- M3 娱乐积分（HP）/ 成长经验（XP）/ 任务 ----------
export const POINT_CURRENCIES = ['HP', 'XP'] as const;
export type PointCurrency = (typeof POINT_CURRENCIES)[number];

export const TASK_KINDS = ['newbie', 'daily', 'achievement'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export const POINT_PERIOD_TIMEZONE = 'Asia/Phnom_Penh' as const;

export interface LevelThreshold {
  level: number;
  minXp: number;
  /** 本级最高 XP；最高等级为 null */
  maxXp: number | null;
}

/** 成长等级阈值表（前后端唯一事实来源） */
export const LEVEL_THRESHOLDS: readonly LevelThreshold[] = [
  { level: 1, minXp: 0, maxXp: 99 },
  { level: 2, minXp: 100, maxXp: 299 },
  { level: 3, minXp: 300, maxXp: 599 },
  { level: 4, minXp: 600, maxXp: 999 },
  { level: 5, minXp: 1000, maxXp: 1499 },
  { level: 6, minXp: 1500, maxXp: 2199 },
  { level: 7, minXp: 2200, maxXp: 2999 },
  { level: 8, minXp: 3000, maxXp: 3999 },
  { level: 9, minXp: 4000, maxXp: 5499 },
  { level: 10, minXp: 5500, maxXp: null },
] as const;

export interface PointsTodayEarned {
  hp: number;
  xp: number;
}

export interface PointsMeResponse {
  hp: number;
  xp: number;
  level: number;
  /** 升到下一级所需的累计 XP；满级为 null */
  nextLevelXp: number | null;
  /** 当前等级进度百分比（0–100；满级为 100） */
  progressPercent: number;
  todayEarned: PointsTodayEarned;
}

export interface PointLedgerItem {
  id: string;
  currency: PointCurrency;
  delta: number;
  reason: string;
  refType: string | null;
  refId: string | null;
  idempotencyKey: string;
  createdAt: string;
}

export interface AdminPointLedgerItem extends PointLedgerItem {
  userId: string;
}

export interface TaskItem {
  code: string;
  name: string;
  nameKey: string;
  descriptionKey: string;
  kind: TaskKind;
  rewardHp: number;
  rewardXp: number;
  dailyLimit: number | null;
  enabled: boolean;
  sortOrder: number;
  version: number;
  periodKey: string;
  progress: number;
  target: number;
  claimable: boolean;
  claimed: boolean;
  claimedAt: string | null;
  claimedCountToday: number;
}

export interface TasksResponse {
  items: TaskItem[];
  periodKey: string;
  timezone: typeof POINT_PERIOD_TIMEZONE;
}

export interface ClaimTaskResponse {
  task: TaskItem;
  points: PointsMeResponse;
  granted: PointsTodayEarned;
  /** V1.1：仅当 v11.streak 开启且领取的是 daily_signin 时追加；关闭时响应与 V1.0 完全一致 */
  streak?: DailySigninStreakInfo;
}

export interface AdminPointsOverviewResponse {
  accountCount: number;
  totalHpGranted: number;
  totalXpGranted: number;
  totalHpBalance: number;
  totalXp: number;
  todayHpGranted: number;
  todayXpGranted: number;
  generatedAt: string;
}

export interface AdminAdjustPointsRequest {
  userId: string;
  currency: PointCurrency;
  delta: number;
  reason: string;
  idempotencyKey?: string;
}

export interface AdminAdjustPointsResponse {
  entry: AdminPointLedgerItem;
  account: {
    userId: string;
    hp: number;
    xp: number;
    level: number;
  };
}

export interface AdminTaskDefinition {
  code: string;
  name: string;
  nameKey: string;
  descriptionKey: string;
  kind: TaskKind;
  target: number;
  rewardHp: number;
  rewardXp: number;
  dailyLimit: number | null;
  enabled: boolean;
  sortOrder: number;
  version: number;
  claimCount: number;
  todayClaimCount: number;
  updatedAt: string;
}

export interface AdminTasksResponse {
  items: AdminTaskDefinition[];
}

export interface UpdateAdminTaskRequest {
  enabled: boolean;
}

export interface AdminTaskResponse {
  task: AdminTaskDefinition;
}

// M4 功能开关：用户视图不含内部定义与审批信息。
export interface FeatureItem { key: string; enabled: boolean }
export interface FeaturesResponse { items: FeatureItem[] }
export interface AdminFeatureItem extends FeatureItem {
  description: string; requiresApproval: boolean; approvedBy: string | null;
  approvedAt: string | null; updatedAt: string;
}
export interface AdminFeaturesResponse { items: AdminFeatureItem[] }
export interface UpdateFeatureRequest { enabled: boolean }
export interface FeatureResponse { feature: AdminFeatureItem }

// ---------- M4 / V0.4 成就（B05，受 v04.achievements 控制）----------
export interface AchievementItem {
  code: string;
  name: string;
  nameKey: string;
  descriptionKey: string;
  metricKey: string;
  threshold: number;
  progress: number;
  unlocked: boolean;
  unlockedAt: string | null;
  claimed: boolean;
  claimedAt: string | null;
  rewardHp: number;
  rewardXp: number;
  badgeKey: string | null;
  enabled: boolean;
  sortOrder: number;
  version: number;
}
export interface AchievementsResponse { items: AchievementItem[] }
export interface ClaimAchievementResponse {
  achievement: AchievementItem;
  points: PointsMeResponse;
  granted: { hp: number; xp: number; badgeKey: string | null };
}
export interface AdminAchievementDefinition extends Omit<AchievementItem, 'progress' | 'unlocked' | 'unlockedAt' | 'claimed' | 'claimedAt'> {
  claimCount: number;
  unlockedCount: number;
  updatedAt: string;
}
export interface AdminAchievementsResponse { items: AdminAchievementDefinition[] }
export interface AdminAchievementResponse { achievement: AdminAchievementDefinition }
export interface UpdateAdminAchievementRequest { enabled: boolean }

// ---------- M4 / V0.4 装饰（B06，受 v04.cosmetics 控制）----------
export const COSMETIC_TYPES = ['avatar', 'frame', 'badge'] as const;
export type CosmeticType = (typeof COSMETIC_TYPES)[number];
/** 内置资源白名单键：只允许这些静态键，绝不接受外部 URL 或任意字符串 */
export const COSMETIC_ASSET_KEYS: Readonly<Record<CosmeticType, readonly string[]>> = {
  avatar: ['avatar_default', 'avatar_nova', 'avatar_pixel', 'avatar_leaf'],
  frame: ['frame_bronze', 'frame_silver', 'frame_gold', 'frame_neon'],
  badge: ['badge_first_challenge', 'badge_veteran', 'badge_inviter', 'badge_level2', 'badge_hp100', 'badge_collector'],
};
export function isCosmeticAssetKey(type: CosmeticType, assetKey: string): boolean {
  return (COSMETIC_ASSET_KEYS[type] as readonly string[]).includes(assetKey);
}
export interface EquippedCosmetics {
  avatar: string | null;
  frame: string | null;
  badge: string | null;
}
export interface CosmeticItem {
  code: string;
  type: CosmeticType;
  name: string;
  nameKey: string;
  assetKey: string;
  enabled: boolean;
  sortOrder: number;
  /** 会员专属：拥有 exclusiveCosmetics 权益（或已单独获得）才可佩戴 */
  memberOnly?: boolean;
}
export interface CosmeticCatalogItem extends CosmeticItem { owned: boolean }
export interface OwnedCosmeticItem extends CosmeticItem { acquiredAt: string }
export interface CosmeticsResponse {
  catalog: CosmeticCatalogItem[];
  owned: OwnedCosmeticItem[];
  equipped: EquippedCosmetics;
}
export interface UpdateCosmeticsRequest {
  avatar?: string | null;
  frame?: string | null;
  badge?: string | null;
}
export interface UpdateCosmeticsResponse { equipped: EquippedCosmetics }
export interface AdminCosmeticItem extends CosmeticItem { ownedCount: number }
export interface AdminCosmeticsResponse { items: AdminCosmeticItem[] }
export interface CreateCosmeticRequest {
  code: string;
  type: CosmeticType;
  name: string;
  nameKey: string;
  assetKey: string;
  enabled?: boolean;
  sortOrder?: number;
  memberOnly?: boolean;
}
export interface AdminCosmeticResponse { item: AdminCosmeticItem }
export interface UpdateAdminCosmeticRequest { enabled: boolean }
export interface AdminGrantCosmeticRequest { cosmeticCode: string }
export interface AdminGrantCosmeticResponse {
  userId: string;
  cosmeticCode: string;
  granted: boolean;
}

// ---------- M4 / V0.4 内部权益（B07，受 v04.rewards 控制且需批准）----------
export const REWARD_GRANT_TYPES = ['cosmetic', 'title', 'event_pass'] as const;
export type RewardGrantType = (typeof REWARD_GRANT_TYPES)[number];
export interface RewardItem {
  code: string;
  name: string;
  nameKey: string;
  descriptionKey: string;
  costHp: number;
  grantType: RewardGrantType;
  grantRef: string;
  /** null 表示不限库存；非负整数为剩余库存 */
  stock: number | null;
  perUserLimit: number | null;
  enabled: boolean;
  sortOrder: number;
  redeemedByMe: number;
  /** 平台内非现金虚拟权益，不可交易 */
  nonCash: true;
  transferable: false;
}
export interface RewardsResponse { items: RewardItem[] }
export interface RedeemRewardRequest { idempotencyKey: string }
export interface RewardRedemptionItem {
  id: string;
  rewardCode: string;
  costHp: number;
  grantType: RewardGrantType;
  grantRef: string;
  status: 'completed';
  idempotencyKey: string;
  createdAt: string;
}
export interface RedeemRewardResponse {
  redemption: RewardRedemptionItem;
  points: PointsMeResponse;
  granted: { grantType: RewardGrantType; grantRef: string; cosmeticCode: string | null };
  replayed: boolean;
}
export type RewardsHistoryResponse = Paginated<RewardRedemptionItem>;
export interface AdminRewardItem extends Omit<RewardItem, 'redeemedByMe'> {
  redemptionCount: number;
  updatedAt: string;
}
export interface AdminRewardsResponse { items: AdminRewardItem[] }
export interface CreateRewardRequest {
  code: string;
  name: string;
  nameKey: string;
  descriptionKey: string;
  costHp: number;
  grantType: RewardGrantType;
  grantRef: string;
  stock?: number | null;
  perUserLimit?: number | null;
  enabled?: boolean;
  sortOrder?: number;
}
export interface AdminRewardResponse { reward: AdminRewardItem }
export interface UpdateAdminRewardRequest { enabled: boolean }
export interface AdminRewardRedemptionItem extends RewardRedemptionItem {
  userId: string;
  userDisplayName: string;
}

// ---------- V1.0 哈希赛车（M4-B13，受 v10.games.racing 控制）----------
export const RACING_TRACKS = ['track_1', 'track_2', 'track_3', 'track_4', 'track_5'] as const;
export type RacingTrack = (typeof RACING_TRACKS)[number];
export interface RacingTrackTrajectory {
  track: RacingTrack;
  rank: number;
  score: number;
  frames: number[];
}
export interface RacingTrace {
  trackCount: number;
  steps: number;
  winner: RacingTrack;
  ranking: RacingTrack[];
  tracks: RacingTrackTrajectory[];
}
export interface RacingTraceResponse {
  round: GameRound;
  trace: RacingTrace;
  valid: boolean;
}

// ---------- V1.0 每日哈希解谜（M4-B13，受 v10.games.puzzle 控制）----------
export const PUZZLE_MAX_ATTEMPTS = 5;
export const PUZZLE_ANSWER_MAX_LENGTH = 32;
export interface PuzzleParams {
  algorithm: string;
  salt: string;
  prefix: string;
  rangeMin: number;
  rangeMax: number;
}
export interface PuzzleItem {
  id: string;
  periodKey: string;
  difficulty: string;
  promptKey: string;
  params: PuzzleParams;
  rewardHp: number;
  rewardXp: number;
  solved: boolean;
  solvedAt: string | null;
  attemptsUsed: number;
  attemptsRemaining: number;
  attemptsExhausted: boolean;
  timezone: 'Asia/Phnom_Penh';
}
export interface PuzzleTodayResponse {
  puzzle: PuzzleItem;
  timezone: 'Asia/Phnom_Penh';
}
export interface SubmitPuzzleRequest {
  answer: string;
}
export interface SubmitPuzzleResponse {
  correct: boolean;
  solved: boolean;
  attemptsUsed: number;
  attemptsRemaining: number;
  puzzle: PuzzleItem;
  points?: PointsMeResponse;
  granted?: { hp: number; xp: number };
}
/** 管理端解谜定义（库内仅存答案哈希；响应不返回 answer / answerHash，answer 仅在创建时提交）。 */
export interface AdminPuzzleItem {
  id: string;
  periodKey: string;
  difficulty: string;
  promptKey: string;
  params: PuzzleParams;
  rewardHp: number;
  rewardXp: number;
  enabled: boolean;
  createdAt: string;
  attemptCount: number;
  solvedCount: number;
}
export interface AdminPuzzlesResponse { items: AdminPuzzleItem[] }
export interface AdminPuzzleResponse { puzzle: AdminPuzzleItem }
export interface CreatePuzzleRequest {
  periodKey: string;
  difficulty?: 'easy' | 'normal' | 'hard';
  promptKey: string;
  params?: PuzzleParams;
  answer: string;
  rewardHp?: number;
  rewardXp?: number;
  enabled?: boolean;
}
export interface UpdatePuzzleRequest { enabled: boolean }

// ---------- V1.0 好友对战（duel，M4-B14，受 v10.games.duel 控制）----------
export const DUEL_PAIR_DAILY_LIMIT = 3;
export const DUEL_REWARD_HP = 1;
export const DUEL_REWARD_XP = 2;
export type DuelStatus = 'waiting' | 'ready' | 'revealed' | 'expired' | 'cancelled';
export type DuelOutcome = 'creator' | 'opponent' | 'draw';
export interface DuelItem {
  id: string;
  code: string;
  gameCode: 'duel';
  status: DuelStatus;
  creatorId: string;
  opponentId: string | null;
  serverSeedHash: string;
  creatorRoll: number | null;
  opponentRoll: number | null;
  winnerId: string | null;
  outcome: DuelOutcome | null;
  expiresAt: string;
  createdAt: string;
  revealedAt: string | null;
  /** 仅在 revealed 后返回，双方可独立复算 */
  serverSeed?: string;
  creatorSeed?: string;
  opponentSeed?: string;
}
export interface DuelCreateRequest { seed?: string }
export interface DuelJoinRequest { seed?: string }
export interface DuelResponse { duel: DuelItem }
export interface DuelsMeResponse { items: DuelItem[] }
export interface DuelVerification {
  computedCreatorRoll: number;
  computedOpponentRoll: number;
  hashMatches: boolean;
  rollsMatch: boolean;
  winnerMatches: boolean;
  valid: boolean;
}
export interface DuelRevealResponse {
  duel: DuelItem;
  verification: DuelVerification;
  rewarded: boolean;
  granted: { hp: number; xp: number } | null;
}

// ---------- V1.0 团队挑战（team-challenge，M4-B15，受 v10.team_challenge 控制）----------
export const TEAM_CODE_LENGTH = 8;
export const TEAM_MAX_MEMBERS_MIN = 2;
export const TEAM_MAX_MEMBERS_MAX = 10;
export const TEAM_MAX_MEMBERS_DEFAULT = 5;
export const TEAM_CHALLENGE_PERIOD_KEY = 'lifetime' as const;
export type TeamRole = 'owner' | 'member';
export type TeamStatus = 'active' | 'disbanded';
export interface TeamMemberItem {
  userId: string;
  displayName: string;
  role: TeamRole;
  joinedAt: string;
}
export interface TeamChallengeItem {
  code: string;
  nameKey: string;
  descriptionKey: string;
  periodKey: string;
  progress: number;
  target: number;
  completed: boolean;
  completedAt: string | null;
  rewardHp: number;
  rewardXp: number;
  claimed: boolean;
  claimedAt: string | null;
}
export interface TeamItem {
  id: string;
  code: string;
  name: string;
  ownerId: string;
  maxMembers: number;
  memberCount: number;
  status: TeamStatus;
  members: TeamMemberItem[];
  challenges: TeamChallengeItem[];
  createdAt: string;
}
export interface TeamsMeResponse { team: TeamItem | null }
export interface TeamResponse { team: TeamItem }
export interface CreateTeamRequest { name: string; maxMembers?: number }
export interface LeaveTeamResponse {
  left: true;
  teamId: string;
  disbanded: boolean;
  newOwnerId: string | null;
}
export interface TeamChallengeClaimResponse {
  team: TeamItem;
  points: PointsMeResponse;
  granted: { hp: number; xp: number };
}
export interface AdminTeamChallengeItem {
  code: string;
  nameKey: string;
  descriptionKey: string;
  periodKey: string;
  target: number;
  rewardHp: number;
  rewardXp: number;
  enabled: boolean;
  sortOrder: number;
  claimedCount: number;
}
export interface AdminTeamChallengesResponse { items: AdminTeamChallengeItem[] }
export interface AdminTeamChallengeResponse { challenge: AdminTeamChallengeItem }
export interface UpdateAdminTeamChallengeRequest { enabled: boolean }

// ---------- V1.0 哈希闯关（hash-stages，M4-B15，受 v10.hash_stages 控制）----------
export const STAGE_RULE_EVALUATIONS = ['parity', 'high-low', 'lucky-number', 'hash-color', 'lucky-wheel', 'hash-flip'] as const;
export type StageRuleEvaluation = (typeof STAGE_RULE_EVALUATIONS)[number];
export const STAGE_DEFAULT_DAILY_PLAY_LIMIT = 3;
export interface StageRule {
  derivation: string;
  evaluation: StageRuleEvaluation;
  options: string[];
  target: string;
  dailyPlayLimit: number;
  summaryKey: string;
}
export interface StageItem {
  stageNo: number;
  code: string;
  nameKey: string;
  descriptionKey: string;
  rulesVersion: number;
  rule: StageRule;
  rewardHp: number;
  rewardXp: number;
  enabled: boolean;
  unlocked: boolean;
  cleared: boolean;
  clearedAt: string | null;
  claimed: boolean;
  claimedAt: string | null;
  playsToday: number;
  dailyPlayLimit: number;
  playsRemainingToday: number;
  bestRoll: number | null;
}
export interface StagesResponse { items: StageItem[] }
export interface StagePlayRequest { clientSeed?: string; idempotencyKey?: string }
export interface StagePlayItem {
  id: string;
  stageNo: number;
  rulesVersion: number;
  evaluation: StageRuleEvaluation;
  target: string;
  outcome: string;
  clientSeed: string;
  serverSeed: string;
  serverSeedHash: string;
  nonce: number;
  roll: number;
  hit: boolean;
  createdAt: string;
}
export interface StagePlayResponse { play: StagePlayItem; stage: StageItem; replayed: boolean }
export interface StageClaimResponse {
  stage: StageItem;
  points: PointsMeResponse;
  granted: { hp: number; xp: number };
}
export interface StageVerificationResponse {
  play: StagePlayItem;
  computedRoll: number;
  hashMatches: boolean;
  rollMatches: boolean;
  outcomeMatches: boolean;
  hitMatches: boolean;
  valid: boolean;
}
export interface AdminStageItem {
  stageNo: number;
  code: string;
  nameKey: string;
  descriptionKey: string;
  rulesVersion: number;
  rule: StageRule;
  rewardHp: number;
  rewardXp: number;
  enabled: boolean;
  playCount: number;
  clearedCount: number;
  claimedCount: number;
}
export interface AdminStagesResponse { items: AdminStageItem[] }
export interface AdminStageResponse { stage: AdminStageItem }
export interface UpdateAdminStageRequest { enabled: boolean }

// ---------- V1.0 探索宝箱（explore-chest，M4-B15，受 v10.explore_chest 控制）----------
export const CHEST_LOOT_KINDS = ['hp', 'xp', 'cosmetic'] as const;
export type ChestLootKind = (typeof CHEST_LOOT_KINDS)[number];
export const CHEST_NONCE = 0;
export interface ChestLootEntry {
  code: string;
  nameKey: string;
  kind: ChestLootKind;
  amount: number;
  cosmeticCode: string | null;
  probability: number;
}
export interface ChestPoolItem {
  code: string;
  nameKey: string;
  descriptionKey: string;
  enabled: boolean;
  cooldownSeconds: number;
  dailyLimit: number;
  lootTable: ChestLootEntry[];
  openedToday: number;
  remainingToday: number;
  lastOpenedAt: string | null;
  nextAvailableAt: string | null;
}
export interface ChestCommitmentResponse {
  serverSeedHash: string;
  createdAt: string;
}
export interface ChestsResponse {
  items: ChestPoolItem[];
  commitment: ChestCommitmentResponse;
}
export interface ChestOpenRequest {
  commitmentHash?: string;
  idempotencyKey: string;
  clientSeed?: string;
}
export interface ChestReward {
  lootCode: string;
  kind: ChestLootKind;
  amount: number;
  cosmeticCode: string | null;
  granted: boolean;
}
export interface ChestOpeningItem {
  id: string;
  poolCode: string;
  lootCode: string;
  reward: ChestReward;
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  roll: number;
  idempotencyKey: string;
  createdAt: string;
}
export interface ChestOpenResponse {
  opening: ChestOpeningItem;
  chest: ChestPoolItem;
  points: PointsMeResponse;
  nextCommitment: ChestCommitmentResponse;
  replayed: boolean;
}
export interface AdminChestPoolItem {
  code: string;
  nameKey: string;
  descriptionKey: string;
  lootTable: ChestLootEntry[];
  cooldownSeconds: number;
  dailyLimit: number;
  enabled: boolean;
  sortOrder: number;
  openingCount: number;
  updatedAt: string;
}
export interface AdminChestsResponse { items: AdminChestPoolItem[] }
export interface AdminChestPoolResponse { chest: AdminChestPoolItem }
export interface ChestLootEntryInput {
  code: string;
  nameKey?: string;
  kind: ChestLootKind;
  amount?: number;
  cosmeticCode?: string | null;
  probability: number;
}
export interface UpdateAdminChestPoolRequest {
  enabled?: boolean;
  cooldownSeconds?: number;
  dailyLimit?: number;
  lootTable?: ChestLootEntryInput[];
}

// ---------- V1.0 客服中心（support，M4-B17，受 v10.support 控制）----------
export const SUPPORT_TICKET_PRIORITIES = ['low', 'normal', 'high'] as const;
export type SupportTicketPriority = (typeof SUPPORT_TICKET_PRIORITIES)[number];
export const SUPPORT_TICKET_CATEGORIES = ['general', 'account', 'invite', 'points', 'game', 'other'] as const;
export type SupportTicketCategory = (typeof SUPPORT_TICKET_CATEGORIES)[number];
export const SUPPORT_MESSAGE_MAX_LENGTH = 1000;
export const SUPPORT_TICKET_HOURLY_LIMIT = 5;
export const SUPPORT_TICKET_RATING_MIN = 1;
export const SUPPORT_TICKET_RATING_MAX = 5;
export const SUPPORT_MESSAGE_SENDERS = ['user', 'admin', 'system'] as const;
export type SupportMessageSender = (typeof SUPPORT_MESSAGE_SENDERS)[number];
export interface SupportFaqItem {
  code: string;
  questionKey: string;
  answerKey: string;
}
export interface SupportFaqResponse {
  items: SupportFaqItem[];
}
export interface SupportTicketMessageItem {
  id: string;
  ticketId: string;
  senderType: SupportMessageSender;
  senderId: string;
  body: string;
  createdAt: string;
}
export interface SupportTicketItem {
  id: string;
  body: string;
  status: FeedbackStatus;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  assignedAdminId: string | null;
  rating: number | null;
  createdAt: string;
  updatedAt: string;
  messages: SupportTicketMessageItem[];
}
export interface SupportTicketsResponse {
  items: SupportTicketItem[];
}
export interface CreateSupportTicketRequest {
  body: string;
  category?: SupportTicketCategory;
}
export interface SupportTicketResponse {
  ticket: SupportTicketItem;
}
export interface SupportTicketMessageRequest {
  body: string;
}
export interface SupportTicketMessageResponse {
  ticket: SupportTicketItem;
  message: SupportTicketMessageItem;
}
export interface SupportTicketRateRequest {
  rating: number;
}
export interface AdminSupportTicketItem extends SupportTicketItem {
  userId: string;
  userDisplayName: string;
}
export interface AdminSupportTicketsResponse {
  items: AdminSupportTicketItem[];
  page: number;
  pageSize: number;
  total: number;
}
export interface AdminSupportReplyRequest {
  body: string;
}
export interface UpdateAdminSupportTicketRequest {
  status?: FeedbackStatus;
  priority?: SupportTicketPriority;
  category?: SupportTicketCategory;
  assignedAdminId?: string | null;
}
export interface AdminSupportTicketResponse {
  ticket: AdminSupportTicketItem;
}

// ---------- V1.0 风控审计（risk，M4-B18，受 v10.risk 控制）----------
export const RISK_SEVERITIES = ['low', 'medium', 'high'] as const;
export type RiskSeverity = (typeof RISK_SEVERITIES)[number];
export const RISK_RULE_ACTIONS = ['alert_only', 'flag_review'] as const;
export type RiskRuleAction = (typeof RISK_RULE_ACTIONS)[number];
export const RISK_ALERT_STATUSES = ['open', 'confirmed', 'dismissed'] as const;
export type RiskAlertStatus = (typeof RISK_ALERT_STATUSES)[number];
export interface RiskRuleItem {
  code: string;
  threshold: Record<string, number>;
  severity: RiskSeverity;
  action: RiskRuleAction;
  enabled: boolean;
  updatedAt: string;
}
export interface AdminRiskRulesResponse {
  items: RiskRuleItem[];
}
export interface AdminRiskRuleResponse {
  rule: RiskRuleItem;
}
export interface UpdateAdminRiskRuleRequest {
  enabled: boolean;
}
export interface RiskAlertItem {
  id: string;
  userId: string | null;
  ruleCode: string;
  severity: RiskSeverity;
  evidence: Record<string, unknown>;
  status: RiskAlertStatus;
  handledBy: string | null;
  handledAt: string | null;
  createdAt: string;
}
export interface AdminRiskAlertsResponse {
  items: RiskAlertItem[];
  page: number;
  pageSize: number;
  total: number;
}
export interface UpdateAdminRiskAlertRequest {
  status: 'confirmed' | 'dismissed';
  note?: string;
}
export interface AdminRiskAlertResponse {
  alert: RiskAlertItem;
}
export interface AdminRiskScanResponse {
  scannedRules: number;
  createdAlerts: number;
}

// ---------- V1.0 游戏工厂配置器（game-factory，M4-B16，受 v10.factory 控制）----------
export const FACTORY_TEMPLATE_TYPES = ['mod_bucket', 'range_split', 'wheel_sector', 'coin_flip', 'range_split_multi'] as const;
export type FactoryTemplateType = (typeof FACTORY_TEMPLATE_TYPES)[number];
export const FACTORY_DRAFT_STATUSES = ['draft', 'validated', 'published', 'archived'] as const;
export type FactoryDraftStatus = (typeof FACTORY_DRAFT_STATUSES)[number];
export interface FactoryModBucketParams {
  modulus: number;
  options: string[];
  nameKey?: string;
  summaryKey?: string;
  sortOrder?: number;
  version?: number;
}
export interface FactoryRangeSplitParams {
  boundaries: number[];
  options: string[];
  nameKey?: string;
  summaryKey?: string;
  sortOrder?: number;
  version?: number;
}
export interface FactoryWheelSectorParams {
  sectors: string[];
  nameKey?: string;
  summaryKey?: string;
  sortOrder?: number;
  version?: number;
}
export interface FactoryCoinFlipParams {
  options: [string, string];
  nameKey?: string;
  summaryKey?: string;
  sortOrder?: number;
  version?: number;
}
/** M5-B11：range_split 多区间变体。单个选项可拥有多个互不相交的半开区间 [start, end)，全体区间须无重叠无空隙覆盖 0–9999。 */
export interface FactoryRangeSplitMultiSegment {
  /** 起始 roll（含），0 ≤ start < end ≤ 10000 */
  start: number;
  /** 结束 roll（不含） */
  end: number;
  /** 必须属于同一配置的 options 列表 */
  option: string;
}
export interface FactoryRangeSplitMultiParams {
  options: string[];
  ranges: FactoryRangeSplitMultiSegment[];
  nameKey?: string;
  summaryKey?: string;
  sortOrder?: number;
  version?: number;
}
export type FactoryTemplateParams =
  | FactoryModBucketParams
  | FactoryRangeSplitParams
  | FactoryWheelSectorParams
  | FactoryCoinFlipParams
  | FactoryRangeSplitMultiParams;
export interface AdminGameFactoryDraftItem {
  id: string;
  gameCode: string;
  templateType: FactoryTemplateType;
  params: Record<string, unknown>;
  status: FactoryDraftStatus;
  createdBy: string;
  approvedBy: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface AdminGameFactoryDraftsResponse {
  items: AdminGameFactoryDraftItem[];
}
export interface CreateGameFactoryDraftRequest {
  gameCode: string;
  templateType: FactoryTemplateType;
  params: FactoryTemplateParams;
}
export interface AdminGameFactoryDraftResponse {
  draft: AdminGameFactoryDraftItem;
}
export interface FactoryPublishedModule {
  code: string;
  name: string;
  enabled: boolean;
  rulesVersion: number;
  sortOrder: number;
}
export interface AdminGameFactoryPublishResponse {
  draft: AdminGameFactoryDraftItem;
  module: FactoryPublishedModule;
}

// ---------- V1.1 / M5 留存基础（免费赛季 / 7 日连签 / 榜单隐私 / 精选 / 收藏 / 通知偏好）----------
/** 全部新能力受 v11.* 开关控制（默认关闭，关闭时后端返回 403 FEATURE_DISABLED） */
export const V11_FEATURE_FLAGS = [
  'v11.seasons',
  'v11.streak',
  'v11.leaderboard',
  'v11.featured',
  'v11.collection',
  'v11.notify_prefs',
] as const;
export type V11FeatureFlag = (typeof V11_FEATURE_FLAGS)[number];

// --- 赛季 ---
export const SEASON_STATUSES = ['draft', 'active', 'ended'] as const;
export type SeasonStatus = (typeof SEASON_STATUSES)[number];
export const SEASON_EFFECTIVE_STATUSES = ['upcoming', 'active', 'ended'] as const;
export type SeasonEffectiveStatus = (typeof SEASON_EFFECTIVE_STATUSES)[number];
export const SEASON_METRICS = [
  'game_rounds',
  'daily_signin',
  'puzzle_solved',
  'duel_revealed',
  'explore_activity',
] as const;
export type SeasonMetric = (typeof SEASON_METRICS)[number];
/** 后台配置上限（服务层与数据库 CHECK 双保险；保守值，无付费/排名奖励） */
export const SEASON_LIMITS = {
  minTasks: 1,
  maxTasks: 10,
  minTarget: 1,
  maxTarget: 100,
  minRewardHp: 1,
  maxRewardHp: 20,
  minRewardXp: 1,
  maxRewardXp: 40,
  minDurationDays: 3,
  maxDurationDays: 60,
} as const;
export const SEASON_CODE_REGEX = /^[a-z0-9_]{2,32}$/;
export const SEASON_TASK_CODE_REGEX = /^[a-z0-9_]{2,64}$/;

export interface SeasonBase {
  id: string;
  code: string;
  name: string;
  status: SeasonStatus;
  /** 按当前时间与状态计算的展示状态：draft 视作 upcoming；active 且 now 超出窗口视作 ended */
  effectiveStatus: SeasonEffectiveStatus;
  startsAt: string;
  endsAt: string;
  timezone: typeof POINT_PERIOD_TIMEZONE;
  taskCount: number;
}

export interface SeasonItem extends SeasonBase {
  /** 当前用户在该赛季的已领取奖励合计（来自 user_season_claims，真实数据） */
  claimedCount: number;
  claimedHp: number;
  claimedXp: number;
}

export interface SeasonTaskItem {
  code: string;
  metric: SeasonMetric;
  target: number;
  rewardHp: number;
  rewardXp: number;
  sortOrder: number;
  /** 由真实事实表只读派生的进度（上限 target） */
  progress: number;
  completed: boolean;
  claimable: boolean;
  claimed: boolean;
  claimedAt: string | null;
}

export interface SeasonCurrentResponse {
  season: SeasonItem | null;
  tasks: SeasonTaskItem[];
  serverTime: string;
}

export interface SeasonsMeResponse {
  items: SeasonItem[];
  totals: { claimedCount: number; claimedHp: number; claimedXp: number };
}

export interface ClaimSeasonRequest {
  taskCode: string;
}

export interface ClaimSeasonResponse {
  season: SeasonItem;
  task: SeasonTaskItem;
  points: PointsMeResponse;
  granted: { hp: number; xp: number };
}

// --- 管理端赛季 ---
export interface AdminSeasonTaskItem {
  id: string;
  code: string;
  metric: SeasonMetric;
  target: number;
  rewardHp: number;
  rewardXp: number;
  sortOrder: number;
}

export interface AdminSeasonStats {
  /** 真实聚合：有领取记录的去重用户数 */
  participantCount: number;
  /** 真实聚合：领取记录数（= 已完成任务并领取的次数） */
  claimCount: number;
  grantedHp: number;
  grantedXp: number;
}

export interface AdminSeasonItem extends SeasonBase {
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  tasks: AdminSeasonTaskItem[];
  stats: AdminSeasonStats;
}

export interface AdminSeasonsResponse {
  items: AdminSeasonItem[];
  page: number;
  pageSize: number;
  total: number;
}

export interface AdminSeasonResponse {
  season: AdminSeasonItem;
}

export interface AdminSeasonTaskInput {
  code: string;
  metric: SeasonMetric;
  target: number;
  rewardHp: number;
  rewardXp: number;
  sortOrder?: number;
}

export interface CreateAdminSeasonRequest {
  code?: string;
  name: string;
  startsAt: string;
  endsAt: string;
  tasks: AdminSeasonTaskInput[];
}

export interface UpdateAdminSeasonRequest {
  name?: string;
  startsAt?: string;
  endsAt?: string;
  tasks?: AdminSeasonTaskInput[];
}

// --- 7 日连签 ---
export const STREAK_CYCLE_DAYS = 7;
export const STREAK_BONUS = { day: 7, hp: 3, xp: 6 } as const;

export interface StreakStatusResponse {
  currentStreak: number;
  longestStreak: number;
  /** 当前 7 日循环内的位置（1–7；未开始/已断签视为下一次签到为第 1 日） */
  cycleDay: number;
  claimedToday: boolean;
  lastClaimDate: string | null;
  nextBonusDay: number;
}

export interface DailySigninStreakInfo {
  currentStreak: number;
  cycleDay: number;
  bonusGranted: boolean;
  bonusHp: number;
  bonusXp: number;
}

// --- 隐私（M5.2，受 v11.leaderboard 控制） ---
export interface PrivacySettingsResponse {
  leaderboardOptIn: boolean;
}
export interface UpdatePrivacyRequest {
  leaderboardOptIn: boolean;
}

// --- 真实榜单（M5.2，受 v11.leaderboard 控制；无奖励） ---
export const LEADERBOARD_SCOPES = ['friends', 'team'] as const;
export type LeaderboardScope = (typeof LEADERBOARD_SCOPES)[number];
export interface LeaderboardItem {
  rank: number;
  userId: string;
  displayName: string;
  score: number;
  isMe: boolean;
}
export interface LeaderboardMe {
  rank: number | null;
  score: number;
  optIn: boolean;
}
export interface LeaderboardResponse {
  scope: LeaderboardScope;
  periodStart: string;
  periodEnd: string;
  timezone: typeof POINT_PERIOD_TIMEZONE;
  items: LeaderboardItem[];
  me: LeaderboardMe;
  total: number;
}

// --- 今日精选（M5.2，受 v11.featured 控制） ---
export const FEATURED_BONUS = { hp: 1, xp: 2 } as const;
export interface FeaturedTodayResponse {
  date: string;
  gameCode: string | null;
  bonusHp: number;
  bonusXp: number;
  completedToday: boolean;
}

// --- 收藏（M5.3，受 v11.collection 控制；只读聚合） ---
export interface CollectionAchievementItem {
  code: string;
  nameKey: string;
  unlocked: boolean;
  unlockedAt: string | null;
}
export interface CollectionCosmeticItem {
  code: string;
  type: 'avatar' | 'frame' | 'badge';
  nameKey: string;
  assetKey: string;
  owned: boolean;
}
export interface CollectionResponse {
  achievements: { unlockedCount: number; totalCount: number; items: CollectionAchievementItem[] };
  cosmetics: { ownedCount: number; totalCount: number; items: CollectionCosmeticItem[] };
  stages: { clearedCount: number; totalCount: number };
  seasons: { claimedTaskCount: number };
}

// --- 通知分类偏好（M5.3，受 v11.notify_prefs 控制） ---
export const NOTIFICATION_PREF_CATEGORIES = ['task', 'social', 'season', 'system'] as const;
export type NotificationPrefCategory = (typeof NOTIFICATION_PREF_CATEGORIES)[number];
export interface NotificationPrefsResponse {
  taskEnabled: boolean;
  socialEnabled: boolean;
  seasonEnabled: boolean;
  systemEnabled: boolean;
}
export interface UpdateNotificationPrefsRequest {
  taskEnabled?: boolean;
  socialEnabled?: boolean;
  seasonEnabled?: boolean;
}

// ---------- M4-B21 第三方游戏接入（third_party_apps / 一次性票据 / HMAC 回调；仅免费娱乐） ----------
/** 功能开关 key：默认关闭且 requires_approval=true（需 super_admin 审批 + 供应商安全/合规审核） */
export const THIRD_PARTY_FLAG = 'v10.third_party' as const;
/** 票据有效期（秒）：遵循 M4_SPEC 6.14 的 5 分钟，需覆盖一局短娱乐时长；过期票据回调一律 401 */
export const THIRD_PARTY_TICKET_TTL_SECONDS = 300;
/** 回调时间戳允许偏差（秒）：|now - timestamp| > 300 拒绝（401） */
export const THIRD_PARTY_CALLBACK_TOLERANCE_SECONDS = 300;
/** 每完成一局固定发放的 HP/XP（受单应用单用户日 HP 上限 daily_hp_cap 约束；无任何扣分/资金字段） */
export const THIRD_PARTY_ROUND_REWARD = { hp: 1, xp: 2 } as const;
/** 账本 reason（第三方完成一局娱乐局） */
export const THIRD_PARTY_LEDGER_REASON = 'third_party_complete' as const;
/** 回调仅允许的事件（strict literal；任何其他事件 400） */
export const THIRD_PARTY_EVENTS = ['session_completed'] as const;
export type ThirdPartyEvent = (typeof THIRD_PARTY_EVENTS)[number];
/** 应用允许声明的 scope 白名单（严禁资金/扣分类 scope） */
export const THIRD_PARTY_ALLOWED_SCOPES = ['session_completed'] as const;
export type ThirdPartyScope = (typeof THIRD_PARTY_ALLOWED_SCOPES)[number];
/** 第三方应用默认日 HP 上限（0 = 不发任何 HP/XP，最保守默认值） */
export const THIRD_PARTY_DEFAULT_DAILY_HP_CAP = 0;
/** 第三方应用日 HP 上限硬上限（每用户每天最多可获得的 HP） */
export const THIRD_PARTY_MAX_DAILY_HP_CAP = 20;
/** 回调 HMAC 头（app 服务端 → 平台；secret 仅经 HTTPS 传输，平台只存 sha256 哈希） */
export const THIRD_PARTY_CALLBACK_HEADERS = {
  secret: 'x-third-party-secret',
  timestamp: 'x-third-party-timestamp',
  nonce: 'x-third-party-nonce',
  signature: 'x-third-party-signature',
} as const;
export interface ThirdPartyCallbackFields {
  event: ThirdPartyEvent;
  ticket: string;
  gameRoundExternalId: string;
  idempotencyKey: string;
}
/**
 * 回调签名规范串：`${timestamp}.${nonce}.${event}.${ticket}.${gameRoundExternalId}.${idempotencyKey}`；
 * signature = HMAC_SHA256(key = secret, message = 规范串) 小写 hex（64 位）。详见 docs/THIRD_PARTY_GAME_INTEGRATION.md。
 */
export function thirdPartySignaturePayload(timestamp: string, nonce: string, body: ThirdPartyCallbackFields): string {
  return [timestamp, nonce, body.event, body.ticket, body.gameRoundExternalId, body.idempotencyKey].join('.');
}
/** 规范化第三方 origin：仅接受 https://host[:port]（无路径/查询/片段/凭据，拒绝 IP、localhost、*.local）；非法返回 null */
export function normalizeThirdPartyOrigin(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const raw = input.trim();
  if (!raw || raw.length > 200) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== '/' && url.pathname !== '') return null;
  const host = url.hostname.toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host)) return null;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return null;
  if (/^\d+(\.\d+){3}$/.test(host)) return null;
  return url.origin;
}

/** POST /api/third-party/apps/:code/ticket → 一次性短时票据（仅 opaque ticket，无任何会话/身份信息） */
export interface ThirdPartyTicketResponse {
  appCode: string;
  ticket: string;
  expiresAt: string;
}
/** GET /api/third-party/apps/:code/launch → 前端 iframe 打开所需信息（origin + 一次性票据） */
export interface ThirdPartyLaunchResponse {
  appCode: string;
  name: string;
  nameKey: string;
  originUrl: string;
  ticket: string;
  expiresAt: string;
}
/** POST /api/third-party/apps/:code/callback（HMAC 签名；仅允许 session_completed） */
export interface ThirdPartyCallbackRequest extends ThirdPartyCallbackFields {}
export interface ThirdPartyCallbackResponse {
  accepted: true;
  event: ThirdPartyEvent;
  duplicate: boolean;
  status: 'granted' | 'capped';
  grantedHp: number;
  grantedXp: number;
  dailyHpCap: number;
  hpGrantedToday: number;
}
/** 管理端视图：绝不包含 secret / secret_hash */
export interface ThirdPartyApp {
  code: string;
  name: string;
  nameKey: string;
  originUrl: string;
  iconKey: string;
  sortOrder: number;
  enabled: boolean;
  dailyHpCap: number;
  allowedScopes: ThirdPartyScope[];
  approvedBy: string | null;
  approvedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface AdminThirdPartyAppsResponse { items: ThirdPartyApp[] }
export interface CreateThirdPartyAppRequest {
  code: string;
  name: string;
  nameKey?: string;
  originUrl: string;
  iconKey?: string;
  sortOrder?: number;
  dailyHpCap?: number;
  allowedScopes?: ThirdPartyScope[];
}
export interface UpdateThirdPartyAppRequest {
  name?: string;
  originUrl?: string;
  iconKey?: string;
  sortOrder?: number;
  enabled?: boolean;
  dailyHpCap?: number;
  allowedScopes?: ThirdPartyScope[];
}
export interface UpdateThirdPartyAppResponse {
  app: ThirdPartyApp;
  /** 仅当 originUrl 变化（平台自动轮换密钥）时返回一次明文 */
  secret?: string;
}
export interface ApproveThirdPartyAppResponse { app: ThirdPartyApp }
/** POST 创建与 rotate-secret（及改域名的 PATCH）返回一次明文 secret；不落库、不入日志、不再可通过任何 GET 读取 */
export interface ThirdPartyAppSecretResponse {
  app: ThirdPartyApp;
  secret: string;
}

// ---------- M4-B20 会员权益 / 合规订阅骨架（默认关闭且需审批；无价格、无支付网关） ----------
export const MEMBERSHIP_FLAG = 'v10.membership' as const;
export const SUBSCRIPTION_FLAG = 'v10.subscription' as const;
/** 仅外观/体验层权益；不得影响玩法结果、积分或邀请收益 */
export interface MembershipPerks {
  exclusiveCosmetics?: boolean;
  extraCosmeticSlots?: number;
  prioritySupport?: boolean;
  adFree?: boolean;
}
export const MEMBERSHIP_LIMITS = { maxTier: 9, maxExtraCosmeticSlots: 5, maxGrantDays: 366 } as const;
export type MembershipStatus = 'active' | 'expired' | 'cancelled';
export type MembershipSource = 'manual_grant' | 'approved_subscription';
export interface MembershipPlan { code: string; name: string; tier: number; perks: MembershipPerks; enabled: boolean }
export interface MembershipRecord {
  id: string; userId: string; planCode: string; status: MembershipStatus; source: MembershipSource;
  startsAt: string; endsAt: string;
}
export interface MembershipMeResponse { membership: MembershipRecord | null; plan: MembershipPlan | null }
export interface AdminMembershipPlansResponse { items: MembershipPlan[] }
export interface AdminMembershipGrantsResponse { items: MembershipRecord[] }
export interface CreateMembershipPlanRequest { code: string; name: string; tier: number; perks: MembershipPerks }
export interface UpdateMembershipPlanRequest { name?: string; tier?: number; perks?: MembershipPerks; enabled?: boolean }
export interface GrantMembershipRequest { userId: string; planCode: string; days: number }

export const SUBSCRIPTION_EVENTS = ['pending', 'activated', 'cancelled', 'refunded', 'expired'] as const;
export type SubscriptionEvent = (typeof SUBSCRIPTION_EVENTS)[number];
export type SubscriptionStatus = 'pending' | 'active' | 'refunded' | 'cancelled' | 'expired';
export const SUBSCRIPTION_WEBHOOK_HEADERS = {
  timestamp: 'x-subscription-timestamp',
  signature: 'x-subscription-signature',
} as const;
export const SUBSCRIPTION_WEBHOOK_TOLERANCE_SECONDS = 300;
export interface SubscriptionWebhookRequest {
  event: SubscriptionEvent; providerRef: string; userId: string; planCode: string;
  periodStart: string; periodEnd: string; idempotencyKey: string;
}
/** signature = HMAC_SHA256(secret, 规范串) 小写 hex */
export function subscriptionSignaturePayload(timestamp: string, provider: string, body: SubscriptionWebhookRequest): string {
  return [timestamp, provider, body.event, body.providerRef, body.userId, body.planCode, body.periodStart, body.periodEnd, body.idempotencyKey].join('\n');
}
export interface SubscriptionOrder {
  id: string; userId: string; planCode: string; provider: string; providerRef: string; status: SubscriptionStatus;
  periodStart: string; periodEnd: string; createdAt: string;
}
export interface SubscriptionWebhookResponse { accepted: true; duplicate: boolean; status: SubscriptionStatus }
export interface SubscriptionPlansResponse { items: MembershipPlan[] }
export interface SubscriptionMeResponse { items: SubscriptionOrder[] }
export interface AdminSubscriptionOrdersResponse { items: SubscriptionOrder[] }

// ---------- M4-B20 广告管理骨架（v10.ads，默认关闭且需审批；无第三方 SDK） ----------
export const AD_FLAG = 'v10.ads' as const;
export const AD_SLOT_TYPES = ['banner', 'rewarded_placeholder', 'interstitial'] as const;
export type AdSlotType = (typeof AD_SLOT_TYPES)[number];
export const AD_EVENT_TYPES = ['impression', 'complete', 'skip'] as const;
export type AdEventType = (typeof AD_EVENT_TYPES)[number];
/** none = 未接入；house = 站内自有占位。不含任何第三方广告网络 */
export const AD_PROVIDERS = ['none', 'house'] as const;
export type AdProvider = (typeof AD_PROVIDERS)[number];
export const AD_LANGUAGES = ['zh', 'en'] as const;
export type AdLanguage = (typeof AD_LANGUAGES)[number];
export const AD_LIMITS = { maxDailyCap: 100, maxDisclaimerLength: 200, maxStatsDays: 90 } as const;

/** IANA 根区中的汉字/假名/谚文顶级域（版本 2026123101），仅用于判断「。」之后是否为域名 */
const CJK_TLDS = (
  '中国|中國|公司|网络|在线|中文网|中信|网站|网店|网址|商城|商店|商标|手机|移动|联通|信息|企业|集团|公益|慈善|机构|组织机构|政府|政务|'
  + '新闻|娱乐|游戏|购物|时尚|健康|招聘|食品|餐厅|書籍|世界|大拿|点看|八卦|微博|谷歌|亚马逊|飞利浦|淡马锡|嘉里|嘉里大酒店|香格里拉|'
  + '天主教|我爱你|家電|通販|佛山|广东|香港|電訊盈科|台湾|台灣|澳門|新加坡|'
  + 'みんな|コム|セール|ストア|ポイント|クラウド|ファッション|アマゾン|グーグル|한국|삼성|닷컴|닷넷'
);
/** 「。」同时是中文句号：其后须是一个到此为止的顶级域，才按域名看待（「展示。游戏内…」放行） */
const IDEOGRAPHIC_STOP_DOMAIN = new RegExp(
  String.raw`[\p{L}\p{M}\p{N}-]。(?:[a-z]{2,}|xn--[a-z0-9-]+|${CJK_TLDS}`
  + String.raw`|(?:(?![\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}a-z])\p{L}[\p{L}\p{M}]+))`
  + String.raw`(?![\p{L}\p{M}\p{N}-])`,
  'iu',
);

/**
 * 广告声明必须是不含链接与标签的纯文本（API 与后台共用本规则）。
 * 只拦链接：@用户名与营销/赌博用语不在此过滤。
 */
export function isPlainTextAdDisclaimer(value: string): boolean {
  // 零宽、变体选择符、填充符等不可见字符不能用来拆开链接（须在 NFKC 之前剔除）
  const raw = value.replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '');
  const folded = raw.normalize('NFKC'); // 全角字母/点号归一，「｡」归一为「。」
  const dotted = folded.replace(/。/g, '.');
  return !(
    /[<>]/.test(raw) // 标签与尖括号自动链接
    || /\]\(|\]\[|\]:/.test(raw) // Markdown 行内、引用式链接
    || /[\\/]{2}/.test(folded) // 含 :// 与协议相对地址
    || /(?:javascript|vbscript)\s*:/i.test(raw)
    || /[a-z][a-z0-9+.-]*:(?=\S)/i.test(raw) // 其他协议（data:、tg:、mailto: 等）
    // 裸域名（含 t.me/、邮箱）：半角点后接拉丁或任意文字的顶级域
    || /[\p{L}\p{M}\p{N}-]\.(?:[a-z]{2,}|xn--[a-z0-9-]+|(?![a-z])\p{L}[\p{L}\p{M}]+)/iu.test(folded)
    || /[a-z0-9-]。[a-z]{2,}/i.test(folded)
    || IDEOGRAPHIC_STOP_DOMAIN.test(folded)
    || /(?:\d{1,3}\.){3}\d{1,3}/.test(dotted) // IPv4
  );
}
/** `disclaimer` 为中文声明（沿用旧字段，旧数据按中文读），`disclaimerEn` 为英文声明 */
export interface AdPlacementConfig { languages?: AdLanguage[]; disclaimer?: string; disclaimerEn?: string }

export const AD_DISCLAIMER_FIELDS = { zh: 'disclaimer', en: 'disclaimerEn' } as const satisfies Record<AdLanguage, keyof AdPlacementConfig>;

/** 缺失或不合规（超长、含标签或链接）声明的语言；非空时广告位不得启用 */
export function missingAdDisclaimers(config: AdPlacementConfig): AdLanguage[] {
  return AD_LANGUAGES.filter((lang) => {
    const text = config[AD_DISCLAIMER_FIELDS[lang]]?.trim();
    return !text || text.length > AD_LIMITS.maxDisclaimerLength || !isPlainTextAdDisclaimer(text);
  });
}
export interface AdPlacement {
  code: string; slotType: AdSlotType; provider: string; dailyCap: number; enabled: boolean;
  config: AdPlacementConfig; updatedAt: string;
  /** 最后修改人的后台用户名；迁移种子未改过时为 null */
  updatedBy: string | null;
}
export interface PublicAdPlacement {
  code: string; slotType: AdSlotType; dailyCap: number; remainingToday: number;
  /** 空数组 = 不限语言 */
  languages: AdLanguage[];
  /** 中文声明 */
  disclaimer: string | null;
  /** 英文声明；界面语言对应的声明为空时客户端不展示 */
  disclaimerEn?: string | null;
}
export interface AdsPlacementsResponse { items: PublicAdPlacement[] }
export interface AdsEventRequest { placementCode: string; eventType: AdEventType }
export interface AdsEventResponse { accepted: boolean; reason: 'no_impression' | null }
export interface AdminAdPlacementsResponse { items: AdPlacement[] }
export interface AdminAdPlacementResponse { placement: AdPlacement }
export interface UpdateAdPlacementRequest { enabled?: boolean; dailyCap?: number; provider?: AdProvider; config?: AdPlacementConfig }
export interface DisableAllAdPlacementsResponse { disabled: string[] }
export interface AdPlacementStats { code: string; impressions: number; completes: number; skips: number; uniqueUsers: number }
export interface AdminAdStatsResponse { days: number; items: AdPlacementStats[] }

// 增长归因：startapp payload 解析（`<邀请码>` / `<邀请码>--<渠道>`），见 docs/GROWTH_V05_SPEC.md G01。
// 放在文件末尾再 re-export，避免 growth.ts 引用本文件函数时形成初始化顺序问题。
export {
  SHARE_CHANNELS,
  START_PARAM_MAX_LENGTH,
  START_PARAM_SEPARATOR,
  isShareChannel,
  parseStartParam,
  buildStartParam,
  type ShareChannel,
  type ParsedStartParam,
} from './growth';

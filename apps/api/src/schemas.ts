import {
  CHEST_LOOT_KINDS,
  INVITE_CHANNELS,
  PUZZLE_ANSWER_MAX_LENGTH,
  SHARE_CHANNELS,
  SUPPORT_MESSAGE_MAX_LENGTH,
  SUPPORT_TICKET_CATEGORIES,
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_RATING_MAX,
  SUPPORT_TICKET_RATING_MIN,
  TEAM_MAX_MEMBERS_MAX,
  TEAM_MAX_MEMBERS_MIN,
} from '@hash-play/shared-types';
import { z } from 'zod';

const channelSchema = z.enum(INVITE_CHANNELS);

export const telegramAuthSchema = z
  .object({
    initData: z.string().min(1).max(8192),
    ref: z.string().max(64).optional(),
    channel: channelSchema.optional(),
  })
  .strict();

export const devAuthSchema = z
  .object({
    telegramId: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    username: z.string().max(64).optional(),
    firstName: z.string().max(64).optional(),
    lastName: z.string().max(64).optional(),
    languageCode: z.string().max(16).optional(),
    ref: z.string().max(64).optional(),
    channel: channelSchema.optional(),
    timestamp: z.number().int(),
    signature: z.string().min(1).max(128),
  })
  .strict();

export const adminLoginSchema = z
  .object({
    username: z.string().trim().min(1).max(64),
    password: z.string().min(1).max(200),
  })
  .strict();

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const notificationsQuerySchema = z.object({
  unreadOnly: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v === 'true' || v === '1'),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const markNotificationsReadSchema = z
  .object({
    ids: z.array(z.string().uuid()).max(100).optional(),
  })
  .strict();

const nicknameSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), 'Nickname contains control characters');

export const updateSettingsSchema = z
  .object({
    notifyOptIn: z.boolean().optional(),
    languageCode: z.enum(['zh', 'en']).optional(),
    nickname: z.union([nicknameSchema, z.null()]).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'At least one setting is required');

export const inviteBindSchema = z
  .object({
    code: z.string().trim().min(1).max(32),
    channel: channelSchema.optional(),
  })
  .strict();

export const adminUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(64).optional(),
  status: z.enum(['active', 'banned']).optional(),
  /** V0.5 CRM 筛选（需 v05.crm 开启；关闭时携带这些参数返回 403 FEATURE_DISABLED） */
  tag: z.string().trim().regex(/^[a-z0-9_]{1,64}$/).optional(),
  level: z.coerce.number().int().min(1).max(1000).optional(),
  minLevel: z.coerce.number().int().min(1).max(1000).optional(),
  maxLevel: z.coerce.number().int().min(1).max(1000).optional(),
});

/** V0.5 CRM：标签与备注（纯文本、无隐私列） */
export const tagCodeParamsSchema = z.object({ code: z.string().regex(/^[a-z0-9_]{1,64}$/) });

export const createTagSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(32)
      .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), 'Tag name contains control characters'),
  })
  .strict();

export const setUserTagsSchema = z
  .object({
    tags: z
      .array(z.string().trim().regex(/^[a-z0-9_]{1,64}$/))
      .max(50),
  })
  .strict();

export const createUserNoteSchema = z
  .object({
    body: z
      .string()
      .min(1)
      .max(2000)
      .refine((v) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v), 'Note body contains control characters'),
  })
  .strict();

/** V0.5 渠道分析 / 运营统计查询：from/to 为 Asia/Phnom_Penh 自然日；跨度 ≤ 90 天在服务层校验 */
export const analyticsQuerySchema = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    granularity: z.enum(['day']).default('day'),
  })
  .strict();

export const analyticsOverviewQuerySchema = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .strict();

export const idParamsSchema = z.object({
  id: z.string().uuid(),
});

/** V1.0 每日哈希解谜提交：纯答案字符串（trim 后 1–32，服务层再归一为 0–9999 数字） */
export const submitPuzzleSchema = z
  .object({
    answer: z.string().trim().min(1).max(PUZZLE_ANSWER_MAX_LENGTH),
  })
  .strict();

/** V1.0 每日哈希解谜管理端出题：只提交答案字符串，服务端计算并只存答案哈希 */
const puzzlePeriodKey = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, 'periodKey must be YYYY-MM-DD');
export const puzzleParamsSchema = z
  .object({
    algorithm: z.literal('sha256-prefix-v1'),
    salt: puzzlePeriodKey,
    prefix: z.string().regex(/^[a-f0-9]{3}$/, 'prefix must be 3 lowercase hex chars'),
    rangeMin: z.number().int().min(0).max(999999),
    rangeMax: z.number().int().min(0).max(999999),
  })
  .strict()
  .refine((v) => v.rangeMin <= v.rangeMax, { message: 'rangeMin must be <= rangeMax', path: ['rangeMin'] });
export const createPuzzleSchema = z
  .object({
    periodKey: puzzlePeriodKey,
    difficulty: z.enum(['easy', 'normal', 'hard']).optional(),
    promptKey: z.string().trim().min(1).max(128),
    params: puzzleParamsSchema.optional(),
    answer: z.string().trim().min(1).max(PUZZLE_ANSWER_MAX_LENGTH),
    rewardHp: z.number().int().min(0).max(100).optional(),
    rewardXp: z.number().int().min(0).max(100).optional(),
    enabled: z.boolean().optional(),
  })
  .strict();
export const updatePuzzleSchema = z.object({ enabled: z.boolean() }).strict();

/** V1.0 好友对战（M4-B14）：可选自定义 seed（1–128）；严格拒绝多余字段（如赌注/金额） */
const duelSeedSchema = z.string().trim().min(1).max(128);
export const createDuelSchema = z.object({ seed: duelSeedSchema.optional() }).strict();
export const joinDuelSchema = z.object({ seed: duelSeedSchema.optional() }).strict();
export const duelCodeParamsSchema = z.object({
  code: z.string().trim().min(4).max(32).regex(/^[A-Za-z0-9]+$/, 'code must be alphanumeric'),
});

// ---------- V1.0 团队挑战 / 哈希闯关 / 探索宝箱（M4-B15）----------
const teamNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), 'Team name contains control characters');
export const createTeamSchema = z
  .object({
    name: teamNameSchema,
    maxMembers: z.number().int().min(TEAM_MAX_MEMBERS_MIN).max(TEAM_MAX_MEMBERS_MAX).optional(),
  })
  .strict();
export const teamCodeParamsSchema = z.object({
  code: z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9]+$/, 'code must be alphanumeric'),
});
export const teamChallengeParamsSchema = z.object({
  id: z.string().uuid(),
  code: z.string().regex(/^[a-z0-9_]{1,64}$/),
});
export const teamChallengeCodeParamsSchema = z.object({
  code: z.string().regex(/^[a-z0-9_]{1,64}$/),
});
export const updateAdminTeamChallengeSchema = z.object({ enabled: z.boolean() }).strict();

export const stageNoParamsSchema = z.object({ no: z.coerce.number().int().min(1).max(9999) });
export const stagePlaySchema = z
  .object({
    clientSeed: z.string().trim().min(1).max(128).optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .strict();
export const updateAdminStageSchema = z.object({ enabled: z.boolean() }).strict();

const chestCodeSchema = z.string().trim().regex(/^[a-z0-9_]{1,64}$/);
export const chestCodeParamsSchema = z.object({ code: chestCodeSchema });
export const chestOpenSchema = z
  .object({
    commitmentHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    idempotencyKey: z.string().trim().min(1).max(128),
    clientSeed: z.string().trim().min(1).max(128).optional(),
  })
  .strict();
const chestLootEntrySchema = z
  .object({
    code: z.string().trim().regex(/^[a-z0-9_]{1,64}$/),
    nameKey: z.string().trim().min(1).max(128).optional(),
    kind: z.enum(CHEST_LOOT_KINDS),
    amount: z.number().int().min(0).max(100000).optional(),
    cosmeticCode: z.string().trim().regex(/^[a-z0-9_]{1,64}$/).nullable().optional(),
    probability: z.number().int().min(1).max(100),
  })
  .strict();
export const updateAdminChestPoolSchema = z
  .object({
    enabled: z.boolean().optional(),
    cooldownSeconds: z.number().int().min(0).max(604800).optional(),
    dailyLimit: z.number().int().min(1).max(100).optional(),
    lootTable: z.array(chestLootEntrySchema).min(1).max(20).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'At least one field is required');

// ---------- V0.5 活动 / 消息 / 反馈（M4-B11 / M4-B12）----------
const plainText = (min: number, max: number) =>
  z
    .string()
    .refine((v) => {
      const trimmed = v.replace(/\r\n?/g, '\n').trim();
      return trimmed.length >= min && trimmed.length <= max;
    }, `Must be ${min}-${max} characters`)
    .refine(
      (v) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v.replace(/\r\n?/g, '\n').trim()),
      'Contains control characters',
    );

const isoDateTime = z
  .string()
  .trim()
  .min(10)
  .max(64)
  .refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid datetime');

const campaignCode = z.string().regex(/^[a-z0-9_]{1,64}$/);
export const campaignCodeParamsSchema = z.object({ code: campaignCode });

const campaignFields = {
  name: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), 'Campaign name contains control characters'),
  nameKey: z.string().trim().min(1).max(128).nullable().optional(),
  descriptionKey: z.string().trim().min(1).max(128).nullable().optional(),
  startsAt: isoDateTime,
  endsAt: isoDateTime,
  rewardHp: z.number().int().min(0).max(1000000).optional(),
  rewardXp: z.number().int().min(0).max(1000000).optional(),
  rewardCosmeticCode: z.string().trim().regex(/^[a-z0-9_]{1,64}$/).nullable().optional(),
  enabled: z.boolean().optional(),
};

export const createCampaignSchema = z.object({ code: campaignCode, ...campaignFields }).strict();

export const updateCampaignSchema = z
  .object({
    name: campaignFields.name.optional(),
    nameKey: campaignFields.nameKey,
    descriptionKey: campaignFields.descriptionKey,
    startsAt: campaignFields.startsAt.optional(),
    endsAt: campaignFields.endsAt.optional(),
    rewardHp: campaignFields.rewardHp,
    rewardXp: campaignFields.rewardXp,
    rewardCosmeticCode: campaignFields.rewardCosmeticCode,
    enabled: campaignFields.enabled,
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'At least one field is required');

export const messageAudienceFilterSchema = z
  .object({
    levelMin: z.number().int().min(1).max(1000).optional(),
    levelMax: z.number().int().min(1).max(1000).optional(),
  })
  .strict()
  .refine((v) => v.levelMin === undefined || v.levelMax === undefined || v.levelMin <= v.levelMax, {
    message: 'levelMin must be <= levelMax',
    path: ['levelMin'],
  });

export const createMessageTemplateSchema = z
  .object({
    code: campaignCode,
    titleKey: z.string().trim().min(1).max(128),
    body: plainText(1, 2000),
    audienceFilter: messageAudienceFilterSchema.optional(),
  })
  .strict();

export const dispatchNotificationSchema = z
  .object({
    templateCode: campaignCode,
    idempotencyKey: z.string().trim().min(1).max(128),
    targetFilter: messageAudienceFilterSchema.optional(),
  })
  .strict();

export const createFeedbackSchema = z.object({ body: plainText(1, 2000) }).strict();

export const adminFeedbackQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(['open', 'replied', 'closed']).optional(),
  })
  .strict();

export const updateAdminFeedbackSchema = z
  .object({
    status: z.enum(['open', 'replied', 'closed']).optional(),
    reply: plainText(1, 2000).optional(),
  })
  .strict()
  .refine((v) => v.status !== undefined || v.reply !== undefined, 'At least one field is required');

// ---------- V1.0 客服中心（M4-B17，受 v10.support 门禁） ----------
const supportCategorySchema = z.enum(SUPPORT_TICKET_CATEGORIES);
const supportPrioritySchema = z.enum(SUPPORT_TICKET_PRIORITIES);
const supportMessageBody = plainText(1, SUPPORT_MESSAGE_MAX_LENGTH);

export const createSupportTicketSchema = z
  .object({
    body: supportMessageBody,
    category: supportCategorySchema.optional(),
  })
  .strict();

export const createSupportMessageSchema = z.object({ body: supportMessageBody }).strict();

export const rateSupportTicketSchema = z
  .object({
    rating: z.number().int().min(SUPPORT_TICKET_RATING_MIN).max(SUPPORT_TICKET_RATING_MAX),
  })
  .strict();

export const supportTicketQuerySchema = z.object({
  status: z.enum(['open', 'replied', 'closed']).optional(),
  priority: supportPrioritySchema.optional(),
  category: supportCategorySchema.optional(),
  assignedAdminId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminSupportReplySchema = z.object({ body: supportMessageBody }).strict();

export const updateAdminSupportTicketSchema = z
  .object({
    status: z.enum(['open', 'replied', 'closed']).optional(),
    priority: supportPrioritySchema.optional(),
    category: supportCategorySchema.optional(),
    assignedAdminId: z.string().uuid().nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'At least one field is required');

// ---------- V1.0 风控审计（M4-B18，受 v10.risk 门禁） ----------
export const riskRuleCodeParamsSchema = z.object({ code: z.string().regex(/^[a-z0-9_]{1,64}$/) });

export const updateAdminRiskRuleSchema = z.object({ enabled: z.boolean() }).strict();

export const riskAlertsQuerySchema = z.object({
  status: z.enum(['open', 'confirmed', 'dismissed']).optional(),
  severity: z.enum(['low', 'medium', 'high']).optional(),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const updateAdminRiskAlertSchema = z
  .object({
    status: z.enum(['confirmed', 'dismissed']),
    note: z
      .string()
      .trim()
      .max(200)
      .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), 'Note contains control characters')
      .optional(),
  })
  .strict();

export const updateUserStatusSchema = z
  .object({
    status: z.enum(['active', 'banned']),
    reason: z.string().trim().max(200).optional(),
  })
  .strict();

export const adminAuditLogsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  action: z.string().trim().min(1).max(100).optional(),
  actorType: z.enum(['user', 'admin', 'system']).optional(),
});

/** V0.5 增长：前端埋点上报，只允许白名单事件名与白名单字段（strict 拒绝多余字段） */
export const trackEventSchema = z
  .object({
    name: z.enum(['landing_view', 'share_open', 'share_click']),
    payload: z
      .object({
        shareType: z.enum(['invite', 'result', 'daily', 'assist']).optional(),
        channel: z.enum(SHARE_CHANNELS).optional(),
        hasRef: z.boolean().optional(),
        gameId: z.string().max(32).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

/** V0.5 增长漏斗查询：from/to 为 Asia/Phnom_Penh 自然日（YYYY-MM-DD，两端包含）；不传由服务层默认最近 7 天 */
export const funnelQuerySchema = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .strict();

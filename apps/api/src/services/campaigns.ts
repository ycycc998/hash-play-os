import { and, asc, count, desc, eq, sql, type SQL } from 'drizzle-orm';
import {
  campaignParticipations,
  campaigns,
  cosmeticItems,
  messageDispatches,
  messageTemplates,
  notifications,
  userCosmetics,
  users,
  type CampaignRow,
  type Db,
  type MessageTemplateRow,
} from '@hash-play/database';
import {
  ERROR_CODES,
  type AdminCampaignItem,
  type AdminCampaignResponse,
  type CampaignItem,
  type CampaignJoinResponse,
  type CampaignStatus,
  type CreateCampaignRequest,
  type CreateMessageTemplateRequest,
  type DispatchNotificationRequest,
  type DispatchNotificationResponse,
  type MessageAudienceFilter,
  type MessageTemplateItem,
  type MessageTemplatesResponse,
  type UpdateCampaignRequest,
} from '@hash-play/shared-types';
import { AppError, validationError } from '../errors';
import { writeAudit } from '../lib/audit';
import type { AdminActor } from './points';
import { isFlagOn } from './features';
import { getPointsMe, recordLedgerEntryTx } from './points';

/** 活动配置、参与与消息自动化统一受 v05.campaigns 控制（关闭时 403）。 */
export const CAMPAIGNS_FLAG = 'v05.campaigns';
export const MESSAGES_FLAG = 'v05.campaigns';
export const MAX_DISPATCH_RECIPIENTS = 5000;
const DISPATCH_INSERT_CHUNK = 1000;
const MESSAGE_TITLE_MAX = 128;
const MESSAGE_BODY_MAX = 2000;

async function assertCampaignsOn(db: Db): Promise<void> {
  if (!(await isFlagOn(db, CAMPAIGNS_FLAG))) {
    throw new AppError(403, ERROR_CODES.FEATURE_DISABLED, 'Feature is disabled');
  }
}

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return (e?.code ?? e?.cause?.code) === '23505';
}

function campaignStatus(row: CampaignRow, now: Date): CampaignStatus {
  if (now.getTime() < row.startsAt.getTime()) return 'upcoming';
  if (now.getTime() > row.endsAt.getTime()) return 'ended';
  return 'active';
}

function toCampaignItem(
  row: CampaignRow,
  participation: { joinedAt: Date; claimedAt: Date | null } | null,
  now: Date,
): CampaignItem {
  return {
    code: row.code,
    name: row.name,
    nameKey: row.nameKey,
    descriptionKey: row.descriptionKey,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    rewardHp: row.rewardHp,
    rewardXp: row.rewardXp,
    rewardCosmeticCode: row.rewardCosmeticCode,
    status: campaignStatus(row, now),
    joined: !!participation,
    joinedAt: participation ? participation.joinedAt.toISOString() : null,
    claimedAt: participation?.claimedAt ? participation.claimedAt.toISOString() : null,
  };
}

function toAdminCampaignItem(
  row: CampaignRow,
  counts: { joined: number; claimed: number },
  participation: { joinedAt: Date; claimedAt: Date | null } | null,
  now: Date,
): AdminCampaignItem {
  return {
    ...toCampaignItem(row, participation, now),
    enabled: row.enabled,
    participantCount: counts.joined,
    claimedCount: counts.claimed,
    createdAt: row.createdAt.toISOString(),
  };
}

function parseCampaignWindow(startsAt: Date, endsAt: Date): void {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw validationError('Invalid campaign time window');
  }
  if (endsAt.getTime() <= startsAt.getTime()) {
    throw validationError('endsAt must be after startsAt');
  }
}

async function assertCosmeticCodeExists(db: Db, code: string | null | undefined): Promise<void> {
  if (!code) return;
  const [row] = await db
    .select({ code: cosmeticItems.code })
    .from(cosmeticItems)
    .where(eq(cosmeticItems.code, code))
    .limit(1);
  if (!row) throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Unknown cosmetic code');
}

export async function listUserCampaigns(db: Db, userId: string, now: Date = new Date()): Promise<CampaignItem[]> {
  await assertCampaignsOn(db);
  const rows = await db
    .select()
    .from(campaigns)
    .where(eq(campaigns.enabled, true))
    .orderBy(desc(campaigns.startsAt), asc(campaigns.code));
  const participations = await db
    .select()
    .from(campaignParticipations)
    .where(eq(campaignParticipations.userId, userId));
  const byCode = new Map(participations.map((p) => [p.campaignId, p]));
  return rows.map((row) => {
    const p = byCode.get(row.code);
    return toCampaignItem(row, p ? { joinedAt: p.joinedAt, claimedAt: p.claimedAt } : null, now);
  });
}

export async function joinCampaign(
  db: Db,
  userId: string,
  code: string,
  now: Date = new Date(),
): Promise<CampaignJoinResponse> {
  await assertCampaignsOn(db);

  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [user] = await txDb
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .for('update');
    if (!user) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');

    const [campaign] = await txDb.select().from(campaigns).where(eq(campaigns.code, code)).limit(1);
    if (!campaign) throw new AppError(404, ERROR_CODES.CAMPAIGN_NOT_FOUND, 'Campaign not found');
    if (!campaign.enabled) throw new AppError(403, ERROR_CODES.CAMPAIGN_INACTIVE, 'Campaign is not active');
    const status = campaignStatus(campaign, now);
    if (status !== 'active') {
      throw new AppError(403, ERROR_CODES.CAMPAIGN_INACTIVE, 'Campaign is not active');
    }

    const hasReward = campaign.rewardHp > 0 || campaign.rewardXp > 0 || !!campaign.rewardCosmeticCode;
    let inserted: typeof campaignParticipations.$inferSelect | undefined;
    try {
      [inserted] = await txDb
        .insert(campaignParticipations)
        .values({ userId, campaignId: campaign.code, joinedAt: now, claimedAt: hasReward ? now : null })
        .onConflictDoNothing({ target: [campaignParticipations.userId, campaignParticipations.campaignId] })
        .returning();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new AppError(409, ERROR_CODES.CAMPAIGN_ALREADY_JOINED, 'Campaign already joined');
      }
      throw error;
    }
    if (!inserted) {
      throw new AppError(409, ERROR_CODES.CAMPAIGN_ALREADY_JOINED, 'Campaign already joined');
    }

    if (campaign.rewardHp > 0) {
      await recordLedgerEntryTx(txDb, {
        userId,
        currency: 'HP',
        delta: campaign.rewardHp,
        reason: 'campaign_reward',
        refType: 'campaign',
        refId: campaign.code,
        idempotencyKey: `campaign:${campaign.code}:HP`,
        createdAt: now,
      });
    }
    if (campaign.rewardXp > 0) {
      await recordLedgerEntryTx(txDb, {
        userId,
        currency: 'XP',
        delta: campaign.rewardXp,
        reason: 'campaign_reward',
        refType: 'campaign',
        refId: campaign.code,
        idempotencyKey: `campaign:${campaign.code}:XP`,
        createdAt: now,
      });
    }

    let grantedCosmetic: string | null = null;
    if (campaign.rewardCosmeticCode) {
      const [cosmetic] = await txDb
        .select({ code: cosmeticItems.code })
        .from(cosmeticItems)
        .where(eq(cosmeticItems.code, campaign.rewardCosmeticCode))
        .limit(1);
      if (cosmetic) {
        await txDb
          .insert(userCosmetics)
          .values({ userId, cosmeticCode: cosmetic.code, acquiredAt: now })
          .onConflictDoNothing({ target: [userCosmetics.userId, userCosmetics.cosmeticCode] });
        grantedCosmetic = cosmetic.code;
      }
    }

    const points = await getPointsMe(txDb, userId, now);
    return {
      campaign: toCampaignItem(campaign, { joinedAt: inserted.joinedAt, claimedAt: inserted.claimedAt }, now),
      points,
      granted: {
        hp: campaign.rewardHp,
        xp: campaign.rewardXp,
        cosmeticCode: grantedCosmetic,
      },
    };
  });
}

async function participationCounts(db: Db, code?: string): Promise<Map<string, { joined: number; claimed: number }>> {
  const query = db
    .select({
      campaignId: campaignParticipations.campaignId,
      joined: sql<number>`count(*)::int`.mapWith(Number),
      claimed: sql<number>`count(${campaignParticipations.claimedAt})::int`.mapWith(Number),
    })
    .from(campaignParticipations)
    .groupBy(campaignParticipations.campaignId);
  const rows = code ? await query.where(eq(campaignParticipations.campaignId, code)) : await query;
  return new Map(rows.map((r) => [r.campaignId, { joined: Number(r.joined), claimed: Number(r.claimed) }]));
}

export async function listAdminCampaigns(db: Db, now: Date = new Date()): Promise<AdminCampaignItem[]> {
  await assertCampaignsOn(db);
  const rows = await db.select().from(campaigns).orderBy(desc(campaigns.createdAt), asc(campaigns.code));
  const counts = await participationCounts(db);
  return rows.map((row) =>
    toAdminCampaignItem(row, counts.get(row.code) ?? { joined: 0, claimed: 0 }, null, now),
  );
}

async function getAdminCampaign(db: Db, code: string, now: Date): Promise<AdminCampaignItem> {
  const [row] = await db.select().from(campaigns).where(eq(campaigns.code, code)).limit(1);
  if (!row) throw new AppError(404, ERROR_CODES.CAMPAIGN_NOT_FOUND, 'Campaign not found');
  const counts = await participationCounts(db, code);
  return toAdminCampaignItem(row, counts.get(code) ?? { joined: 0, claimed: 0 }, null, now);
}

export async function createAdminCampaign(
  db: Db,
  input: { admin: AdminActor; body: CreateCampaignRequest; ip: string | null },
  now: Date = new Date(),
): Promise<AdminCampaignResponse> {
  await assertCampaignsOn(db);
  const startsAt = new Date(input.body.startsAt);
  const endsAt = new Date(input.body.endsAt);
  parseCampaignWindow(startsAt, endsAt);
  const rewardHp = input.body.rewardHp ?? 0;
  const rewardXp = input.body.rewardXp ?? 0;
  const rewardCosmeticCode = input.body.rewardCosmeticCode ?? null;
  await assertCosmeticCodeExists(db, rewardCosmeticCode);

  const [existing] = await db
    .select({ code: campaigns.code })
    .from(campaigns)
    .where(eq(campaigns.code, input.body.code))
    .limit(1);
  if (existing) throw new AppError(409, ERROR_CODES.BAD_REQUEST, 'Campaign code already exists');

  let inserted: CampaignRow;
  try {
    const [row] = await db
      .insert(campaigns)
      .values({
        code: input.body.code,
        name: input.body.name.trim(),
        nameKey: input.body.nameKey ?? null,
        descriptionKey: input.body.descriptionKey ?? null,
        startsAt,
        endsAt,
        rewardHp,
        rewardXp,
        rewardCosmeticCode,
        enabled: input.body.enabled ?? false,
        createdAt: now,
      })
      .returning();
    inserted = row!;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError(409, ERROR_CODES.BAD_REQUEST, 'Campaign code already exists');
    }
    throw error;
  }

  await writeAudit(db, {
    actorType: 'admin',
    actorId: input.admin.id,
    actorLabel: input.admin.username,
    action: 'admin.campaign.created',
    targetType: 'campaign',
    targetId: inserted.code,
    meta: {
      startsAt: inserted.startsAt.toISOString(),
      endsAt: inserted.endsAt.toISOString(),
      rewardHp: inserted.rewardHp,
      rewardXp: inserted.rewardXp,
      rewardCosmeticCode: inserted.rewardCosmeticCode,
      enabled: inserted.enabled,
    },
    ip: input.ip,
  });

  return { campaign: toAdminCampaignItem(inserted, { joined: 0, claimed: 0 }, null, now) };
}

export async function updateAdminCampaign(
  db: Db,
  input: { admin: AdminActor; code: string; body: UpdateCampaignRequest; ip: string | null },
  now: Date = new Date(),
): Promise<AdminCampaignResponse> {
  await assertCampaignsOn(db);

  const updated = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [before] = await txDb.select().from(campaigns).where(eq(campaigns.code, input.code)).for('update');
    if (!before) throw new AppError(404, ERROR_CODES.CAMPAIGN_NOT_FOUND, 'Campaign not found');

    const startsAt = input.body.startsAt !== undefined ? new Date(input.body.startsAt) : before.startsAt;
    const endsAt = input.body.endsAt !== undefined ? new Date(input.body.endsAt) : before.endsAt;
    parseCampaignWindow(startsAt, endsAt);
    const rewardHp = input.body.rewardHp ?? before.rewardHp;
    const rewardXp = input.body.rewardXp ?? before.rewardXp;
    const rewardCosmeticCode =
      input.body.rewardCosmeticCode !== undefined ? input.body.rewardCosmeticCode : before.rewardCosmeticCode;
    if (input.body.rewardCosmeticCode !== undefined) {
      await assertCosmeticCodeExists(txDb, rewardCosmeticCode);
    }

    const [after] = await txDb
      .update(campaigns)
      .set({
        name: input.body.name !== undefined ? input.body.name.trim() : before.name,
        nameKey: input.body.nameKey !== undefined ? input.body.nameKey : before.nameKey,
        descriptionKey:
          input.body.descriptionKey !== undefined ? input.body.descriptionKey : before.descriptionKey,
        startsAt,
        endsAt,
        rewardHp,
        rewardXp,
        rewardCosmeticCode,
        enabled: input.body.enabled !== undefined ? input.body.enabled : before.enabled,
      })
      .where(eq(campaigns.code, input.code))
      .returning();

    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.campaign.updated',
      targetType: 'campaign',
      targetId: input.code,
      meta: {
        before: {
          startsAt: before.startsAt.toISOString(),
          endsAt: before.endsAt.toISOString(),
          rewardHp: before.rewardHp,
          rewardXp: before.rewardXp,
          rewardCosmeticCode: before.rewardCosmeticCode,
          enabled: before.enabled,
        },
        after: {
          startsAt: after!.startsAt.toISOString(),
          endsAt: after!.endsAt.toISOString(),
          rewardHp: after!.rewardHp,
          rewardXp: after!.rewardXp,
          rewardCosmeticCode: after!.rewardCosmeticCode,
          enabled: after!.enabled,
        },
      },
      ip: input.ip,
    });
    return after!;
  });

  return { campaign: await getAdminCampaign(db, updated.code, now) };
}

// ---------- 消息自动化（模板 + 幂等批量写站内通知，绝不发 Bot 私信）----------

function parseAudienceFilter(raw: unknown): MessageAudienceFilter {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as MessageAudienceFilter;
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as MessageAudienceFilter;
      }
    } catch {
      // 非法 JSON 视为空筛选
    }
  }
  return {};
}

function toTemplateItem(row: MessageTemplateRow): MessageTemplateItem {
  return {
    code: row.code,
    titleKey: row.titleKey,
    body: row.body,
    audienceFilter: parseAudienceFilter(row.audienceFilter),
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listMessageTemplates(db: Db): Promise<MessageTemplatesResponse> {
  if (!(await isFlagOn(db, MESSAGES_FLAG))) {
    throw new AppError(403, ERROR_CODES.FEATURE_DISABLED, 'Feature is disabled');
  }
  const rows = await db
    .select()
    .from(messageTemplates)
    .orderBy(desc(messageTemplates.createdAt), asc(messageTemplates.code));
  return { items: rows.map(toTemplateItem) };
}

export async function createMessageTemplate(
  db: Db,
  input: { admin: AdminActor; body: CreateMessageTemplateRequest; ip: string | null },
  now: Date = new Date(),
): Promise<MessageTemplateItem> {
  if (!(await isFlagOn(db, MESSAGES_FLAG))) {
    throw new AppError(403, ERROR_CODES.FEATURE_DISABLED, 'Feature is disabled');
  }
  const body = input.body.body.replace(/\r\n?/g, '\n').trim();
  if (body.length < 1 || body.length > MESSAGE_BODY_MAX) {
    throw validationError(`Template body must be 1-${MESSAGE_BODY_MAX} characters`);
  }
  const titleKey = input.body.titleKey.trim();
  if (titleKey.length < 1 || titleKey.length > MESSAGE_TITLE_MAX) {
    throw validationError(`titleKey must be 1-${MESSAGE_TITLE_MAX} characters`);
  }
  const filter = input.body.audienceFilter ?? {};
  if (
    filter.levelMin !== undefined &&
    filter.levelMax !== undefined &&
    filter.levelMin > filter.levelMax
  ) {
    throw validationError('levelMin must be <= levelMax');
  }

  const [existing] = await db
    .select({ code: messageTemplates.code })
    .from(messageTemplates)
    .where(eq(messageTemplates.code, input.body.code))
    .limit(1);
  if (existing) throw new AppError(409, ERROR_CODES.TEMPLATE_ALREADY_EXISTS, 'Template code already exists');

  let row: MessageTemplateRow;
  try {
    const [inserted] = await db
      .insert(messageTemplates)
      .values({
        code: input.body.code,
        titleKey,
        body,
        audienceFilter: { ...filter } as Record<string, unknown>,
        createdAt: now,
      })
      .returning();
    row = inserted!;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError(409, ERROR_CODES.TEMPLATE_ALREADY_EXISTS, 'Template code already exists');
    }
    throw error;
  }

  await writeAudit(db, {
    actorType: 'admin',
    actorId: input.admin.id,
    actorLabel: input.admin.username,
    action: 'admin.notification_template.created',
    targetType: 'message_template',
    targetId: row.code,
    meta: { titleKey: row.titleKey, audienceFilter: filter },
    ip: input.ip,
  });

  return toTemplateItem(row);
}

function userLevelSql() {
  return sql<number>`coalesce((select pa.level from point_accounts pa where pa.user_id = users.id), 1)`;
}

function filterConditions(filter: MessageAudienceFilter): SQL[] {
  const conds: SQL[] = [sql`${users.status} = 'active'`];
  if (filter.levelMin !== undefined) conds.push(sql`${userLevelSql()} >= ${filter.levelMin}`);
  if (filter.levelMax !== undefined) conds.push(sql`${userLevelSql()} <= ${filter.levelMax}`);
  return conds;
}

export async function dispatchNotification(
  db: Db,
  input: { admin: AdminActor; body: DispatchNotificationRequest; ip: string | null },
  now: Date = new Date(),
): Promise<DispatchNotificationResponse> {
  if (!(await isFlagOn(db, MESSAGES_FLAG))) {
    throw new AppError(403, ERROR_CODES.FEATURE_DISABLED, 'Feature is disabled');
  }
  const idempotencyKey = input.body.idempotencyKey.trim();
  if (idempotencyKey.length < 1 || idempotencyKey.length > 128) {
    throw validationError('idempotencyKey must be 1-128 characters');
  }

  const [template] = await db
    .select()
    .from(messageTemplates)
    .where(eq(messageTemplates.code, input.body.templateCode))
    .limit(1);
  if (!template) throw new AppError(404, ERROR_CODES.TEMPLATE_NOT_FOUND, 'Template not found');

  const baseFilter = parseAudienceFilter(template.audienceFilter);
  const filter: MessageAudienceFilter = { ...baseFilter, ...(input.body.targetFilter ?? {}) };
  if (
    filter.levelMin !== undefined &&
    filter.levelMax !== undefined &&
    filter.levelMin > filter.levelMax
  ) {
    throw validationError('levelMin must be <= levelMax');
  }

  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    // 先占位幂等键：唯一索引冲突即同一 key 重复派发
    let dispatch: typeof messageDispatches.$inferSelect | undefined;
    try {
      [dispatch] = await txDb
        .insert(messageDispatches)
        .values({
          templateCode: template.code,
          adminId: input.admin.id,
          idempotencyKey,
          total: 0,
          enqueuedCount: 0,
          skippedCount: 0,
          createdAt: now,
        })
        .onConflictDoNothing({ target: messageDispatches.idempotencyKey })
        .returning();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new AppError(409, ERROR_CODES.IDEMPOTENCY_CONFLICT, 'Idempotency key already used');
      }
      throw error;
    }
    if (!dispatch) {
      throw new AppError(409, ERROR_CODES.IDEMPOTENCY_CONFLICT, 'Idempotency key already used');
    }

    const conds = filterConditions(filter);
    const [totalRow] = await txDb
      .select({ c: count() })
      .from(users)
      .where(and(...conds));
    const total = Number(totalRow?.c ?? 0);

    const recipients = await txDb
      .select({ id: users.id })
      .from(users)
      .where(and(...conds, eq(users.notifyOptIn, true)))
      .orderBy(asc(users.createdAt), asc(users.id))
      .limit(MAX_DISPATCH_RECIPIENTS);

    for (let i = 0; i < recipients.length; i += DISPATCH_INSERT_CHUNK) {
      const chunk = recipients.slice(i, i + DISPATCH_INSERT_CHUNK);
      await txDb.insert(notifications).values(
        chunk.map((u) => ({
          userId: u.id,
          type: 'campaign_notice',
          data: {
            templateCode: template.code,
            titleKey: template.titleKey,
            body: template.body,
          },
          createdAt: now,
        })),
      );
    }

    const enqueuedCount = recipients.length;
    const skippedCount = Math.max(0, total - enqueuedCount);
    const [updated] = await txDb
      .update(messageDispatches)
      .set({ total, enqueuedCount, skippedCount })
      .where(eq(messageDispatches.id, dispatch.id))
      .returning();

    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.notification.dispatched',
      targetType: 'notification_dispatch',
      targetId: dispatch.id,
      meta: {
        templateCode: template.code,
        idempotencyKey,
        total,
        enqueuedCount,
        skippedCount,
        audienceFilter: filter,
      },
      ip: input.ip,
    });

    return {
      dispatch: {
        id: updated!.id,
        templateCode: updated!.templateCode,
        adminId: updated!.adminId,
        idempotencyKey: updated!.idempotencyKey,
        total: updated!.total,
        enqueuedCount: updated!.enqueuedCount,
        skippedCount: updated!.skippedCount,
        createdAt: updated!.createdAt.toISOString(),
      },
    };
  });
}

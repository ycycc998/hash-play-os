import { and, asc, eq, sql } from 'drizzle-orm';
import { adEvents, adPlacements, admins, type Db } from '@hash-play/database';
import {
  AD_FLAG,
  ERROR_CODES,
  missingAdDisclaimers,
  type AdEventType,
  type AdPlacement,
  type AdPlacementConfig,
  type AdSlotType,
  type AdminAdPlacementsResponse,
  type AdminAdStatsResponse,
  type AdsEventResponse,
  type AdsPlacementsResponse,
  type UpdateAdPlacementRequest,
} from '@hash-play/shared-types';
import { AppError } from '../errors';
import { writeAudit } from '../lib/audit';
import { assertFeatureEnabled, isFlagOn } from './features';
import { usersWithPerk } from './membership';

type Row = typeof adPlacements.$inferSelect;
type Actor = { id: string; username: string };

const disabled = () => new AppError(403, ERROR_CODES.AD_PLACEMENT_DISABLED, 'Ad placement is not available');
/** 当日零点（UTC+7 自然日），与任务/连签口径一致 */
const dayStart = sql`(date_trunc('day', now() AT TIME ZONE 'Asia/Phnom_Penh') AT TIME ZONE 'Asia/Phnom_Penh')`;

function placementView(row: Row, updatedBy: string | null): AdPlacement {
  return {
    code: row.code,
    slotType: row.slotType as AdSlotType,
    provider: row.provider,
    dailyCap: row.dailyCap,
    enabled: row.enabled,
    config: row.config as AdPlacementConfig,
    updatedAt: row.updatedAt.toISOString(),
    updatedBy,
  };
}

const withUpdater = (db: Db) =>
  db.select({ row: adPlacements, updatedBy: admins.username }).from(adPlacements).leftJoin(admins, eq(admins.id, adPlacements.updatedBy));

/** 用户端门禁：开关关闭或未审批统一 403 AD_PLACEMENT_DISABLED。 */
export async function assertAdsEnabled(db: Db): Promise<void> {
  if (!(await isFlagOn(db, AD_FLAG))) throw disabled();
}

async function todayCounts(db: Db, userId: string, code: string) {
  const [row] = await db
    .select({
      impressions: sql<number>`count(*) FILTER (WHERE ${adEvents.eventType} = 'impression')::int`,
      outcomes: sql<number>`count(*) FILTER (WHERE ${adEvents.eventType} <> 'impression')::int`,
    })
    .from(adEvents)
    .where(and(eq(adEvents.userId, userId), eq(adEvents.placementCode, code), sql`${adEvents.createdAt} >= ${dayStart}`));
  return row!;
}

/** 只下发已启用广告位的必要字段（不含 provider 等管理信息）；有效 adFree 权益的会员不下发。 */
export async function publicPlacements(db: Db, userId: string): Promise<AdsPlacementsResponse> {
  if ((await usersWithPerk(db, [userId], 'adFree')).has(userId)) return { items: [] };
  const rows = await db.select().from(adPlacements).where(eq(adPlacements.enabled, true)).orderBy(asc(adPlacements.code));
  const items: AdsPlacementsResponse['items'] = [];
  for (const row of rows) {
    const { impressions } = await todayCounts(db, userId, row.code);
    const config = row.config as AdPlacementConfig;
    items.push({
      code: row.code,
      slotType: row.slotType as AdSlotType,
      dailyCap: row.dailyCap,
      remainingToday: Math.max(0, row.dailyCap - impressions),
      languages: config.languages ?? [],
      disclaimer: config.disclaimer ?? null,
      disclaimerEn: config.disclaimerEn ?? null,
    });
  }
  return { items };
}

/**
 * 记录一次真实事件。同一用户同一广告位串行化，保证频次上限在并发下成立；
 * complete / skip 必须对应当日一条尚未结束的 impression。不发放任何积分。
 */
export async function recordAdEvent(db: Db, userId: string, code: string, eventType: AdEventType): Promise<AdsEventResponse> {
  return db.transaction(async (tx) => {
    const scoped = tx as unknown as Db;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`ad:${userId}:${code}`}))`);
    const [placement] = await tx.select().from(adPlacements).where(eq(adPlacements.code, code)).for('share');
    // 事务内复核开关（持共享锁），关停提交后不能再写入
    await assertFeatureEnabled(scoped, AD_FLAG, true).catch(() => { throw disabled(); });
    if (!placement?.enabled) throw disabled();
    // 无广告会员拿不到广告位，直接上报同样拒收（D-87）
    if ((await usersWithPerk(scoped, [userId], 'adFree')).has(userId)) throw disabled();
    const { impressions, outcomes } = await todayCounts(scoped, userId, code);
    if (eventType === 'impression' && impressions >= placement.dailyCap) {
      throw new AppError(429, ERROR_CODES.AD_DAILY_CAP_REACHED, 'Daily cap reached for this placement');
    }
    if (eventType !== 'impression' && outcomes >= impressions) return { accepted: false, reason: 'no_impression' };
    await tx.insert(adEvents).values({ userId, placementCode: code, eventType });
    return { accepted: true, reason: null };
  });
}

export async function listPlacements(db: Db): Promise<AdminAdPlacementsResponse> {
  const rows = await withUpdater(db).orderBy(asc(adPlacements.code));
  return { items: rows.map((r) => placementView(r.row, r.updatedBy)) };
}

const notFound = () => new AppError(404, ERROR_CODES.NOT_FOUND, 'Ad placement not found');

export async function getPlacement(db: Db, code: string): Promise<{ placement: AdPlacement }> {
  const [found] = await withUpdater(db).where(eq(adPlacements.code, code));
  if (!found) throw notFound();
  return { placement: placementView(found.row, found.updatedBy) };
}

export async function updatePlacement(db: Db, admin: Actor, code: string, patch: UpdateAdPlacementRequest): Promise<{ placement: AdPlacement }> {
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(adPlacements).where(eq(adPlacements.code, code)).for('update');
    if (!before) throw notFound();
    // 按更新后的结果判定：启用中的广告位必须中英声明齐全（停用、一键关停不受限）
    if (patch.enabled ?? before.enabled) {
      const missing = missingAdDisclaimers(patch.config ?? (before.config as AdPlacementConfig));
      if (missing.length > 0) {
        throw new AppError(400, ERROR_CODES.AD_DISCLAIMER_REQUIRED, `Enabled ad placement requires a valid disclaimer for: ${missing.join(', ')}`);
      }
    }
    const previous = await getPlacement(tx as unknown as Db, code);
    await tx.update(adPlacements).set({ ...patch, updatedAt: new Date(), updatedBy: admin.id }).where(eq(adPlacements.code, code));
    const next = await getPlacement(tx as unknown as Db, code);
    await writeAudit(tx, {
      actorType: 'admin', actorId: admin.id, actorLabel: admin.username, action: 'admin.ads.placement_updated',
      targetType: 'ad_placement', targetId: code, meta: { before: previous.placement, after: next.placement },
    });
    return next;
  });
}

/** 一键关停：只会关闭，不会开启。 */
export async function disableAllPlacements(db: Db, admin: Actor): Promise<{ disabled: string[] }> {
  return db.transaction(async (tx) => {
    const rows = await tx.update(adPlacements).set({ enabled: false, updatedAt: new Date(), updatedBy: admin.id })
      .where(eq(adPlacements.enabled, true)).returning({ code: adPlacements.code });
    const codes = rows.map((r) => r.code).sort();
    await writeAudit(tx, {
      actorType: 'admin', actorId: admin.id, actorLabel: admin.username, action: 'admin.ads.all_disabled',
      targetType: 'ad_placement', targetId: null, meta: { disabled: codes },
    });
    return { disabled: codes };
  });
}

/** 最近 days 个自然日（UTC+7，含今日）的真实事件计数；无事件的广告位为 0。 */
export async function adStats(db: Db, days: number): Promise<AdminAdStatsResponse> {
  const since = sql`${dayStart} - make_interval(days => ${days - 1}::int)`;
  const rows = await db
    .select({
      code: adPlacements.code,
      impressions: sql<number>`count(${adEvents.id}) FILTER (WHERE ${adEvents.eventType} = 'impression')::int`,
      completes: sql<number>`count(${adEvents.id}) FILTER (WHERE ${adEvents.eventType} = 'complete')::int`,
      skips: sql<number>`count(${adEvents.id}) FILTER (WHERE ${adEvents.eventType} = 'skip')::int`,
      uniqueUsers: sql<number>`count(DISTINCT ${adEvents.userId})::int`,
    })
    .from(adPlacements)
    .leftJoin(adEvents, and(eq(adEvents.placementCode, adPlacements.code), sql`${adEvents.createdAt} >= ${since}`))
    .groupBy(adPlacements.code)
    .orderBy(asc(adPlacements.code));
  return { days, items: rows };
}

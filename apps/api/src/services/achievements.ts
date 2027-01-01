import { and, count, eq, sql } from 'drizzle-orm';
import {
  achievementDefinitions,
  cosmeticItems,
  gameRounds,
  notifications,
  pointAccounts,
  pointLedger,
  queryRows,
  userAchievements,
  userCosmetics,
  users,
  type AchievementDefinitionRow,
  type Db,
  type UserAchievementRow,
} from '@hash-play/database';
import { computeLevel, getDailyPeriodKey } from '@hash-play/point-engine';
import {
  ERROR_CODES,
  type AchievementItem,
  type AdminAchievementDefinition,
  type AdminAchievementResponse,
  type ClaimAchievementResponse,
} from '@hash-play/shared-types';
import { AppError } from '../errors';
import { writeAudit } from '../lib/audit';
import { assertFeatureEnabled } from './features';
import { isNotificationAllowed } from './notification-prefs';
import { getPointsMe, recordLedgerEntryTx } from './points';

export const ACHIEVEMENTS_FLAG = 'v04.achievements';

function shiftDayKey(key: string, deltaDays: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(Date.UTC(y!, m! - 1, d! + deltaDays));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

/**
 * 只读聚合真实历史事实（不伪造、不写库）：
 * - roundsCount = game_rounds 行数
 * - inviteCount = users.invited_by 指向本人且已绑定数
 * - level / xp = point_accounts 当前等级与 XP
 * - hp = point_ledger 正向 HP 累计（对应“累计 HP”成就）
 * - streakDays = 截至今日（Asia/Phnom_Penh）连续有挑战的天数，今日无记录为 0
 * - distinctGamesPlayed = game_rounds 去重 game_code 数
 * - puzzleSolvedCount = 0（V0.4 无解谜表，不虚构）
 */
export async function computeAchievementMetrics(
  db: Db,
  userId: string,
  now: Date = new Date(),
): Promise<Record<string, number>> {
  const [[roundsRow], [inviteRow], [account], [hpRow], [distinctRow]] = await Promise.all([
    db.select({ n: count() }).from(gameRounds).where(eq(gameRounds.userId, userId)),
    db.select({ n: count() }).from(users).where(eq(users.invitedBy, userId)),
    db.select().from(pointAccounts).where(eq(pointAccounts.userId, userId)).limit(1),
    db
      .select({ total: sql<number>`coalesce(sum(${pointLedger.delta}), 0)::int` })
      .from(pointLedger)
      .where(
        and(
          eq(pointLedger.userId, userId),
          eq(pointLedger.currency, 'HP'),
          sql`${pointLedger.delta} > 0`,
        ),
      ),
    db
      .select({ n: sql<number>`count(distinct ${gameRounds.gameCode})::int` })
      .from(gameRounds)
      .where(eq(gameRounds.userId, userId)),
  ]);

  const dayRows = await queryRows<{ d: string }>(
    db,
    sql`select distinct to_char(created_at at time zone 'Asia/Phnom_Penh', 'YYYY-MM-DD') as d
        from game_rounds where user_id = ${userId} order by d desc limit 400`,
  );
  const days = new Set(dayRows.map((r) => String(r.d)));
  let streakDays = 0;
  let cursor = getDailyPeriodKey(now);
  while (days.has(cursor)) {
    streakDays += 1;
    cursor = shiftDayKey(cursor, -1);
  }

  const xp = Number(account?.xp ?? 0);
  return {
    roundsCount: Number(roundsRow?.n ?? 0),
    inviteCount: Number(inviteRow?.n ?? 0),
    level: computeLevel(xp).level,
    streakDays,
    distinctGamesPlayed: Number(distinctRow?.n ?? 0),
    puzzleSolvedCount: 0,
    hp: Number(hpRow?.total ?? 0),
    xp,
  };
}

function toAchievementItem(
  def: AchievementDefinitionRow,
  actual: number,
  stored: UserAchievementRow | undefined,
): AchievementItem {
  const raw = Math.max(0, actual);
  const progress = Math.min(def.threshold, raw);
  const unlocked = stored?.unlockedAt != null || raw >= def.threshold;
  return {
    code: def.code,
    name: def.name,
    nameKey: def.nameKey,
    descriptionKey: def.descriptionKey,
    metricKey: def.metricKey,
    threshold: def.threshold,
    progress,
    unlocked,
    unlockedAt: stored?.unlockedAt ? stored.unlockedAt.toISOString() : null,
    claimed: stored?.claimedAt != null,
    claimedAt: stored?.claimedAt ? stored.claimedAt.toISOString() : null,
    rewardHp: def.rewardHp,
    rewardXp: def.rewardXp,
    badgeKey: def.badgeKey ?? null,
    enabled: def.enabled,
    sortOrder: def.sortOrder,
    version: def.version,
  };
}

/** 用户成就列表：按真实事实表对齐进度；纯读取，不写库。 */
export async function listAchievements(
  db: Db,
  userId: string,
  now: Date = new Date(),
): Promise<{ items: AchievementItem[] }> {
  const defs = await db
    .select()
    .from(achievementDefinitions)
    .where(eq(achievementDefinitions.enabled, true))
    .orderBy(achievementDefinitions.sortOrder, achievementDefinitions.code);
  const storedRows = await db.select().from(userAchievements).where(eq(userAchievements.userId, userId));
  const storedMap = new Map(storedRows.map((r) => [r.achievementCode, r]));
  const metrics = await computeAchievementMetrics(db, userId, now);

  return {
    items: defs.map((def) =>
      toAchievementItem(def, metrics[def.metricKey] ?? 0, storedMap.get(def.code)),
    ),
  };
}

/**
 * 领取成就奖励：事务内锁用户行 → 校验已解锁/未领取 → 写账本（HP/XP）并更新等级
 * → 发放虚拟徽章（若已配置）→ 写 achievement_unlocked 站内通知（尊重 notify_opt_in）。
 * 重复领取返回 409 ACHIEVEMENT_ALREADY_CLAIMED；未解锁 400。
 */
export async function claimAchievement(
  db: Db,
  userId: string,
  code: string,
  now: Date = new Date(),
): Promise<ClaimAchievementResponse> {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    await assertFeatureEnabled(txDb, ACHIEVEMENTS_FLAG, true);
    const [user] = await txDb.select().from(users).where(eq(users.id, userId)).for('update');
    if (!user) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');

    const [def] = await txDb
      .select()
      .from(achievementDefinitions)
      .where(eq(achievementDefinitions.code, code))
      .limit(1);
    if (!def || !def.enabled) {
      throw new AppError(404, ERROR_CODES.ACHIEVEMENT_NOT_FOUND, 'Achievement not found');
    }

    const [existing] = await txDb
      .select()
      .from(userAchievements)
      .where(
        and(eq(userAchievements.userId, userId), eq(userAchievements.achievementCode, def.code)),
      )
      .limit(1);
    if (existing?.claimedAt) {
      throw new AppError(409, ERROR_CODES.ACHIEVEMENT_ALREADY_CLAIMED, 'Achievement already claimed');
    }

    const metrics = await computeAchievementMetrics(txDb, userId, now);
    const actual = metrics[def.metricKey] ?? 0;
    if (existing?.unlockedAt == null && actual < def.threshold) {
      throw new AppError(400, ERROR_CODES.ACHIEVEMENT_NOT_UNLOCKED, 'Achievement is not unlocked yet');
    }

    const unlockedAt = existing?.unlockedAt ?? now;
    if (existing) {
      await txDb
        .update(userAchievements)
        .set({ unlockedAt, claimedAt: now })
        .where(
          and(eq(userAchievements.userId, userId), eq(userAchievements.achievementCode, def.code)),
        );
    } else {
      await txDb.insert(userAchievements).values({
        userId,
        achievementCode: def.code,
        unlockedAt,
        claimedAt: now,
        periodKey: 'lifetime',
      });
    }

    if (def.rewardHp > 0) {
      await recordLedgerEntryTx(txDb, {
        userId,
        currency: 'HP',
        delta: def.rewardHp,
        reason: 'achievement_reward',
        refType: 'achievement',
        refId: def.code,
        idempotencyKey: `ach:${def.code}:HP`,
        createdAt: now,
      });
    }
    if (def.rewardXp > 0) {
      await recordLedgerEntryTx(txDb, {
        userId,
        currency: 'XP',
        delta: def.rewardXp,
        reason: 'achievement_reward',
        refType: 'achievement',
        refId: def.code,
        idempotencyKey: `ach:${def.code}:XP`,
        createdAt: now,
      });
    }

    let grantedBadgeKey: string | null = null;
    if (def.badgeKey) {
      const [badge] = await txDb
        .select({ code: cosmeticItems.code })
        .from(cosmeticItems)
        .where(and(eq(cosmeticItems.code, def.badgeKey), eq(cosmeticItems.type, 'badge')))
        .limit(1);
      if (badge) {
        await txDb
          .insert(userCosmetics)
          .values({ userId, cosmeticCode: badge.code, acquiredAt: now })
          .onConflictDoNothing({ target: [userCosmetics.userId, userCosmetics.cosmeticCode] });
        grantedBadgeKey = badge.code;
      }
    }

    if (user.notifyOptIn && (await isNotificationAllowed(txDb, userId, 'achievement_unlocked'))) {
      await txDb.insert(notifications).values({
        userId,
        type: 'achievement_unlocked',
        data: {
          achievementCode: def.code,
          nameKey: def.nameKey,
          rewardHp: def.rewardHp,
          rewardXp: def.rewardXp,
          badgeKey: grantedBadgeKey,
        },
        createdAt: now,
      });
    }

    const points = await getPointsMe(txDb, userId, now);

    return {
      achievement: toAchievementItem(
        def,
        actual,
        { userId, achievementCode: def.code, unlockedAt, claimedAt: now, periodKey: 'lifetime' },
      ),
      points,
      granted: { hp: def.rewardHp, xp: def.rewardXp, badgeKey: grantedBadgeKey },
    };
  });
}

function toAdminAchievementDefinition(
  def: AchievementDefinitionRow,
  claimCount: number,
  unlockedCount: number,
): AdminAchievementDefinition {
  return {
    code: def.code,
    name: def.name,
    nameKey: def.nameKey,
    descriptionKey: def.descriptionKey,
    metricKey: def.metricKey,
    threshold: def.threshold,
    rewardHp: def.rewardHp,
    rewardXp: def.rewardXp,
    badgeKey: def.badgeKey ?? null,
    enabled: def.enabled,
    sortOrder: def.sortOrder,
    version: def.version,
    claimCount,
    unlockedCount,
    updatedAt: def.updatedAt.toISOString(),
  };
}

async function listAdminAchievementRows(db: Db): Promise<AdminAchievementDefinition[]> {
  const defs = await db
    .select()
    .from(achievementDefinitions)
    .orderBy(achievementDefinitions.sortOrder, achievementDefinitions.code);
  const stats = await db
    .select({
      code: userAchievements.achievementCode,
      unlockedCount: sql<number>`count(*) filter (where ${userAchievements.unlockedAt} is not null)::int`,
      claimCount: sql<number>`count(*) filter (where ${userAchievements.claimedAt} is not null)::int`,
    })
    .from(userAchievements)
    .groupBy(userAchievements.achievementCode);
  const statsMap = new Map(stats.map((s) => [s.code, s]));
  return defs.map((def) => {
    const s = statsMap.get(def.code);
    return toAdminAchievementDefinition(
      def,
      Number(s?.claimCount ?? 0),
      Number(s?.unlockedCount ?? 0),
    );
  });
}

export async function listAdminAchievements(db: Db): Promise<AdminAchievementDefinition[]> {
  return listAdminAchievementRows(db);
}

export async function updateAdminAchievementEnabled(
  db: Db,
  input: { admin: { id: string; username: string }; code: string; enabled: boolean; ip?: string | null },
): Promise<AdminAchievementResponse> {
  await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [existing] = await txDb
      .select()
      .from(achievementDefinitions)
      .where(eq(achievementDefinitions.code, input.code))
      .limit(1);
    if (!existing) throw new AppError(404, ERROR_CODES.ACHIEVEMENT_NOT_FOUND, 'Achievement not found');

    const [updated] = await txDb
      .update(achievementDefinitions)
      .set({ enabled: input.enabled, updatedAt: new Date() })
      .where(eq(achievementDefinitions.code, input.code))
      .returning();

    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.achievement.updated',
      targetType: 'achievement',
      targetId: input.code,
      meta: { from: existing.enabled, to: updated!.enabled },
      ip: input.ip ?? null,
    });
  });

  const all = await listAdminAchievementRows(db);
  return { achievement: all.find((a) => a.code === input.code)! };
}

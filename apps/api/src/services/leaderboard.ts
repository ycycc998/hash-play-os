import { eq, sql } from 'drizzle-orm';
import { queryRows, userPrivacySettings, type Db } from '@hash-play/database';
import type {
  LeaderboardItem,
  LeaderboardMe,
  LeaderboardResponse,
  LeaderboardScope,
  PrivacySettingsResponse,
} from '@hash-play/shared-types';
import { writeAudit } from '../lib/audit';

/**
 * V1.1 M5.2：真实榜单（M5-B05）与隐私设置（M5-B06），受 v11.leaderboard 门禁（默认关闭）。
 * 红线：仅展示真实入账 XP（currency='XP' AND delta>0 AND reason<>'admin_adjust'），不发任何奖励；
 * 未 opt-in 用户不出现在他人结果中（本人始终可见自己）；响应不含 telegramId / username。
 */
export const LEADERBOARD_FLAG = 'v11.leaderboard';
export const PRIVACY_AUDIT_ACTION = 'privacy_updated';
export const LEADERBOARD_TOP_LIMIT = 50;
export const LEADERBOARD_CACHE_TTL_MS = 60_000;

const PHNOM_PENH_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DISPLAY_NAME = '玩家';

export interface LeaderboardPeriod {
  /** 本周一 00:00（Asia/Phnom_Penh）对应的 UTC 时刻（含） */
  start: Date;
  /** 下周一 00:00（Asia/Phnom_Penh）对应的 UTC 时刻（不含） */
  end: Date;
}

/**
 * 周榜周期：Asia/Phnom_Penh（UTC+7，无夏令时）周一 00:00 至下周一 00:00，半开区间 [start, end)。
 */
export function getLeaderboardWeekPeriod(now: Date = new Date()): LeaderboardPeriod {
  const shifted = new Date(now.getTime() + PHNOM_PENH_OFFSET_MS);
  const daysSinceMonday = (shifted.getUTCDay() + 6) % 7;
  const localMondayShiftedUtc = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate() - daysSinceMonday,
  );
  const start = new Date(localMondayShiftedUtc - PHNOM_PENH_OFFSET_MS);
  return { start, end: new Date(start.getTime() + 7 * DAY_MS) };
}

/**
 * 展示名规则（M5_SPEC §4.4）：nickname 优先，否则名+姓（displayName），均无则「玩家」。
 * 故意不回退 username：响应零 telegramId / 完整 username。
 */
export function leaderboardDisplayName(row: {
  nickname: string | null;
  firstName: string | null;
  lastName: string | null;
}): string {
  const nickname = row.nickname?.trim();
  if (nickname) return nickname;
  const full = [row.firstName, row.lastName]
    .map((part) => part?.trim() ?? '')
    .filter(Boolean)
    .join(' ');
  return full || DEFAULT_DISPLAY_NAME;
}

interface CacheEntry {
  expiresAt: number;
  response: LeaderboardResponse;
}

/** 60s 进程内短缓存（只缓存已计算分页结果；隐私变更时整体清空以保证即时生效） */
const leaderboardCache = new Map<string, CacheEntry>();

export function clearLeaderboardCache(): void {
  leaderboardCache.clear();
}

export async function getPrivacySettings(db: Db, userId: string): Promise<PrivacySettingsResponse> {
  const [row] = await db.select().from(userPrivacySettings).where(eq(userPrivacySettings.userId, userId)).limit(1);
  return { leaderboardOptIn: row?.leaderboardOptIn ?? false };
}

export async function updatePrivacySettings(
  db: Db,
  userId: string,
  input: { leaderboardOptIn: boolean },
  opts: { ip?: string | null } = {},
): Promise<PrivacySettingsResponse> {
  const now = new Date();
  const result = await db.transaction(async (tx) => {
    await tx
      .insert(userPrivacySettings)
      .values({ userId, leaderboardOptIn: input.leaderboardOptIn, updatedAt: now })
      .onConflictDoUpdate({
        target: userPrivacySettings.userId,
        set: { leaderboardOptIn: input.leaderboardOptIn, updatedAt: now },
      });
    // 审计仅记录开关值，不含任何敏感信息（无 telegramId / username / IP 之外的 PII）
    await writeAudit(tx, {
      actorType: 'user',
      actorId: userId,
      action: PRIVACY_AUDIT_ACTION,
      targetType: 'user_privacy',
      targetId: userId,
      meta: { leaderboardOptIn: input.leaderboardOptIn },
      ip: opts.ip ?? null,
    });
    return { leaderboardOptIn: input.leaderboardOptIn } satisfies PrivacySettingsResponse;
  });
  // 隐私切换即时生效：清空所有已缓存的榜单结果
  clearLeaderboardCache();
  return result;
}

interface RankedRow {
  userId: string;
  nickname: string | null;
  firstName: string | null;
  lastName: string | null;
  score: number;
}

async function computeLeaderboard(
  db: Db,
  viewerId: string,
  scope: LeaderboardScope,
  period: LeaderboardPeriod,
): Promise<LeaderboardResponse> {
  // 范围：friends = invite_bindings.inviter_id = 我 的好友 + 我；team = 同队成员 + 我（未入队时仅我）
  const scopeUsers =
    scope === 'friends'
      ? sql`SELECT ${viewerId}::uuid AS user_id
            UNION
            SELECT invitee_id AS user_id FROM invite_bindings WHERE inviter_id = ${viewerId}::uuid`
      : sql`SELECT ${viewerId}::uuid AS user_id
            UNION
            SELECT tm2.user_id AS user_id
            FROM team_members tm1
            JOIN team_members tm2 ON tm2.team_id = tm1.team_id
            WHERE tm1.user_id = ${viewerId}::uuid`;

  // 可见集合：范围内已 opt-in 的用户 + 本人（本人始终可见自己，未 opt-in 也不出现在他人结果中）
  // 榜单总分：本周内 currency='XP' AND delta>0 AND reason<>'admin_adjust' 的 SUM(delta)；
  // 并列规则：同分按最早入账时间（MIN(created_at)）升序，再按 userId 升序。
  const rows = await queryRows<RankedRow>(
    db,
    sql`
      WITH scope_users AS (${scopeUsers}),
      visible AS (
        SELECT u.id AS user_id, u.nickname, u.first_name, u.last_name
        FROM users u
        LEFT JOIN user_privacy_settings p ON p.user_id = u.id
        WHERE u.id IN (SELECT user_id FROM scope_users)
          AND (u.id = ${viewerId}::uuid OR COALESCE(p.leaderboard_opt_in, false) = true)
      ),
      agg AS (
        SELECT l.user_id AS user_id, SUM(l.delta) AS score, MIN(l.created_at) AS earliest
        FROM point_ledger l
        WHERE l.currency = 'XP'
          AND l.delta > 0
          AND l.reason <> 'admin_adjust'
          AND l.created_at >= ${period.start.toISOString()}::timestamptz
          AND l.created_at < ${period.end.toISOString()}::timestamptz
          AND l.user_id IN (SELECT user_id FROM visible)
        GROUP BY l.user_id
      )
      SELECT v.user_id AS "userId", v.nickname AS "nickname", v.first_name AS "firstName",
             v.last_name AS "lastName", COALESCE(a.score, 0)::int AS "score"
      FROM visible v
      LEFT JOIN agg a ON a.user_id = v.user_id
      ORDER BY COALESCE(a.score, 0) DESC, a.earliest ASC NULLS LAST, v.user_id ASC
    `,
  );

  const items: LeaderboardItem[] = rows.slice(0, LEADERBOARD_TOP_LIMIT).map((row, index) => ({
    rank: index + 1,
    userId: row.userId,
    displayName: leaderboardDisplayName(row),
    score: Number(row.score),
    isMe: row.userId === viewerId,
  }));

  const meIndex = rows.findIndex((row) => row.userId === viewerId);
  const privacy = await getPrivacySettings(db, viewerId);
  const me: LeaderboardMe = {
    rank: meIndex >= 0 ? meIndex + 1 : null,
    score: meIndex >= 0 ? Number(rows[meIndex]!.score) : 0,
    optIn: privacy.leaderboardOptIn,
  };

  return {
    scope,
    periodStart: period.start.toISOString(),
    periodEnd: period.end.toISOString(),
    timezone: 'Asia/Phnom_Penh',
    items,
    me,
    total: rows.length,
  };
}

export async function getLeaderboard(
  db: Db,
  viewerId: string,
  scope: LeaderboardScope,
  opts: { now?: Date; bypassCache?: boolean } = {},
): Promise<LeaderboardResponse> {
  const now = opts.now ?? new Date();
  const period = getLeaderboardWeekPeriod(now);
  const cacheKey = `${viewerId}:${scope}:${period.start.toISOString()}`;
  if (!opts.bypassCache) {
    const cached = leaderboardCache.get(cacheKey);
    if (cached && cached.expiresAt > now.getTime()) return cached.response;
    if (cached) leaderboardCache.delete(cacheKey);
  }
  const response = await computeLeaderboard(db, viewerId, scope, period);
  if (!opts.bypassCache) {
    leaderboardCache.set(cacheKey, {
      expiresAt: now.getTime() + LEADERBOARD_CACHE_TTL_MS,
      response,
    });
  }
  return response;
}

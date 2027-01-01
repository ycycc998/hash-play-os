import { and, count, eq, gt, gte, lte, sql } from 'drizzle-orm';
import {
  featureFlags,
  gameRounds,
  queryRows,
  riskAlerts,
  seasons,
  userPrivacySettings,
  userSeasonClaims,
  userStreaks,
  users,
  type Db,
} from '@hash-play/database';
import { getDailyPeriodKey } from '@hash-play/point-engine';
import { isFeatureEnabled } from '../services/features';

/** 慢查询日志默认阈值（毫秒）；可用环境变量 SLOW_QUERY_LOG_MS 覆盖（0 表示全部记录，便于验证） */
export const DEFAULT_SLOW_QUERY_MS = 200;
/** 慢查询日志事件名（结构化字段仅 query/durationMs/thresholdMs，零 PII/零密钥） */
export const SLOW_QUERY_EVENT = 'slow_query';

export interface SlowQueryLogger {
  warn(obj: Record<string, unknown>, msg?: string): void;
}

/**
 * 计时执行一次只读查询：耗时 ≥ thresholdMs 时通过现有 Fastify 日志（pino）写一条 warn 级慢查询日志。
 * 只记录查询逻辑名、耗时与阈值，不记录 SQL 文本、参数、URL、IP 或用户标识；失败时先记日志再原样抛出。
 */
export async function timedQuery<T>(
  name: string,
  fn: () => Promise<T>,
  log?: SlowQueryLogger,
  thresholdMs: number = DEFAULT_SLOW_QUERY_MS,
): Promise<T> {
  const startedAt = Date.now();
  try {
    return await fn();
  } finally {
    const durationMs = Date.now() - startedAt;
    if (log && durationMs >= thresholdMs) {
      log.warn({ event: SLOW_QUERY_EVENT, query: name, durationMs, thresholdMs }, 'slow query detected');
    }
  }
}

/** 最新已应用迁移文件名（只读 _migrations；无记录或表不存在返回 null） */
export async function getSchemaVersion(db: Db): Promise<string | null> {
  try {
    const rows = await queryRows<{ name: string }>(
      db,
      sql`SELECT name FROM _migrations ORDER BY name DESC LIMIT 1`,
    );
    return rows[0]?.name ?? null;
  } catch {
    return null;
  }
}

export interface FeatureFlagStats {
  total: number;
  enabled: number;
  pendingApproval: number;
}

/** 功能开关聚合（只读；enabled 计入审批门禁，pendingApproval 为需批准但尚无批准记录） */
export async function getFeatureFlagStats(db: Db): Promise<FeatureFlagStats> {
  const flags = await db.select().from(featureFlags);
  let enabled = 0;
  let pendingApproval = 0;
  for (const flag of flags) {
    if (isFeatureEnabled(flag)) enabled += 1;
    if (flag.requiresApproval && !(flag.approvedBy && flag.approvedAt)) pendingApproval += 1;
  }
  return { total: flags.length, enabled, pendingApproval };
}

export interface Activity24h {
  activeUsers: number;
  newUsers: number;
  gameRounds: number;
  openRiskAlerts: number;
}

/** 近 24h 真实业务计数 + 当前未决风控告警数（无数据返回 0） */
export async function getActivity24h(db: Db, now: Date = new Date()): Promise<Activity24h> {
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const [active] = await db.select({ c: count() }).from(users).where(gte(users.lastSeenAt, since));
  const [fresh] = await db.select({ c: count() }).from(users).where(gte(users.createdAt, since));
  const [rounds] = await db.select({ c: count() }).from(gameRounds).where(gte(gameRounds.createdAt, since));
  const [alerts] = await db.select({ c: count() }).from(riskAlerts).where(eq(riskAlerts.status, 'open'));
  return {
    activeUsers: Number(active?.c ?? 0),
    newUsers: Number(fresh?.c ?? 0),
    gameRounds: Number(rounds?.c ?? 0),
    openRiskAlerts: Number(alerts?.c ?? 0),
  };
}

export interface V11Metrics {
  /** 当前生效中的 active 赛季数（status='active' 且 starts_at <= now < ends_at；唯一 active 约束下为 0/1） */
  seasonsActive: number;
  /** 近 24h 赛季任务领取记录数 */
  seasonClaims24h: number;
  /** 仍处于有效连签的用户数（Asia/Phnom_Penh 自然日：last_claim_date 为今日或昨日且 current_streak > 0） */
  streakActiveUsers24h: number;
  /** 已开启榜单展示的用户数（user_privacy_settings.leaderboard_opt_in = true） */
  leaderboardOptInCount: number;
}

/**
 * V1.1 M5-B12：DSH 只读指标扩展（全部来自真实表的匿名聚合计数，无数据返回 0）。
 * 只读查询，不写库；不含任何用户 ID / telegramId / 用户名等 PII。
 */
export async function getV11Metrics(db: Db, now: Date = new Date()): Promise<V11Metrics> {
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  // 与连签业务一致的活跃判定：UTC+7 自然日的「今日或昨日」签到过且连签数 > 0（断签不计）
  const yesterdayKey = getDailyPeriodKey(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  const [activeSeasons] = await db
    .select({ c: count() })
    .from(seasons)
    .where(and(eq(seasons.status, 'active'), lte(seasons.startsAt, now), gt(seasons.endsAt, now)));
  const [claims] = await db
    .select({ c: count() })
    .from(userSeasonClaims)
    .where(gte(userSeasonClaims.claimedAt, since));
  const [streaks] = await db
    .select({ c: count() })
    .from(userStreaks)
    .where(and(gt(userStreaks.currentStreak, 0), gte(userStreaks.lastClaimDate, yesterdayKey)));
  const [optIns] = await db
    .select({ c: count() })
    .from(userPrivacySettings)
    .where(eq(userPrivacySettings.leaderboardOptIn, true));
  return {
    seasonsActive: Number(activeSeasons?.c ?? 0),
    seasonClaims24h: Number(claims?.c ?? 0),
    streakActiveUsers24h: Number(streaks?.c ?? 0),
    leaderboardOptInCount: Number(optIns?.c ?? 0),
  };
}

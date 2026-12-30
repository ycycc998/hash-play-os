import { count, eq, gte, sql } from 'drizzle-orm';
import { featureFlags, gameRounds, queryRows, riskAlerts, users, type Db } from '@hash-play/database';
import { isFeatureEnabled } from '../services/features';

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

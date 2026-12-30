import { and, count, desc, eq, gte, isNotNull, like } from 'drizzle-orm';
import {
  auditLogs,
  inviteEvents,
  riskAlerts,
  riskRules,
  userPuzzleAttempts,
  type Db,
  type RiskAlertRow,
  type RiskRuleRow,
} from '@hash-play/database';
import {
  ERROR_CODES,
  type AdminRiskAlertsResponse,
  type AdminRiskRulesResponse,
  type AdminRiskScanResponse,
  type RiskAlertItem,
  type RiskAlertStatus,
  type RiskRuleAction,
  type RiskRuleItem,
  type RiskSeverity,
} from '@hash-play/shared-types';
import { AppError } from '../errors';
import { writeAudit } from '../lib/audit';
import { isFlagOn } from './features';
import type { AdminActor } from './points';

/** V1.0 M4-B18：风控审计（规则/告警；默认仅告警不自动封禁）。 */
export const RISK_FLAG = 'v10.risk';

const KNOWN_RULE_CODES = [
  'high_frequency_invite',
  'invite_rejected_burst',
  'puzzle_abuse',
  'admin_write_denied_burst',
] as const;
type KnownRuleCode = (typeof KNOWN_RULE_CODES)[number];

function isKnownRule(code: string): code is KnownRuleCode {
  return (KNOWN_RULE_CODES as readonly string[]).includes(code);
}

async function assertRiskOn(db: Db): Promise<void> {
  if (!(await isFlagOn(db, RISK_FLAG))) {
    throw new AppError(403, ERROR_CODES.FEATURE_DISABLED, 'Feature is disabled');
  }
}

function thresholdNumber(rule: RiskRuleRow, key: string, fallback: number): number {
  const raw = (rule.thresholdJson ?? {})[key];
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
}

export function toRiskRuleItem(row: RiskRuleRow): RiskRuleItem {
  const threshold: Record<string, number> = {};
  for (const [key, value] of Object.entries(row.thresholdJson ?? {})) {
    if (typeof value === 'number' && Number.isFinite(value)) threshold[key] = value;
  }
  return {
    code: row.code,
    threshold,
    severity: row.severity as RiskSeverity,
    action: row.action as RiskRuleAction,
    enabled: row.enabled,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toRiskAlertItem(row: RiskAlertRow): RiskAlertItem {
  return {
    id: row.id,
    userId: row.userId ?? null,
    ruleCode: row.ruleCode,
    severity: row.severity as RiskSeverity,
    evidence: (row.evidenceJson ?? {}) as Record<string, unknown>,
    status: row.status as RiskAlertStatus,
    handledBy: row.handledBy ?? null,
    handledAt: row.handledAt ? row.handledAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

async function alertExistsRecently(
  db: Db,
  ruleCode: string,
  userId: string | null,
  windowStart: Date,
  dedupeAdminId?: string,
): Promise<boolean> {
  const rows = await db
    .select({ userId: riskAlerts.userId, evidenceJson: riskAlerts.evidenceJson })
    .from(riskAlerts)
    .where(and(eq(riskAlerts.ruleCode, ruleCode), gte(riskAlerts.createdAt, windowStart)));
  return rows.some((row) => {
    if ((row.userId ?? null) !== userId) return false;
    if (dedupeAdminId === undefined) return true;
    const evidence = (row.evidenceJson ?? {}) as Record<string, unknown>;
    return evidence.adminId === dedupeAdminId;
  });
}

async function maybeCreateAlert(
  db: Db,
  rule: RiskRuleRow,
  input: {
    userId: string | null;
    evidence: Record<string, unknown>;
    windowStart: Date;
    now: Date;
    dedupeAdminId?: string;
  },
): Promise<boolean> {
  const exists = await alertExistsRecently(
    db,
    rule.code,
    input.userId,
    input.windowStart,
    input.dedupeAdminId,
  );
  if (exists) return false;
  await db.insert(riskAlerts).values({
    userId: input.userId,
    ruleCode: rule.code,
    severity: rule.severity,
    evidenceJson: input.evidence,
    status: 'open',
    createdAt: input.now,
  });
  return true;
}

/**
 * 扫描真实事实表并按启用规则生成告警。
 * 同一规则 + 同一对象在同一时间窗内只生成一条（幂等去重）；仅告警，不做自动封禁。
 */
export async function scanRiskAlerts(
  db: Db,
  now: Date = new Date(),
): Promise<AdminRiskScanResponse> {
  await assertRiskOn(db);
  const rules = await db.select().from(riskRules).where(eq(riskRules.enabled, true));
  let createdAlerts = 0;

  for (const rule of rules) {
    if (!isKnownRule(rule.code)) continue;
    if (rule.code === 'high_frequency_invite') {
      const maxEvents = thresholdNumber(rule, 'maxEvents', 10);
      const windowMinutes = thresholdNumber(rule, 'windowMinutes', 60);
      const windowStart = new Date(now.getTime() - windowMinutes * 60_000);
      const rows = await db
        .select({ actorId: inviteEvents.inviterId, c: count() })
        .from(inviteEvents)
        .where(
          and(
            eq(inviteEvents.type, 'invite_bound'),
            gte(inviteEvents.createdAt, windowStart),
            isNotNull(inviteEvents.inviterId),
          ),
        )
        .groupBy(inviteEvents.inviterId);
      for (const row of rows) {
        if (!row.actorId || Number(row.c) < maxEvents) continue;
        const created = await maybeCreateAlert(db, rule, {
          userId: row.actorId,
          evidence: {
            eventType: 'invite_bound',
            count: Number(row.c),
            maxEvents,
            windowMinutes,
            windowStart: windowStart.toISOString(),
          },
          windowStart,
          now,
        });
        if (created) createdAlerts += 1;
      }
    } else if (rule.code === 'invite_rejected_burst') {
      const maxEvents = thresholdNumber(rule, 'maxEvents', 5);
      const windowMinutes = thresholdNumber(rule, 'windowMinutes', 10);
      const windowStart = new Date(now.getTime() - windowMinutes * 60_000);
      const rows = await db
        .select({ userId: inviteEvents.userId, c: count() })
        .from(inviteEvents)
        .where(
          and(
            eq(inviteEvents.type, 'bind_rejected'),
            gte(inviteEvents.createdAt, windowStart),
            isNotNull(inviteEvents.userId),
          ),
        )
        .groupBy(inviteEvents.userId);
      for (const row of rows) {
        if (!row.userId || Number(row.c) < maxEvents) continue;
        const created = await maybeCreateAlert(db, rule, {
          userId: row.userId,
          evidence: {
            eventType: 'bind_rejected',
            count: Number(row.c),
            maxEvents,
            windowMinutes,
            windowStart: windowStart.toISOString(),
          },
          windowStart,
          now,
        });
        if (created) createdAlerts += 1;
      }
    } else if (rule.code === 'puzzle_abuse') {
      const maxFailedAttempts = thresholdNumber(rule, 'maxFailedAttempts', 10);
      const windowMinutes = thresholdNumber(rule, 'windowMinutes', 60);
      const windowStart = new Date(now.getTime() - windowMinutes * 60_000);
      const rows = await db
        .select({ userId: userPuzzleAttempts.userId, c: count() })
        .from(userPuzzleAttempts)
        .where(
          and(
            eq(userPuzzleAttempts.solved, false),
            gte(userPuzzleAttempts.createdAt, windowStart),
          ),
        )
        .groupBy(userPuzzleAttempts.userId);
      for (const row of rows) {
        if (Number(row.c) < maxFailedAttempts) continue;
        const created = await maybeCreateAlert(db, rule, {
          userId: row.userId,
          evidence: {
            eventType: 'puzzle_attempt_failed',
            failedAttempts: Number(row.c),
            maxFailedAttempts,
            windowMinutes,
            windowStart: windowStart.toISOString(),
          },
          windowStart,
          now,
        });
        if (created) createdAlerts += 1;
      }
    } else if (rule.code === 'admin_write_denied_burst') {
      const maxDenied = thresholdNumber(rule, 'maxDenied', 5);
      const windowMinutes = thresholdNumber(rule, 'windowMinutes', 10);
      const windowStart = new Date(now.getTime() - windowMinutes * 60_000);
      const rows = await db
        .select({ actorId: auditLogs.actorId, c: count() })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.actorType, 'admin'),
            like(auditLogs.action, '%write_denied'),
            gte(auditLogs.createdAt, windowStart),
            isNotNull(auditLogs.actorId),
          ),
        )
        .groupBy(auditLogs.actorId);
      for (const row of rows) {
        if (!row.actorId || Number(row.c) < maxDenied) continue;
        const created = await maybeCreateAlert(db, rule, {
          userId: null,
          evidence: {
            eventType: 'admin_write_denied',
            adminId: row.actorId,
            denials: Number(row.c),
            maxDenied,
            windowMinutes,
            windowStart: windowStart.toISOString(),
          },
          windowStart,
          now,
          dedupeAdminId: row.actorId,
        });
        if (created) createdAlerts += 1;
      }
    }
  }

  return { scannedRules: rules.length, createdAlerts };
}

export async function listAdminRiskRules(db: Db): Promise<AdminRiskRulesResponse> {
  await assertRiskOn(db);
  const rows = await db.select().from(riskRules).orderBy(riskRules.code);
  return { items: rows.map(toRiskRuleItem) };
}

export async function updateAdminRiskRule(
  db: Db,
  input: { admin: AdminActor; code: string; enabled: boolean; ip: string | null },
  now: Date = new Date(),
): Promise<RiskRuleItem> {
  await assertRiskOn(db);
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [rule] = await txDb.select().from(riskRules).where(eq(riskRules.code, input.code)).for('update');
    if (!rule) throw new AppError(404, ERROR_CODES.RISK_RULE_NOT_FOUND, 'Risk rule not found');
    const [updated] = await txDb
      .update(riskRules)
      .set({ enabled: input.enabled, updatedAt: now })
      .where(eq(riskRules.code, rule.code))
      .returning();
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.risk.rule_updated',
      targetType: 'risk_rule',
      targetId: rule.code,
      meta: { before: { enabled: rule.enabled }, after: { enabled: updated!.enabled } },
      ip: input.ip,
    });
    return toRiskRuleItem(updated!);
  });
}

export async function listAdminRiskAlerts(
  db: Db,
  query: { status?: RiskAlertStatus; severity?: RiskSeverity; page: number; pageSize: number },
  now: Date = new Date(),
): Promise<AdminRiskAlertsResponse> {
  await assertRiskOn(db);
  // 惰性扫描真实事实表：仅插入新告警（时间窗去重），不触碰业务数据。
  await scanRiskAlerts(db, now);
  const conditions = [
    ...(query.status ? [eq(riskAlerts.status, query.status)] : []),
    ...(query.severity ? [eq(riskAlerts.severity, query.severity)] : []),
  ];
  const where = conditions.length > 1 ? and(...conditions) : conditions[0];
  const [totalRow] = await db.select({ c: count() }).from(riskAlerts).where(where);
  const rows = await db
    .select()
    .from(riskAlerts)
    .where(where)
    .orderBy(desc(riskAlerts.createdAt), desc(riskAlerts.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  return {
    items: rows.map(toRiskAlertItem),
    page: query.page,
    pageSize: query.pageSize,
    total: Number(totalRow?.c ?? 0),
  };
}

export async function updateAdminRiskAlert(
  db: Db,
  input: {
    admin: AdminActor;
    alertId: string;
    status: 'confirmed' | 'dismissed';
    note?: string;
    ip: string | null;
  },
  now: Date = new Date(),
): Promise<RiskAlertItem> {
  await assertRiskOn(db);
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [alert] = await txDb
      .select()
      .from(riskAlerts)
      .where(eq(riskAlerts.id, input.alertId))
      .for('update');
    if (!alert) throw new AppError(404, ERROR_CODES.RISK_ALERT_NOT_FOUND, 'Risk alert not found');
    const [updated] = await txDb
      .update(riskAlerts)
      .set({ status: input.status, handledBy: input.admin.id, handledAt: now })
      .where(eq(riskAlerts.id, alert.id))
      .returning();
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.risk.alert_updated',
      targetType: 'risk_alert',
      targetId: alert.id,
      meta: {
        ruleCode: alert.ruleCode,
        severity: alert.severity,
        before: { status: alert.status },
        after: { status: input.status },
        ...(input.note ? { note: input.note } : {}),
      },
      ip: input.ip,
    });
    return toRiskAlertItem(updated!);
  });
}

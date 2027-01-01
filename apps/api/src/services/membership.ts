import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, desc, eq, gt, inArray, lte } from 'drizzle-orm';
import { membershipPlans, subscriptionOrders, userMemberships, users, type Db } from '@hash-play/database';
import {
  ERROR_CODES,
  MEMBERSHIP_FLAG,
  SUBSCRIPTION_FLAG,
  SUBSCRIPTION_WEBHOOK_TOLERANCE_SECONDS,
  subscriptionSignaturePayload,
  type CreateMembershipPlanRequest,
  type GrantMembershipRequest,
  type MembershipMeResponse,
  type MembershipPerks,
  type MembershipPlan,
  type MembershipRecord,
  type MembershipSource,
  type MembershipStatus,
  type SubscriptionEvent,
  type SubscriptionOrder,
  type SubscriptionStatus,
  type SubscriptionWebhookRequest,
  type SubscriptionWebhookResponse,
  type UpdateMembershipPlanRequest,
} from '@hash-play/shared-types';
import { AppError, mapDbError } from '../errors';
import { writeAudit } from '../lib/audit';
import { isFlagOn } from './features';

/**
 * M4-B20：会员权益与合规订阅骨架。权益仅为外观/体验层声明，本模块不触碰
 * game-engine、积分账本或邀请奖励；不接任何支付网关。
 */

type Admin = { id: string; username: string };
/** 唯一约束冲突 → 409（全局错误处理不做此映射，需在服务内转换）。 */
const rethrowDbError = (error: unknown): never => {
  throw mapDbError(error) ?? error;
};
const actor = (admin: Admin) => ({ actorType: 'admin' as const, actorId: admin.id, actorLabel: admin.username });

type PlanRow = typeof membershipPlans.$inferSelect;
type MembershipRow = typeof userMemberships.$inferSelect;
type OrderRow = typeof subscriptionOrders.$inferSelect;

const planView = (row: PlanRow): MembershipPlan => ({
  code: row.code, name: row.name, tier: row.tier, perks: row.perks as MembershipPerks, enabled: row.enabled,
});

/** 到期状态按读取时刻计算，历史记录保留不改写。 */
const membershipView = (row: MembershipRow, now = new Date()): MembershipRecord => ({
  id: row.id,
  userId: row.userId,
  planCode: row.planCode,
  status: (row.status === 'active' && row.endsAt <= now ? 'expired' : row.status) as MembershipStatus,
  source: row.source as MembershipSource,
  startsAt: row.startsAt.toISOString(),
  endsAt: row.endsAt.toISOString(),
});

const orderView = (row: OrderRow): SubscriptionOrder => ({
  id: row.id,
  userId: row.userId,
  planCode: row.planCode,
  provider: row.provider,
  providerRef: row.providerRef,
  status: row.status as SubscriptionStatus,
  periodStart: row.periodStart.toISOString(),
  periodEnd: row.periodEnd.toISOString(),
  createdAt: row.createdAt.toISOString(),
});

/** 订阅接口未批准/关闭时统一 403 SUBSCRIPTION_DISABLED（M4_SPEC 6.9）。 */
export async function assertSubscriptionEnabled(db: Db): Promise<void> {
  if (!(await isFlagOn(db, SUBSCRIPTION_FLAG))) {
    throw new AppError(403, ERROR_CODES.SUBSCRIPTION_DISABLED, 'Subscription is disabled');
  }
}

export async function membershipMe(db: Db, userId: string, now = new Date()): Promise<MembershipMeResponse> {
  const [row] = await db
    .select({ membership: userMemberships, plan: membershipPlans })
    .from(userMemberships)
    .innerJoin(membershipPlans, eq(membershipPlans.code, userMemberships.planCode))
    .where(and(
      eq(userMemberships.userId, userId),
      eq(userMemberships.status, 'active'),
      lte(userMemberships.startsAt, now),
      gt(userMemberships.endsAt, now),
    ))
    .orderBy(desc(membershipPlans.tier), desc(userMemberships.endsAt))
    .limit(1);
  return row ? { membership: membershipView(row.membership, now), plan: planView(row.plan) } : { membership: null, plan: null };
}

/**
 * 当前持有某项布尔权益的用户。v10.membership 未生效时恒为空（所有权益即时失效）；
 * 套餐停用只阻止新授予，不收回已授予的会员。
 */
export async function usersWithPerk(
  db: Db,
  userIds: string[],
  perk: 'exclusiveCosmetics' | 'prioritySupport' | 'adFree',
  now = new Date(),
): Promise<Set<string>> {
  if (userIds.length === 0 || !(await isFlagOn(db, MEMBERSHIP_FLAG))) return new Set();
  const rows = await db
    .select({ userId: userMemberships.userId, perks: membershipPlans.perks })
    .from(userMemberships)
    .innerJoin(membershipPlans, eq(membershipPlans.code, userMemberships.planCode))
    .where(and(
      inArray(userMemberships.userId, userIds),
      eq(userMemberships.status, 'active'),
      lte(userMemberships.startsAt, now),
      gt(userMemberships.endsAt, now),
    ));
  return new Set(rows.filter((row) => (row.perks as MembershipPerks)[perk] === true).map((row) => row.userId));
}

export async function listPlans(db: Db, onlyEnabled = false) {
  const rows = await db
    .select()
    .from(membershipPlans)
    .where(onlyEnabled ? eq(membershipPlans.enabled, true) : undefined)
    .orderBy(membershipPlans.tier, membershipPlans.code);
  return { items: rows.map(planView) };
}

export async function createPlan(db: Db, admin: Admin, body: CreateMembershipPlanRequest) {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [row] = await txDb.insert(membershipPlans).values({ ...body, createdBy: admin.id }).returning();
    await writeAudit(txDb, { ...actor(admin), action: 'admin.membership.plan_created', targetType: 'membership_plan', targetId: body.code, meta: { after: planView(row!) } });
    return { plan: planView(row!) };
  }).catch(rethrowDbError);
}

export async function updatePlan(db: Db, admin: Admin, code: string, body: UpdateMembershipPlanRequest) {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [before] = await txDb.select().from(membershipPlans).where(eq(membershipPlans.code, code)).for('update');
    if (!before) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Membership plan not found');
    const [after] = await txDb.update(membershipPlans).set({ ...body, updatedAt: new Date() }).where(eq(membershipPlans.code, code)).returning();
    await writeAudit(txDb, { ...actor(admin), action: 'admin.membership.plan_updated', targetType: 'membership_plan', targetId: code, meta: { before: planView(before), after: planView(after!) } });
    return { plan: planView(after!) };
  });
}

export async function listGrants(db: Db) {
  const rows = await db.select().from(userMemberships).orderBy(desc(userMemberships.createdAt)).limit(100);
  const now = new Date();
  return { items: rows.map((row) => membershipView(row, now)) };
}

export async function grantMembership(db: Db, admin: Admin, body: GrantMembershipRequest) {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    // 用户行锁：串行化并发授予，避免重复点击产生两条记录
    const [user] = await txDb.select().from(users).where(eq(users.id, body.userId)).for('update');
    if (!user) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');
    if (user.status !== 'active') throw new AppError(403, ERROR_CODES.USER_BANNED, 'User is banned');
    const [plan] = await txDb.select().from(membershipPlans).where(eq(membershipPlans.code, body.planCode));
    if (!plan?.enabled) throw new AppError(409, ERROR_CODES.MEMBERSHIP_PLAN_UNAVAILABLE, 'Membership plan is not available');
    const now = new Date();
    const [live] = await txDb.select().from(userMemberships).where(and(
      eq(userMemberships.userId, body.userId),
      eq(userMemberships.planCode, body.planCode),
      eq(userMemberships.status, 'active'),
      gt(userMemberships.endsAt, now),
    ));
    if (live) throw new AppError(409, ERROR_CODES.MEMBERSHIP_ALREADY_ACTIVE, 'User already has this membership');
    const [row] = await txDb.insert(userMemberships).values({
      userId: body.userId,
      planCode: body.planCode,
      startsAt: now,
      endsAt: new Date(now.getTime() + body.days * 86_400_000),
      source: 'manual_grant',
      grantedBy: admin.id,
    }).returning();
    await writeAudit(txDb, { ...actor(admin), action: 'admin.membership.granted', targetType: 'user', targetId: body.userId, meta: { planCode: body.planCode, days: body.days, membershipId: row!.id } });
    return { membership: membershipView(row!, now) };
  });
}

export async function cancelMembership(db: Db, admin: Admin, id: string) {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [before] = await txDb.select().from(userMemberships).where(eq(userMemberships.id, id)).for('update');
    if (!before) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Membership not found');
    const now = new Date();
    if (before.status !== 'active' || before.endsAt <= now) {
      throw new AppError(403, ERROR_CODES.MEMBERSHIP_NOT_ACTIVE, 'Membership is not active');
    }
    const [after] = await txDb.update(userMemberships).set({ status: 'cancelled', updatedAt: now }).where(eq(userMemberships.id, id)).returning();
    await writeAudit(txDb, { ...actor(admin), action: 'admin.membership.cancelled', targetType: 'user', targetId: before.userId, meta: { membershipId: id, planCode: before.planCode } });
    return { membership: membershipView(after!, now) };
  });
}

export async function mySubscriptions(db: Db, userId: string) {
  const rows = await db.select().from(subscriptionOrders).where(eq(subscriptionOrders.userId, userId)).orderBy(desc(subscriptionOrders.createdAt)).limit(50);
  return { items: rows.map(orderView) };
}

export async function listOrders(db: Db) {
  const rows = await db.select().from(subscriptionOrders).orderBy(desc(subscriptionOrders.createdAt)).limit(100);
  return { items: rows.map(orderView) };
}

const TARGET: Record<SubscriptionEvent, SubscriptionStatus> = {
  pending: 'pending', activated: 'active', cancelled: 'cancelled', refunded: 'refunded', expired: 'expired',
};
/** 允许的状态迁移；refunded / expired 为终态。 */
const TRANSITIONS: Record<SubscriptionStatus, readonly SubscriptionStatus[]> = {
  pending: ['active', 'cancelled', 'refunded', 'expired'],
  active: ['cancelled', 'refunded', 'expired'],
  cancelled: ['refunded'],
  refunded: [],
  expired: [],
};

export function verifySubscriptionSignature(
  secret: string,
  provider: string,
  headers: { timestamp?: string; signature?: string },
  body: SubscriptionWebhookRequest,
  now = new Date(),
): void {
  const invalid = () => new AppError(401, ERROR_CODES.SUBSCRIPTION_SIGNATURE_INVALID, 'Invalid subscription signature');
  const { timestamp = '', signature = '' } = headers;
  if (!secret || !/^[0-9]{1,12}$/.test(timestamp) || !/^[a-f0-9]{64}$/.test(signature)) throw invalid();
  if (Math.abs(Math.floor(now.getTime() / 1000) - Number(timestamp)) > SUBSCRIPTION_WEBHOOK_TOLERANCE_SECONDS) throw invalid();
  const expected = createHmac('sha256', secret).update(subscriptionSignaturePayload(timestamp, provider, body), 'utf8').digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) throw invalid();
}

/** 已验签的回调 → 订单状态机。同一目标状态重放返回 duplicate。 */
export async function applySubscriptionEvent(db: Db, provider: string, body: SubscriptionWebhookRequest): Promise<SubscriptionWebhookResponse> {
  const target = TARGET[body.event];
  const periodStart = new Date(body.periodStart);
  const periodEnd = new Date(body.periodEnd);
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [user] = await txDb.select().from(users).where(eq(users.id, body.userId)).for('update');
    if (!user) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');
    const [plan] = await txDb.select().from(membershipPlans).where(eq(membershipPlans.code, body.planCode));
    if (!plan) throw new AppError(409, ERROR_CODES.MEMBERSHIP_PLAN_UNAVAILABLE, 'Membership plan is not available');
    const where = and(eq(subscriptionOrders.provider, provider), eq(subscriptionOrders.providerRef, body.providerRef));
    const [existing] = await txDb.select().from(subscriptionOrders).where(where).for('update');

    if (existing) {
      if (existing.userId !== body.userId || existing.planCode !== body.planCode
        || existing.periodStart.getTime() !== periodStart.getTime() || existing.periodEnd.getTime() !== periodEnd.getTime()) {
        throw new AppError(409, ERROR_CODES.IDEMPOTENCY_CONFLICT, 'providerRef already used for another order');
      }
      if (existing.status === target) return { accepted: true as const, duplicate: true, status: target };
      if (!TRANSITIONS[existing.status as SubscriptionStatus].includes(target)) {
        throw new AppError(409, ERROR_CODES.SUBSCRIPTION_INVALID_STATE, `Cannot move ${existing.status} to ${target}`);
      }
    }

    // 开通类事件须用户正常、套餐启用、会员开关生效；取消/退款始终受理
    if (target === 'active' || target === 'pending') {
      if (user.status !== 'active') throw new AppError(403, ERROR_CODES.USER_BANNED, 'User is banned');
      if (!plan.enabled || !(await isFlagOn(txDb, MEMBERSHIP_FLAG))) {
        throw new AppError(409, ERROR_CODES.MEMBERSHIP_PLAN_UNAVAILABLE, 'Membership plan is not available');
      }
    }

    const now = new Date();
    // 取消/退款早于开通到达时同样落单，使之后的开通事件被状态机拒绝
    const [order] = existing
      ? await txDb.update(subscriptionOrders).set({ status: target, updatedAt: now }).where(eq(subscriptionOrders.id, existing.id)).returning()
      : await txDb.insert(subscriptionOrders).values({
          userId: body.userId, planCode: body.planCode, provider, providerRef: body.providerRef,
          status: target, periodStart, periodEnd, idempotencyKey: body.idempotencyKey,
        }).returning();

    if (target === 'active') {
      await txDb.insert(userMemberships).values({
        userId: body.userId, planCode: body.planCode, startsAt: periodStart, endsAt: periodEnd,
        source: 'approved_subscription', orderId: order!.id,
      });
    } else if (target !== 'pending') {
      await txDb.update(userMemberships)
        .set({ status: target === 'expired' ? 'expired' : 'cancelled', updatedAt: now })
        .where(and(eq(userMemberships.orderId, order!.id), eq(userMemberships.status, 'active')));
    }
    await writeAudit(txDb, { actorType: 'system', actorId: null, action: 'subscription.order_changed', targetType: 'subscription_order', targetId: order!.id, meta: { provider, event: body.event, status: target } });
    return { accepted: true as const, duplicate: false, status: target };
  }).catch(rethrowDbError);
}

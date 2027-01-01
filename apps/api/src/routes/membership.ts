import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import {
  API_PATHS,
  ERROR_CODES,
  MEMBERSHIP_FLAG,
  MEMBERSHIP_LIMITS,
  SUBSCRIPTION_EVENTS,
  SUBSCRIPTION_WEBHOOK_HEADERS,
} from '@hash-play/shared-types';
import type { AppContext } from '../context';
import { AppError, parseOrThrow } from '../errors';
import { writeAudit } from '../lib/audit';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import { routeRateLimit } from '../lib/route-rate-limits';
import { normalizeAdminRole } from '../services/admin';
import {
  applySubscriptionEvent,
  assertSubscriptionEnabled,
  cancelMembership,
  createPlan,
  grantMembership,
  listGrants,
  listOrders,
  listPlans,
  membershipMe,
  mySubscriptions,
  updatePlan,
  verifySubscriptionSignature,
} from '../services/membership';
import { getAuthAdmin, getAuthUser } from '../types';

const planCode = z.string().regex(/^[a-z][a-z0-9_]{1,31}$/);
const perks = z
  .object({
    exclusiveCosmetics: z.boolean().optional(),
    extraCosmeticSlots: z.number().int().min(0).max(MEMBERSHIP_LIMITS.maxExtraCosmeticSlots).optional(),
    prioritySupport: z.boolean().optional(),
    adFree: z.boolean().optional(),
  })
  .strict();
const planName = z.string().trim().min(1).max(64);
const tier = z.number().int().min(1).max(MEMBERSHIP_LIMITS.maxTier);
const createPlanBody = z.object({ code: planCode, name: planName, tier, perks }).strict();
const updatePlanBody = z
  .object({ name: planName.optional(), tier: tier.optional(), perks: perks.optional(), enabled: z.boolean().optional() })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });
const grantBody = z
  .object({ userId: z.uuid(), planCode, days: z.number().int().min(1).max(MEMBERSHIP_LIMITS.maxGrantDays) })
  .strict();
const webhookBody = z
  .object({
    event: z.enum(SUBSCRIPTION_EVENTS),
    providerRef: z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/),
    userId: z.uuid(),
    planCode,
    periodStart: z.iso.datetime(),
    periodEnd: z.iso.datetime(),
    idempotencyKey: z.string().regex(/^[A-Za-z0-9_.:-]{8,128}$/),
  })
  .strict()
  .refine((value) => Date.parse(value.periodEnd) > Date.parse(value.periodStart), { message: 'periodEnd must be after periodStart' });

const header = (raw: string | string[] | undefined) => (Array.isArray(raw) ? raw[0] : raw);

/** M4-B20：会员权益 + 合规订阅骨架（均默认关闭且需审批；写操作仅 super_admin）。 */
export function registerMembershipRoutes(
  app: FastifyInstance,
  { db, config }: AppContext,
  requireUser: preHandlerHookHandler,
  requireAdmin: preHandlerHookHandler,
): void {
  const membershipOn = makeFeatureFlagGuard(db)(MEMBERSHIP_FLAG);
  const subscriptionOn: preHandlerHookHandler = async () => assertSubscriptionEnabled(db);
  const superAdmin: preHandlerHookHandler = async (req) => {
    const { admin } = getAuthAdmin(req);
    if (normalizeAdminRole(admin.role) !== 'super_admin') {
      await writeAudit(db, { actorType: 'admin', actorId: admin.id, actorLabel: admin.username, action: 'admin.membership.write_denied', targetType: 'membership', targetId: null, meta: { role: admin.role, method: req.method, path: req.url.split('?')[0] } });
      throw new AppError(403, ERROR_CODES.ADMIN_FORBIDDEN, 'Only super_admin can manage memberships');
    }
  };
  const read = { preHandler: [requireAdmin, membershipOn] };
  const write = { preHandler: [requireAdmin, membershipOn, superAdmin] };

  app.get(API_PATHS.membershipMe, { preHandler: [requireUser, membershipOn] }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    return membershipMe(db, getAuthUser(req).user.id);
  });

  app.get(API_PATHS.adminMembershipPlans, read, async () => listPlans(db));
  app.post(API_PATHS.adminMembershipPlans, write, async (req, reply) => {
    const result = await createPlan(db, getAuthAdmin(req).admin, parseOrThrow(createPlanBody, req.body));
    return reply.code(201).send(result);
  });
  app.patch(API_PATHS.adminMembershipPlan, write, async (req) => {
    const { code } = parseOrThrow(z.object({ code: planCode }).strict(), req.params);
    return updatePlan(db, getAuthAdmin(req).admin, code, parseOrThrow(updatePlanBody, req.body));
  });
  app.get(API_PATHS.adminMembershipGrants, read, async () => listGrants(db));
  app.post(API_PATHS.adminMembershipGrants, write, async (req, reply) => {
    const result = await grantMembership(db, getAuthAdmin(req).admin, parseOrThrow(grantBody, req.body));
    return reply.code(201).send(result);
  });
  app.post(API_PATHS.adminMembershipGrantCancel, write, async (req) => {
    const { id } = parseOrThrow(z.object({ id: z.uuid() }).strict(), req.params);
    return cancelMembership(db, getAuthAdmin(req).admin, id);
  });

  app.get(API_PATHS.subscriptionPlans, { preHandler: [requireUser, subscriptionOn] }, async () => listPlans(db, true));
  app.get(API_PATHS.subscriptionMe, { preHandler: [requireUser, subscriptionOn] }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    return mySubscriptions(db, getAuthUser(req).user.id);
  });
  app.get(API_PATHS.adminSubscriptionOrders, { preHandler: [requireAdmin, subscriptionOn] }, async () => listOrders(db));
  app.post(
    API_PATHS.subscriptionWebhook,
    { preHandler: subscriptionOn, config: { rateLimit: routeRateLimit('subscriptionWebhook') } },
    async (req) => {
      const { provider } = parseOrThrow(z.object({ provider: z.string().regex(/^[a-z][a-z0-9_]{1,31}$/) }).strict(), req.params);
      const body = parseOrThrow(webhookBody, req.body);
      verifySubscriptionSignature(config.subscriptionWebhookSecret, provider, {
        timestamp: header(req.headers[SUBSCRIPTION_WEBHOOK_HEADERS.timestamp]),
        signature: header(req.headers[SUBSCRIPTION_WEBHOOK_HEADERS.signature]),
      }, body);
      return applySubscriptionEvent(db, provider, body);
    },
  );
}

import {
  API_PATHS,
  type AdminCampaignResponse,
  type AdminCampaignsResponse,
  type CampaignJoinResponse,
  type CampaignsResponse,
  type DispatchNotificationResponse,
  type MessageTemplateResponse,
  type MessageTemplatesResponse,
} from '@hash-play/shared-types';
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { parseOrThrow } from '../errors';
import { makeAdminWriteGuard } from '../lib/admin-write';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import {
  campaignCodeParamsSchema,
  createCampaignSchema,
  createMessageTemplateSchema,
  dispatchNotificationSchema,
  updateCampaignSchema,
} from '../schemas';
import {
  CAMPAIGNS_FLAG,
  MESSAGES_FLAG,
  createAdminCampaign,
  createMessageTemplate,
  dispatchNotification,
  joinCampaign,
  listAdminCampaigns,
  listMessageTemplates,
  listUserCampaigns,
  updateAdminCampaign,
} from '../services/campaigns';
import { getAuthAdmin, getAuthUser, requestMeta } from '../types';

const paramCode = (req: FastifyRequest): string | null => {
  const params = req.params as Record<string, unknown> | undefined;
  const value = params?.code;
  return typeof value === 'string' ? value : null;
};

/**
 * V0.5 M4-B11：活动配置/参与（受 v05.campaigns 门禁）与消息自动化（模板 + 幂等批量写站内通知）。
 * 用户端只读/参与；管理端全部管理员可读，写仅 super_admin/operator（viewer 拒绝并审计）。
 */
export function registerCampaignRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
  requireAdmin: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requireCampaigns = makeFeatureFlagGuard(db)(CAMPAIGNS_FLAG);
  const requireMessages = makeFeatureFlagGuard(db)(MESSAGES_FLAG);
  const campaignWriteDenied = makeAdminWriteGuard(db, {
    deniedAction: 'admin.campaign.write_denied',
    targetType: 'campaign',
    targetId: paramCode,
  });
  const notificationWriteDenied = makeAdminWriteGuard(db, {
    deniedAction: 'admin.notification.write_denied',
    targetType: 'notification',
    targetId: paramCode,
  });

  // ---------- 用户端 ----------
  app.get(API_PATHS.campaigns, { preHandler: [requireUser, requireCampaigns] }, async (req) => {
    const response: CampaignsResponse = {
      items: await listUserCampaigns(db, getAuthUser(req).user.id),
    };
    return response;
  });

  app.post(
    API_PATHS.campaignJoin,
    { preHandler: [requireUser, requireCampaigns] },
    async (req) => {
      const { code } = parseOrThrow(campaignCodeParamsSchema, req.params);
      const response: CampaignJoinResponse = await joinCampaign(db, getAuthUser(req).user.id, code);
      return response;
    },
  );

  // ---------- 管理端：活动 ----------
  app.get(
    API_PATHS.adminCampaigns,
    { preHandler: [requireAdmin, requireCampaigns] },
    async () => {
      const response: AdminCampaignsResponse = { items: await listAdminCampaigns(db) };
      return response;
    },
  );

  app.post(
    API_PATHS.adminCampaigns,
    { preHandler: [requireAdmin, requireCampaigns, campaignWriteDenied] },
    async (req, reply) => {
      const body = parseOrThrow(createCampaignSchema, req.body);
      const { admin } = getAuthAdmin(req);
      const response: AdminCampaignResponse = await createAdminCampaign(db, {
        admin,
        body,
        ip: requestMeta(req).ip,
      });
      return reply.code(201).send(response);
    },
  );

  app.patch(
    API_PATHS.adminCampaign,
    { preHandler: [requireAdmin, requireCampaigns, campaignWriteDenied] },
    async (req) => {
      const { code } = parseOrThrow(campaignCodeParamsSchema, req.params);
      const body = parseOrThrow(updateCampaignSchema, req.body);
      const { admin } = getAuthAdmin(req);
      const response: AdminCampaignResponse = await updateAdminCampaign(db, {
        admin,
        code,
        body,
        ip: requestMeta(req).ip,
      });
      return response;
    },
  );

  // ---------- 管理端：消息自动化 ----------
  app.get(
    API_PATHS.adminNotificationTemplates,
    { preHandler: [requireAdmin, requireMessages] },
    async () => {
      const response: MessageTemplatesResponse = await listMessageTemplates(db);
      return response;
    },
  );

  app.post(
    API_PATHS.adminNotificationTemplates,
    { preHandler: [requireAdmin, requireMessages, notificationWriteDenied] },
    async (req, reply) => {
      const body = parseOrThrow(createMessageTemplateSchema, req.body);
      const { admin } = getAuthAdmin(req);
      const template = await createMessageTemplate(db, {
        admin,
        body,
        ip: requestMeta(req).ip,
      });
      const response: MessageTemplateResponse = { template };
      return reply.code(201).send(response);
    },
  );

  app.post(
    API_PATHS.adminNotificationDispatch,
    { preHandler: [requireAdmin, requireMessages, notificationWriteDenied] },
    async (req) => {
      const body = parseOrThrow(dispatchNotificationSchema, req.body);
      const { admin } = getAuthAdmin(req);
      const response: DispatchNotificationResponse = await dispatchNotification(db, {
        admin,
        body,
        ip: requestMeta(req).ip,
      });
      return response;
    },
  );
}

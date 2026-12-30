import {
  API_PATHS,
  type AdminRiskAlertResponse,
  type AdminRiskAlertsResponse,
  type AdminRiskRuleResponse,
  type AdminRiskRulesResponse,
  type AdminRiskScanResponse,
} from '@hash-play/shared-types';
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { AppError, parseOrThrow } from '../errors';
import { writeAudit } from '../lib/audit';
import { makeAdminWriteGuard } from '../lib/admin-write';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import {
  idParamsSchema,
  riskAlertsQuerySchema,
  riskRuleCodeParamsSchema,
  updateAdminRiskAlertSchema,
  updateAdminRiskRuleSchema,
} from '../schemas';
import {
  RISK_FLAG,
  listAdminRiskAlerts,
  listAdminRiskRules,
  scanRiskAlerts,
  updateAdminRiskAlert,
  updateAdminRiskRule,
} from '../services/risk';
import { normalizeAdminRole } from '../services/admin';
import { getAuthAdmin, requestMeta } from '../types';

/**
 * V1.0 M4-B18：风控审计（受 v10.risk 门禁；默认仅告警不自动封禁）。
 * 全部管理员可读规则/告警；规则修改仅 super_admin；告警处置与扫描仅 super_admin/operator（viewer 先审计再 403）。
 */
export function registerRiskRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireAdmin: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requireRisk = makeFeatureFlagGuard(db)(RISK_FLAG);

  const ruleWriter: preHandlerHookHandler = async (req: FastifyRequest) => {
    const { admin } = getAuthAdmin(req);
    const role = normalizeAdminRole(admin.role);
    if (role !== 'super_admin') {
      const params = req.params as { code?: string } | undefined;
      await writeAudit(db, {
        actorType: 'admin',
        actorId: admin.id,
        actorLabel: admin.username,
        action: 'admin.risk.write_denied',
        targetType: 'risk_rule',
        targetId: typeof params?.code === 'string' ? params.code : null,
        meta: { role, method: req.method, path: req.url.split('?')[0] },
        ip: requestMeta(req).ip,
      });
      throw new AppError(403, 'ADMIN_FORBIDDEN', 'Insufficient admin role');
    }
  };

  const alertWriteDenied = makeAdminWriteGuard(db, {
    deniedAction: 'admin.risk.write_denied',
    targetType: 'risk_alert',
    targetId: (req) => {
      const params = req.params as { id?: string } | undefined;
      return typeof params?.id === 'string' ? params.id : null;
    },
  });
  const scanWriteDenied = makeAdminWriteGuard(db, {
    deniedAction: 'admin.risk.write_denied',
    targetType: 'risk_scan',
  });

  app.get(API_PATHS.adminRiskRules, { preHandler: [requireAdmin, requireRisk] }, async () => {
    const response: AdminRiskRulesResponse = await listAdminRiskRules(db);
    return response;
  });

  app.patch(
    API_PATHS.adminRiskRule,
    { preHandler: [requireAdmin, requireRisk, ruleWriter] },
    async (req) => {
      const { code } = parseOrThrow(riskRuleCodeParamsSchema, req.params);
      const body = parseOrThrow(updateAdminRiskRuleSchema, req.body);
      const { admin } = getAuthAdmin(req);
      const rule = await updateAdminRiskRule(db, {
        admin,
        code,
        enabled: body.enabled,
        ip: requestMeta(req).ip,
      });
      const response: AdminRiskRuleResponse = { rule };
      return response;
    },
  );

  app.get(API_PATHS.adminRiskAlerts, { preHandler: [requireAdmin, requireRisk] }, async (req) => {
    const query = parseOrThrow(riskAlertsQuerySchema, req.query);
    const response: AdminRiskAlertsResponse = await listAdminRiskAlerts(db, query);
    return response;
  });

  app.patch(
    API_PATHS.adminRiskAlert,
    { preHandler: [requireAdmin, requireRisk, alertWriteDenied] },
    async (req) => {
      const { id } = parseOrThrow(idParamsSchema, req.params);
      const body = parseOrThrow(updateAdminRiskAlertSchema, req.body);
      const { admin } = getAuthAdmin(req);
      const alert = await updateAdminRiskAlert(db, {
        admin,
        alertId: id,
        status: body.status,
        ...(body.note !== undefined ? { note: body.note } : {}),
        ip: requestMeta(req).ip,
      });
      const response: AdminRiskAlertResponse = { alert };
      return response;
    },
  );

  app.post(
    API_PATHS.adminRiskScan,
    { preHandler: [requireAdmin, requireRisk, scanWriteDenied] },
    async (req) => {
      const { admin } = getAuthAdmin(req);
      const result: AdminRiskScanResponse = await scanRiskAlerts(db);
      await writeAudit(db, {
        actorType: 'admin',
        actorId: admin.id,
        actorLabel: admin.username,
        action: 'admin.risk.scanned',
        targetType: 'risk_scan',
        targetId: null,
        meta: { scannedRules: result.scannedRules, createdAlerts: result.createdAlerts },
        ip: requestMeta(req).ip,
      });
      return result;
    },
  );
}

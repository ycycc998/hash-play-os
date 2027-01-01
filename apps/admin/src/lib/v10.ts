import {
  API_PATHS,
  type FactoryDraftStatus,
  type FactoryTemplateType,
  type FeedbackStatus,
  type RiskAlertStatus,
  type RiskRuleAction,
  type RiskSeverity,
  type SupportMessageSender,
  type SupportTicketCategory,
  type SupportTicketPriority,
} from '@hash-play/shared-types';

export const SUPPORT_STATUS_LABELS: Record<FeedbackStatus, string> = {
  open: '待处理',
  replied: '已回复',
  closed: '已关闭',
};

export const SUPPORT_STATUS_BADGE: Record<FeedbackStatus, 'warning' | 'success' | 'secondary'> = {
  open: 'warning',
  replied: 'success',
  closed: 'secondary',
};

export const SUPPORT_PRIORITY_LABELS: Record<SupportTicketPriority, string> = {
  low: '低',
  normal: '普通',
  high: '高',
};

export const SUPPORT_PRIORITY_BADGE: Record<SupportTicketPriority, 'secondary' | 'outline' | 'destructive'> = {
  low: 'secondary',
  normal: 'outline',
  high: 'destructive',
};

export const SUPPORT_CATEGORY_LABELS: Record<SupportTicketCategory, string> = {
  general: '通用',
  account: '账号登录',
  invite: '邀请关系',
  points: '积分任务',
  game: '游戏与闯关',
  other: '其他',
};

export const SUPPORT_SENDER_LABELS: Record<SupportMessageSender, string> = {
  user: '用户',
  admin: '客服',
  system: '系统',
};

export function adminSupportTicketPath(id: string): string {
  return API_PATHS.adminSupportTicket.replace(':id', encodeURIComponent(id));
}

export function adminSupportReplyPath(id: string): string {
  return API_PATHS.adminSupportTicketReply.replace(':id', encodeURIComponent(id));
}

export const RISK_SEVERITY_LABELS: Record<RiskSeverity, string> = {
  low: '低',
  medium: '中',
  high: '高',
};

export const RISK_SEVERITY_BADGE: Record<RiskSeverity, 'secondary' | 'warning' | 'destructive'> = {
  low: 'secondary',
  medium: 'warning',
  high: 'destructive',
};

export const RISK_ACTION_LABELS: Record<RiskRuleAction, string> = {
  alert_only: '仅告警',
  flag_review: '标记复核',
};

export const RISK_ALERT_STATUS_LABELS: Record<RiskAlertStatus, string> = {
  open: '待处置',
  confirmed: '已确认',
  dismissed: '已误报',
};

export const RISK_ALERT_STATUS_BADGE: Record<RiskAlertStatus, 'warning' | 'destructive' | 'secondary'> = {
  open: 'warning',
  confirmed: 'destructive',
  dismissed: 'secondary',
};

export function adminRiskRulePath(code: string): string {
  return API_PATHS.adminRiskRule.replace(':code', encodeURIComponent(code));
}

export function adminRiskAlertPath(id: string): string {
  return API_PATHS.adminRiskAlert.replace(':id', encodeURIComponent(id));
}

export const FACTORY_TEMPLATE_LABELS: Record<FactoryTemplateType, string> = {
  mod_bucket: '模数分桶',
  range_split: '区间分割',
  wheel_sector: '扇区转盘',
  coin_flip: '正反翻牌',
  range_split_multi: '多区间分割',
};

/** M5-B11：解析多区间分割段文本（`start-end:option`，逗号/换行分隔）；非法项原样透传给后端以 400 拒绝。 */
export function parseFactoryRanges(raw: string): Array<{ start: number; end: number; option: string }> {
  return raw
    .split(/[,，\n]/)
    .map((value) => value.trim())
    .filter(Boolean)
    .map((item) => {
      const match = /^(\d+)\s*-\s*(\d+)\s*[:：]\s*([A-Za-z0-9][A-Za-z0-9_-]{0,31})$/.exec(item);
      if (!match) return { start: Number.NaN, end: Number.NaN, option: item };
      return { start: Number(match[1]), end: Number(match[2]), option: match[3]! };
    });
}

export const FACTORY_STATUS_LABELS: Record<FactoryDraftStatus, string> = {
  draft: '草稿',
  validated: '已校验',
  published: '已发布',
  archived: '已归档',
};

export const FACTORY_STATUS_BADGE: Record<FactoryDraftStatus, 'secondary' | 'warning' | 'success' | 'outline'> = {
  draft: 'secondary',
  validated: 'warning',
  published: 'success',
  archived: 'outline',
};

export function adminFactoryDraftPath(id: string): string {
  return API_PATHS.adminFactoryDraft.replace(':id', encodeURIComponent(id));
}

export function adminFactoryDraftValidatePath(id: string): string {
  return API_PATHS.adminFactoryDraftValidate.replace(':id', encodeURIComponent(id));
}

export function adminFactoryDraftPublishPath(id: string): string {
  return API_PATHS.adminFactoryDraftPublish.replace(':id', encodeURIComponent(id));
}

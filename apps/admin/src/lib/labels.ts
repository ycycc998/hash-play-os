import type { AdminRole, InviteChannel, UserStatus } from '@hash-play/shared-types';

export const ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: '超级管理员',
  operator: '运营管理员',
  viewer: '只读观察员',
};

export const ROLE_DESCRIPTIONS: Record<AdminRole, string> = {
  super_admin: '可查看全部数据并执行封禁/解封操作',
  operator: '可查看全部数据并执行封禁/解封操作',
  viewer: '只读角色：可查看全部数据，不可执行封禁/解封',
};

export const USER_STATUS_LABELS: Record<UserStatus, string> = {
  active: '正常',
  banned: '已封禁',
};

export const CHANNEL_LABELS: Record<InviteChannel, string> = {
  telegram: 'Telegram 直接打开',
  share_link: '分享链接',
  direct: '直接输入邀请码',
  unknown: '未知来源',
};

export function channelLabel(channel: string): string {
  return (CHANNEL_LABELS as Record<string, string>)[channel] ?? channel;
}

/** V0.5 增长：startapp payload 里的细分分享渠道（invite_bindings.share_channel） */
export const SHARE_CHANNEL_LABELS: Record<string, string> = {
  dm: '私聊',
  group: '群聊',
  channel: '频道',
  story: 'Story',
  qr: '二维码',
  inl: 'Inline 卡片',
  other: '其他 / 未知',
};

export function shareChannelLabel(channel: string): string {
  return SHARE_CHANNEL_LABELS[channel] ?? channel;
}

export const ACTOR_TYPE_LABELS: Record<string, string> = {
  user: '用户',
  admin: '管理员',
  system: '系统',
};

export function actorTypeLabel(actorType: string): string {
  return ACTOR_TYPE_LABELS[actorType] ?? actorType;
}

export const AUDIT_ACTIONS = [
  'admin.seeded',
  'admin.login',
  'admin.login_failed',
  'admin.user.status_changed',
  'admin.campaign.created',
  'admin.campaign.updated',
  'admin.notification_template.created',
  'admin.notification.dispatched',
  'admin.feedback.replied',
  'admin.feedback.updated',
  'admin.ads.placement_updated',
  'admin.ads.all_disabled',
  'admin.ads.write_denied',
  'invite.bound',
] as const;

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  'admin.seeded': '初始化管理员账号',
  'admin.login': '管理员登录',
  'admin.login_failed': '管理员登录失败',
  'admin.user.status_changed': '修改用户状态',
  'admin.feature.updated': '修改功能开关',
  'admin.feature.approved': '记录功能开关批准',
  'admin.feature.write_denied': '功能开关写入被拒绝',
  'admin.tag.created': '创建用户标签',
  'admin.tag.deleted': '删除用户标签',
  'admin.user.tags_updated': '更新用户标签',
  'admin.user.note_added': '添加用户备注',
  'admin.crm.write_denied': 'CRM 写入被拒绝',
  'admin.campaign.created': '创建活动',
  'admin.campaign.updated': '更新活动',
  'admin.campaign.write_denied': '活动写入被拒绝',
  'admin.notification_template.created': '创建消息模板',
  'admin.notification.dispatched': '派发站内消息',
  'admin.notification.write_denied': '消息自动化写入被拒绝',
  'admin.feedback.replied': '回复用户反馈',
  'admin.feedback.updated': '更新反馈状态',
  'admin.feedback.write_denied': '反馈写入被拒绝',
  'admin.season.created': '创建赛季草稿',
  'admin.season.updated': '更新赛季草稿',
  'admin.season.published': '发布赛季',
  'admin.season.ended': '结束赛季',
  'admin.season.write_denied': '赛季写入被拒绝',
  'admin.membership.plan_created': '创建会员套餐',
  'admin.membership.plan_updated': '更新会员套餐',
  'admin.membership.granted': '授予会员',
  'admin.membership.cancelled': '取消会员',
  'admin.membership.write_denied': '会员写入被拒绝',
  'subscription.order_changed': '订阅订单状态变更',
  'admin.third_party.created': '创建第三方游戏应用',
  'admin.third_party.updated': '更新第三方游戏应用',
  'admin.third_party.approved': '审批第三方游戏应用',
  'admin.third_party.approval_revoked': '撤销第三方应用审批（域名变更）',
  'admin.third_party.secret_rotated': '轮换第三方应用密钥',
  'admin.third_party.write_denied': '第三方应用写入被拒绝',
  'admin.ads.placement_updated': '更新广告位',
  'admin.ads.all_disabled': '关停全部广告位',
  'admin.ads.write_denied': '广告位写入被拒绝',
  'invite.bound': '邀请关系绑定',
};

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? action;
}

export const LANGUAGE_LABELS: Record<string, string> = {
  zh: '中文',
  en: 'English',
};

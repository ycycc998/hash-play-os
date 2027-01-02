import { ERROR_CODES } from '@hash-play/shared-types';

/**
 * 管理后台错误码 → 中文文案。
 * 覆盖 shared-types 中全部 ERROR_CODES，以及前端自定义的 NETWORK_ERROR / UNKNOWN。
 */
export const ERROR_MESSAGES: Record<string, string> = {
  FEATURE_DISABLED: '该功能暂未开放',
  FEATURE_APPROVAL_REQUIRED: '该功能需先批准才能开启',
  FEATURE_FLAG_NOT_FOUND: '功能开关不存在',
  GAME_DISABLED: '该游戏暂未开放',
  COMMITMENT_REQUIRED: '请先获取本轮哈希承诺',
  COMMITMENT_MISMATCH: '承诺已更新，请刷新后重试',
  IDEMPOTENCY_CONFLICT: '请求标识已用于其他挑战，请重新发起',
  INSUFFICIENT_POINTS: '娱乐积分余额不足',
  INVALID_POINT_DELTA: '积分变动数值无效',
  XP_DECREASE_NOT_ALLOWED: '成长经验只增不减',
  TASK_NOT_FOUND: '未找到该任务',
  TASK_DISABLED: '该任务暂未开放',
  TASK_NOT_COMPLETED: '尚未达到领取条件',
  TASK_ALREADY_CLAIMED: '该任务奖励已领取',
  TASK_DAILY_LIMIT_REACHED: '已达到今日领取上限',
  ACHIEVEMENT_NOT_FOUND: '未找到该成就',
  ACHIEVEMENT_NOT_UNLOCKED: '成就尚未解锁',
  ACHIEVEMENT_ALREADY_CLAIMED: '该成就奖励已领取',
  COSMETIC_NOT_FOUND: '未找到该装饰',
  COSMETIC_NOT_OWNED: '尚未拥有该装饰',
  COSMETIC_ALREADY_EXISTS: '该装饰已存在',
  REWARD_NOT_FOUND: '未找到该内部权益',
  REWARD_DISABLED: '该内部权益暂未开放',
  REWARD_OUT_OF_STOCK: '该内部权益已领完',
  REWARD_LIMIT_REACHED: '已达到该内部权益的个人上限',
  REWARD_ALREADY_EXISTS: '该内部权益已存在',
  TAG_NOT_FOUND: '未找到该用户标签',
  TAG_ALREADY_EXISTS: '该标签名称已存在',
  CAMPAIGN_NOT_FOUND: '未找到该活动',
  CAMPAIGN_INACTIVE: '该活动当前不可参与',
  CAMPAIGN_ALREADY_JOINED: '已参与过该活动',
  TEMPLATE_NOT_FOUND: '未找到该消息模板',
  TEMPLATE_ALREADY_EXISTS: '该模板编码已存在',
  FEEDBACK_NOT_FOUND: '未找到该反馈工单',
  PUZZLE_NOT_FOUND: '未找到该解谜题目',
  PUZZLE_ALREADY_SOLVED: '该解谜今日已解答',
  PUZZLE_ATTEMPTS_EXHAUSTED: '该题目今日尝试次数已用尽',
  DUEL_NOT_FOUND: '未找到该对战房间',
  DUEL_FULL: '该对战房间已被加入',
  DUEL_INVALID_STATE: '该对战当前状态不可操作',
  DUEL_SELF_NOT_ALLOWED: '不能加入自己创建的对战',
  TEAM_NOT_FOUND: '未找到该队伍',
  TEAM_FULL: '该队伍人数已满',
  TEAM_ALREADY_JOINED: '已加入该队伍',
  TEAM_ALREADY_IN_TEAM: '用户已加入其他队伍（每人只能加入 1 支队伍）',
  STAGE_NOT_FOUND: '未找到该关卡',
  STAGE_LOCKED: '请先通关前置关卡',
  STAGE_DAILY_LIMIT_REACHED: '该关卡今日挑战次数已用尽',
  CHEST_NOT_FOUND: '未找到该宝箱',
  CHEST_DISABLED: '该宝箱暂未开放',
  CHEST_COOLDOWN: '宝箱冷却中，请稍后再来',
  CHEST_DAILY_LIMIT_REACHED: '今日开箱次数已用尽',
  TICKET_NOT_FOUND: '未找到该客服工单',
  TICKET_CLOSED: '该工单已关闭，无法继续追加消息',
  RISK_RULE_NOT_FOUND: '未找到该风控规则',
  RISK_ALERT_NOT_FOUND: '未找到该风控告警',
  THIRD_PARTY_NOT_ALLOWED: '该第三方应用暂不可用或未获批准',
  THIRD_PARTY_SIGNATURE_INVALID: '第三方回调签名或票据无效',
  MEMBERSHIP_NOT_ACTIVE: '会员资格未生效',
  MEMBERSHIP_ALREADY_ACTIVE: '该用户已有生效中的同款会员',
  MEMBERSHIP_PLAN_UNAVAILABLE: '该会员套餐不可用',
  SUBSCRIPTION_DISABLED: '订阅功能暂未开放',
  AD_PLACEMENT_DISABLED: '广告功能暂未开放',
  AD_DAILY_CAP_REACHED: '已达到今日展示上限',
  AD_DISCLAIMER_REQUIRED: '启用中的广告位须同时填写合规的中文和英文声明',
  SUBSCRIPTION_SIGNATURE_INVALID: '订阅回调签名无效',
  SUBSCRIPTION_INVALID_STATE: '订阅当前状态不允许该操作',
  DSH_UNAUTHORIZED: 'DSH 只读凭据无效或缺失',
  DSH_DISABLED: 'DSH 只读监控未开启',
  FACTORY_CONFIG_INVALID: '游戏工厂配置无效，请检查模板参数',
  FACTORY_MODULE_EXISTS: '该游戏模块编码已存在',
  SEASON_NOT_FOUND: '未找到该赛季',
  SEASON_ENDED: '赛季未开始或已结束',
  SEASON_OVERLAP: '与进行中的赛季时间重叠',
  SEASON_TASK_NOT_FOUND: '未找到该赛季任务',
  SEASON_TASK_NOT_COMPLETED: '赛季任务尚未完成',
  SEASON_ALREADY_CLAIMED: '该赛季任务奖励已领取',
  SEASON_ALREADY_EXISTS: '赛季编码已存在',
  SEASON_INVALID_STATE: '当前赛季状态不允许该操作',
  LEADERBOARD_SCOPE_INVALID: '榜单范围无效',
  PRIVACY_UPDATE_INVALID: '隐私设置内容无效',
  FEATURED_UNAVAILABLE: '今日暂无精选玩法',
  BAD_REQUEST: '请求有误，请检查后重试',
  VALIDATION_ERROR: '提交的内容不符合要求，请检查后重试',
  NOT_FOUND: '请求的内容不存在或已被移除',
  UNAUTHORIZED: '登录已失效，请重新登录',
  FORBIDDEN: '没有权限执行此操作',
  RATE_LIMITED: '操作过于频繁，请稍后再试',
  PAYLOAD_TOO_LARGE: '提交的内容过大',
  INTERNAL_ERROR: '服务暂时不可用，请稍后重试',
  TELEGRAM_NOT_CONFIGURED: '服务尚未完成 Telegram 配置',
  USER_BANNED: '该用户已被封禁',
  USER_NOT_FOUND: '未找到该用户',
  INVALID_INIT_DATA: 'Telegram 登录凭证无效',
  INIT_DATA_EXPIRED: 'Telegram 登录凭证已过期',
  INVALID_DEV_AUTH: '开发登录签名无效或已过期',
  DEV_AUTH_DISABLED: '开发登录未开启',
  INVITE_NOT_FOUND: '邀请码不存在',
  INVITE_SELF_NOT_ALLOWED: '不能绑定自己的邀请码',
  INVITE_ALREADY_BOUND: '已经绑定过邀请人，无法更改',
  INVITE_CYCLE_DETECTED: '无法绑定：会形成循环邀请',
  INVITE_FORBIDDEN: '当前账号无法使用邀请功能',
  ADMIN_INVALID_CREDENTIALS: '管理员账号或密码错误',
  ADMIN_FORBIDDEN: '权限不足：当前角色无法执行此操作',
  ADMIN_ACCOUNT_DISABLED: '管理员账号已停用',
  ADMIN_NOT_CONFIGURED: '管理员账号尚未配置',
  NETWORK_ERROR: '网络连接失败，请检查网络后重试',
  UNKNOWN: '操作失败，请稍后重试',
};

export const CLIENT_ERROR_CODES = ['NETWORK_ERROR', 'UNKNOWN'] as const;

const KNOWN_CODES = new Set<string>([...Object.values(ERROR_CODES), ...CLIENT_ERROR_CODES]);

export function errorCodeToI18nKey(code: string | null | undefined): string {
  if (typeof code === 'string' && KNOWN_CODES.has(code)) return `errors.${code}`;
  return 'errors.UNKNOWN';
}

/** 根据错误码返回中文提示（未知错误码回退到通用文案） */
export function errorMessage(code: string | null | undefined): string {
  if (typeof code === 'string' && ERROR_MESSAGES[code]) return ERROR_MESSAGES[code];
  return ERROR_MESSAGES.UNKNOWN!;
}

export function errorMessageKey(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    return errorCodeToI18nKey((error as { code?: unknown }).code as string | undefined);
  }
  return 'errors.UNKNOWN';
}

export function errorText(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    return errorMessage((error as { code?: unknown }).code as string | undefined);
  }
  return ERROR_MESSAGES.UNKNOWN!;
}

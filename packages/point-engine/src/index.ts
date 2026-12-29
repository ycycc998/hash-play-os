/**
 * @hash-play/point-engine
 * 纯 TypeScript 积分与成长引擎：无 IO、无数据库依赖、无第三方依赖。
 *
 * 红线说明：
 * - HP 仅用于平台内部非现金娱乐权益，不可提现、不可交易、不可兑换真实货币。
 * - XP 只增不减，用于计算用户成长等级。
 * - 所有积分来源为固定、与输赢/命中率无关的平台任务与行为激励。
 */

export const POINT_CURRENCIES = ['HP', 'XP'] as const;
export type PointCurrency = (typeof POINT_CURRENCIES)[number];

export const TASK_KINDS = ['newbie', 'daily', 'achievement'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export const POINT_PERIOD_TIMEZONE = 'Asia/Phnom_Penh' as const;
export const LIFETIME_PERIOD_KEY = 'lifetime' as const;
/** Asia/Phnom_Penh 固定为 UTC+7（无夏令时） */
const PHNOM_PENH_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface LevelThreshold {
  level: number;
  minXp: number;
  maxXp: number | null;
}

/**
 * 与 @hash-play/shared-types 保持一致的等级阈值表。
 * L1: 0–99, L2: 100–299, L3: 300–599, L4: 600–999, L5: 1000–1499,
 * L6: 1500–2199, L7: 2200–2999, L8: 3000–3999, L9: 4000–5499, L10: 5500+
 */
export const LEVEL_THRESHOLDS: readonly LevelThreshold[] = [
  { level: 1, minXp: 0, maxXp: 99 },
  { level: 2, minXp: 100, maxXp: 299 },
  { level: 3, minXp: 300, maxXp: 599 },
  { level: 4, minXp: 600, maxXp: 999 },
  { level: 5, minXp: 1000, maxXp: 1499 },
  { level: 6, minXp: 1500, maxXp: 2199 },
  { level: 7, minXp: 2200, maxXp: 2999 },
  { level: 8, minXp: 3000, maxXp: 3999 },
  { level: 9, minXp: 4000, maxXp: 5499 },
  { level: 10, minXp: 5500, maxXp: null },
] as const;

export interface PointSourceSpec {
  code: string;
  label: string;
  hp: number;
  xp: number;
  dailyLimit: number | null;
}

/**
 * 积分来源常量表（全部与游戏输赢/命中率无关，仅固定小额娱乐激励）
 */
export const POINT_SOURCES = {
  newbie_bind_invite: { code: 'newbie_bind_invite', label: '绑定邀请人', hp: 10, xp: 20, dailyLimit: null },
  newbie_first_game: { code: 'newbie_first_game', label: '完成首次挑战', hp: 5, xp: 15, dailyLimit: null },
  newbie_set_nickname: { code: 'newbie_set_nickname', label: '设置昵称', hp: 3, xp: 10, dailyLimit: null },
  daily_signin: { code: 'daily_signin', label: '每日签到', hp: 2, xp: 10, dailyLimit: 1 },
  daily_play_3: { code: 'daily_play_3', label: '完成 3 次免费挑战', hp: 3, xp: 15, dailyLimit: 1 },
  game_complete: { code: 'game_complete', label: '完成一次免费挑战', hp: 1, xp: 2, dailyLimit: 5 },
  admin_adjust: { code: 'admin_adjust', label: '管理员调整', hp: 0, xp: 0, dailyLimit: null },
} as const satisfies Record<string, PointSourceSpec>;

export type PointSourceCode = keyof typeof POINT_SOURCES;

export const GAME_COMPLETE_REWARD = {
  source: POINT_SOURCES.game_complete.code,
  hp: POINT_SOURCES.game_complete.hp,
  xp: POINT_SOURCES.game_complete.xp,
  dailyLimit: POINT_SOURCES.game_complete.dailyLimit,
} as const;

export type PointEngineErrorCode =
  | 'INVALID_BALANCE'
  | 'INVALID_DELTA'
  | 'XP_DECREASE_NOT_ALLOWED'
  | 'INSUFFICIENT_HP'
  | 'INVALID_XP';

export class PointEngineError extends Error {
  readonly code: PointEngineErrorCode;

  constructor(code: PointEngineErrorCode, message: string) {
    super(message);
    this.name = 'PointEngineError';
    this.code = code;
  }
}

export function validateDelta(currency: PointCurrency, delta: number): number {
  if (!Number.isSafeInteger(delta) || delta === 0) {
    throw new PointEngineError('INVALID_DELTA', 'Delta must be a non-zero safe integer');
  }
  if (currency === 'XP' && delta < 0) {
    throw new PointEngineError('XP_DECREASE_NOT_ALLOWED', 'XP can only increase');
  }
  return delta;
}

/**
 * 账本入账纯函数：
 * - 余额必须是非负安全整数
 * - delta 必须是非零安全整数
 * - XP 只允许正数
 * - HP 扣减后不得低于 0
 */
export function applyLedgerDelta(currentBalance: number, currency: PointCurrency, delta: number): number {
  if (!Number.isSafeInteger(currentBalance) || currentBalance < 0) {
    throw new PointEngineError('INVALID_BALANCE', 'Current balance must be a non-negative safe integer');
  }
  const validDelta = validateDelta(currency, delta);
  const next = currentBalance + validDelta;
  if (!Number.isSafeInteger(next)) {
    throw new PointEngineError('INVALID_DELTA', 'Balance overflow');
  }
  if (next < 0) {
    throw new PointEngineError(
      currency === 'XP' ? 'XP_DECREASE_NOT_ALLOWED' : 'INSUFFICIENT_HP',
      currency === 'XP' ? 'XP cannot be negative' : 'HP balance cannot be negative',
    );
  }
  return next;
}

export interface LevelProgress {
  level: number;
  xp: number;
  currentLevelXp: number;
  nextLevelXp: number | null;
  progressPercent: number;
}

/**
 * 根据累计 XP 计算等级与进度百分比。
 */
export function computeLevel(xp: number): LevelProgress {
  if (!Number.isSafeInteger(xp) || xp < 0) {
    throw new PointEngineError('INVALID_XP', 'XP must be a non-negative safe integer');
  }

  let current = LEVEL_THRESHOLDS[0]!;
  for (const row of LEVEL_THRESHOLDS) {
    if (xp >= row.minXp) {
      current = row;
    } else {
      break;
    }
  }

  if (current.maxXp === null) {
    return {
      level: current.level,
      xp,
      currentLevelXp: current.minXp,
      nextLevelXp: null,
      progressPercent: 100,
    };
  }

  const nextLevelXp = current.maxXp + 1;
  const span = nextLevelXp - current.minXp;
  const earnedInLevel = xp - current.minXp;
  const progressPercent = Math.min(99, Math.max(0, Math.floor((earnedInLevel / span) * 100)));

  return {
    level: current.level,
    xp,
    currentLevelXp: current.minXp,
    nextLevelXp,
    progressPercent,
  };
}

/**
 * 返回指定时间在 Asia/Phnom_Penh（UTC+7）下的日期键 `YYYY-MM-DD`。
 */
export function getDailyPeriodKey(date: Date = new Date()): string {
  const shifted = new Date(date.getTime() + PHNOM_PENH_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 返回指定时间所在 Asia/Phnom_Penh 自然日的 00:00:00.000 对应的 UTC Date。
 */
export function getDayStartUtc(date: Date = new Date()): Date {
  const shiftedMs = date.getTime() + PHNOM_PENH_OFFSET_MS;
  const shifted = new Date(shiftedMs);
  const startShiftedUtc = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
  return new Date(startShiftedUtc - PHNOM_PENH_OFFSET_MS);
}

/**
 * 任务周期键：每日任务使用 Asia/Phnom_Penh 日期 `YYYY-MM-DD`，新手/成就任务使用 `'lifetime'`。
 */
export function getTaskPeriodKey(kind: TaskKind, date: Date = new Date()): string {
  return kind === 'daily' ? getDailyPeriodKey(date) : LIFETIME_PERIOD_KEY;
}

export interface ClaimCheckInput {
  enabled: boolean;
  progress: number;
  target: number;
  claimedAt: Date | string | null;
  claimedCountInPeriod: number;
  dailyLimit: number | null;
}

export type ClaimCheckResult =
  | { ok: true }
  | { ok: false; reason: 'TASK_DISABLED' | 'TASK_ALREADY_CLAIMED' | 'TASK_DAILY_LIMIT_REACHED' | 'TASK_NOT_COMPLETED' };

export function canClaimTask(input: ClaimCheckInput): ClaimCheckResult {
  if (!input.enabled) return { ok: false, reason: 'TASK_DISABLED' };
  if (input.claimedAt !== null) return { ok: false, reason: 'TASK_ALREADY_CLAIMED' };
  if (input.dailyLimit !== null && input.claimedCountInPeriod >= input.dailyLimit) {
    return { ok: false, reason: 'TASK_DAILY_LIMIT_REACHED' };
  }
  if (input.progress < input.target) return { ok: false, reason: 'TASK_NOT_COMPLETED' };
  return { ok: true };
}

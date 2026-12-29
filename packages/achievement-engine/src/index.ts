/** 调用方仅传入真实事实聚合；引擎不读库、不发放奖励、不维护解锁状态。 */
export const ACHIEVEMENT_METRICS = [
  'roundsCount', 'inviteCount', 'level', 'streakDays', 'distinctGamesPlayed', 'puzzleSolvedCount', 'hp', 'xp',
] as const;
export type AchievementMetric = typeof ACHIEVEMENT_METRICS[number];
export type AchievementMetrics = Partial<Record<AchievementMetric, number>>;
export interface AchievementDefinition {
  code: string;
  metric: AchievementMetric;
  target: number;
  enabled: boolean;
  rewardHp?: number;
  rewardXp?: number;
  rewardBadgeCode?: string | null;
}
export interface AchievementUnlock {
  code: string;
  progress: number;
  target: number;
  reward: { hp: number; xp: number; badgeCode: string | null; idempotencyKey: string };
}
function nonNegativeInteger(value: number): boolean { return Number.isSafeInteger(value) && value >= 0; }
/**
 * 缺失指标视为 0；非法事实/定义拒绝；同 code 重复定义拒绝。
 * alreadyUnlocked 为持久化解锁 code；重复评估仍为纯函数，调用方事务保证只授予一次。
 */
export function evaluateAchievements(
  metrics: AchievementMetrics,
  definitions: readonly AchievementDefinition[],
  alreadyUnlocked: readonly string[] = [],
): AchievementUnlock[] {
  for (const metric of ACHIEVEMENT_METRICS) {
    const value = metrics[metric];
    if (value !== undefined && !nonNegativeInteger(value)) throw new RangeError(`Invalid metric: ${metric}`);
  }
  const seen = new Set<string>();
  const unlocked = new Set(alreadyUnlocked);
  const result: AchievementUnlock[] = [];
  for (const definition of definitions) {
    const { code, metric, target, enabled, rewardHp = 0, rewardXp = 0, rewardBadgeCode = null } = definition;
    if (!code.trim() || seen.has(code) || !ACHIEVEMENT_METRICS.includes(metric) || !nonNegativeInteger(target) || target < 1
      || !nonNegativeInteger(rewardHp) || !nonNegativeInteger(rewardXp)) throw new RangeError('Invalid achievement definition');
    seen.add(code);
    const progress = metrics[metric] ?? 0;
    if (enabled && !unlocked.has(code) && progress >= target) {
      result.push({ code, progress, target, reward: { hp: rewardHp, xp: rewardXp, badgeCode: rewardBadgeCode, idempotencyKey: `ach:${code}` } });
    }
  }
  return result;
}

import { describe, expect, it } from 'vitest';
import { LEVEL_THRESHOLDS as SHARED_THRESHOLDS } from '@hash-play/shared-types';
import {
  LEVEL_THRESHOLDS,
  POINT_SOURCES,
  PointEngineError,
  applyLedgerDelta,
  canClaimTask,
  computeLevel,
  getDailyPeriodKey,
  getDayStartUtc,
  getTaskPeriodKey,
  validateDelta,
} from '@hash-play/point-engine';

describe('point-engine 纯函数单测', () => {
  it('LEVEL_THRESHOLDS 与 shared-types 完全一致且单调递增', () => {
    expect(LEVEL_THRESHOLDS).toEqual(SHARED_THRESHOLDS);
    expect(LEVEL_THRESHOLDS[0]).toEqual({ level: 1, minXp: 0, maxXp: 99 });
    for (let i = 1; i < LEVEL_THRESHOLDS.length; i++) {
      expect(LEVEL_THRESHOLDS[i]!.level).toBe(LEVEL_THRESHOLDS[i - 1]!.level + 1);
      expect(LEVEL_THRESHOLDS[i]!.minXp).toBe(LEVEL_THRESHOLDS[i - 1]!.maxXp! + 1);
    }
    expect(LEVEL_THRESHOLDS[LEVEL_THRESHOLDS.length - 1]!.maxXp).toBeNull();
  });

  it('积分来源表均与输赢无关且为非负整数', () => {
    for (const spec of Object.values(POINT_SOURCES)) {
      expect(Number.isInteger(spec.hp) && spec.hp >= 0).toBe(true);
      expect(Number.isInteger(spec.xp) && spec.xp >= 0).toBe(true);
      expect(spec.dailyLimit === null || (Number.isInteger(spec.dailyLimit) && spec.dailyLimit > 0)).toBe(true);
    }
    expect(POINT_SOURCES.game_complete.hp).toBe(1);
    expect(POINT_SOURCES.game_complete.dailyLimit).toBe(5);
  });

  it('等级换算边界与进度百分比', () => {
    expect(computeLevel(0)).toEqual({ level: 1, xp: 0, currentLevelXp: 0, nextLevelXp: 100, progressPercent: 0 });
    expect(computeLevel(50)).toEqual({ level: 1, xp: 50, currentLevelXp: 0, nextLevelXp: 100, progressPercent: 50 });
    expect(computeLevel(99)).toEqual({ level: 1, xp: 99, currentLevelXp: 0, nextLevelXp: 100, progressPercent: 99 });
    expect(computeLevel(100)).toEqual({ level: 2, xp: 100, currentLevelXp: 100, nextLevelXp: 300, progressPercent: 0 });
    expect(computeLevel(200)).toEqual({ level: 2, xp: 200, currentLevelXp: 100, nextLevelXp: 300, progressPercent: 50 });
    expect(computeLevel(299)).toEqual({ level: 2, xp: 299, currentLevelXp: 100, nextLevelXp: 300, progressPercent: 99 });
    expect(computeLevel(300)).toEqual({ level: 3, xp: 300, currentLevelXp: 300, nextLevelXp: 600, progressPercent: 0 });
    expect(computeLevel(5499)).toEqual({ level: 9, xp: 5499, currentLevelXp: 4000, nextLevelXp: 5500, progressPercent: 99 });
    expect(computeLevel(5500)).toEqual({ level: 10, xp: 5500, currentLevelXp: 5500, nextLevelXp: null, progressPercent: 100 });
    expect(computeLevel(99999).level).toBe(10);
    expect(computeLevel(99999).progressPercent).toBe(100);
    expect(() => computeLevel(-1)).toThrow(PointEngineError);
    expect(() => computeLevel(1.5)).toThrow(PointEngineError);
  });

  it('HP 余额非负、XP 只增不减、delta 必须非零整数', () => {
    expect(applyLedgerDelta(0, 'HP', 10)).toBe(10);
    expect(applyLedgerDelta(10, 'HP', -10)).toBe(0);
    expect(() => applyLedgerDelta(9, 'HP', -10)).toThrowError(expect.objectContaining({ code: 'INSUFFICIENT_HP' }));
    expect(() => applyLedgerDelta(-1, 'HP', 5)).toThrowError(expect.objectContaining({ code: 'INVALID_BALANCE' }));

    expect(applyLedgerDelta(0, 'XP', 20)).toBe(20);
    expect(applyLedgerDelta(20, 'XP', 5)).toBe(25);
    expect(() => applyLedgerDelta(20, 'XP', -1)).toThrowError(
      expect.objectContaining({ code: 'XP_DECREASE_NOT_ALLOWED' }),
    );
    expect(() => validateDelta('HP', 0)).toThrowError(expect.objectContaining({ code: 'INVALID_DELTA' }));
    expect(() => validateDelta('HP', 1.2)).toThrowError(expect.objectContaining({ code: 'INVALID_DELTA' }));
    expect(() => validateDelta('XP', Number.NaN)).toThrowError(expect.objectContaining({ code: 'INVALID_DELTA' }));
  });

  it('Asia/Phnom_Penh 周期键与日界计算', () => {
    // 2026-12-28T16:59:59Z = 2026-12-28 23:59:59 +07:00
    const beforeMidnight = new Date('2026-12-28T16:59:59.000Z');
    // 2026-12-28T17:00:00Z = 2026-12-29 00:00:00 +07:00
    const atMidnight = new Date('2026-12-28T17:00:00.000Z');

    expect(getDailyPeriodKey(beforeMidnight)).toBe('2026-12-28');
    expect(getDailyPeriodKey(atMidnight)).toBe('2026-12-29');
    expect(getDayStartUtc(atMidnight).toISOString()).toBe('2026-12-28T17:00:00.000Z');
    expect(getDayStartUtc(beforeMidnight).toISOString()).toBe('2026-12-27T17:00:00.000Z');
    expect(getTaskPeriodKey('daily', atMidnight)).toBe('2026-12-29');
    expect(getTaskPeriodKey('newbie', atMidnight)).toBe('lifetime');
    expect(getTaskPeriodKey('achievement', atMidnight)).toBe('lifetime');
  });

  it('canClaimTask 领取条件判断', () => {
    expect(
      canClaimTask({ enabled: true, progress: 1, target: 1, claimedAt: null, claimedCountInPeriod: 0, dailyLimit: 1 }),
    ).toEqual({ ok: true });
    expect(
      canClaimTask({ enabled: false, progress: 1, target: 1, claimedAt: null, claimedCountInPeriod: 0, dailyLimit: 1 }),
    ).toEqual({ ok: false, reason: 'TASK_DISABLED' });
    expect(
      canClaimTask({
        enabled: true,
        progress: 1,
        target: 1,
        claimedAt: new Date(),
        claimedCountInPeriod: 1,
        dailyLimit: 1,
      }),
    ).toEqual({ ok: false, reason: 'TASK_ALREADY_CLAIMED' });
    expect(
      canClaimTask({ enabled: true, progress: 1, target: 1, claimedAt: null, claimedCountInPeriod: 1, dailyLimit: 1 }),
    ).toEqual({ ok: false, reason: 'TASK_DAILY_LIMIT_REACHED' });
    expect(
      canClaimTask({ enabled: true, progress: 2, target: 3, claimedAt: null, claimedCountInPeriod: 0, dailyLimit: 1 }),
    ).toEqual({ ok: false, reason: 'TASK_NOT_COMPLETED' });
  });
});

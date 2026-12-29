import { describe, expect, it } from 'vitest';
import { ACHIEVEMENT_METRICS, evaluateAchievements, type AchievementDefinition } from '@hash-play/achievement-engine';
const definition: AchievementDefinition = { code: 'first_round', metric: 'roundsCount', target: 1, enabled: true, rewardHp: 5, rewardXp: 10 };
describe('M4 纯成就引擎', () => {
  it('空输入、缺失指标与关闭定义不解锁', () => {
    expect(evaluateAchievements({}, [])).toEqual([]);
    expect(evaluateAchievements({}, [definition])).toEqual([]);
    expect(evaluateAchievements({ roundsCount: 2 }, [{ ...definition, enabled: false }])).toEqual([]);
  });
  it.each(ACHIEVEMENT_METRICS)('真实指标 %s 达标边界', metric => {
    const d = { ...definition, metric, target: 3 };
    expect(evaluateAchievements({ [metric]: 2 }, [d])).toEqual([]);
    for (const progress of [3, 4]) expect(evaluateAchievements({ [metric]: progress }, [d])).toEqual([
      { code: d.code, progress, target: 3, reward: { hp: 5, xp: 10, badgeCode: null, idempotencyKey: 'ach:first_round' } },
    ]);
  });
  it('重复触发通过已解锁集合过滤；奖励 key 稳定；不修改输入', () => {
    const metrics = Object.freeze({ roundsCount: 1 });
    const definitions = Object.freeze([Object.freeze(definition)]);
    const result = evaluateAchievements(metrics, definitions);
    expect(evaluateAchievements(metrics, definitions)).toEqual(result);
    expect(evaluateAchievements(metrics, definitions, result.map(r => r.code))).toEqual([]);
  });
  it('徽章与零积分奖励可评估；顺序与定义一致', () => {
    const d = { ...definition, code: 'badge', rewardHp: 0, rewardXp: 0, rewardBadgeCode: 'pioneer' };
    const result = evaluateAchievements({ roundsCount: 1 }, [definition, d]);
    expect(result.map(r => r.code)).toEqual(['first_round', 'badge']);
    expect(result[1].reward).toEqual({ hp: 0, xp: 0, badgeCode: 'pioneer', idempotencyKey: 'ach:badge' });
  });
  it('拒绝负数/非整数事实、非法阈值/奖励、重复 code 和未知指标', () => {
    for (const value of [-1, NaN, Infinity, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => evaluateAchievements({ roundsCount: value }, [definition])).toThrow(RangeError);
      expect(() => evaluateAchievements({}, [{ ...definition, target: value }])).toThrow(RangeError);
      expect(() => evaluateAchievements({}, [{ ...definition, rewardXp: value }])).toThrow(RangeError);
    }
    expect(() => evaluateAchievements({}, [{ ...definition, target: 0 }])).toThrow();
    expect(() => evaluateAchievements({}, [definition, definition])).toThrow();
    expect(() => evaluateAchievements({}, [{ ...definition, metric: 'unknown' as never }])).toThrow();
  });
});

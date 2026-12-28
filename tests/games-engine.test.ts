import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { commitment, deriveRoll, evaluate, GAME_CODES, ruleDefinition } from '@hash-play/game-engine';

describe('免费哈希引擎 v1', () => {
  it('commit 与独立 SHA-256 一致；HMAC 使用 UTF-8 hex seed，确定性派生', () => {
    const seed = 'ab'.repeat(32);
    expect(commitment(seed)).toBe(createHash('sha256').update(seed).digest('hex'));
    const expected = parseInt(createHmac('sha256', seed).update('玩家:seed:12').digest('hex').slice(0, 8), 16) % 10000;
    expect(deriveRoll(seed, '玩家:seed', 12)).toBe(expected);
    expect(deriveRoll(seed, '玩家:seed', 12)).toBe(expected);
    for (let n = 0; n < 100; n++) expect(deriveRoll(seed, 'client', n)).toBeGreaterThanOrEqual(0);
  });
  it.each([0, 4999, 5000, 9999])('边界 %i：单双/大小/末位命中与未命中', roll => {
    const parity = roll % 2 === 0 ? 'even' : 'odd';
    const size = roll < 5000 ? 'low' : 'high';
    expect(evaluate('parity', parity, roll)).toEqual({ outcome: parity, hit: true });
    expect(evaluate('parity', parity === 'even' ? 'odd' : 'even', roll).hit).toBe(false);
    expect(evaluate('high-low', size, roll)).toEqual({ outcome: size, hit: true });
    expect(evaluate('high-low', size === 'low' ? 'high' : 'low', roll).hit).toBe(false);
    expect(evaluate('lucky-number', String(roll % 10), roll)).toEqual({ outcome: String(roll % 10), hit: true });
    expect(evaluate('lucky-number', String((roll + 1) % 10), roll).hit).toBe(false);
  });
  it('拒绝非法选项、roll 和 nonce；规则返回独立对象', () => {
    for (const code of GAME_CODES) expect(() => evaluate(code, 'invalid', 0)).toThrow();
    for (const roll of [-1, 10000, 0.5, NaN]) expect(() => evaluate('parity', 'even', roll)).toThrow();
    for (const n of [-1, 0.1, NaN]) expect(() => deriveRoll('seed', 'client', n)).toThrow();
    ruleDefinition('parity').options.push('invalid');
    expect(ruleDefinition('parity').options).toEqual(['even', 'odd']);
  });
});

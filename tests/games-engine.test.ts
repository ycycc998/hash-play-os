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

describe('M4 三款免费游戏 v1', () => {
  it.each([0, 1, 3, 4, 7, 8, 4999, 5000, 9999])('边界 roll=%i 独立映射与命中', roll => {
    const outcomes = { 'hash-color': ['red', 'blue', 'green', 'yellow'][roll % 4], 'lucky-wheel': `s${roll % 8}`, 'hash-flip': roll < 5000 ? 'heads' : 'tails' } as const;
    for (const code of ['hash-color', 'lucky-wheel', 'hash-flip'] as const) {
      for (const option of ruleDefinition(code).options) expect(evaluate(code, option, roll)).toEqual({ outcome: outcomes[code], hit: option === outcomes[code] });
    }
  });
  it.each(['hash-color', 'lucky-wheel', 'hash-flip'] as const)('%s 独立 Node crypto 派生与规则对象隔离', code => {
    const seed = 'cd'.repeat(32);
    for (let nonce = 0; nonce < 40; nonce++) {
      const roll = parseInt(createHmac('sha256', seed).update(`m4:${nonce}`).digest('hex').substring(0, 8), 16) % 10000;
      expect(deriveRoll(seed, 'm4', nonce)).toBe(roll);
      const outcome = code === 'hash-color' ? ['red', 'blue', 'green', 'yellow'][roll % 4] : code === 'lucky-wheel' ? `s${roll % 8}` : roll < 5000 ? 'heads' : 'tails';
      expect(evaluate(code, outcome, roll)).toEqual({ outcome, hit: true });
    }
    ruleDefinition(code).options.push('invalid');
    expect(ruleDefinition(code).options).not.toContain('invalid');
    for (const roll of [-1, 10000, 0.5, NaN]) expect(() => evaluate(code, ruleDefinition(code).options[0], roll)).toThrow();
  });
});

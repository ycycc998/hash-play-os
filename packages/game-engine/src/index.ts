import { createHash, createHmac } from 'node:crypto';
export const GAME_CODES = ['parity', 'high-low', 'lucky-number'] as const;
export type GameCode = typeof GAME_CODES[number];
export const DERIVATION = 'hmac-sha256-first8-mod10000-v1';
export function ruleDefinition(code: GameCode) {
  return { derivation: DERIVATION, options: code === 'parity' ? ['even', 'odd'] : code === 'high-low' ? ['low', 'high'] : Array.from({ length: 10 }, (_, i) => String(i)), summaryKey: `games.${code}.rules` };
}
/** Seed is a 64-character lowercase hex STRING, used as UTF-8 (not decoded bytes). */
export function commitment(serverSeed: string): string {
  return createHash('sha256').update(serverSeed, 'utf8').digest('hex');
}
export function deriveRoll(serverSeed: string, clientSeed: string, nonce: number): number {
  if (!Number.isSafeInteger(nonce) || nonce < 0) throw new RangeError('Invalid nonce');
  return parseInt(createHmac('sha256', serverSeed).update(`${clientSeed}:${nonce}`, 'utf8').digest('hex').slice(0, 8), 16) % 10000;
}
export function evaluate(code: GameCode, option: string, roll: number): { outcome: string; hit: boolean } {
  if (!GAME_CODES.includes(code) || !ruleDefinition(code).options.includes(option)) throw new RangeError('Invalid option');
  if (!Number.isInteger(roll) || roll < 0 || roll > 9999) throw new RangeError('Invalid roll');
  const outcome = code === 'parity' ? (roll % 2 === 0 ? 'even' : 'odd') : code === 'high-low' ? (roll < 5000 ? 'low' : 'high') : String(roll % 10);
  return { outcome, hit: option === outcome };
}

import { createHash, createHmac } from 'node:crypto';
export const GAME_CODES = ['parity', 'high-low', 'lucky-number', 'hash-color', 'lucky-wheel', 'hash-flip', 'hash-racing'] as const;
export type GameCode = typeof GAME_CODES[number];
export const DERIVATION = 'hmac-sha256-first8-mod10000-v1';

/** 哈希赛车道次（4–6 条虚拟赛道；纯娱乐预测，无投注/赔率/奖池）。 */
export const RACING_TRACKS = ['track_1', 'track_2', 'track_3', 'track_4', 'track_5'] as const;
export type RacingTrack = typeof RACING_TRACKS[number];
/** 轨迹帧数（前端动画可逐帧展示，任意帧与最终名次均可离线复算）。 */
export const RACING_STEPS = 12;
/** 冠军赛道每帧累计增益之外的固定加成，确保 roll % 5 选出的冠军严格第一。 */
const RACING_WINNER_BONUS = 1000;

/**
 * 内置游戏注册表（M4-B21 大厅插件接口）：内置游戏定义的唯一真源。
 * 新增一款内置游戏 = game_modules/game_rule_versions 种子 + evaluate 分支 + 此处一行 + docs/GAME_PLUGIN_GUIDE.md。
 * 大厅（GET /api/games）通过 services/games.ts 的 adapter 把 game_modules 行与此定义合并为 GameModule。
 */
export type BuiltinGameCategory = 'classic' | 'hash';
export interface BuiltinGameDefinition {
  readonly code: GameCode;
  readonly nameKey: string;
  readonly options: readonly string[];
  readonly derivation: string;
  readonly summaryKey: string;
  readonly provider: 'builtin';
  /** 内置游戏由前端路由 `/games/:code` 打开 */
  readonly entry: 'route';
  readonly category: BuiltinGameCategory;
  readonly iconKey: string;
  readonly badgeKey: null;
}
function defineBuiltin(code: GameCode, category: BuiltinGameCategory, options: readonly string[]): BuiltinGameDefinition {
  return Object.freeze({
    code,
    nameKey: `games.${code}.name`,
    options: Object.freeze([...options]),
    derivation: DERIVATION,
    summaryKey: `games.${code}.rules`,
    provider: 'builtin' as const,
    entry: 'route' as const,
    category,
    iconKey: code,
    badgeKey: null,
  });
}
export const BUILTIN_GAMES: Readonly<Record<GameCode, BuiltinGameDefinition>> = Object.freeze({
  parity: defineBuiltin('parity', 'classic', ['even', 'odd']),
  'high-low': defineBuiltin('high-low', 'classic', ['low', 'high']),
  'lucky-number': defineBuiltin('lucky-number', 'classic', Array.from({ length: 10 }, (_, i) => String(i))),
  'hash-color': defineBuiltin('hash-color', 'hash', ['red', 'blue', 'green', 'yellow']),
  'lucky-wheel': defineBuiltin('lucky-wheel', 'hash', Array.from({ length: 8 }, (_, i) => `s${i}`)),
  'hash-flip': defineBuiltin('hash-flip', 'hash', ['heads', 'tails']),
  'hash-racing': defineBuiltin('hash-racing', 'hash', [...RACING_TRACKS]),
});
/** 内置游戏注册顺序（与 GAME_CODES 一致） */
export const BUILTIN_GAME_LIST: readonly BuiltinGameDefinition[] = Object.freeze(GAME_CODES.map((code) => BUILTIN_GAMES[code]));
export function builtinGameDefinition(code: GameCode): BuiltinGameDefinition | undefined {
  return (GAME_CODES as readonly string[]).includes(code) ? BUILTIN_GAMES[code] : undefined;
}
export function ruleDefinition(code: GameCode) {
  const def = builtinGameDefinition(code);
  if (!def) throw new RangeError('Invalid game');
  return { derivation: def.derivation, options: [...def.options], summaryKey: def.summaryKey };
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
  const outcome = code === 'parity' ? (roll % 2 === 0 ? 'even' : 'odd') : code === 'high-low' ? (roll < 5000 ? 'low' : 'high') : code === 'hash-color' ? ruleDefinition(code).options[roll % 4] : code === 'lucky-wheel' ? `s${roll % 8}` : code === 'hash-flip' ? (roll < 5000 ? 'heads' : 'tails') : code === 'hash-racing' ? RACING_TRACKS[roll % RACING_TRACKS.length]! : String(roll % 10);
  return { outcome, hit: option === outcome };
}

export interface RacingTrackTrajectory {
  track: RacingTrack;
  /** 1 = 冠军 */
  rank: number;
  score: number;
  /** 每步累计进度（长度 = RACING_STEPS，最后一帧 = score） */
  frames: number[];
}
export interface RacingTrace {
  trackCount: number;
  steps: number;
  winner: RacingTrack;
  ranking: RacingTrack[];
  /** 按名次升序排列 */
  tracks: RacingTrackTrajectory[];
}

/**
 * 哈希赛车确定性轨迹：
 * - 冠军 = RACING_TRACKS[deriveRoll(serverSeed, clientSeed, nonce) % 5]（与 evaluate 的 outcome 一致）
 * - 每条赛道每步增益 = HMAC_SHA256(serverSeed, `${clientSeed}:${nonce}:racing:${step}:${trackIndex}`) 首字节 % 10
 * - 冠军帧末额外 +1000 加成，保证冠军严格第一；其余按 score 降序、赛道序号升序排名
 * 纯函数、无 IO，前后端可用同一算法离线复算。
 */
export function deriveRacingTrace(serverSeed: string, clientSeed: string, nonce: number): RacingTrace {
  if (!Number.isSafeInteger(nonce) || nonce < 0) throw new RangeError('Invalid nonce');
  const roll = deriveRoll(serverSeed, clientSeed, nonce);
  const winnerIndex = roll % RACING_TRACKS.length;
  const raw = RACING_TRACKS.map((track, trackIndex) => {
    const frames: number[] = [];
    let total = 0;
    for (let step = 0; step < RACING_STEPS; step++) {
      const digest = createHmac('sha256', serverSeed)
        .update(`${clientSeed}:${nonce}:racing:${step}:${trackIndex}`, 'utf8')
        .digest();
      total += digest[0]! % 10;
      frames.push(total);
    }
    if (trackIndex === winnerIndex) {
      total += RACING_WINNER_BONUS;
      frames[frames.length - 1] = total;
    }
    return { track, trackIndex, score: total, frames };
  });
  const ordered = [...raw].sort((a, b) => b.score - a.score || a.trackIndex - b.trackIndex);
  const tracks: RacingTrackTrajectory[] = ordered.map((item, idx) => ({
    track: item.track,
    rank: idx + 1,
    score: item.score,
    frames: item.frames,
  }));
  const ranking = ordered.map((item) => item.track);
  return {
    trackCount: RACING_TRACKS.length,
    steps: RACING_STEPS,
    winner: ranking[0]!,
    ranking,
    tracks,
  };
}

// ---------- 每日哈希解谜（纯函数，确定性生成与答案校验） ----------
export const PUZZLE_ALGORITHM = 'sha256-prefix-v1' as const;
export const PUZZLE_MAX_ATTEMPTS = 5;
export const PUZZLE_REWARD_HP = 3;
export const PUZZLE_REWARD_XP = 8;
export const PUZZLE_ANSWER_MAX_LENGTH = 32;

export interface PuzzleParams {
  algorithm: typeof PUZZLE_ALGORITHM;
  /** 哈希盐值（等于当日 period_key，Asia/Phnom_Penh 日期 YYYY-MM-DD） */
  salt: string;
  /** 目标 SHA-256 十六进制前缀（3 位） */
  prefix: string;
  rangeMin: number;
  rangeMax: number;
}
export interface DailyPuzzleSpec {
  periodKey: string;
  difficulty: 'normal';
  promptKey: string;
  params: PuzzleParams;
  /** 仅服务端使用；绝不通过 API 返回 */
  answer: string;
  answerHash: string;
  rewardHp: number;
  rewardXp: number;
}

const PUZZLE_PERIOD_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

export function normalizePuzzleAnswer(raw: string): string | null {
  const trimmed = raw.trim();
  if (!/^\d{1,4}$/.test(trimmed)) return null;
  return String(Number(trimmed));
}

export function puzzleAnswerHash(periodKey: string, answer: string): string {
  return createHash('sha256').update(`${periodKey}:${answer}`, 'utf8').digest('hex');
}

/**
 * 确定性生成当日谜题：
 * 在 [0, 9999] 中找最小整数 n，使 sha256(`${periodKey}:${n}`) 以 3 位十六进制 prefix 开头；
 * 初始 prefix 由 sha256(`hash-puzzle:${periodKey}`) 前 3 位派生，若无解则按 +1 取模试探。
 */
export function buildDailyPuzzle(periodKey: string): DailyPuzzleSpec {
  if (!PUZZLE_PERIOD_RE.test(periodKey)) throw new RangeError('Invalid periodKey');
  const seedHex = createHash('sha256').update(`hash-puzzle:${periodKey}`, 'utf8').digest('hex');
  let prefixInt = parseInt(seedHex.slice(0, 3), 16) % 4096;
  for (let tries = 0; tries < 4096; tries++) {
    const prefix = prefixInt.toString(16).padStart(3, '0');
    for (let n = 0; n <= 9999; n++) {
      const digest = createHash('sha256').update(`${periodKey}:${n}`, 'utf8').digest('hex');
      if (digest.startsWith(prefix)) {
        const answer = String(n);
        return {
          periodKey,
          difficulty: 'normal',
          promptKey: 'puzzles.hash_prefix.prompt',
          params: {
            algorithm: PUZZLE_ALGORITHM,
            salt: periodKey,
            prefix,
            rangeMin: 0,
            rangeMax: 9999,
          },
          answer,
          answerHash: puzzleAnswerHash(periodKey, answer),
          rewardHp: PUZZLE_REWARD_HP,
          rewardXp: PUZZLE_REWARD_XP,
        };
      }
    }
    prefixInt = (prefixInt + 1) % 4096;
  }
  throw new Error('Unable to build daily puzzle');
}

// ---------- V1.0 好友对战（duel，M4-B14；纯函数可独立复算） ----------
export const DUEL_NONCE = 0;
export interface DuelRolls {
  creatorRoll: number;
  opponentRoll: number;
  outcome: 'creator' | 'opponent' | 'draw';
  nonce: number;
}
/**
 * 好友对战确定性复算（纯函数、无 IO）：
 * - creatorRoll  = HMAC_SHA256(serverSeed, `${creatorSeed}:${opponentSeed}:${nonce}`) 前 8 位 hex mod 10000
 * - opponentRoll = HMAC_SHA256(serverSeed, `${opponentSeed}:${creatorSeed}:${nonce}`) 前 8 位 hex mod 10000
 * - nonce 固定 0；高分胜，相等为 draw（winnerId=null）。
 * 仅娱乐战绩，无任何 HP 扣除或输赢转移。
 */
export function deriveDuelRolls(
  serverSeed: string,
  creatorSeed: string,
  opponentSeed: string,
  nonce: number = DUEL_NONCE,
): DuelRolls {
  if (!Number.isSafeInteger(nonce) || nonce < 0) throw new RangeError('Invalid nonce');
  const creatorRoll = deriveRoll(serverSeed, `${creatorSeed}:${opponentSeed}`, nonce);
  const opponentRoll = deriveRoll(serverSeed, `${opponentSeed}:${creatorSeed}`, nonce);
  const outcome = creatorRoll > opponentRoll ? 'creator' : opponentRoll > creatorRoll ? 'opponent' : 'draw';
  return { creatorRoll, opponentRoll, outcome, nonce };
}

// ---------- V1.0 探索宝箱（explore-chest，M4-B15；纯函数可独立复算） ----------
export const CHEST_NONCE = 0;
export interface ChestLootLike {
  probability: number;
}
/**
 * 探索宝箱确定性抽中判定（纯函数、无 IO）：
 * - roll = deriveRoll(serverSeed, clientSeed, 0) ∈ [0, 9999]
 * - 概率表 probability 为 1–100 的整数且合计必须严格等于 100；
 *   按表顺序累计 probability*100，取第一个满足 roll < 累计值 的档位（无浮点运算）。
 */
export function deriveChestRoll(serverSeed: string, clientSeed: string, nonce: number = CHEST_NONCE): number {
  return deriveRoll(serverSeed, clientSeed, nonce);
}
export function pickChestLoot<T extends ChestLootLike>(lootTable: readonly T[], roll: number): T {
  if (!Number.isInteger(roll) || roll < 0 || roll > 9999) throw new RangeError('Invalid roll');
  if (lootTable.length === 0) throw new RangeError('Empty loot table');
  let total = 0;
  for (const entry of lootTable) {
    if (!Number.isInteger(entry.probability) || entry.probability < 1 || entry.probability > 100) {
      throw new RangeError('Invalid loot probability');
    }
    total += entry.probability;
  }
  if (total !== 100) throw new RangeError('Loot probabilities must sum to 100');
  let cumulative = 0;
  for (const entry of lootTable) {
    cumulative += entry.probability * 100;
    if (roll < cumulative) return entry;
  }
  // roll <= 9999 且合计 100 → 必然命中最后一档，此处仅作类型收窄
  return lootTable[lootTable.length - 1]!;
}

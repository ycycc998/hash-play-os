import type { GameCode } from '@hash-play/shared-types';

/**
 * M4-F01 受控功能开关：六个 key 与后端 `feature_flags` 种子一致，全部默认关闭。
 * 用户态接口只返回 `{ key, enabled }`（后端已折叠审批门禁），前端不看审批细节。
 */
export const FEATURE_KEYS = [
  'v04.hash_color',
  'v04.lucky_wheel',
  'v04.hash_flip',
  'v04.achievements',
  'v04.cosmetics',
  'v04.rewards',
  // V0.5 用户态入口：活动参与与用户反馈（其余 v05.* 为后台/埋点开关）
  'v05.growth_attribution',
  'v05.growth_rewards',
  'v05.growth_funnel',
  'v05.crm',
  'v05.analytics',
  'v05.campaigns',
  'v05.feedback',
  // V1.0 用户态入口：哈希赛车、每日哈希解谜、好友对战、团队挑战、哈希闯关、探索宝箱
  'v10.games.racing',
  'v10.games.puzzle',
  'v10.games.duel',
  'v10.team_challenge',
  'v10.hash_stages',
  'v10.explore_chest',
  'v10.support',
  // M4-B21 第三方游戏大厅入口（默认关闭且需审批）
  'v10.third_party',
  // M4-F11 站内自营广告占位（默认关闭且需审批）
  'v10.ads',
  // V1.1 / M5 用户态入口（默认关闭）：免费赛季、7 日连签、真实榜单、今日精选、收藏、通知偏好
  'v11.seasons',
  'v11.streak',
  'v11.leaderboard',
  'v11.featured',
  'v11.collection',
  'v11.notify_prefs',
] as const;

export type FeatureKey = (typeof FEATURE_KEYS)[number];

export type FeatureFlagMap = Record<FeatureKey, boolean>;

/** 三款新游戏对应 flag；旧三款不受 flag 控制。 */
export const GAME_FEATURE_FLAGS: Readonly<Partial<Record<GameCode, FeatureKey>>> = {
  'hash-color': 'v04.hash_color',
  'lucky-wheel': 'v04.lucky_wheel',
  'hash-flip': 'v04.hash_flip',
  'hash-racing': 'v10.games.racing',
};

export function allFlagsOff(): FeatureFlagMap {
  const flags = {} as FeatureFlagMap;
  for (const key of FEATURE_KEYS) flags[key] = false;
  return flags;
}

export function isFeatureKey(value: unknown): value is FeatureKey {
  return typeof value === 'string' && (FEATURE_KEYS as readonly string[]).includes(value);
}

/**
 * 解析 `FeaturesResponse`：只有响应里明确 `enabled === true` 的已知 key 才算开启；
 * 缺失 key、未知 key、字段类型不对一律按关闭（不允许默认开启）。
 */
export function parseFeatureFlags(payload: unknown): FeatureFlagMap {
  const flags = allFlagsOff();
  const items = (payload as { items?: unknown } | null | undefined)?.items;
  if (!Array.isArray(items)) return flags;
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const { key, enabled } = item as { key?: unknown; enabled?: unknown };
    if (isFeatureKey(key) && enabled === true) flags[key] = true;
  }
  return flags;
}

export function gameFlagKey(code: string): FeatureKey | undefined {
  return GAME_FEATURE_FLAGS[code as GameCode];
}

/** 大厅使用：新游戏必须模块与 flag 同时开启；旧三款只看模块配置。 */
export function isGameFlagOn(code: string, flags: FeatureFlagMap): boolean {
  const flagKey = gameFlagKey(code);
  return !flagKey || flags[flagKey] === true;
}

export function isGamePlayable(game: { code: string; enabled: boolean }, flags: FeatureFlagMap): boolean {
  return game.enabled && isGameFlagOn(game.code, flags);
}

import type { LucideIcon } from 'lucide-react';
import { Blocks, Dices, Gamepad2, Puzzle, Rocket, Star, Target, Trophy } from 'lucide-react';
import type { GameModule } from '@hash-play/shared-types';
import i18n from '@web/i18n';

/** 旧版服务端不返回 provider/entry：缺省一律视为内置游戏（route 进入）。 */
export function isThirdPartyGame(game: Partial<Pick<GameModule, 'provider'>>): boolean {
  return (game.provider ?? 'builtin') === 'third_party';
}

/** 运营配置的 iconKey → 本地图标；未知值回退默认图标（绝不加载外部图片/脚本）。 */
const THIRD_PARTY_ICONS: Record<string, LucideIcon> = {
  third_party: Blocks,
  puzzle: Puzzle,
  gamepad: Gamepad2,
  dice: Dices,
  rocket: Rocket,
  star: Star,
  target: Target,
  trophy: Trophy,
};

export function thirdPartyIcon(iconKey: string | undefined): LucideIcon {
  return iconKey && Object.hasOwn(THIRD_PARTY_ICONS, iconKey) ? THIRD_PARTY_ICONS[iconKey]! : Blocks;
}

/** 文案优先用 nameKey，缺 key 回退服务端 name。 */
export function thirdPartyTitle(game: Pick<GameModule, 'name' | 'nameKey'>, t: (key: string) => string): string {
  return game.nameKey && i18n.exists(game.nameKey) ? t(game.nameKey) : game.name;
}

/**
 * 拼接 iframe 地址。仅接受 https 且与本站不同源：同源页面配合
 * `allow-scripts allow-same-origin` 可读取本站存储并解除沙盒，必须拒绝。
 */
export function buildThirdPartyFrameUrl(originUrl: string, ticket: string): string | null {
  let url: URL;
  try {
    url = new URL(originUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.origin === window.location.origin) return null;
  return `${url.origin}?ticket=${encodeURIComponent(ticket)}`;
}

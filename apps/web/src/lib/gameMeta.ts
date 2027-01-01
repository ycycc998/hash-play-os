import type { LucideIcon } from 'lucide-react';
import { ArrowUpDown, CircleDot, Coins, Disc3, Flag, Hash, Palette } from 'lucide-react';

/** 每款游戏独立的视觉标识：图标 + 渐变色条 + 角标（新/热门），数据仍全部来自 API。 */
export const GAME_META: Record<string, { icon: LucideIcon; tone: string; badge?: 'new' | 'hot' }> = {
  parity: { icon: CircleDot, tone: 'bg-grad-cool' },
  'high-low': { icon: ArrowUpDown, tone: 'bg-grad-brand' },
  'lucky-number': { icon: Hash, tone: 'bg-grad-warm' },
  'hash-color': { icon: Palette, tone: 'bg-[linear-gradient(135deg,#0284c7_0%,#15803d_100%)]' },
  'lucky-wheel': { icon: Disc3, tone: 'bg-grad-gold' },
  'hash-flip': { icon: Coins, tone: 'bg-grad-cool' },
  'hash-racing': { icon: Flag, tone: 'bg-grad-brand', badge: 'hot' },
};

export function gameMeta(code: string): { icon: LucideIcon; tone: string; badge?: 'new' | 'hot' } {
  return GAME_META[code] ?? { icon: CircleDot, tone: 'bg-grad-cool' };
}

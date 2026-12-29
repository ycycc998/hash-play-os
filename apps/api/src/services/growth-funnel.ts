import { sql } from 'drizzle-orm';
import { queryRows, type Db } from '@hash-play/database';
import { SHARE_CHANNELS, type GrowthFunnelResponse, type GrowthFunnelWindow } from '@hash-play/shared-types';
import { AppError } from '../errors';
import { isFlagOn } from './features';

/** 开关：增长漏斗看板（只读聚合）。关闭时接口 403。 */
export const GROWTH_FUNNEL_FLAG = 'v05.growth_funnel';

/** 查询时间跨度上限（天），与 M4-B10 口径一致 */
export const FUNNEL_MAX_RANGE_DAYS = 90;
const PHNOM_PENH_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 漏斗按顺序列出的窗口事件名（只读 events 表真实计数） */
export const FUNNEL_WINDOWS = [
  'landing_view',
  'auth_success',
  'invite_bound',
  'activation_first',
  'share_click',
] as const;

export interface FunnelRange {
  /** 起始自然日（Asia/Phnom_Penh，含）00:00 对应的 UTC 时间 */
  startUtc: Date;
  /** 结束自然日（Asia/Phnom_Penh，含）次日 00:00 对应的 UTC 时间（开区间上界） */
  endUtc: Date;
  from: string;
  to: string;
  days: number;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function dayStartUtcFromKey(key: string): Date {
  return new Date(Date.parse(`${key}T00:00:00.000Z`) - PHNOM_PENH_OFFSET_MS);
}

function dayKeyOf(date: Date): string {
  const shifted = new Date(date.getTime() + PHNOM_PENH_OFFSET_MS);
  return shifted.toISOString().slice(0, 10);
}

/** 解析 from/to（YYYY-MM-DD，Asia/Phnom_Penh 自然日，两端都包含）；不传 = 最近 7 天（含今天） */
export function resolveFunnelRange(fromInput?: string, toInput?: string, now: Date = new Date()): FunnelRange {
  const to = toInput ?? dayKeyOf(now);
  const from = fromInput ?? dayKeyOf(new Date(dayStartUtcFromKey(to).getTime() - 6 * DAY_MS));
  if (!DATE_RE.test(from) || !DATE_RE.test(to)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'from/to must be YYYY-MM-DD');
  }
  const startUtc = dayStartUtcFromKey(from);
  const endUtc = new Date(dayStartUtcFromKey(to).getTime() + DAY_MS);
  if (Number.isNaN(startUtc.getTime()) || Number.isNaN(endUtc.getTime()) || endUtc <= startUtc) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid date range');
  }
  const days = Math.round((endUtc.getTime() - startUtc.getTime()) / DAY_MS);
  if (days > FUNNEL_MAX_RANGE_DAYS) {
    throw new AppError(400, 'VALIDATION_ERROR', `Range must be <= ${FUNNEL_MAX_RANGE_DAYS} days`);
  }
  return { startUtc, endUtc, from, to, days };
}

/**
 * 增长漏斗聚合：全部来自 events / invite_bindings / game_rounds / growth_rewards 的真实计数。
 * 无数据返回 0 / 空数组；不做任何估算、不造假。
 */
export async function getGrowthFunnel(
  db: Db,
  range: FunnelRange,
): Promise<GrowthFunnelResponse> {
  if (!(await isFlagOn(db, GROWTH_FUNNEL_FLAG))) {
    throw new AppError(403, 'FEATURE_DISABLED', 'Feature is disabled');
  }

  const windowRows = await queryRows<{ name: string; n: number }>(
    db,
    sql`select name, count(*)::int as n from events
        where created_at >= ${range.startUtc} and created_at < ${range.endUtc}
          and name in (${sql.join(FUNNEL_WINDOWS.map((w) => sql`${w}`), sql`, `)})
        group by name`,
  );
  const windowCounts = new Map(windowRows.map((r) => [r.name, Number(r.n)]));
  const windows: GrowthFunnelWindow[] = FUNNEL_WINDOWS.map((name) => ({
    name,
    count: windowCounts.get(name) ?? 0,
  }));

  // 细分渠道：绑定/激活用事实表；落地页曝光用前端上报（没有就是 0）
  const bindingRows = await queryRows<{ share_channel: string | null; signups: number }>(
    db,
    sql`select share_channel, count(*)::int as signups from invite_bindings
        where created_at >= ${range.startUtc} and created_at < ${range.endUtc}
        group by share_channel`,
  );
  const activationRows = await queryRows<{ share_channel: string | null; activations: number }>(
    db,
    sql`select ib.share_channel as share_channel, count(distinct e.user_id)::int as activations
        from events e
        join invite_bindings ib on ib.invitee_id = e.user_id
        where e.name = 'activation_first'
          and e.created_at >= ${range.startUtc} and e.created_at < ${range.endUtc}
        group by ib.share_channel`,
  );
  const openRows = await queryRows<{ share_channel: string | null; opens: number }>(
    db,
    sql`select payload->>'channel' as share_channel, count(*)::int as opens
        from events
        where name = 'landing_view'
          and created_at >= ${range.startUtc} and created_at < ${range.endUtc}
          and payload->>'channel' is not null
        group by payload->>'channel'`,
  );

  const signups = new Map<string, number>();
  for (const r of bindingRows) signups.set(r.share_channel ?? 'none', Number(r.signups));
  const activations = new Map<string, number>();
  for (const r of activationRows) activations.set(r.share_channel ?? 'none', Number(r.activations));
  const opens = new Map<string, number>();
  for (const r of openRows) opens.set(r.share_channel ?? 'none', Number(r.opens));

  // 白名单渠道固定列出（没有数据也显示 0），未知/未归因历史数据归到 other / 未细分
  const channelKeys: string[] = [...SHARE_CHANNELS.filter((c) => c !== 'other'), 'other'];
  const byChannel = channelKeys.map((shareChannel) => {
    const s = signups.get(shareChannel) ?? 0;
    const a = activations.get(shareChannel) ?? 0;
    return {
      shareChannel,
      opens: opens.get(shareChannel) ?? 0,
      signups: s,
      activations: a,
      // 注册 → 激活转化率（百分比，两位小数）；没有注册时为 0
      activationRate: s > 0 ? Math.round((a / s) * 10000) / 100 : 0,
    };
  });
  const unattributedSignups = signups.get('none') ?? 0;

  const [rewardRow] = await queryRows<{
    granted: number;
    pending_review: number;
    reversed: number;
    denied: number;
  }>(
    db,
    sql`select
      (select count(*)::int from growth_rewards where kind = 'invite_activation' and status = 'granted'
        and created_at >= ${range.startUtc} and created_at < ${range.endUtc}) as granted,
      (select count(*)::int from growth_rewards where kind = 'invite_activation' and status = 'pending_review'
        and created_at >= ${range.startUtc} and created_at < ${range.endUtc}) as pending_review,
      (select count(*)::int from growth_rewards where kind = 'invite_activation_reversal'
        and created_at >= ${range.startUtc} and created_at < ${range.endUtc}) as reversed,
      (select count(*)::int from events where name = 'reward_denied'
        and created_at >= ${range.startUtc} and created_at < ${range.endUtc}) as denied`,
  );

  return {
    from: range.from,
    to: range.to,
    days: range.days,
    timezone: 'Asia/Phnom_Penh',
    windows,
    byChannel,
    unattributedSignups,
    rewards: {
      granted: Number(rewardRow?.granted ?? 0),
      pendingReview: Number(rewardRow?.pending_review ?? 0),
      reversed: Number(rewardRow?.reversed ?? 0),
      denied: Number(rewardRow?.denied ?? 0),
    },
    generatedAt: new Date().toISOString(),
  };
}

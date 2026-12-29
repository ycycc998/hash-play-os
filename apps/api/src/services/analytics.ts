import { sql } from 'drizzle-orm';
import { queryRows, type Db } from '@hash-play/database';
import {
  INVITE_CHANNELS,
  type AdminAnalyticsChannelsResponse,
  type AdminAnalyticsOverviewResponse,
  type AnalyticsGranularity,
  type AnalyticsRetention,
  type ChannelFunnelRow,
  type ChannelSeriesDay,
  type ChannelSeriesPoint,
} from '@hash-play/shared-types';
import { AppError } from '../errors';
import { isFlagOn } from './features';
import { resolveFunnelRange, type FunnelRange } from './growth-funnel';

/** 开关：渠道分析与运营统计看板（管理端只读聚合）。关闭时接口 403。 */
export const ANALYTICS_FLAG = 'v05.analytics';

/** 渠道行固定列出 4 个既有 channel + 未绑定/未归因桶；所有数字均来自真实表。 */
export const ANALYTICS_CHANNELS: readonly string[] = [...INVITE_CHANNELS, 'unattributed'];

const PHNOM_PENH_TZ = 'Asia/Phnom_Penh' as const;
const UTC_OFFSET_MINUTES = 420 as const;
const DAY_MS = 24 * 60 * 60 * 1000;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function percent(numerator: number, denominator: number): number {
  return denominator > 0 ? round2((numerator / denominator) * 100) : 0;
}

function enumerateDays(from: string, to: string): string[] {
  const days: string[] = [];
  const end = Date.parse(`${to}T00:00:00.000Z`);
  for (let cur = Date.parse(`${from}T00:00:00.000Z`); cur <= end; cur += DAY_MS) {
    days.push(new Date(cur).toISOString().slice(0, 10));
  }
  return days;
}

async function assertAnalyticsOn(db: Db): Promise<void> {
  if (!(await isFlagOn(db, ANALYTICS_FLAG))) {
    throw new AppError(403, 'FEATURE_DISABLED', 'Feature is disabled');
  }
}

/**
 * 次日 / 7 日留存（按 Asia/Phnom_Penh 自然日）：
 * - cohort：区间内注册的用户（users.created_at ∈ [from 00:00, to+1 00:00) UTC+7）
 * - 活跃：events(user_id 非空) ∪ game_rounds 的 user_id + 自然日
 * - D+n 留存：同一天（cohort_day + n）有活跃记录
 * 无数据时 cohort/retained/rate 均为 0。
 */
export async function computeRetention(db: Db, range: FunnelRange): Promise<AnalyticsRetention> {
  const activityEndUtc = new Date(range.endUtc.getTime() + 8 * DAY_MS);
  const [row] = await queryRows<{
    cohort_users: number;
    retained_d1: number;
    retained_d7: number;
  }>(
    db,
    sql`with cohort as (
          select id, (created_at + interval '7 hours')::date as cohort_day
          from users
          where created_at >= ${range.startUtc} and created_at < ${range.endUtc}
        ),
        activity as (
          select user_id, (created_at + interval '7 hours')::date as act_day
          from events
          where user_id is not null and created_at >= ${range.startUtc} and created_at < ${activityEndUtc}
          union
          select user_id, (created_at + interval '7 hours')::date as act_day
          from game_rounds
          where created_at >= ${range.startUtc} and created_at < ${activityEndUtc}
        )
        select
          (select count(*)::int from cohort) as cohort_users,
          (select count(*)::int from cohort c
            where exists (select 1 from activity a where a.user_id = c.id and a.act_day = c.cohort_day + 1)) as retained_d1,
          (select count(*)::int from cohort c
            where exists (select 1 from activity a where a.user_id = c.id and a.act_day = c.cohort_day + 7)) as retained_d7`,
  );
  const cohortUsers = Number(row?.cohort_users ?? 0);
  const retainedD1 = Number(row?.retained_d1 ?? 0);
  const retainedD7 = Number(row?.retained_d7 ?? 0);
  return {
    day1: { cohortUsers, retainedUsers: retainedD1, rate: percent(retainedD1, cohortUsers) },
    day7: { cohortUsers, retainedUsers: retainedD7, rate: percent(retainedD7, cohortUsers) },
  };
}

/**
 * 渠道分析（粗渠道 invite_bindings.channel；细分渠道看 G06 /analytics/funnel）：
 * - newUsers：区间内注册用户按其绑定渠道归类（无绑定 → unattributed）
 * - bindings：区间内创建的 invite_bindings 按 channel 归类
 * - activations：区间内绑定且已有至少 1 条 game_rounds 的绑定数
 * - conversionRate = activations / bindings 百分比（两位小数；分母 0 时 0）
 * 全部为真实 SQL 聚合；空库返回 0 / 空数组风格的零值。
 */
export async function getChannelAnalytics(
  db: Db,
  range: FunnelRange,
  granularity: AnalyticsGranularity = 'day',
): Promise<AdminAnalyticsChannelsResponse> {
  await assertAnalyticsOn(db);

  const newUserRows = await queryRows<{ day: string; channel: string; n: number }>(
    db,
    sql`select to_char(u.created_at + interval '7 hours', 'YYYY-MM-DD') as day,
               coalesce(ib.channel, 'unattributed') as channel,
               count(*)::int as n
        from users u
        left join invite_bindings ib on ib.invitee_id = u.id
        where u.created_at >= ${range.startUtc} and u.created_at < ${range.endUtc}
        group by 1, 2`,
  );

  const bindingRows = await queryRows<{ day: string; channel: string; n: number }>(
    db,
    sql`select to_char(ib.created_at + interval '7 hours', 'YYYY-MM-DD') as day,
               ib.channel as channel,
               count(*)::int as n
        from invite_bindings ib
        where ib.created_at >= ${range.startUtc} and ib.created_at < ${range.endUtc}
        group by 1, 2`,
  );

  const activationRows = await queryRows<{ day: string; channel: string; activated: number }>(
    db,
    sql`select to_char(ib.created_at + interval '7 hours', 'YYYY-MM-DD') as day,
               ib.channel as channel,
               count(*) filter (
                 where exists (select 1 from game_rounds gr where gr.user_id = ib.invitee_id)
               )::int as activated
        from invite_bindings ib
        where ib.created_at >= ${range.startUtc} and ib.created_at < ${range.endUtc}
        group by 1, 2`,
  );

  const key = (day: string, channel: string) => `${day}|${channel}`;
  const newUserMap = new Map(newUserRows.map((r) => [key(r.day, r.channel), Number(r.n)]));
  const bindingMap = new Map(bindingRows.map((r) => [key(r.day, r.channel), Number(r.n)]));
  const activationMap = new Map(activationRows.map((r) => [key(r.day, r.channel), Number(r.activated)]));

  const days = enumerateDays(range.from, range.to);
  const series: ChannelSeriesDay[] = days.map((date) => {
    const channels = ANALYTICS_CHANNELS.map((channel) => {
      const k = key(date, channel);
      const newUsers = newUserMap.get(k) ?? 0;
      const bindings = bindingMap.get(k) ?? 0;
      const activations = activationMap.get(k) ?? 0;
      const point: ChannelSeriesPoint & { channel: string } = {
        date,
        channel,
        newUsers,
        bindings,
        activations,
        conversionRate: percent(activations, bindings),
      };
      return point;
    });
    const newUsers = channels.reduce((s, c) => s + c.newUsers, 0);
    const bindings = channels.reduce((s, c) => s + c.bindings, 0);
    const activations = channels.reduce((s, c) => s + c.activations, 0);
    return {
      date,
      newUsers,
      bindings,
      activations,
      conversionRate: percent(activations, bindings),
      channels,
    };
  });

  const funnel: ChannelFunnelRow[] = ANALYTICS_CHANNELS.map((channel) => {
    let newUsers = 0;
    let bindings = 0;
    let activations = 0;
    for (const date of days) {
      const k = key(date, channel);
      newUsers += newUserMap.get(k) ?? 0;
      bindings += bindingMap.get(k) ?? 0;
      activations += activationMap.get(k) ?? 0;
    }
    return {
      channel,
      newUsers,
      bindings,
      activations,
      conversionRate: percent(activations, bindings),
    };
  });

  const totals = {
    newUsers: funnel.reduce((s, f) => s + f.newUsers, 0),
    bindings: funnel.reduce((s, f) => s + f.bindings, 0),
    activations: funnel.reduce((s, f) => s + f.activations, 0),
  };

  const retention = await computeRetention(db, range);

  return {
    from: range.from,
    to: range.to,
    days: range.days,
    granularity,
    timezone: PHNOM_PENH_TZ,
    utcOffsetMinutes: UTC_OFFSET_MINUTES,
    series,
    funnel,
    retention,
    totals: { ...totals, conversionRate: percent(totals.activations, totals.bindings) },
    generatedAt: new Date().toISOString(),
  };
}

/** 活跃用户按日聚合（Asia/Phnom_Penh 自然日）：events ∪ game_rounds ∪ users.last_seen_at */
async function activeDailyRows(db: Db, startUtc: Date, endUtc: Date): Promise<Array<{ day: string; active: number }>> {
  return queryRows<{ day: string; active: number }>(
    db,
    sql`select to_char(act_day, 'YYYY-MM-DD') as day, count(distinct user_id)::int as active
        from (
          select user_id, (created_at + interval '7 hours')::date as act_day
          from events
          where user_id is not null and created_at >= ${startUtc} and created_at < ${endUtc}
          union
          select user_id, (created_at + interval '7 hours')::date as act_day
          from game_rounds
          where created_at >= ${startUtc} and created_at < ${endUtc}
          union
          select id as user_id, (last_seen_at + interval '7 hours')::date as act_day
          from users
          where last_seen_at >= ${startUtc} and last_seen_at < ${endUtc}
        ) act
        group by act_day`,
  );
}

async function activeDistinctUsers(db: Db, startUtc: Date, endUtc: Date): Promise<number> {
  const [row] = await queryRows<{ n: number }>(
    db,
    sql`select count(distinct user_id)::int as n
        from (
          select user_id from events
          where user_id is not null and created_at >= ${startUtc} and created_at < ${endUtc}
          union
          select user_id from game_rounds
          where created_at >= ${startUtc} and created_at < ${endUtc}
          union
          select id as user_id from users
          where last_seen_at >= ${startUtc} and last_seen_at < ${endUtc}
        ) act`,
  );
  return Number(row?.n ?? 0);
}

/**
 * 运营统计看板：全部指标来自库内真实行聚合。
 * 口径（UTC+7 自然日）：
 * - DAU：当日 events / game_rounds / users.last_seen_at 去重活跃用户数；dauAverage 为区间内每日 DAU 算术平均
 * - WAU：截至 to 日（含）最近 7 个自然日内去重活跃用户数
 * - HP 通胀比 = 全时段正向 HP 账本累计（grantedTotal）/ 区间活跃用户数（activeUsers）；activeUsers=0 时为 0
 * - 留存口径同 computeRetention（events ∪ game_rounds）
 */
export async function getAnalyticsOverview(
  db: Db,
  range: FunnelRange,
): Promise<AdminAnalyticsOverviewResponse> {
  await assertAnalyticsOn(db);

  const days = enumerateDays(range.from, range.to);
  const dailyRows = await activeDailyRows(db, range.startUtc, range.endUtc);
  const dailyMap = new Map(dailyRows.map((r) => [r.day, Number(r.active)]));
  const dauSeries = days.map((date) => ({ date, activeUsers: dailyMap.get(date) ?? 0 }));
  const dauSum = dauSeries.reduce((s, p) => s + p.activeUsers, 0);
  const dauAverage = days.length > 0 ? round2(dauSum / days.length) : 0;

  const activeUsers = await activeDistinctUsers(db, range.startUtc, range.endUtc);
  const wauStartUtc = new Date(range.endUtc.getTime() - 7 * DAY_MS);
  const wau = await activeDistinctUsers(db, wauStartUtc, range.endUtc);

  const [counts] = await queryRows<{
    new_users: number;
    bindings: number;
    game_rounds: number;
    game_players: number;
    task_claims: number;
  }>(
    db,
    sql`select
      (select count(*)::int from users where created_at >= ${range.startUtc} and created_at < ${range.endUtc}) as new_users,
      (select count(*)::int from invite_bindings where created_at >= ${range.startUtc} and created_at < ${range.endUtc}) as bindings,
      (select count(*)::int from game_rounds where created_at >= ${range.startUtc} and created_at < ${range.endUtc}) as game_rounds,
      (select count(distinct user_id)::int from game_rounds where created_at >= ${range.startUtc} and created_at < ${range.endUtc}) as game_players,
      (select count(*)::int from user_task_progress where claimed_at >= ${range.startUtc} and claimed_at < ${range.endUtc}) as task_claims`,
  );

  const gamesByCodeRows = await queryRows<{ game_code: string; rounds: number }>(
    db,
    sql`select game_code, count(*)::int as rounds
        from game_rounds
        where created_at >= ${range.startUtc} and created_at < ${range.endUtc}
        group by game_code
        order by rounds desc, game_code asc`,
  );

  const [hpRow] = await queryRows<{
    granted_total: number | string;
    granted_in_range: number | string;
    spent_in_range: number | string;
    circulating_balance: number | string;
  }>(
    db,
    sql`select
      (select coalesce(sum(delta), 0)::bigint from point_ledger where currency = 'HP' and delta > 0) as granted_total,
      (select coalesce(sum(delta), 0)::bigint from point_ledger
        where currency = 'HP' and delta > 0
          and created_at >= ${range.startUtc} and created_at < ${range.endUtc}) as granted_in_range,
      (select coalesce(sum(-delta), 0)::bigint from point_ledger
        where currency = 'HP' and delta < 0
          and created_at >= ${range.startUtc} and created_at < ${range.endUtc}) as spent_in_range,
      (select coalesce(sum(hp_balance), 0)::bigint from point_accounts) as circulating_balance`,
  );

  const grantedTotal = Number(hpRow?.granted_total ?? 0);
  const grantedInRange = Number(hpRow?.granted_in_range ?? 0);
  const spentInRange = Number(hpRow?.spent_in_range ?? 0);
  const circulatingBalance = Number(hpRow?.circulating_balance ?? 0);

  const retention = await computeRetention(db, range);

  return {
    from: range.from,
    to: range.to,
    days: range.days,
    timezone: PHNOM_PENH_TZ,
    utcOffsetMinutes: UTC_OFFSET_MINUTES,
    newUsers: Number(counts?.new_users ?? 0),
    bindings: Number(counts?.bindings ?? 0),
    activeUsers,
    dauAverage,
    wau,
    dauSeries,
    retention,
    gameRounds: Number(counts?.game_rounds ?? 0),
    gamePlayers: Number(counts?.game_players ?? 0),
    gamesByCode: gamesByCodeRows.map((r) => ({ gameCode: r.game_code, rounds: Number(r.rounds) })),
    hp: {
      grantedTotal,
      grantedInRange,
      spentInRange,
      netInRange: grantedInRange - spentInRange,
      circulatingBalance,
      activeUsers,
      inflationRatio: activeUsers > 0 ? round2(grantedTotal / activeUsers) : 0,
      balancePerActive: activeUsers > 0 ? round2(circulatingBalance / activeUsers) : 0,
    },
    taskClaimsInRange: Number(counts?.task_claims ?? 0),
    generatedAt: new Date().toISOString(),
  };
}

export { resolveFunnelRange };

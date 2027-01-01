import { randomInt } from 'node:crypto';
import { and, count, eq, isNull, sql } from 'drizzle-orm';
import {
  inviteBindings,
  inviteEvents,
  notifications,
  users,
  type Db,
  type UserRow,
} from '@hash-play/database';
import {
  API_PATHS,
  ERROR_CODES,
  INVITE_CODE_ALPHABET,
  INVITE_CODE_LENGTH,
  normalizeChannel,
  normalizeInviteCode,
  parseStartParam,
  type InviteBindingResult,
  type InviteChannel,
  type InviteFriendItem,
  type InviteOverview,
  type InviteStats,
  type Paginated,
} from '@hash-play/shared-types';
import { AppError, mapDbError } from '../errors';
import { writeAudit } from '../lib/audit';
import { displayNameForUser, toUserPublic } from '../lib/user-view';
import { handleInviteBoundTx } from './points';
import { isFlagOn } from './features';
import { isNotificationAllowed } from './notification-prefs';
import {
  COSMETICS_FLAG,
  EMPTY_EQUIPPED,
  effectiveEquipped,
  loadEnabledCosmeticStatusMap,
  loadUsableMemberCosmetics,
} from './cosmetics';
import { trackEvent } from './events';

export interface InviteEnv {
  botUsername: string;
  webappUrl: string;
}

export function resolveChannel(input: unknown, fallback: InviteChannel = 'telegram'): InviteChannel {
  if (input === undefined || input === null || input === '') return fallback;
  return normalizeChannel(input);
}

export function generateInviteCode(): string {
  let out = '';
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) {
    out += INVITE_CODE_ALPHABET[randomInt(INVITE_CODE_ALPHABET.length)];
  }
  return out;
}

export async function generateUniqueInviteCode(db: Db): Promise<string> {
  for (let attempt = 0; attempt < 16; attempt++) {
    const code = generateInviteCode();
    const existing = await db.select({ id: users.id }).from(users).where(eq(users.inviteCode, code)).limit(1);
    if (existing.length === 0) return code;
  }
  throw new Error('Unable to generate a unique invite code');
}

/** 邀请链接：Telegram Mini App 直链，startapp 参数即邀请码 */
export function buildInviteLink(code: string, env: InviteEnv): string {
  const base = env.webappUrl.replace(/\/+$/, '');
  void base;
  return `https://t.me/${env.botUsername}?startapp=${encodeURIComponent(code)}`;
}

export function buildInviteOverview(user: Pick<UserRow, 'inviteCode'>, stats: InviteStats, env: InviteEnv): InviteOverview {
  return {
    code: user.inviteCode,
    link: buildInviteLink(user.inviteCode, env),
    qrUrl: API_PATHS.inviteQr,
    stats,
  };
}

interface EventInput {
  type: string;
  inviteCode?: string | null;
  userId?: string | null;
  inviterId?: string | null;
  channel: InviteChannel;
  meta?: Record<string, unknown> | null;
}

async function recordEvent(db: Db, event: EventInput): Promise<void> {
  await db.insert(inviteEvents).values({
    type: event.type,
    inviteCode: event.inviteCode ?? null,
    userId: event.userId ?? null,
    inviterId: event.inviterId ?? null,
    channel: event.channel,
    meta: event.meta ?? null,
  });
}

async function reject(
  db: Db,
  input: {
    type: 'bind_rejected' | 'bind_ignored';
    reason: string;
    inviteCode: string | null;
    invitee: UserRow;
    inviterId?: string | null;
    channel: InviteChannel;
  },
): Promise<InviteBindingResult> {
  await recordEvent(db, {
    type: input.type,
    inviteCode: input.inviteCode,
    userId: input.invitee.id,
    inviterId: input.inviterId ?? null,
    channel: input.channel,
    meta: { reason: input.reason },
  });
  return {
    status: input.type === 'bind_ignored' ? 'ignored' : 'rejected',
    reason: input.reason as InviteBindingResult['reason'],
  };
}

/** 沿邀请链向上追溯，判断给 invitee 绑定 inviter 是否形成环 */
export async function wouldCreateCycle(db: Db, inviteeId: string, inviterId: string): Promise<boolean> {
  let cursor: string | null = inviterId;
  let depth = 0;
  while (cursor && depth < 1000) {
    if (cursor === inviteeId) return true;
    const [row] = await db.select({ invitedBy: users.invitedBy }).from(users).where(eq(users.id, cursor)).limit(1);
    cursor = row?.invitedBy ?? null;
    depth++;
  }
  return false;
}

class AlreadyBoundSignal extends Error {
  constructor() {
    super('already_bound');
  }
}

export const GROWTH_ATTRIBUTION_FLAG = 'v05.growth_attribution';

/**
 * 解析邀请引用：开关打开时支持 `<邀请码>--<细分渠道>`（V0.5 增长归因），
 * 关闭时与旧行为完全一致（整串必须是邀请码）。
 * 邀请码非法时保留原串交给下游返回 INVITE_NOT_FOUND，不改变任何既有拒绝语义。
 */
/**
 * Telegram initData 的 chat_type → 细分渠道。直链打开时 Telegram 会带上「在哪种会话里点开」：
 * sender / private → dm，group / supergroup → group，channel → channel。
 * 这比分享按钮上写死的 `--dm` 后缀更接近真实获客场景（例如被转发到群后在群里点开）。
 */
export function shareChannelFromChatType(chatType: unknown): string | null {
  switch (chatType) {
    case 'sender':
    case 'private':
      return 'dm';
    case 'group':
    case 'supergroup':
      return 'group';
    case 'channel':
      return 'channel';
    default:
      return null;
  }
}

export async function resolveInviteRef(
  db: Db,
  rawRef: unknown,
  chatType?: string | null,
): Promise<{ raw: unknown; shareChannel: string | null }> {
  if (!rawRef || typeof rawRef !== 'string' || !(await isFlagOn(db, GROWTH_ATTRIBUTION_FLAG))) {
    return { raw: rawRef, shareChannel: null };
  }
  const parsed = parseStartParam(rawRef);
  // 优先用 Telegram 提供的真实会话类型；拿不到时退回链接里的 `--渠道` 后缀
  const fromChat = shareChannelFromChatType(chatType);
  return { raw: parsed.code ?? rawRef, shareChannel: fromChat ?? parsed.shareChannel };
}

/**
 * 首次有效邀请绑定（服务层校验 + 数据库触发器双保险）。
 *
 * - 缺失 / 格式错误 / 不存在：ignored（不报错，正常注册）
 * - 自邀（含同一 telegram_id 的防御性校验）：rejected INVITE_SELF_NOT_ALLOWED
 * - 已绑定过：rejected INVITE_ALREADY_BOUND（首绑不可改）
 * - A→B→A 循环：rejected INVITE_CYCLE_DETECTED
 * - 成功：事务内更新 users.invited_by + 写入 invite_bindings / invite_events / audit_logs，
 *   并在邀请人开启 notify_opt_in 时写入站内通知（绝不发外部私信）。
 */
/**
 * 首屏邀请人预览（G05）：只取昵称首字 + 邀请码，不返回 telegram_id / username。
 * 找不到邀请人时返回 null（前端整块不显示）。
 */
export async function buildInviterPreview(
  db: Db,
  inviterUserId: string,
): Promise<{ nameInitial: string; code: string } | null> {
  const [row] = await db
    .select({ firstName: users.firstName, nickname: users.nickname, username: users.username, inviteCode: users.inviteCode })
    .from(users)
    .where(eq(users.id, inviterUserId))
    .limit(1);
  if (!row) return null;
  const name = (row.nickname ?? row.firstName ?? row.username ?? '').trim();
  return { nameInitial: name.slice(0, 1), code: row.inviteCode };
}

export async function attemptBindInvite(
  db: Db,
  invitee: UserRow,
  rawRef: unknown,
  channelInput?: unknown,
  ip?: string | null,
  chatType?: string | null,
): Promise<InviteBindingResult> {
  const channel = resolveChannel(channelInput, 'telegram');
  if (rawRef === undefined || rawRef === null || rawRef === '') {
    return { status: 'ignored' };
  }

  const ref = await resolveInviteRef(db, rawRef, chatType);
  const shareChannel = ref.shareChannel;
  const code = normalizeInviteCode(ref.raw);
  if (!code) {
    return reject(db, {
      type: 'bind_ignored',
      reason: ERROR_CODES.INVITE_NOT_FOUND,
      inviteCode: null,
      invitee,
      channel,
    });
  }

  const [inviter] = await db.select().from(users).where(eq(users.inviteCode, code)).limit(1);
  if (!inviter) {
    return reject(db, {
      type: 'bind_ignored',
      reason: ERROR_CODES.INVITE_NOT_FOUND,
      inviteCode: code,
      invitee,
      channel,
    });
  }

  // 同一 Telegram 账号（telegram_id）换号也算重复；数据库唯一索引兜底，这里再做防御性拦截
  if (inviter.id === invitee.id || Number(inviter.telegramId) === Number(invitee.telegramId)) {
    return reject(db, {
      type: 'bind_rejected',
      reason: ERROR_CODES.INVITE_SELF_NOT_ALLOWED,
      inviteCode: code,
      invitee,
      inviterId: inviter.id,
      channel,
    });
  }

  if (invitee.invitedBy) {
    return reject(db, {
      type: 'bind_rejected',
      reason: ERROR_CODES.INVITE_ALREADY_BOUND,
      inviteCode: code,
      invitee,
      inviterId: inviter.id,
      channel,
    });
  }

  if (await wouldCreateCycle(db, invitee.id, inviter.id)) {
    return reject(db, {
      type: 'bind_rejected',
      reason: ERROR_CODES.INVITE_CYCLE_DETECTED,
      inviteCode: code,
      invitee,
      inviterId: inviter.id,
      channel,
    });
  }

  const now = new Date();
  try {
    await db.transaction(async (tx) => {
      const txDb = tx as unknown as Db;
      const updated = await tx
        .update(users)
        .set({ invitedBy: inviter.id, inviteBoundAt: now })
        .where(and(eq(users.id, invitee.id), isNull(users.invitedBy), eq(users.status, 'active')))
        .returning({ id: users.id });
      if (updated.length === 0) throw new AlreadyBoundSignal();

      await tx.insert(inviteBindings).values({
        inviteeId: invitee.id,
        inviterId: inviter.id,
        inviteCode: code,
        channel,
        shareChannel,
        createdAt: now,
      });

      await tx.insert(inviteEvents).values({
        type: 'invite_bound',
        inviteCode: code,
        userId: invitee.id,
        inviterId: inviter.id,
        channel,
        meta: { channel, shareChannel },
        createdAt: now,
      });

      await writeAudit(txDb, {
        actorType: 'user',
        actorId: invitee.id,
        actorLabel: displayNameForUser(invitee),
        action: 'invite.bound',
        targetType: 'user',
        targetId: invitee.id,
        meta: { inviterId: inviter.id, channel, shareChannel },
        ip: ip ?? null,
      });

      if (inviter.notifyOptIn && (await isNotificationAllowed(txDb, inviter.id, 'friend_joined'))) {
        await tx.insert(notifications).values({
          userId: inviter.id,
          type: 'friend_joined',
          data: {
            friendUserId: invitee.id,
            friendName: displayNameForUser(invitee),
            friendUsername: invitee.username ?? null,
            channel,
          },
          createdAt: now,
        });
      }

      await handleInviteBoundTx(txDb, invitee.id, now);
    });
  } catch (error) {
    if (error instanceof AlreadyBoundSignal) {
      return reject(db, {
        type: 'bind_rejected',
        reason: ERROR_CODES.INVITE_ALREADY_BOUND,
        inviteCode: code,
        invitee,
        inviterId: inviter.id,
        channel,
      });
    }
    const mapped = mapDbError(error);
    if (mapped) {
      const reason =
        mapped.code === ERROR_CODES.INVITE_SELF_NOT_ALLOWED ||
        mapped.code === ERROR_CODES.INVITE_CYCLE_DETECTED ||
        mapped.code === ERROR_CODES.INVITE_ALREADY_BOUND
          ? mapped.code
          : ERROR_CODES.INVITE_NOT_FOUND;
      return reject(db, {
        type: 'bind_rejected',
        reason,
        inviteCode: code,
        invitee,
        inviterId: inviter.id,
        channel,
      });
    }
    throw error;
  }

  // 埋点：绑定成功（失败只影响埋点本身，不影响绑定结果）
  await trackEvent(db, 'invite_bound', invitee.id, { channel, shareChannel });
  return { status: 'bound', inviterUserId: inviter.id };
}

export async function countInvitedFriends(db: Db, inviterId: string): Promise<InviteStats> {
  const [row] = await db
    .select({
      total: sql<number>`count(*)`.mapWith(Number),
      active: sql<number>`count(*) filter (where ${users.status} = 'active')`.mapWith(Number),
      banned: sql<number>`count(*) filter (where ${users.status} = 'banned')`.mapWith(Number),
      last7Days: sql<number>`count(*) filter (where coalesce(${users.inviteBoundAt}, ${users.createdAt}) >= now() - interval '7 days')`.mapWith(
        Number,
      ),
    })
    .from(users)
    .where(eq(users.invitedBy, inviterId));
  return {
    total: Number(row?.total ?? 0),
    active: Number(row?.active ?? 0),
    banned: Number(row?.banned ?? 0),
    last7Days: Number(row?.last7Days ?? 0),
  };
}

export async function getInviteOverview(db: Db, user: Pick<UserRow, 'id' | 'inviteCode'>, env: InviteEnv): Promise<InviteOverview> {
  const stats = await countInvitedFriends(db, user.id);
  return buildInviteOverview(user, stats, env);
}

export async function listInvitedFriends(
  db: Db,
  inviterId: string,
  page: number,
  pageSize: number,
): Promise<Paginated<InviteFriendItem>> {
  const [totalRow] = await db.select({ total: count() }).from(users).where(eq(users.invitedBy, inviterId));
  const cosmeticsOn = await isFlagOn(db, COSMETICS_FLAG);
  const statusMap = cosmeticsOn ? await loadEnabledCosmeticStatusMap(db) : new Map();
  const rows = await db
    .select({
      userId: users.id,
      nickname: users.nickname,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
      status: users.status,
      inviteBoundAt: users.inviteBoundAt,
      createdAt: users.createdAt,
      avatarCosmetic: users.avatarCosmetic,
      frameCosmetic: users.frameCosmetic,
      badgeCosmetic: users.badgeCosmetic,
      channel: inviteBindings.channel,
      joinedAt: sql<Date>`coalesce(${inviteBindings.createdAt}, ${users.inviteBoundAt}, ${users.createdAt})`,
    })
    .from(users)
    .leftJoin(inviteBindings, eq(inviteBindings.inviteeId, users.id))
    .where(eq(users.invitedBy, inviterId))
    .orderBy(sql`coalesce(${inviteBindings.createdAt}, ${users.inviteBoundAt}, ${users.createdAt}) desc`)
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const usable = await loadUsableMemberCosmetics(db, rows.map((row) => row.userId), statusMap);

  const items: InviteFriendItem[] = rows.map((row) => {
    const joined = row.joinedAt instanceof Date ? row.joinedAt : new Date(row.joinedAt ?? row.createdAt);
    return {
      userId: row.userId,
      displayName: displayNameForUser({
        id: row.userId,
        nickname: row.nickname,
        firstName: row.firstName,
        lastName: row.lastName,
        username: row.username,
      }),
      username: row.username,
      joinedAt: joined.toISOString(),
      status: row.status === 'banned' ? 'banned' : 'active',
      channel: row.channel ? normalizeChannel(row.channel) : 'unknown',
      cosmetics: cosmeticsOn
        ? effectiveEquipped(
            {
              avatarCosmetic: row.avatarCosmetic,
              frameCosmetic: row.frameCosmetic,
              badgeCosmetic: row.badgeCosmetic,
            },
            statusMap,
            usable.get(row.userId),
          )
        : { ...EMPTY_EQUIPPED },
    };
  });

  return { items, page, pageSize, total: Number(totalRow?.total ?? 0) };
}

/** 显式绑定接口：把 ignored / rejected 转成明确的 404 / 409 错误 */
export async function bindInviteByCode(
  db: Db,
  user: UserRow,
  rawCode: unknown,
  channelInput?: unknown,
  ip?: string | null,
): Promise<{ user: UserRow; binding: InviteBindingResult }> {
  if (user.status === 'banned') {
    throw new AppError(403, ERROR_CODES.USER_BANNED, 'User is banned');
  }
  const binding = await attemptBindInvite(db, user, rawCode, resolveChannel(channelInput, 'share_link'), ip);
  if (binding.status === 'ignored') {
    throw new AppError(404, ERROR_CODES.INVITE_NOT_FOUND, 'Invite code not found');
  }
  if (binding.status === 'rejected') {
    const code = binding.reason ?? ERROR_CODES.INVITE_NOT_FOUND;
    throw new AppError(409, code, 'Invite cannot be bound');
  }
  const [fresh] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
  return { user: fresh ?? user, binding };
}

export { toUserPublic };

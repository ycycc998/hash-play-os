import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, eq, gte, sql } from 'drizzle-orm';
import {
  thirdPartyApps,
  thirdPartyRounds,
  thirdPartyTickets,
  users,
  type Db,
  type ThirdPartyAppRow,
} from '@hash-play/database';
import { getDayStartUtc } from '@hash-play/point-engine';
import {
  ERROR_CODES,
  THIRD_PARTY_CALLBACK_TOLERANCE_SECONDS,
  THIRD_PARTY_DEFAULT_DAILY_HP_CAP,
  THIRD_PARTY_FLAG,
  THIRD_PARTY_LEDGER_REASON,
  THIRD_PARTY_ROUND_REWARD,
  THIRD_PARTY_TICKET_TTL_SECONDS,
  normalizeThirdPartyOrigin,
  thirdPartySignaturePayload,
  type AdminThirdPartyAppsResponse,
  type CreateThirdPartyAppRequest,
  type GameModule,
  type ThirdPartyApp,
  type ThirdPartyAppSecretResponse,
  type ThirdPartyCallbackFields,
  type ThirdPartyCallbackResponse,
  type ThirdPartyLaunchResponse,
  type ThirdPartyScope,
  type ThirdPartyTicketResponse,
  type UpdateThirdPartyAppRequest,
  type UpdateThirdPartyAppResponse,
  type ApproveThirdPartyAppResponse,
} from '@hash-play/shared-types';
import { AppError, mapDbError, parseOrThrow } from '../errors';
import { writeAudit } from '../lib/audit';
import { z } from 'zod';
import { assertFeatureEnabled, isFlagOn } from './features';
import { recordLedgerEntryTx } from './points';

/** M4-B21：第三方游戏接入。仅免费娱乐；不提供任何资金/扣分/转账接口；不向第三方透传会话 token / initData / telegramId。 */

const ADMIN_ACTOR = (admin: { id: string; username: string }) => ({
  actorType: 'admin' as const,
  actorId: admin.id,
  actorLabel: admin.username,
});

function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

/** 票据只存 sha256(ticket) 哈希；明文仅在签发响应中返回一次。 */
export function hashThirdPartyTicket(ticket: string): string {
  return sha256Hex(ticket);
}

function hexEqual(aHex: string, bHex: string): boolean {
  if (!/^[a-f0-9]+$/.test(aHex) || !/^[a-f0-9]+$/.test(bHex)) return false;
  const a = Buffer.from(aHex, 'hex');
  const b = Buffer.from(bHex, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

function isAppApproved(row: ThirdPartyAppRow): boolean {
  return !!(row.approvedAt && row.approvedBy);
}

/** 管理端/用户端共用视图：绝不包含 secret / secret_hash。 */
export function thirdPartyAppView(row: ThirdPartyAppRow): ThirdPartyApp {
  return {
    code: row.code,
    name: row.name,
    nameKey: row.nameKey,
    originUrl: row.originUrl,
    iconKey: row.iconKey,
    sortOrder: row.sortOrder,
    enabled: row.enabled,
    dailyHpCap: row.dailyHpCap,
    allowedScopes: row.allowedScopes as ThirdPartyScope[],
    approvedBy: row.approvedBy ?? null,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    createdBy: row.createdBy ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** 大厅条目 adapter：第三方应用映射为统一的 GameModule（provider=third_party, entry=ticket）。 */
export function thirdPartyGameModule(row: ThirdPartyAppRow): GameModule {
  return {
    code: row.code,
    name: row.name,
    nameKey: row.nameKey,
    enabled: true,
    rulesVersion: 1,
    sortOrder: row.sortOrder,
    rules: { derivation: 'third-party-callback-v1', options: [], summaryKey: 'games.thirdParty.rules' },
    provider: 'third_party',
    entry: 'ticket',
    category: 'third_party',
    badgeKey: 'games.badge.thirdParty',
    iconKey: row.iconKey,
  };
}

/** 大厅合并用：仅当 v10.third_party 生效（enabled + 已审批）且应用 enabled 且已审批（且 origin 在白名单内）时返回。 */
export async function listLobbyThirdPartyModules(db: Db, allowlist?: string[]): Promise<GameModule[]> {
  if (!(await isFlagOn(db, THIRD_PARTY_FLAG))) return [];
  const rows = await db
    .select()
    .from(thirdPartyApps)
    .where(eq(thirdPartyApps.enabled, true))
    .orderBy(thirdPartyApps.sortOrder, thirdPartyApps.code);
  return rows
    .filter(isAppApproved)
    .filter((row) => {
      if (allowlist === undefined) return true;
      const origin = normalizeThirdPartyOrigin(row.originUrl);
      return !!origin && allowlist.includes(origin);
    })
    .map(thirdPartyGameModule);
}

/** 用户端/回调共用门禁：应用存在且 enabled + 已审批 → origin 仍在白名单内。 */
function assertLaunchableApp(app: ThirdPartyAppRow | undefined, allowlist: string[]): ThirdPartyAppRow {
  if (!app || !app.enabled || !isAppApproved(app)) {
    throw new AppError(403, ERROR_CODES.THIRD_PARTY_NOT_ALLOWED, 'Third-party app is not available');
  }
  const origin = normalizeThirdPartyOrigin(app.originUrl);
  if (!origin || !allowlist.includes(origin)) {
    throw new AppError(403, ERROR_CODES.THIRD_PARTY_NOT_ALLOWED, 'Third-party app origin is not allowed');
  }
  return app;
}

async function findApp(db: Db, code: string): Promise<ThirdPartyAppRow | undefined> {
  const [app] = await db.select().from(thirdPartyApps).where(eq(thirdPartyApps.code, code));
  return app;
}

async function issueTicket(db: Db, allowlist: string[], code: string, userId: string) {
  await assertFeatureEnabled(db, THIRD_PARTY_FLAG);
  const app = assertLaunchableApp(await findApp(db, code), allowlist);
  const ticket = randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + THIRD_PARTY_TICKET_TTL_SECONDS * 1000);
  await db.insert(thirdPartyTickets).values({
    appCode: app.code,
    userId,
    nonce: hashThirdPartyTicket(ticket),
    expiresAt,
    createdAt: now,
  });
  return { app, ticket, expiresAt };
}

/** POST /api/third-party/apps/:code/ticket → 只返回 opaque ticket + 过期时间（无任何身份/会话信息）。 */
export async function createThirdPartyTicket(
  db: Db,
  allowlist: string[],
  code: string,
  userId: string,
): Promise<ThirdPartyTicketResponse> {
  const { app, ticket, expiresAt } = await issueTicket(db, allowlist, code, userId);
  return { appCode: app.code, ticket, expiresAt: expiresAt.toISOString() };
}

/** GET /api/third-party/apps/:code/launch → 前端 iframe 打开所需：白名单 origin + 一次性票据。 */
export async function thirdPartyLaunch(
  db: Db,
  allowlist: string[],
  code: string,
  userId: string,
): Promise<ThirdPartyLaunchResponse> {
  const { app, ticket, expiresAt } = await issueTicket(db, allowlist, code, userId);
  return {
    appCode: app.code,
    name: app.name,
    nameKey: app.nameKey,
    originUrl: app.originUrl,
    ticket,
    expiresAt: expiresAt.toISOString(),
  };
}

async function sumGrantedHpTx(tx: Db, appCode: string, userId: string, dayStart: Date): Promise<number> {
  const [row] = await tx
    .select({ total: sql<number>`coalesce(sum(${thirdPartyRounds.grantedHp}), 0)::int` })
    .from(thirdPartyRounds)
    .where(
      and(
        eq(thirdPartyRounds.appCode, appCode),
        eq(thirdPartyRounds.userId, userId),
        eq(thirdPartyRounds.status, 'granted'),
        gte(thirdPartyRounds.createdAt, dayStart),
      ),
    );
  return Number(row?.total ?? 0);
}

const callbackBodySchema = z
  .object({
    event: z.literal('session_completed'),
    ticket: z.string().min(16).max(128).regex(/^[A-Za-z0-9_-]+$/),
    gameRoundExternalId: z.string().min(1).max(128).regex(/^[A-Za-z0-9_.:-]+$/),
    idempotencyKey: z.string().min(8).max(128).regex(/^[A-Za-z0-9_.:-]+$/),
  })
  .strict();

export interface ThirdPartyCallbackHeaderValues {
  secret?: string;
  timestamp?: string;
  nonce?: string;
  signature?: string;
}

/**
 * POST /api/third-party/apps/:code/callback
 * - 先验密钥与签名，再判定应用状态：应用不存在与密钥错误同为 401，未认证请求无法分辨应用编码是否可用
 * - 用户行锁内复核 status='active'：被封禁 → 403 USER_BANNED，不记录、不发放、不消费票据
 * - HMAC 签名校验：sha256(secret) 与库内 secret_hash 恒定时间比较；timestamp 窗口 ±300s；nonce 防重放；
 *   signature = HMAC_SHA256(secret, `${timestamp}.${nonce}.${event}.${ticket}.${gameRoundExternalId}.${idempotencyKey}`)
 * - 仅允许 event='session_completed'（strict schema；任何扣分/转账/充值字段 → 400）
 * - 票据一次性：首次成功回调置 used_at；过期/已用/未知/跨应用 → 401
 * - 幂等：同 (app_code, idempotency_key) 重试返回 200 duplicate=true 不重复发奖；同 key 不同内容 → 409
 * - 发放：固定 1 HP / 2 XP，受 daily_hp_cap（同一用户同一应用每个自然日 UTC+7 的 HP 上限）约束；超限不发但 200 记录
 */
export async function handleThirdPartyCallback(
  db: Db,
  allowlist: string[],
  code: string,
  headers: ThirdPartyCallbackHeaderValues,
  rawBody: unknown,
): Promise<ThirdPartyCallbackResponse> {
  await assertFeatureEnabled(db, THIRD_PARTY_FLAG);
  const body = parseOrThrow(callbackBodySchema, rawBody) as ThirdPartyCallbackFields;

  const secret = headers.secret ?? '';
  const timestampRaw = headers.timestamp ?? '';
  const nonce = headers.nonce ?? '';
  const signature = headers.signature ?? '';
  const invalid = (message: string) => new AppError(401, ERROR_CODES.THIRD_PARTY_SIGNATURE_INVALID, message);

  if (
    !secret ||
    secret.length > 256 ||
    !/^[0-9]{1,12}$/.test(timestampRaw) ||
    !/^[A-Za-z0-9_-]{8,64}$/.test(nonce) ||
    !/^[a-f0-9]{64}$/.test(signature)
  ) {
    throw invalid('Invalid third-party signature');
  }

  const now = new Date();
  const timestamp = Number(timestampRaw);
  if (!Number.isSafeInteger(timestamp) || Math.abs(Math.floor(now.getTime() / 1000) - timestamp) > THIRD_PARTY_CALLBACK_TOLERANCE_SECONDS) {
    throw invalid('Third-party callback timestamp is outside the allowed window');
  }
  // 恒定时间比较 sha256(secret) 与库内 secret_hash（库内不存明文）
  const found = await findApp(db, code);
  if (!found || !hexEqual(sha256Hex(secret), found.secretHash)) throw invalid('Invalid third-party signature');
  const expected = createHmac('sha256', secret).update(thirdPartySignaturePayload(timestampRaw, nonce, body), 'utf8').digest('hex');
  if (!hexEqual(expected, signature)) throw invalid('Invalid third-party signature');

  // 认证通过后才返回应用状态类错误
  const app = assertLaunchableApp(found, allowlist);
  if (!app.allowedScopes.includes('session_completed')) {
    throw new AppError(403, ERROR_CODES.THIRD_PARTY_NOT_ALLOWED, 'Third-party app is not allowed to report this event');
  }

  const ticketHash = hashThirdPartyTicket(body.ticket);
  const settle = db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    // 锁定票据行：同一票据的并发回调串行化，保证一次性与幂等判定稳定
    const [ticket] = await txDb.select().from(thirdPartyTickets).where(eq(thirdPartyTickets.nonce, ticketHash)).for('update');
    if (!ticket || ticket.appCode !== app.code) throw invalid('Third-party ticket is invalid');

    // 幂等重试：先于 used_at 检查，确保重试返回 200 duplicate 且不重复发奖
    const [existing] = await txDb
      .select()
      .from(thirdPartyRounds)
      .where(and(eq(thirdPartyRounds.appCode, app.code), eq(thirdPartyRounds.idempotencyKey, body.idempotencyKey)));
    if (existing) {
      if (existing.ticketId !== ticket.id || existing.gameRoundExternalId !== body.gameRoundExternalId) {
        throw new AppError(409, ERROR_CODES.IDEMPOTENCY_CONFLICT, 'Idempotency key already used for another request');
      }
      return {
        accepted: true as const,
        event: 'session_completed' as const,
        duplicate: true,
        status: existing.status as 'granted' | 'capped',
        grantedHp: existing.grantedHp,
        grantedXp: existing.grantedXp,
        dailyHpCap: app.dailyHpCap,
        hpGrantedToday: await sumGrantedHpTx(txDb, app.code, ticket.userId, getDayStartUtc(now)),
      };
    }

    if (ticket.usedAt !== null) throw invalid('Third-party ticket has already been used');
    if (ticket.expiresAt.getTime() <= now.getTime()) throw invalid('Third-party ticket has expired');

    // nonce 防重放（应用维度唯一）；同一票据的合法重试已在上方幂等分支返回
    const [nonceReplay] = await txDb
      .select({ id: thirdPartyRounds.id })
      .from(thirdPartyRounds)
      .where(and(eq(thirdPartyRounds.appCode, app.code), eq(thirdPartyRounds.nonce, nonce)));
    if (nonceReplay) throw invalid('Third-party callback nonce has already been used');

    // 用户行锁：与既有账本/日限串行化一致
    const [user] = await txDb.select({ status: users.status }).from(users).where(eq(users.id, ticket.userId)).for('update');
    // 票据可能签发于封禁之前：锁内复核状态
    if (user?.status !== 'active') throw new AppError(403, ERROR_CODES.USER_BANNED, 'User is banned');
    const dayStart = getDayStartUtc(now);
    const hpGrantedToday = await sumGrantedHpTx(txDb, app.code, ticket.userId, dayStart);
    const canGrant =
      app.dailyHpCap >= THIRD_PARTY_ROUND_REWARD.hp &&
      hpGrantedToday + THIRD_PARTY_ROUND_REWARD.hp <= app.dailyHpCap;
    const status: 'granted' | 'capped' = canGrant ? 'granted' : 'capped';
    const grantedHp = canGrant ? THIRD_PARTY_ROUND_REWARD.hp : 0;
    const grantedXp = canGrant ? THIRD_PARTY_ROUND_REWARD.xp : 0;

    const [round] = await txDb
      .insert(thirdPartyRounds)
      .values({
        appCode: app.code,
        userId: ticket.userId,
        ticketId: ticket.id,
        gameRoundExternalId: body.gameRoundExternalId,
        idempotencyKey: body.idempotencyKey,
        nonce,
        status,
        grantedHp,
        grantedXp,
        createdAt: now,
      })
      .returning();
    if (canGrant) {
      await recordLedgerEntryTx(txDb, {
        userId: ticket.userId,
        currency: 'HP',
        delta: grantedHp,
        reason: THIRD_PARTY_LEDGER_REASON,
        refType: 'third_party_round',
        refId: round!.id,
        idempotencyKey: `third_party:${app.code}:${round!.id}:HP`,
        createdAt: now,
      });
      await recordLedgerEntryTx(txDb, {
        userId: ticket.userId,
        currency: 'XP',
        delta: grantedXp,
        reason: THIRD_PARTY_LEDGER_REASON,
        refType: 'third_party_round',
        refId: round!.id,
        idempotencyKey: `third_party:${app.code}:${round!.id}:XP`,
        createdAt: now,
      });
    }
    // 一次性票据：消费（仅首次成功回调；失败路径事务回滚不消费）
    await txDb.update(thirdPartyTickets).set({ usedAt: now }).where(eq(thirdPartyTickets.id, ticket.id));

    return {
      accepted: true as const,
      event: 'session_completed' as const,
      duplicate: false,
      status,
      grantedHp,
      grantedXp,
      dailyHpCap: app.dailyHpCap,
      hpGrantedToday: hpGrantedToday + grantedHp,
    };
  });
  // 不同票据并发使用同一 idempotencyKey / nonce 时，后到者撞唯一约束（事务已回滚）
  return settle.catch((error: unknown) => {
    throw mapDbError(error) ?? error;
  });
}

// ---------- 管理端（super_admin 写；全部角色可读；受 v10.third_party 门禁） ----------

function validateOrigin(originUrl: string, allowlist: string[]): string {
  const normalized = normalizeThirdPartyOrigin(originUrl);
  if (!normalized) throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'originUrl must be an https origin (https://host[:port])');
  if (!allowlist.includes(normalized)) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'originUrl is not in the third-party origin allowlist');
  }
  return normalized;
}

export async function listThirdPartyApps(db: Db): Promise<AdminThirdPartyAppsResponse> {
  const rows = await db.select().from(thirdPartyApps).orderBy(thirdPartyApps.sortOrder, thirdPartyApps.code);
  return { items: rows.map(thirdPartyAppView) };
}

export async function createThirdPartyApp(
  db: Db,
  admin: { id: string; username: string },
  allowlist: string[],
  body: CreateThirdPartyAppRequest,
): Promise<ThirdPartyAppSecretResponse> {
  const originUrl = validateOrigin(body.originUrl, allowlist);
  const [existing] = await db.select({ code: thirdPartyApps.code }).from(thirdPartyApps).where(eq(thirdPartyApps.code, body.code));
  if (existing) throw new AppError(409, ERROR_CODES.BAD_REQUEST, 'Third-party app code already exists');
  const secret = randomBytes(32).toString('hex');
  const now = new Date();
  const view = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [row] = await txDb
      .insert(thirdPartyApps)
      .values({
        code: body.code,
        name: body.name,
        nameKey: body.nameKey ?? `thirdParty.${body.code}.name`,
        originUrl,
        secretHash: sha256Hex(secret),
        iconKey: body.iconKey ?? 'third_party',
        sortOrder: body.sortOrder ?? 100,
        enabled: false,
        dailyHpCap: body.dailyHpCap ?? THIRD_PARTY_DEFAULT_DAILY_HP_CAP,
        allowedScopes: body.allowedScopes ?? ['session_completed'],
        createdBy: admin.id,
        approvedBy: null,
        approvedAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    const created = thirdPartyAppView(row!);
    await writeAudit(txDb, {
      ...ADMIN_ACTOR(admin),
      action: 'admin.third_party.created',
      targetType: 'third_party_app',
      targetId: created.code,
      // 审计绝不记录 secret 明文 / 哈希
      meta: { name: created.name, originUrl: created.originUrl, iconKey: created.iconKey, sortOrder: created.sortOrder, dailyHpCap: created.dailyHpCap, allowedScopes: created.allowedScopes },
    });
    return created;
  });
  return { app: view, secret };
}

export async function updateThirdPartyApp(
  db: Db,
  admin: { id: string; username: string; role: string },
  allowlist: string[],
  code: string,
  body: UpdateThirdPartyAppRequest,
): Promise<UpdateThirdPartyAppResponse> {
  const [before] = await db.select().from(thirdPartyApps).where(eq(thirdPartyApps.code, code));
  if (!before) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Third-party app not found');
  const updates: Partial<typeof thirdPartyApps.$inferInsert> = { updatedAt: new Date() };
  if (body.name !== undefined) updates.name = body.name;
  if (body.originUrl !== undefined) updates.originUrl = validateOrigin(body.originUrl, allowlist);
  if (body.iconKey !== undefined) updates.iconKey = body.iconKey;
  if (body.sortOrder !== undefined) updates.sortOrder = body.sortOrder;
  if (body.dailyHpCap !== undefined) updates.dailyHpCap = body.dailyHpCap;
  if (body.allowedScopes !== undefined) updates.allowedScopes = body.allowedScopes;
  if (body.enabled !== undefined) {
    const changesOrigin = updates.originUrl !== undefined && updates.originUrl !== before.originUrl;
    if (body.enabled && (changesOrigin || !isAppApproved(before))) {
      await writeAudit(db, {
        ...ADMIN_ACTOR(admin),
        action: 'admin.third_party.write_denied',
        targetType: 'third_party_app',
        targetId: code,
        meta: { role: admin.role, reason: 'THIRD_PARTY_APP_APPROVAL_REQUIRED', requested: { enabled: true } },
      });
      throw new AppError(403, ERROR_CODES.THIRD_PARTY_NOT_ALLOWED, 'Third-party app approval required before enabling');
    }
    updates.enabled = body.enabled;
  }
  let rotatedSecret: string | undefined;
  const viewAfter = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    // 锁行后判定域名是否变化，避免与并发审批交错
    const [current] = await txDb.select().from(thirdPartyApps).where(eq(thirdPartyApps.code, code)).for('update');
    // 批准是针对具体域名的：改域名即清除批准并停用，须重新审批后才能启用
    const originChanged = updates.originUrl !== undefined && updates.originUrl !== current!.originUrl;
    const revoked = originChanged && (isAppApproved(current!) || current!.enabled);
    if (originChanged) {
      // 旧域名一方持有旧密钥：同时轮换，旧密钥立即失效
      rotatedSecret = randomBytes(32).toString('hex');
      Object.assign(updates, { approvedBy: null, approvedAt: null, enabled: false, secretHash: sha256Hex(rotatedSecret) });
    }
    const [after] = await txDb.update(thirdPartyApps).set(updates).where(eq(thirdPartyApps.code, code)).returning();
    const next = thirdPartyAppView(after!);
    if (originChanged) {
      await writeAudit(txDb, {
        ...ADMIN_ACTOR(admin),
        action: 'admin.third_party.secret_rotated',
        targetType: 'third_party_app',
        targetId: code,
        // 只记轮换事实，绝不记录 secret 明文或哈希
        meta: { rotatedAt: next.updatedAt, reason: 'ORIGIN_CHANGED' },
      });
    }
    if (revoked) {
      await writeAudit(txDb, {
        ...ADMIN_ACTOR(admin),
        action: 'admin.third_party.approval_revoked',
        targetType: 'third_party_app',
        targetId: code,
        meta: {
          reason: 'ORIGIN_CHANGED',
          previousOriginUrl: current!.originUrl,
          originUrl: next.originUrl,
          previousApprovedBy: current!.approvedBy,
          previousApprovedAt: current!.approvedAt?.toISOString() ?? null,
          wasEnabled: current!.enabled,
        },
      });
    }
    await writeAudit(txDb, {
      ...ADMIN_ACTOR(admin),
      action: 'admin.third_party.updated',
      targetType: 'third_party_app',
      targetId: code,
      meta: { before: thirdPartyAppView(before), after: next },
    });
    return next;
  });
  return { app: viewAfter, ...(rotatedSecret ? { secret: rotatedSecret } : {}) };
}

export async function approveThirdPartyApp(
  db: Db,
  admin: { id: string; username: string },
  code: string,
): Promise<ApproveThirdPartyAppResponse> {
  const [before] = await db.select().from(thirdPartyApps).where(eq(thirdPartyApps.code, code));
  if (!before) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Third-party app not found');
  const now = new Date();
  const view = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [after] = await txDb
      .update(thirdPartyApps)
      .set({ approvedBy: admin.id, approvedAt: now, updatedAt: now })
      .where(eq(thirdPartyApps.code, code))
      .returning();
    const next = thirdPartyAppView(after!);
    await writeAudit(txDb, {
      ...ADMIN_ACTOR(admin),
      action: 'admin.third_party.approved',
      targetType: 'third_party_app',
      targetId: code,
      // 审批不自动启用：enabled 保持原值（新建默认 false）
      meta: { approvedBy: admin.id, approvedAt: next.approvedAt, previouslyApproved: !!before.approvedAt, enabled: next.enabled },
    });
    return next;
  });
  return { app: view };
}

export async function rotateThirdPartyAppSecret(
  db: Db,
  admin: { id: string; username: string },
  code: string,
): Promise<ThirdPartyAppSecretResponse> {
  const [before] = await db.select().from(thirdPartyApps).where(eq(thirdPartyApps.code, code));
  if (!before) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Third-party app not found');
  const secret = randomBytes(32).toString('hex');
  const now = new Date();
  const view = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [after] = await txDb
      .update(thirdPartyApps)
      .set({ secretHash: sha256Hex(secret), updatedAt: now })
      .where(eq(thirdPartyApps.code, code))
      .returning();
    await writeAudit(txDb, {
      ...ADMIN_ACTOR(admin),
      action: 'admin.third_party.secret_rotated',
      targetType: 'third_party_app',
      targetId: code,
      // 只记轮换事实，绝不记录 secret 明文或哈希
      meta: { rotatedAt: now.toISOString() },
    });
    return thirdPartyAppView(after!);
  });
  return { app: view, secret };
}


import { and, count, eq, inArray } from 'drizzle-orm';
import {
  cosmeticItems,
  userCosmetics,
  users,
  type CosmeticItemRow,
  type Db,
} from '@hash-play/database';
import {
  COSMETIC_TYPES,
  ERROR_CODES,
  isCosmeticAssetKey,
  type AdminCosmeticItem,
  type AdminCosmeticResponse,
  type AdminGrantCosmeticResponse,
  type CosmeticCatalogItem,
  type CosmeticType,
  type CosmeticsResponse,
  type EquippedCosmetics,
  type OwnedCosmeticItem,
  type UpdateCosmeticsRequest,
  type UpdateCosmeticsResponse,
} from '@hash-play/shared-types';
import { AppError, validationError } from '../errors';
import { writeAudit } from '../lib/audit';
import { assertFeatureEnabled, isFlagOn } from './features';
import { usersWithPerk } from './membership';

export const COSMETICS_FLAG = 'v04.cosmetics';
export const EMPTY_EQUIPPED: EquippedCosmetics = { avatar: null, frame: null, badge: null };

type ItemStatus = { type: string; enabled: boolean; memberOnly: boolean };
type EquippedSource = {
  id: string;
  avatarCosmetic: string | null;
  frameCosmetic: string | null;
  badgeCosmetic: string | null;
};

export function effectiveEquipped(
  user: Omit<EquippedSource, 'id'>,
  itemMap: Map<string, ItemStatus>,
  /** 该用户可用的会员专属装饰（见 loadUsableMemberCosmetics）；缺省即全部回退 */
  usableMemberCodes?: ReadonlySet<string>,
): EquippedCosmetics {
  const pick = (slot: CosmeticType, code: string | null): string | null => {
    if (!code) return null;
    const item = itemMap.get(code);
    // 未找到 / 类型不符 / 已禁用：回退默认（null），但不修改用户已选键
    if (!item || !item.enabled || item.type !== slot) return null;
    // 会员到期后回退默认，用户的选择保留在库里，续期即恢复
    return !item.memberOnly || usableMemberCodes?.has(code) ? code : null;
  };
  return {
    avatar: pick('avatar', user.avatarCosmetic ?? null),
    frame: pick('frame', user.frameCosmetic ?? null),
    badge: pick('badge', user.badgeCosmetic ?? null),
  };
}

/** 每个用户可用的会员专属装饰：单独获得过，或当前持有 exclusiveCosmetics 权益。 */
export async function loadUsableMemberCosmetics(
  db: Db,
  userIds: string[],
  itemMap: Map<string, ItemStatus>,
): Promise<Map<string, Set<string>>> {
  const codes = [...itemMap].filter(([, item]) => item.memberOnly).map(([code]) => code);
  const usable = new Map<string, Set<string>>();
  if (codes.length === 0 || userIds.length === 0) return usable;
  const owned = await db
    .select()
    .from(userCosmetics)
    .where(and(inArray(userCosmetics.userId, userIds), inArray(userCosmetics.cosmeticCode, codes)));
  for (const row of owned) usable.set(row.userId, (usable.get(row.userId) ?? new Set()).add(row.cosmeticCode));
  for (const userId of await usersWithPerk(db, userIds, 'exclusiveCosmetics')) usable.set(userId, new Set(codes));
  return usable;
}

async function loadItemStatusMap(db: Db): Promise<Map<string, ItemStatus>> {
  const rows = await db.select({ code: cosmeticItems.code, type: cosmeticItems.type, enabled: cosmeticItems.enabled, memberOnly: cosmeticItems.memberOnly }).from(cosmeticItems);
  return new Map(rows.map((r) => [r.code, { type: r.type, enabled: r.enabled, memberOnly: r.memberOnly }]));
}

/** 本人当前有效佩戴（flag 关闭时一律全 null，不暴露未开放能力）。 */
export async function getUserEquipped(db: Db, user: EquippedSource): Promise<EquippedCosmetics> {
  if (!(await isFlagOn(db, COSMETICS_FLAG))) return { ...EMPTY_EQUIPPED };
  const codes = [user.avatarCosmetic, user.frameCosmetic, user.badgeCosmetic].filter(
    (c): c is string => typeof c === 'string' && c.length > 0,
  );
  if (codes.length === 0) return { ...EMPTY_EQUIPPED };
  const rows = await db
    .select({ code: cosmeticItems.code, type: cosmeticItems.type, enabled: cosmeticItems.enabled, memberOnly: cosmeticItems.memberOnly })
    .from(cosmeticItems)
    .where(inArray(cosmeticItems.code, codes));
  const itemMap = new Map(rows.map((r) => [r.code, { type: r.type, enabled: r.enabled, memberOnly: r.memberOnly }]));
  const usable = await loadUsableMemberCosmetics(db, [user.id], itemMap);
  return effectiveEquipped(user, itemMap, usable.get(user.id));
}

export async function loadEnabledCosmeticStatusMap(db: Db): Promise<Map<string, ItemStatus>> {
  return loadItemStatusMap(db);
}

function toCosmeticItem(row: CosmeticItemRow) {
  return {
    code: row.code,
    type: row.type as CosmeticType,
    name: row.name,
    nameKey: row.nameKey,
    assetKey: row.assetKey,
    enabled: row.enabled,
    sortOrder: row.sortOrder,
    memberOnly: row.memberOnly,
  };
}

export async function listUserCosmetics(db: Db, userId: string): Promise<CosmeticsResponse> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');

  const allItems = await db
    .select()
    .from(cosmeticItems)
    .orderBy(cosmeticItems.sortOrder, cosmeticItems.code);
  const ownedRows = await db
    .select()
    .from(userCosmetics)
    .where(eq(userCosmetics.userId, userId))
    .orderBy(userCosmetics.acquiredAt, userCosmetics.cosmeticCode);
  const ownedSet = new Set(ownedRows.map((r) => r.cosmeticCode));
  const itemByCode = new Map(allItems.map((r) => [r.code, r]));
  const statusMap = new Map(allItems.map((r) => [r.code, { type: r.type, enabled: r.enabled, memberOnly: r.memberOnly }]));
  const usable = (await loadUsableMemberCosmetics(db, [userId], statusMap)).get(userId);

  const catalog: CosmeticCatalogItem[] = allItems
    // 用不了的会员专属装饰不下发：用户端不出现锁定态或引导购买
    .filter((r) => r.enabled && (!r.memberOnly || usable?.has(r.code)))
    .map((r) => ({ ...toCosmeticItem(r), owned: ownedSet.has(r.code) }));

  const owned: OwnedCosmeticItem[] = ownedRows.flatMap((row) => {
    const item = itemByCode.get(row.cosmeticCode);
    return item ? [{ ...toCosmeticItem(item), acquiredAt: row.acquiredAt.toISOString() }] : [];
  });

  return {
    catalog,
    owned,
    equipped: effectiveEquipped(user, statusMap, usable),
  };
}

export async function updateUserCosmetics(
  db: Db,
  userId: string,
  input: UpdateCosmeticsRequest,
): Promise<UpdateCosmeticsResponse> {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    await assertFeatureEnabled(txDb, COSMETICS_FLAG, true);
    const [user] = await txDb.select().from(users).where(eq(users.id, userId)).for('update');
    if (!user) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');

    const patch: Partial<typeof users.$inferInsert> = {};
    const columnFor: Record<CosmeticType, 'avatarCosmetic' | 'frameCosmetic' | 'badgeCosmetic'> = {
      avatar: 'avatarCosmetic',
      frame: 'frameCosmetic',
      badge: 'badgeCosmetic',
    };

    for (const slot of COSMETIC_TYPES) {
      if (!(slot in input)) continue;
      const value = input[slot];
      if (value === undefined) continue;
      if (value === null) {
        patch[columnFor[slot]] = null;
        continue;
      }
      const code = value;
      if (typeof code !== 'string' || !/^[a-z0-9_]{1,64}$/.test(code)) {
        throw validationError(`Invalid ${slot} cosmetic code`);
      }
      const [item] = await txDb
        .select()
        .from(cosmeticItems)
        .where(eq(cosmeticItems.code, code))
        .limit(1);
      if (!item) throw new AppError(404, ERROR_CODES.COSMETIC_NOT_FOUND, 'Cosmetic not found');
      if (item.type !== slot) throw validationError(`Cosmetic type must be ${slot}`);
      if (!isCosmeticAssetKey(item.type as CosmeticType, item.assetKey)) {
        throw validationError('Cosmetic asset key is not in the built-in whitelist');
      }
      if (!item.enabled) throw validationError('Cosmetic is disabled');

      const [owned] = await txDb
        .select({ cosmeticCode: userCosmetics.cosmeticCode })
        .from(userCosmetics)
        .where(
          and(
            eq(userCosmetics.userId, userId),
            eq(userCosmetics.cosmeticCode, code),
          ),
        )
        .limit(1);
      const memberAccess = !owned && item.memberOnly && (await usersWithPerk(txDb, [userId], 'exclusiveCosmetics')).has(userId);
      if (!owned && !memberAccess) throw new AppError(403, ERROR_CODES.COSMETIC_NOT_OWNED, 'Cosmetic is not owned');
      patch[columnFor[slot]] = code;
    }

    if (Object.keys(patch).length === 0) throw validationError('At least one cosmetic slot is required');
    const [updated] = await txDb.update(users).set(patch).where(eq(users.id, userId)).returning();
    const statusMap = await loadItemStatusMap(txDb);
    const usable = await loadUsableMemberCosmetics(txDb, [userId], statusMap);
    return { equipped: effectiveEquipped(updated!, statusMap, usable.get(userId)) };
  });
}

// ---------- 管理后台 ----------

async function ownedCounts(db: Db): Promise<Map<string, number>> {
  const rows = await db
    .select({ code: userCosmetics.cosmeticCode, n: count() })
    .from(userCosmetics)
    .groupBy(userCosmetics.cosmeticCode);
  return new Map(rows.map((r) => [r.code, Number(r.n ?? 0)]));
}

function toAdminCosmeticItem(row: CosmeticItemRow, ownedCount: number): AdminCosmeticItem {
  return { ...toCosmeticItem(row), ownedCount };
}

export async function listAdminCosmetics(db: Db): Promise<AdminCosmeticItem[]> {
  const items = await db
    .select()
    .from(cosmeticItems)
    .orderBy(cosmeticItems.sortOrder, cosmeticItems.code);
  const counts = await ownedCounts(db);
  return items.map((row) => toAdminCosmeticItem(row, counts.get(row.code) ?? 0));
}

export async function createAdminCosmetic(
  db: Db,
  input: {
    admin: { id: string; username: string };
    code: string;
    type: CosmeticType;
    name: string;
    nameKey: string;
    assetKey: string;
    enabled: boolean;
    sortOrder: number;
    memberOnly?: boolean;
    ip?: string | null;
  },
): Promise<AdminCosmeticResponse> {
  if (!isCosmeticAssetKey(input.type, input.assetKey)) {
    throw validationError('assetKey is not in the built-in whitelist for this type');
  }
  const created = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [existing] = await txDb
      .select({ code: cosmeticItems.code })
      .from(cosmeticItems)
      .where(eq(cosmeticItems.code, input.code))
      .limit(1);
    if (existing) {
      throw new AppError(409, ERROR_CODES.COSMETIC_ALREADY_EXISTS, 'Cosmetic already exists');
    }
    const [row] = await txDb
      .insert(cosmeticItems)
      .values({
        code: input.code,
        type: input.type,
        name: input.name,
        nameKey: input.nameKey,
        assetKey: input.assetKey,
        enabled: input.enabled,
        sortOrder: input.sortOrder,
        memberOnly: input.memberOnly ?? false,
      })
      .returning();
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.cosmetic.created',
      targetType: 'cosmetic',
      targetId: input.code,
      meta: { type: input.type, assetKey: input.assetKey, enabled: input.enabled, memberOnly: input.memberOnly ?? false },
      ip: input.ip ?? null,
    });
    return row!;
  });
  return { item: toAdminCosmeticItem(created, 0) };
}

export async function updateAdminCosmeticEnabled(
  db: Db,
  input: { admin: { id: string; username: string }; code: string; enabled?: boolean; memberOnly?: boolean; ip?: string | null },
): Promise<AdminCosmeticResponse> {
  const updated = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [existing] = await txDb
      .select()
      .from(cosmeticItems)
      .where(eq(cosmeticItems.code, input.code))
      .limit(1);
    if (!existing) throw new AppError(404, ERROR_CODES.COSMETIC_NOT_FOUND, 'Cosmetic not found');
    const [row] = await txDb
      .update(cosmeticItems)
      .set({ enabled: input.enabled ?? existing.enabled, memberOnly: input.memberOnly ?? existing.memberOnly })
      .where(eq(cosmeticItems.code, input.code))
      .returning();
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.cosmetic.updated',
      targetType: 'cosmetic',
      targetId: input.code,
      meta: { from: existing.enabled, to: row!.enabled, memberOnlyFrom: existing.memberOnly, memberOnlyTo: row!.memberOnly },
      ip: input.ip ?? null,
    });
    return row!;
  });
  const [countRow] = await db
    .select({ n: count() })
    .from(userCosmetics)
    .where(eq(userCosmetics.cosmeticCode, input.code));
  return { item: toAdminCosmeticItem(updated, Number(countRow?.n ?? 0)) };
}

export async function grantCosmeticToUser(
  db: Db,
  input: {
    admin: { id: string; username: string };
    userId: string;
    cosmeticCode: string;
    ip?: string | null;
  },
): Promise<AdminGrantCosmeticResponse> {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [user] = await txDb
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, input.userId))
      .limit(1);
    if (!user) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');
    const [item] = await txDb
      .select()
      .from(cosmeticItems)
      .where(eq(cosmeticItems.code, input.cosmeticCode))
      .limit(1);
    if (!item) throw new AppError(404, ERROR_CODES.COSMETIC_NOT_FOUND, 'Cosmetic not found');

    const inserted = await txDb
      .insert(userCosmetics)
      .values({ userId: input.userId, cosmeticCode: input.cosmeticCode, acquiredAt: new Date() })
      .onConflictDoNothing({ target: [userCosmetics.userId, userCosmetics.cosmeticCode] })
      .returning({ cosmeticCode: userCosmetics.cosmeticCode });
    const granted = inserted.length > 0;

    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.user.cosmetic_granted',
      targetType: 'user',
      targetId: input.userId,
      meta: { cosmeticCode: input.cosmeticCode, granted },
      ip: input.ip ?? null,
    });
    return { userId: input.userId, cosmeticCode: input.cosmeticCode, granted };
  });
}

export function parseCosmeticType(value: unknown): CosmeticType | null {
  return typeof value === 'string' && (COSMETIC_TYPES as readonly string[]).includes(value)
    ? (value as CosmeticType)
    : null;
}


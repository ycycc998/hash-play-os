import { asc, count, eq } from 'drizzle-orm';
import {
  achievementDefinitions,
  cosmeticItems,
  stageDefinitions,
  userAchievements,
  userCosmetics,
  userSeasonClaims,
  userStageProgress,
  type Db,
} from '@hash-play/database';
import {
  COSMETIC_TYPES,
  type CollectionAchievementItem,
  type CollectionCosmeticItem,
  type CollectionResponse,
  type CosmeticType,
} from '@hash-play/shared-types';

/**
 * V1.1 M5.3：收藏聚合（M5-B08），受 v11.collection 门禁（默认关闭）。
 * 只读聚合真实事实表：user_achievements（已解锁成就）、user_cosmetics（已拥有内置装饰）、
 * user_stage_progress（已通关关卡数）、user_season_claims（历史已领赛季任务计数）。
 * 不写库、不发奖励、不新增可交易物；响应零 telegramId / username / userId 等敏感字段。
 */
export const COLLECTION_FLAG = 'v11.collection';

const COSMETIC_TYPE_SET = new Set<string>(COSMETIC_TYPES);

function toCosmeticType(value: string): CosmeticType | null {
  return COSMETIC_TYPE_SET.has(value) ? (value as CosmeticType) : null;
}

export async function getCollection(db: Db, userId: string): Promise<CollectionResponse> {
  const [achDefs, achRows, cosCatalog, cosRows, stageDefs, stageRows, seasonClaimCountRows] = await Promise.all([
    db
      .select()
      .from(achievementDefinitions)
      .where(eq(achievementDefinitions.enabled, true))
      .orderBy(asc(achievementDefinitions.sortOrder), asc(achievementDefinitions.code)),
    db.select().from(userAchievements).where(eq(userAchievements.userId, userId)),
    db
      .select()
      .from(cosmeticItems)
      .where(eq(cosmeticItems.enabled, true))
      .orderBy(asc(cosmeticItems.sortOrder), asc(cosmeticItems.code)),
    db.select().from(userCosmetics).where(eq(userCosmetics.userId, userId)),
    db
      .select({ stageNo: stageDefinitions.stageNo })
      .from(stageDefinitions)
      .where(eq(stageDefinitions.enabled, true)),
    db
      .select({ stageNo: userStageProgress.stageNo, clearedAt: userStageProgress.clearedAt })
      .from(userStageProgress)
      .where(eq(userStageProgress.userId, userId)),
    db.select({ n: count() }).from(userSeasonClaims).where(eq(userSeasonClaims.userId, userId)),
  ]);

  const achByCode = new Map(achRows.map((row) => [row.achievementCode, row]));
  const achievementItems: CollectionAchievementItem[] = achDefs.map((def) => {
    const row = achByCode.get(def.code);
    const unlocked = row?.unlockedAt != null;
    return {
      code: def.code,
      nameKey: def.nameKey,
      unlocked,
      unlockedAt: unlocked && row?.unlockedAt ? row.unlockedAt.toISOString() : null,
    };
  });

  const ownedCodes = new Set(cosRows.map((row) => row.cosmeticCode));
  const cosmeticCollectionItems: CollectionCosmeticItem[] = [];
  for (const item of cosCatalog) {
    const type = toCosmeticType(item.type);
    if (!type) continue;
    // 会员专属是限时使用权，不计入收藏，除非单独获得过
    if (item.memberOnly && !ownedCodes.has(item.code)) continue;
    cosmeticCollectionItems.push({
      code: item.code,
      type,
      nameKey: item.nameKey,
      assetKey: item.assetKey,
      owned: ownedCodes.has(item.code),
    });
  }

  const enabledStageNos = new Set(stageDefs.map((row) => row.stageNo));
  const clearedCount = stageRows.filter((row) => row.clearedAt != null && enabledStageNos.has(row.stageNo)).length;

  return {
    achievements: {
      unlockedCount: achievementItems.filter((item) => item.unlocked).length,
      totalCount: achievementItems.length,
      items: achievementItems,
    },
    cosmetics: {
      ownedCount: cosmeticCollectionItems.filter((item) => item.owned).length,
      totalCount: cosmeticCollectionItems.length,
      items: cosmeticCollectionItems,
    },
    stages: { clearedCount, totalCount: enabledStageNos.size },
    seasons: { claimedTaskCount: Number(seasonClaimCountRows[0]?.n ?? 0) },
  };
}

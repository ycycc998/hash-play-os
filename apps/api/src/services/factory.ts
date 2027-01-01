import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  gameFactoryDrafts,
  gameModules,
  gameRuleVersions,
  type Db,
  type GameFactoryDraftRow,
} from '@hash-play/database';
import {
  ERROR_CODES,
  FACTORY_TEMPLATE_TYPES,
  type AdminGameFactoryDraftItem,
  type AdminGameFactoryDraftsResponse,
  type AdminGameFactoryPublishResponse,
  type FactoryDraftStatus,
  type FactoryRangeSplitMultiSegment,
  type FactoryTemplateType,
} from '@hash-play/shared-types';
import { AppError } from '../errors';
import { writeAudit } from '../lib/audit';
import { isFlagOn } from './features';
import type { AdminActor } from './points';

/** V1.0 M4-B16：游戏工厂配置器（白名单模板草稿/校验/发布；仅 super_admin 可发布）。 */
export const FACTORY_FLAG = 'v10.factory';
export const FACTORY_DERIVATION = 'hmac-sha256-first8-mod10000-v1';

const GAME_CODE_RE = /^[a-z][a-z0-9_]{2,31}$/;
const TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;
const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const SCRIPT_VALUE_RE = /[<>]|javascript:|__proto__|constructor|prototype|\bfunction\b|=>|<\/?\s*script/i;
export const SIMULATION_SAMPLES = 1000;

function configError(message: string): AppError {
  return new AppError(400, ERROR_CODES.FACTORY_CONFIG_INVALID, message);
}

/** 递归拒绝原型污染键/脚本样式字符串/过深嵌套（在任何模板校验之前执行）。 */
export function assertSafeFactoryJson(value: unknown, depth = 0): void {
  if (depth > 6) throw configError('Factory params nested too deeply');
  if (typeof value === 'string') {
    if (SCRIPT_VALUE_RE.test(value)) throw configError('Factory params contain forbidden script or prototype content');
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > 64) throw configError('Factory params array is too long');
    for (const item of value) assertSafeFactoryJson(item, depth + 1);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(key)) throw configError('Factory params contain forbidden prototype key');
      if (/[<>]/.test(key)) throw configError('Factory params contain forbidden key');
      assertSafeFactoryJson(child, depth + 1);
    }
  }
}

const commonParams = {
  nameKey: z.string().regex(KEY_RE).optional(),
  summaryKey: z.string().regex(KEY_RE).optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  version: z.number().int().min(1).max(1_000_000).optional(),
};
const tokenSchema = z.string().regex(TOKEN_RE);
const uniqueTokens = (items: string[]) => new Set(items).size === items.length;

const modBucketSchema = z
  .object({
    modulus: z.number().int().min(2).max(16),
    options: z.array(tokenSchema).min(2).max(16),
    ...commonParams,
  })
  .strict();
const rangeSplitSchema = z
  .object({
    boundaries: z.array(z.number().int().min(1).max(9999)).min(1).max(15),
    options: z.array(tokenSchema).min(2).max(16),
    ...commonParams,
  })
  .strict();
const wheelSectorSchema = z
  .object({
    sectors: z.array(tokenSchema).min(2).max(16),
    ...commonParams,
  })
  .strict();
const coinFlipSchema = z
  .object({
    options: z.array(tokenSchema).length(2),
    ...commonParams,
  })
  .strict();
// M5-B11：range_split 多区间变体（单选项可占多个互不相交半开区间 [start, end)；不引入权重/概率字段）
const rangeSegmentSchema = z
  .object({
    start: z.number().int().min(0).max(9999),
    end: z.number().int().min(1).max(10000),
    option: tokenSchema,
  })
  .strict();
const rangeSplitMultiSchema = z
  .object({
    options: z.array(tokenSchema).min(2).max(16),
    ranges: z.array(rangeSegmentSchema).min(2).max(32),
    ...commonParams,
  })
  .strict();

const createRequestSchema = z
  .object({
    gameCode: z.string(),
    templateType: z.enum(FACTORY_TEMPLATE_TYPES),
    params: z.unknown(),
  })
  .strict();

export interface ValidatedFactoryConfig {
  gameCode: string;
  templateType: FactoryTemplateType;
  params: Record<string, unknown>;
  options: string[];
  nameKey: string | undefined;
  summaryKey: string;
  sortOrder: number;
  version: number;
}

function parseParams(
  templateType: FactoryTemplateType,
  raw: unknown,
):
  | z.infer<typeof modBucketSchema>
  | z.infer<typeof rangeSplitSchema>
  | z.infer<typeof wheelSectorSchema>
  | z.infer<typeof coinFlipSchema>
  | z.infer<typeof rangeSplitMultiSchema> {
  const schema =
    templateType === 'mod_bucket'
      ? modBucketSchema
      : templateType === 'range_split'
        ? rangeSplitSchema
        : templateType === 'wheel_sector'
          ? wheelSectorSchema
          : templateType === 'range_split_multi'
            ? rangeSplitMultiSchema
            : coinFlipSchema;
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw configError(issue?.message ? `Invalid template params: ${issue.message}` : 'Invalid template params');
  }
  return parsed.data;
}

export interface FactoryOutcomeSpec {
  templateType: FactoryTemplateType;
  options: string[];
  boundaries?: number[];
  ranges?: FactoryRangeSplitMultiSegment[];
}

/**
 * 纯函数：按既有 derivation roll（0–9999）确定性求值白名单模板结果；roll 越界或区间未覆盖返回 null。
 * 不修改既有 4 种模板口径（mod_bucket/wheel_sector：roll % options.length；coin_flip：<5000 两面；
 * range_split：递增分割点）；range_split_multi：半开区间 [start, end) 命中即返回该段 option。
 */
export function factoryOutcomeFor(spec: FactoryOutcomeSpec, roll: number): string | null {
  if (!Number.isInteger(roll) || roll < 0 || roll > 9999) return null;
  const { templateType, options } = spec;
  if (templateType === 'mod_bucket') return options[roll % options.length]!;
  if (templateType === 'wheel_sector') return options[roll % options.length]!;
  if (templateType === 'coin_flip') return roll < 5000 ? options[0]! : options[1]!;
  if (templateType === 'range_split_multi') {
    const sorted = [...(spec.ranges ?? [])].sort((a, b) => a.start - b.start);
    for (const segment of sorted) {
      if (roll >= segment.start && roll < segment.end) return segment.option;
    }
    return null;
  }
  // range_split：boundaries 为递增分割点，roll < boundaries[0] 为 options[0]，以此类推
  const boundaries = spec.boundaries ?? [];
  let index = 0;
  for (const boundary of boundaries) {
    if (roll >= boundary) index += 1;
    else break;
  }
  return options[index] ?? null;
}

/**
 * 校验并规范化草稿配置：zod strict + 语义等分/递增检查 + 1000 样本边界模拟 + 全量覆盖校验。
 * 任何脚本/原型链键/非等分/非法字段均抛 400 FACTORY_CONFIG_INVALID。
 */
export function validateFactoryConfig(input: {
  gameCode: unknown;
  templateType: unknown;
  params: unknown;
}): ValidatedFactoryConfig {
  const top = createRequestSchema.safeParse(input);
  if (!top.success) {
    const issue = top.error.issues[0];
    throw configError(issue?.message ? `Invalid factory config: ${issue.message}` : 'Invalid factory config');
  }
  const { gameCode, templateType } = top.data;
  if (!GAME_CODE_RE.test(gameCode)) throw configError('Invalid gameCode (must match ^[a-z][a-z0-9_]{2,31}$)');
  if (!(FACTORY_TEMPLATE_TYPES as readonly string[]).includes(templateType)) {
    throw configError('Unsupported template type');
  }
  assertSafeFactoryJson(top.data.params);
  if (!top.data.params || typeof top.data.params !== 'object' || Array.isArray(top.data.params)) {
    throw configError('Template params must be an object');
  }
  const parsed = parseParams(templateType, top.data.params);

  let options: string[];
  let boundaries: number[] = [];
  let ranges: FactoryRangeSplitMultiSegment[] = [];
  let normalizedParams = parsed as unknown as Record<string, unknown>;
  if (templateType === 'mod_bucket') {
    const p = parsed as z.infer<typeof modBucketSchema>;
    if (p.options.length !== p.modulus) throw configError('mod_bucket options length must equal modulus');
    if (!uniqueTokens(p.options)) throw configError('options must be unique');
    options = p.options;
  } else if (templateType === 'range_split') {
    const p = parsed as z.infer<typeof rangeSplitSchema>;
    for (let i = 1; i < p.boundaries.length; i += 1) {
      if (p.boundaries[i]! <= p.boundaries[i - 1]!) throw configError('range_split boundaries must be strictly increasing');
    }
    if (p.options.length !== p.boundaries.length + 1) throw configError('range_split options length must equal boundaries length + 1');
    if (!uniqueTokens(p.options)) throw configError('options must be unique');
    options = p.options;
    boundaries = p.boundaries;
  } else if (templateType === 'wheel_sector') {
    const p = parsed as z.infer<typeof wheelSectorSchema>;
    if (!uniqueTokens(p.sectors)) throw configError('sectors must be unique');
    options = p.sectors;
  } else if (templateType === 'range_split_multi') {
    const p = parsed as z.infer<typeof rangeSplitMultiSchema>;
    if (!uniqueTokens(p.options)) throw configError('options must be unique');
    const sorted = [...p.ranges].sort((a, b) => a.start - b.start);
    for (const segment of sorted) {
      if (segment.start >= segment.end) throw configError('range_split_multi segment must satisfy start < end');
      if (!p.options.includes(segment.option)) {
        throw configError('range_split_multi segment option must be listed in options');
      }
    }
    // 全体区间必须无重叠、无空隙且精确覆盖 [0, 10000)
    let cursor = 0;
    for (const segment of sorted) {
      if (segment.start < cursor) throw configError('range_split_multi segments must not overlap');
      if (segment.start > cursor) throw configError('range_split_multi segments must cover 0-9999 without gaps');
      cursor = segment.end;
    }
    if (cursor !== 10000) throw configError('range_split_multi segments must cover 0-9999 without gaps');
    options = p.options;
    ranges = sorted.map((segment) => ({ start: segment.start, end: segment.end, option: segment.option }));
    // 规范化快照：区间按 start 升序存储，保证同一配置不同书写顺序得到一致快照
    normalizedParams = { ...p, ranges };
  } else {
    const p = parsed as z.infer<typeof coinFlipSchema>;
    if (!uniqueTokens(p.options)) throw configError('options must be unique');
    options = p.options;
  }

  // 1000 样本边界模拟：均匀采样 + 关键边界值
  const samples = new Set<number>([0, 1, 4999, 5000, 9999, ...boundaries, ...boundaries.map((b) => b - 1)]);
  for (let i = 0; i < SIMULATION_SAMPLES; i += 1) samples.add(Math.min(9999, Math.floor((i * 10000) / SIMULATION_SAMPLES)));
  const outcomeSpec: FactoryOutcomeSpec = { templateType, options, boundaries, ranges };
  const seen = new Set<string>();
  for (const roll of samples) {
    if (roll < 0 || roll > 9999) continue;
    const outcome = factoryOutcomeFor(outcomeSpec, roll);
    if (outcome === null || !options.includes(outcome)) {
      throw configError('Template simulation produced an invalid outcome');
    }
    seen.add(outcome);
  }
  // 覆盖校验：确保 0–9999 每一档都有可达 roll（拒绝不可达/空档模板）
  for (let roll = 0; roll <= 9999; roll += 1) {
    const outcome = factoryOutcomeFor(outcomeSpec, roll);
    if (outcome === null) throw configError('Template simulation produced an invalid outcome');
    seen.add(outcome);
  }
  for (const option of options) {
    if (!seen.has(option)) throw configError(`Template option ${option} is unreachable`);
  }

  const common = parsed as z.infer<typeof modBucketSchema>;
  const version = common.version ?? 1;
  const summaryKey = common.summaryKey ?? `games.${gameCode}.rules`;
  return {
    gameCode,
    templateType,
    params: normalizedParams,
    options,
    nameKey: common.nameKey,
    summaryKey,
    sortOrder: common.sortOrder ?? 100,
    version,
  };
}

export function buildFactoryRulesSnapshot(validated: ValidatedFactoryConfig): Record<string, unknown> {
  return {
    derivation: FACTORY_DERIVATION,
    templateType: validated.templateType,
    options: validated.options,
    summaryKey: validated.summaryKey,
    nameKey: validated.nameKey ?? `games.${validated.gameCode}.name`,
    templateParams: validated.params,
  };
}

export function toFactoryDraftItem(row: GameFactoryDraftRow): AdminGameFactoryDraftItem {
  return {
    id: row.id,
    gameCode: row.gameCode,
    templateType: row.templateType as FactoryTemplateType,
    params: (row.paramsJson ?? {}) as Record<string, unknown>,
    status: row.status as FactoryDraftStatus,
    createdBy: row.createdBy,
    approvedBy: row.approvedBy ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function assertFactoryOn(db: Db): Promise<void> {
  if (!(await isFlagOn(db, FACTORY_FLAG))) {
    throw new AppError(403, ERROR_CODES.FEATURE_DISABLED, 'Feature is disabled');
  }
}

export async function listFactoryDrafts(db: Db): Promise<AdminGameFactoryDraftsResponse> {
  await assertFactoryOn(db);
  const rows = await db
    .select()
    .from(gameFactoryDrafts)
    .orderBy(desc(gameFactoryDrafts.createdAt), desc(gameFactoryDrafts.id));
  return { items: rows.map(toFactoryDraftItem) };
}

export async function createFactoryDraft(
  db: Db,
  input: { admin: AdminActor; body: unknown; ip: string | null },
  now: Date = new Date(),
): Promise<AdminGameFactoryDraftItem> {
  await assertFactoryOn(db);
  const validated = validateFactoryConfig(input.body as { gameCode: unknown; templateType: unknown; params: unknown });
  const row = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [draft] = await txDb
      .insert(gameFactoryDrafts)
      .values({
        gameCode: validated.gameCode,
        templateType: validated.templateType,
        paramsJson: validated.params,
        status: 'draft',
        createdBy: input.admin.id,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.factory.draft_created',
      targetType: 'game_factory_draft',
      targetId: draft!.id,
      meta: { gameCode: validated.gameCode, templateType: validated.templateType, version: validated.version },
      ip: input.ip,
    });
    return draft!;
  });
  return toFactoryDraftItem(row);
}

export async function validateFactoryDraft(
  db: Db,
  input: { admin: AdminActor; draftId: string; ip: string | null },
  now: Date = new Date(),
): Promise<AdminGameFactoryDraftItem> {
  await assertFactoryOn(db);
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [draft] = await txDb
      .select()
      .from(gameFactoryDrafts)
      .where(eq(gameFactoryDrafts.id, input.draftId))
      .for('update');
    if (!draft) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Factory draft not found');
    if (draft.status === 'published' || draft.status === 'archived') {
      throw new AppError(409, ERROR_CODES.FACTORY_CONFIG_INVALID, 'Draft cannot be validated in current status');
    }
    const validated = validateFactoryConfig({
      gameCode: draft.gameCode,
      templateType: draft.templateType,
      params: draft.paramsJson,
    });
    const [updated] = await txDb
      .update(gameFactoryDrafts)
      .set({ status: 'validated', updatedAt: now })
      .where(eq(gameFactoryDrafts.id, draft.id))
      .returning();
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.factory.draft_validated',
      targetType: 'game_factory_draft',
      targetId: draft.id,
      meta: {
        gameCode: draft.gameCode,
        templateType: draft.templateType,
        version: validated.version,
        options: validated.options,
        simulationSamples: SIMULATION_SAMPLES,
      },
      ip: input.ip,
    });
    return toFactoryDraftItem(updated!);
  });
}

export async function publishFactoryDraft(
  db: Db,
  input: { admin: AdminActor; draftId: string; ip: string | null },
  now: Date = new Date(),
): Promise<AdminGameFactoryPublishResponse> {
  await assertFactoryOn(db);
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [draft] = await txDb
      .select()
      .from(gameFactoryDrafts)
      .where(eq(gameFactoryDrafts.id, input.draftId))
      .for('update');
    if (!draft) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Factory draft not found');
    if (draft.status !== 'validated') {
      throw new AppError(400, ERROR_CODES.FACTORY_CONFIG_INVALID, 'Draft must be validated before publishing');
    }
    const validated = validateFactoryConfig({
      gameCode: draft.gameCode,
      templateType: draft.templateType,
      params: draft.paramsJson,
    });
    const [existing] = await txDb
      .select({ code: gameModules.code })
      .from(gameModules)
      .where(eq(gameModules.code, validated.gameCode));
    if (existing) throw new AppError(409, ERROR_CODES.FACTORY_MODULE_EXISTS, 'Game module already exists');

    const snapshot = buildFactoryRulesSnapshot(validated);
    const moduleName = validated.nameKey ?? validated.gameCode;
    const insertedModules = await txDb
      .insert(gameModules)
      .values({
        code: validated.gameCode,
        name: moduleName,
        enabled: false,
        rulesVersion: validated.version,
        sortOrder: validated.sortOrder,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning();
    if (insertedModules.length === 0) {
      throw new AppError(409, ERROR_CODES.FACTORY_MODULE_EXISTS, 'Game module already exists');
    }
    await txDb
      .insert(gameRuleVersions)
      .values({
        gameCode: validated.gameCode,
        version: validated.version,
        rulesJson: snapshot,
        createdAt: now,
      });
    const [updated] = await txDb
      .update(gameFactoryDrafts)
      .set({ status: 'published', approvedBy: input.admin.id, updatedAt: now })
      .where(eq(gameFactoryDrafts.id, draft.id))
      .returning();
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.factory.published',
      targetType: 'game_factory_draft',
      targetId: draft.id,
      meta: {
        gameCode: validated.gameCode,
        templateType: validated.templateType,
        version: validated.version,
        options: validated.options,
        sortOrder: validated.sortOrder,
        enabled: false,
      },
      ip: input.ip,
    });
    return {
      draft: toFactoryDraftItem(updated!),
      module: {
        code: validated.gameCode,
        name: moduleName,
        enabled: false,
        rulesVersion: validated.version,
        sortOrder: validated.sortOrder,
      },
    };
  });
}

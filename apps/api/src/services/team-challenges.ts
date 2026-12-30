import { randomBytes } from 'node:crypto';
import { and, asc, count, eq, gte, not } from 'drizzle-orm';
import {
  gameRounds,
  teamChallengeClaims,
  teamChallengeDefinitions,
  teamChallengeProgress,
  teamMembers,
  teams,
  users,
  type Db,
  type TeamChallengeDefinitionRow,
  type TeamRow,
} from '@hash-play/database';
import {
  ERROR_CODES,
  INVITE_CODE_ALPHABET,
  TEAM_CHALLENGE_PERIOD_KEY,
  TEAM_CODE_LENGTH,
  TEAM_MAX_MEMBERS_DEFAULT,
  type AdminTeamChallengeItem,
  type AdminTeamChallengeResponse,
  type AdminTeamChallengesResponse,
  type CreateTeamRequest,
  type LeaveTeamResponse,
  type TeamChallengeClaimResponse,
  type TeamChallengeItem,
  type TeamItem,
  type TeamMemberItem,
  type TeamResponse,
  type TeamsMeResponse,
} from '@hash-play/shared-types';
import { AppError, validationError } from '../errors';
import { writeAudit } from '../lib/audit';
import { displayNameForUser } from '../lib/user-view';
import { isFlagOn } from './features';
import { getPointsMe, recordLedgerEntryTx, type AdminActor } from './points';

/** 团队挑战统一受 v10.team_challenge 控制（默认关闭，关闭时 403 FEATURE_DISABLED）。 */
export const TEAM_FLAG = 'v10.team_challenge';
export const TEAM_CHALLENGE_REWARD_REASON = 'team_challenge_reward';

const SENSITIVE_TEAM_WORDS = [
  'fuck', 'shit', 'bitch', 'cunt', 'porn', 'nazi',
  '赌', '博彩', '下注', '赔率', '返佣', '提现', '充值', '现金', '代充',
];

async function assertTeamOn(db: Db): Promise<void> {
  if (!(await isFlagOn(db, TEAM_FLAG))) {
    throw new AppError(403, ERROR_CODES.FEATURE_DISABLED, 'Feature is disabled');
  }
}

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return (e?.code ?? e?.cause?.code) === '23505';
}

function errorText(error: unknown): string {
  const e = error as { message?: string; cause?: { message?: string } } | null;
  return `${e?.message ?? ''} ${e?.cause?.message ?? ''}`;
}

function randomTeamCode(): string {
  const bytes = randomBytes(TEAM_CODE_LENGTH);
  let code = '';
  for (let i = 0; i < TEAM_CODE_LENGTH; i++) code += INVITE_CODE_ALPHABET[bytes[i]! % INVITE_CODE_ALPHABET.length];
  return code;
}

/** 队名：trim 后 1–32 字符、无控制字符、敏感词校验。 */
export function normalizeTeamName(raw: string): string {
  const name = raw.trim();
  if (name.length < 1 || name.length > 32) throw validationError('Team name must be 1-32 characters');
  if (/[\u0000-\u001f\u007f]/.test(name)) throw validationError('Team name contains control characters');
  const lower = name.toLowerCase();
  if (SENSITIVE_TEAM_WORDS.some((word) => lower.includes(word))) {
    throw validationError('Team name contains disallowed words');
  }
  return name;
}

/** 团队进度按真实事实聚合：当前成员自加入本队后完成的 game_rounds 总数（不含入队前的历史轮次）。 */
async function computeTeamProgress(db: Db, teamId: string): Promise<number> {
  const rows = await db
    .select({ n: count() })
    .from(gameRounds)
    .innerJoin(
      teamMembers,
      and(eq(teamMembers.userId, gameRounds.userId), eq(teamMembers.teamId, teamId)),
    )
    .where(gte(gameRounds.createdAt, teamMembers.joinedAt));
  return Number(rows[0]?.n ?? 0);
}

async function buildTeamView(db: Db, team: TeamRow, viewerUserId: string): Promise<TeamItem> {
  const memberRows = await db
    .select({
      userId: teamMembers.userId,
      role: teamMembers.role,
      joinedAt: teamMembers.joinedAt,
      nickname: users.nickname,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
    })
    .from(teamMembers)
    .innerJoin(users, eq(users.id, teamMembers.userId))
    .where(eq(teamMembers.teamId, team.id))
    .orderBy(asc(teamMembers.joinedAt), asc(teamMembers.userId));

  const members: TeamMemberItem[] = memberRows.map((row) => ({
    userId: row.userId,
    displayName: displayNameForUser({
      id: row.userId,
      nickname: row.nickname,
      firstName: row.firstName,
      lastName: row.lastName,
      username: row.username,
    }),
    role: row.role === 'owner' ? 'owner' : 'member',
    joinedAt: row.joinedAt.toISOString(),
  }));

  const defs = await db
    .select()
    .from(teamChallengeDefinitions)
    .where(eq(teamChallengeDefinitions.enabled, true))
    .orderBy(asc(teamChallengeDefinitions.sortOrder), asc(teamChallengeDefinitions.code));

  const progressTotal = await computeTeamProgress(db, team.id);

  const progressRows = await db
    .select()
    .from(teamChallengeProgress)
    .where(and(eq(teamChallengeProgress.teamId, team.id), eq(teamChallengeProgress.periodKey, TEAM_CHALLENGE_PERIOD_KEY)));
  const claims = await db
    .select()
    .from(teamChallengeClaims)
    .where(
      and(
        eq(teamChallengeClaims.teamId, team.id),
        eq(teamChallengeClaims.periodKey, TEAM_CHALLENGE_PERIOD_KEY),
        eq(teamChallengeClaims.userId, viewerUserId),
      ),
    );

  const challenges: TeamChallengeItem[] = defs.map((def) => {
    const progressRow = progressRows.find((row) => row.challengeCode === def.code);
    const claim = claims.find((row) => row.challengeCode === def.code);
    const progress = progressTotal;
    return {
      code: def.code,
      nameKey: def.nameKey,
      descriptionKey: def.descriptionKey,
      periodKey: TEAM_CHALLENGE_PERIOD_KEY,
      progress,
      target: def.target,
      completed: progress >= def.target,
      completedAt: progressRow?.completedAt ? progressRow.completedAt.toISOString() : null,
      rewardHp: def.rewardHp,
      rewardXp: def.rewardXp,
      claimed: !!claim,
      claimedAt: claim ? claim.claimedAt.toISOString() : null,
    };
  });

  return {
    id: team.id,
    code: team.code,
    name: team.name,
    ownerId: team.ownerId,
    maxMembers: team.maxMembers,
    memberCount: members.length,
    status: team.status === 'disbanded' ? 'disbanded' : 'active',
    members,
    challenges,
    createdAt: team.createdAt.toISOString(),
  };
}

function adminChallengeView(def: TeamChallengeDefinitionRow, claimedCount: number): AdminTeamChallengeItem {
  return {
    code: def.code,
    nameKey: def.nameKey,
    descriptionKey: def.descriptionKey,
    periodKey: TEAM_CHALLENGE_PERIOD_KEY,
    target: def.target,
    rewardHp: def.rewardHp,
    rewardXp: def.rewardXp,
    enabled: def.enabled,
    sortOrder: def.sortOrder,
    claimedCount,
  };
}

export async function createTeam(
  db: Db,
  userId: string,
  body: CreateTeamRequest,
  now: Date = new Date(),
): Promise<TeamResponse> {
  await assertTeamOn(db);
  const name = normalizeTeamName(body.name);
  const maxMembers = body.maxMembers ?? TEAM_MAX_MEMBERS_DEFAULT;

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomTeamCode();
    try {
      const team = await db.transaction(async (tx) => {
        const txDb = tx as unknown as Db;
        // 锁用户行串行化同一用户建队/入队
        await txDb.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
        const [existing] = await txDb.select().from(teamMembers).where(eq(teamMembers.userId, userId));
        if (existing) throw new AppError(409, ERROR_CODES.TEAM_ALREADY_IN_TEAM, 'Already in a team');
        const [inserted] = await txDb
          .insert(teams)
          .values({ code, name, ownerId: userId, maxMembers, status: 'active', createdAt: now })
          .returning();
        await txDb.insert(teamMembers).values({ teamId: inserted!.id, userId, role: 'owner', joinedAt: now });
        return inserted!;
      });
      return { team: await buildTeamView(db, team, userId) };
    } catch (error) {
      if (isUniqueViolation(error)) {
        const text = errorText(error);
        if (text.includes('team_members_user_uq')) {
          throw new AppError(409, ERROR_CODES.TEAM_ALREADY_IN_TEAM, 'Already in a team');
        }
        if (text.includes('teams_code_uq')) continue;
      }
      throw error;
    }
  }
  throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, 'Unable to allocate team code');
}

export async function joinTeam(
  db: Db,
  userId: string,
  rawCode: string,
  now: Date = new Date(),
): Promise<TeamResponse> {
  await assertTeamOn(db);
  const code = rawCode.trim().toUpperCase();
  try {
    const team = await db.transaction(async (tx) => {
      const txDb = tx as unknown as Db;
      const [row] = await txDb.select().from(teams).where(eq(teams.code, code)).for('update');
      if (!row || row.status !== 'active') throw new AppError(404, ERROR_CODES.TEAM_NOT_FOUND, 'Team not found');
      await txDb.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
      const [existing] = await txDb.select().from(teamMembers).where(eq(teamMembers.userId, userId));
      if (existing) {
        if (existing.teamId === row.id) {
          throw new AppError(409, ERROR_CODES.TEAM_ALREADY_JOINED, 'Already joined this team');
        }
        throw new AppError(409, ERROR_CODES.TEAM_ALREADY_IN_TEAM, 'Already in another team');
      }
      const [memberCount] = await txDb
        .select({ n: count() })
        .from(teamMembers)
        .where(eq(teamMembers.teamId, row.id));
      if (Number(memberCount?.n ?? 0) >= row.maxMembers) {
        throw new AppError(409, ERROR_CODES.TEAM_FULL, 'Team is full');
      }
      await txDb.insert(teamMembers).values({ teamId: row.id, userId, role: 'member', joinedAt: now });
      return row;
    });
    return { team: await buildTeamView(db, team, userId) };
  } catch (error) {
    if (isUniqueViolation(error)) {
      if (errorText(error).includes('team_members_user_uq')) {
        throw new AppError(409, ERROR_CODES.TEAM_ALREADY_IN_TEAM, 'Already in a team');
      }
    }
    throw error;
  }
}

export async function leaveTeam(
  db: Db,
  userId: string,
  teamId: string,
): Promise<LeaveTeamResponse> {
  await assertTeamOn(db);
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [team] = await txDb.select().from(teams).where(eq(teams.id, teamId)).for('update');
    if (!team || team.status !== 'active') throw new AppError(404, ERROR_CODES.TEAM_NOT_FOUND, 'Team not found');
    const [membership] = await txDb
      .select()
      .from(teamMembers)
      .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)))
      .for('update');
    if (!membership) throw new AppError(404, ERROR_CODES.TEAM_NOT_FOUND, 'Team not found');

    if (membership.role !== 'owner') {
      await txDb.delete(teamMembers).where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)));
      return { left: true, teamId, disbanded: false, newOwnerId: null };
    }

    const [successor] = await txDb
      .select({ userId: teamMembers.userId })
      .from(teamMembers)
      .where(and(eq(teamMembers.teamId, teamId), not(eq(teamMembers.userId, userId))))
      .orderBy(asc(teamMembers.joinedAt), asc(teamMembers.userId))
      .limit(1);
    await txDb.delete(teamMembers).where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)));
    if (!successor) {
      await txDb.update(teams).set({ status: 'disbanded' }).where(eq(teams.id, teamId));
      return { left: true, teamId, disbanded: true, newOwnerId: null };
    }
    await txDb
      .update(teamMembers)
      .set({ role: 'owner' })
      .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, successor.userId)));
    await txDb.update(teams).set({ ownerId: successor.userId }).where(eq(teams.id, teamId));
    return { left: true, teamId, disbanded: false, newOwnerId: successor.userId };
  });
}

export async function getMyTeam(db: Db, userId: string): Promise<TeamsMeResponse> {
  await assertTeamOn(db);
  const [membership] = await db.select().from(teamMembers).where(eq(teamMembers.userId, userId));
  if (!membership) return { team: null };
  const [team] = await db.select().from(teams).where(eq(teams.id, membership.teamId));
  if (!team || team.status !== 'active') return { team: null };
  return { team: await buildTeamView(db, team, userId) };
}

export async function claimTeamChallenge(
  db: Db,
  userId: string,
  teamId: string,
  code: string,
  now: Date = new Date(),
): Promise<TeamChallengeClaimResponse> {
  await assertTeamOn(db);
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [team] = await txDb.select().from(teams).where(eq(teams.id, teamId)).for('update');
    if (!team || team.status !== 'active') throw new AppError(404, ERROR_CODES.TEAM_NOT_FOUND, 'Team not found');
    const [membership] = await txDb
      .select()
      .from(teamMembers)
      .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)));
    if (!membership) throw new AppError(404, ERROR_CODES.TEAM_NOT_FOUND, 'Team not found');

    // 锁 users 行（与账本写入一致的用户行锁）
    await txDb.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');

    const [def] = await txDb.select().from(teamChallengeDefinitions).where(eq(teamChallengeDefinitions.code, code));
    if (!def) throw new AppError(404, ERROR_CODES.TASK_NOT_FOUND, 'Challenge not found');
    if (!def.enabled) throw new AppError(403, ERROR_CODES.TASK_DISABLED, 'Challenge is disabled');

    const progress = await computeTeamProgress(txDb, teamId);
    if (progress < def.target) {
      throw new AppError(400, ERROR_CODES.TASK_NOT_COMPLETED, 'Team challenge is not completed yet');
    }

    const [existingClaim] = await txDb
      .select()
      .from(teamChallengeClaims)
      .where(
        and(
          eq(teamChallengeClaims.teamId, teamId),
          eq(teamChallengeClaims.challengeCode, code),
          eq(teamChallengeClaims.periodKey, TEAM_CHALLENGE_PERIOD_KEY),
          eq(teamChallengeClaims.userId, userId),
        ),
      );
    if (existingClaim) throw new AppError(409, ERROR_CODES.TASK_ALREADY_CLAIMED, 'Challenge reward already claimed');

    await txDb.insert(teamChallengeClaims).values({
      teamId,
      challengeCode: code,
      periodKey: TEAM_CHALLENGE_PERIOD_KEY,
      userId,
      claimedAt: now,
      grantedHp: def.rewardHp,
      grantedXp: def.rewardXp,
    });

    const [progressRow] = await txDb
      .select()
      .from(teamChallengeProgress)
      .where(
        and(
          eq(teamChallengeProgress.teamId, teamId),
          eq(teamChallengeProgress.challengeCode, code),
          eq(teamChallengeProgress.periodKey, TEAM_CHALLENGE_PERIOD_KEY),
        ),
      );
    if (progressRow) {
      await txDb
        .update(teamChallengeProgress)
        .set({
          progress,
          target: def.target,
          completedAt: progressRow.completedAt ?? now,
          updatedAt: now,
        })
        .where(
          and(
            eq(teamChallengeProgress.teamId, teamId),
            eq(teamChallengeProgress.challengeCode, code),
            eq(teamChallengeProgress.periodKey, TEAM_CHALLENGE_PERIOD_KEY),
          ),
        );
    } else {
      await txDb.insert(teamChallengeProgress).values({
        teamId,
        challengeCode: code,
        periodKey: TEAM_CHALLENGE_PERIOD_KEY,
        progress,
        target: def.target,
        completedAt: now,
        updatedAt: now,
      });
    }

    if (def.rewardHp > 0) {
      await recordLedgerEntryTx(txDb, {
        userId,
        currency: 'HP',
        delta: def.rewardHp,
        reason: TEAM_CHALLENGE_REWARD_REASON,
        refType: 'team_challenge',
        refId: teamId,
        idempotencyKey: `team:${teamId}:${code}:${userId}:HP`,
        createdAt: now,
      });
    }
    if (def.rewardXp > 0) {
      await recordLedgerEntryTx(txDb, {
        userId,
        currency: 'XP',
        delta: def.rewardXp,
        reason: TEAM_CHALLENGE_REWARD_REASON,
        refType: 'team_challenge',
        refId: teamId,
        idempotencyKey: `team:${teamId}:${code}:${userId}:XP`,
        createdAt: now,
      });
    }

    const points = await getPointsMe(txDb, userId, now);
    const teamView = await buildTeamView(txDb, team, userId);
    return { team: teamView, points, granted: { hp: def.rewardHp, xp: def.rewardXp } };
  });
}

export async function listAdminTeamChallenges(db: Db): Promise<AdminTeamChallengesResponse> {
  await assertTeamOn(db);
  const defs = await db
    .select()
    .from(teamChallengeDefinitions)
    .orderBy(asc(teamChallengeDefinitions.sortOrder), asc(teamChallengeDefinitions.code));
  const claimCounts = await db
    .select({ code: teamChallengeClaims.challengeCode, n: count() })
    .from(teamChallengeClaims)
    .groupBy(teamChallengeClaims.challengeCode);
  return {
    items: defs.map((def) =>
      adminChallengeView(def, Number(claimCounts.find((row) => row.code === def.code)?.n ?? 0)),
    ),
  };
}

export async function updateAdminTeamChallenge(
  db: Db,
  input: { admin: AdminActor; code: string; enabled: boolean; ip: string | null },
): Promise<AdminTeamChallengeResponse> {
  await assertTeamOn(db);
  const { admin, code, enabled, ip } = input;
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [before] = await txDb
      .select()
      .from(teamChallengeDefinitions)
      .where(eq(teamChallengeDefinitions.code, code))
      .for('update');
    if (!before) throw new AppError(404, ERROR_CODES.TASK_NOT_FOUND, 'Challenge not found');
    const [after] = await txDb
      .update(teamChallengeDefinitions)
      .set({ enabled })
      .where(eq(teamChallengeDefinitions.code, code))
      .returning();
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: admin.id,
      actorLabel: admin.username,
      action: 'admin.team_challenge.updated',
      targetType: 'team_challenge',
      targetId: code,
      meta: { before: { enabled: before.enabled }, after: { enabled: after!.enabled } },
      ip,
    });
    const [counts] = await txDb
      .select({ n: count() })
      .from(teamChallengeClaims)
      .where(eq(teamChallengeClaims.challengeCode, code));
    return { challenge: adminChallengeView(after!, Number(counts?.n ?? 0)) };
  });
}

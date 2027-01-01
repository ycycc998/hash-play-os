import { ERROR_CODES, type ErrorCode } from '@hash-play/shared-types';
import type { ZodType } from 'zod';

/** 业务错误：只暴露安全的 code / message，不包含堆栈 */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode | string;

  constructor(statusCode: number, code: ErrorCode | string, message: string) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function badRequest(message = 'Invalid request'): AppError {
  return new AppError(400, ERROR_CODES.BAD_REQUEST, message);
}

export function validationError(message = 'Validation failed'): AppError {
  return new AppError(400, ERROR_CODES.VALIDATION_ERROR, message);
}

export function parseOrThrow<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const first = result.error.issues[0];
    const path = first?.path?.length ? `${first.path.join('.')}: ` : '';
    throw validationError(`${path}${first?.message ?? 'Invalid input'}`);
  }
  return result.data;
}

/**
 * 把 PostgreSQL / PGlite 的数据库约束错误映射为错误码。
 * 用于反作弊触发器的兜底（服务层也会先校验一次）。
 */
export function mapDbError(error: unknown): AppError | null {
  const err = error as { code?: string; message?: string; cause?: { code?: string; message?: string } } | null;
  const code = err?.code ?? err?.cause?.code;
  const message = `${err?.message ?? ''} ${err?.cause?.message ?? ''}`;

  if (code === '23505') {
    if (message.includes('invite_bindings_invitee_uq') || message.includes('invite_bindings')) {
      return new AppError(409, ERROR_CODES.INVITE_ALREADY_BOUND, 'Invite already bound');
    }
    if (message.includes('users_telegram_id_uq')) {
      return new AppError(409, ERROR_CODES.BAD_REQUEST, 'Telegram account already exists');
    }
    if (message.includes('team_members_user_uq')) {
      return new AppError(409, ERROR_CODES.TEAM_ALREADY_IN_TEAM, 'Already in a team');
    }
    if (message.includes('teams_code_uq')) {
      return new AppError(409, ERROR_CODES.BAD_REQUEST, 'Team code already exists');
    }
    if (message.includes('user_chest_openings_idempotency_uq')) {
      return new AppError(409, ERROR_CODES.IDEMPOTENCY_CONFLICT, 'Duplicate chest idempotency key');
    }
    if (message.includes('user_stage_plays_idempotency_uq')) {
      return new AppError(409, ERROR_CODES.IDEMPOTENCY_CONFLICT, 'Duplicate stage idempotency key');
    }
    if (message.includes('third_party_rounds_app_idem_uq')) {
      return new AppError(409, ERROR_CODES.IDEMPOTENCY_CONFLICT, 'Duplicate third-party idempotency key');
    }
    if (message.includes('third_party_rounds_app_nonce_uq')) {
      return new AppError(409, ERROR_CODES.IDEMPOTENCY_CONFLICT, 'Duplicate third-party callback nonce');
    }
    if (message.includes('subscription_orders_idem_uq')) {
      return new AppError(409, ERROR_CODES.IDEMPOTENCY_CONFLICT, 'Duplicate subscription idempotency key');
    }
    if (message.includes('membership_plans_pkey')) {
      return new AppError(409, ERROR_CODES.BAD_REQUEST, 'Membership plan code already exists');
    }
    if (message.includes('seasons_single_active_uq')) {
      return new AppError(409, ERROR_CODES.SEASON_OVERLAP, 'Season overlaps an active season');
    }
    if (message.includes('seasons_code_uq')) {
      return new AppError(409, ERROR_CODES.SEASON_ALREADY_EXISTS, 'Season code already exists');
    }
  }
  if (message.includes('invite_self_not_allowed')) {
    return new AppError(409, ERROR_CODES.INVITE_SELF_NOT_ALLOWED, 'You cannot invite yourself');
  }
  if (message.includes('invite_cycle_detected')) {
    return new AppError(409, ERROR_CODES.INVITE_CYCLE_DETECTED, 'Invite cycle detected');
  }
  if (message.includes('invite_binding_immutable')) {
    return new AppError(409, ERROR_CODES.INVITE_ALREADY_BOUND, 'Invite binding is immutable');
  }
  if (message.includes('users_no_self_invite_chk')) {
    return new AppError(409, ERROR_CODES.INVITE_SELF_NOT_ALLOWED, 'You cannot invite yourself');
  }
  if (message.includes('point_ledger_immutable')) {
    return new AppError(409, ERROR_CODES.BAD_REQUEST, 'Point ledger is append-only');
  }
  if (message.includes('reward_redemptions_immutable')) {
    return new AppError(409, ERROR_CODES.BAD_REQUEST, 'Reward redemptions are append-only');
  }
  if (message.includes('point_ledger_user_idempotency_uq')) {
    return new AppError(409, ERROR_CODES.IDEMPOTENCY_CONFLICT, 'Duplicate ledger idempotency key');
  }
  if (message.includes('puzzle_definitions_period_key_uq')) {
    return new AppError(409, ERROR_CODES.BAD_REQUEST, 'Puzzle already exists for this period');
  }
  if (message.includes('user_puzzle_attempts_solved_uq')) {
    return new AppError(409, ERROR_CODES.PUZZLE_ALREADY_SOLVED, 'Puzzle already solved');
  }
  if (message.includes('user_puzzle_attempts_user_puzzle_attempt_uq')) {
    return new AppError(409, ERROR_CODES.PUZZLE_ATTEMPTS_EXHAUSTED, 'No attempts remaining');
  }
  if (message.includes('duel_matches_code_uq')) {
    return new AppError(409, ERROR_CODES.BAD_REQUEST, 'Duel code already exists');
  }
  if (message.includes('duel_seeds_immutable') || message.includes('duel_terminal_state_immutable') || message.includes('duel_result_immutable')) {
    return new AppError(409, ERROR_CODES.BAD_REQUEST, 'Duel state is immutable');
  }
  if (message.includes('user_chest_openings_immutable')) {
    return new AppError(409, ERROR_CODES.BAD_REQUEST, 'Chest openings are append-only');
  }
  if (message.includes('user_stage_plays_immutable')) {
    return new AppError(409, ERROR_CODES.BAD_REQUEST, 'Stage plays are append-only');
  }
  if (message.includes('user_season_claims_immutable')) {
    return new AppError(409, ERROR_CODES.BAD_REQUEST, 'Season claims are append-only');
  }
  if (message.includes('third_party_rounds_immutable')) {
    return new AppError(409, ERROR_CODES.BAD_REQUEST, 'Third-party rounds are append-only');
  }
  if (message.includes('chest_loot_table_invalid')) {
    return new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Loot table probabilities must sum to exactly 100');
  }
  if (message.includes('point_accounts_hp_non_neg_chk')) {
    return new AppError(400, ERROR_CODES.INSUFFICIENT_POINTS, 'HP balance cannot be negative');
  }
  if (message.includes('point_ledger_xp_positive_chk')) {
    return new AppError(400, ERROR_CODES.XP_DECREASE_NOT_ALLOWED, 'XP can only increase');
  }
  return null;
}

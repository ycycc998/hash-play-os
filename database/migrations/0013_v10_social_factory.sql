-- V1.0 第一批（M4-B13）：哈希赛车 hash-racing（复用 game_modules / game_rounds 承诺-揭示）
-- 与每日哈希解谜 hash-puzzle（独立表 + 尝试次数限制）。幂等，可重复执行。
-- 红线：仅免费娱乐；无投注/赔率/奖池/充值/提现/可交易奖励字段；仅固定平台内 HP/XP（受日限/每日一次）。

-- ============ 1. 哈希赛车模块与规则快照（默认关闭） ============
INSERT INTO game_modules(code, name, enabled, rules_version, sort_order) VALUES
 ('hash-racing', '哈希赛车', false, 1, 7)
ON CONFLICT (code) DO NOTHING;

INSERT INTO game_rule_versions(game_code, version, rules_json) VALUES
 ('hash-racing', 1,
  '{"derivation":"hmac-sha256-first8-mod10000-v1","options":["track_1","track_2","track_3","track_4","track_5"],"summaryKey":"games.hash-racing.rules"}')
ON CONFLICT (game_code, version) DO NOTHING;

-- ============ 2. 每日哈希解谜 ============
CREATE TABLE IF NOT EXISTS puzzle_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_key text NOT NULL,
  difficulty text NOT NULL DEFAULT 'normal',
  prompt_key text NOT NULL,
  params_json jsonb NOT NULL,
  answer_hash text NOT NULL,
  reward_hp integer NOT NULL DEFAULT 0,
  reward_xp integer NOT NULL DEFAULT 0,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT puzzle_definitions_period_fmt_chk CHECK (period_key ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  CONSTRAINT puzzle_definitions_difficulty_chk CHECK (difficulty IN ('easy', 'normal', 'hard')),
  CONSTRAINT puzzle_definitions_prompt_key_nonempty_chk CHECK (char_length(prompt_key) BETWEEN 1 AND 128),
  CONSTRAINT puzzle_definitions_answer_hash_fmt_chk CHECK (answer_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT puzzle_definitions_reward_hp_non_neg_chk CHECK (reward_hp >= 0),
  CONSTRAINT puzzle_definitions_reward_xp_non_neg_chk CHECK (reward_xp >= 0),
  CONSTRAINT puzzle_definitions_params_object_chk CHECK (jsonb_typeof(params_json) = 'object')
);
CREATE UNIQUE INDEX IF NOT EXISTS puzzle_definitions_period_key_uq ON puzzle_definitions (period_key);
CREATE INDEX IF NOT EXISTS puzzle_definitions_enabled_period_idx ON puzzle_definitions (enabled, period_key DESC);

CREATE TABLE IF NOT EXISTS user_puzzle_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  puzzle_id uuid NOT NULL REFERENCES puzzle_definitions(id) ON DELETE CASCADE,
  -- 只存归一化答案的 SHA-256 哈希（sha256(period_key + ':' + answer)，64 位小写 hex），不落答案明文
  submitted_answer text NOT NULL,
  solved boolean NOT NULL DEFAULT false,
  attempt_no integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_puzzle_attempts_attempt_no_pos_chk CHECK (attempt_no > 0),
  CONSTRAINT user_puzzle_attempts_answer_len_chk CHECK (char_length(submitted_answer) BETWEEN 1 AND 64)
);
CREATE UNIQUE INDEX IF NOT EXISTS user_puzzle_attempts_user_puzzle_attempt_uq
  ON user_puzzle_attempts (user_id, puzzle_id, attempt_no);
-- 每位用户每道题最多只有 1 条 solved=true 记录（数据库层兜底每日一次）
CREATE UNIQUE INDEX IF NOT EXISTS user_puzzle_attempts_solved_uq
  ON user_puzzle_attempts (user_id, puzzle_id) WHERE solved;
CREATE INDEX IF NOT EXISTS user_puzzle_attempts_user_created_idx
  ON user_puzzle_attempts (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS user_puzzle_attempts_puzzle_idx
  ON user_puzzle_attempts (puzzle_id, created_at DESC);

-- ============ 3. V1.0 开关种子（全部默认关闭） ============
INSERT INTO feature_flags(key, description, requires_approval) VALUES
 ('v10.games.racing','哈希赛车（免费娱乐；仅固定 game_complete HP/XP，无投注/赔率/奖池）',false),
 ('v10.games.puzzle','每日哈希解谜（固定每日 HP/XP，尝试次数限制，响应不含答案）',false)
ON CONFLICT (key) DO NOTHING;

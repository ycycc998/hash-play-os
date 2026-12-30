-- V1.0 第三批（M4-B15）：
--   团队挑战 team-challenge（单人限 1 队防套利；进度按真实 game_rounds 聚合；仅固定 HP/XP）
--   哈希闯关 hash-stages（承诺-揭示派生 roll，可独立复算；固定 HP/XP）
--   探索宝箱 explore-chest（公开概率表严格合计 100%；仅免费冷却/日限；抽中记录只追加；无付费开箱）
-- 红线：无投注/赔率/奖池/充值/提现/可交易奖励字段；奖励仅平台内固定 HP/XP/内置装饰。
-- 幂等迁移：不改写 0000–0014。

-- ============ 1. 团队挑战 ============
CREATE TABLE IF NOT EXISTS teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  owner_id uuid NOT NULL REFERENCES users(id),
  max_members integer NOT NULL DEFAULT 5,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT teams_code_fmt_chk CHECK (code ~ '^[A-Z0-9]{8}$'),
  CONSTRAINT teams_name_len_chk CHECK (char_length(name) BETWEEN 1 AND 32),
  CONSTRAINT teams_max_members_chk CHECK (max_members BETWEEN 2 AND 10),
  CONSTRAINT teams_status_chk CHECK (status IN ('active', 'disbanded'))
);
CREATE UNIQUE INDEX IF NOT EXISTS teams_code_uq ON teams (code);
CREATE INDEX IF NOT EXISTS teams_owner_idx ON teams (owner_id);
CREATE INDEX IF NOT EXISTS teams_status_idx ON teams (status, created_at DESC);

CREATE TABLE IF NOT EXISTS team_members (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id),
  role text NOT NULL DEFAULT 'member',
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, user_id),
  CONSTRAINT team_members_role_chk CHECK (role IN ('owner', 'member'))
);
-- 单人只能属于 1 支队伍（数据库层防多队套利）
CREATE UNIQUE INDEX IF NOT EXISTS team_members_user_uq ON team_members (user_id);
CREATE INDEX IF NOT EXISTS team_members_team_joined_idx ON team_members (team_id, joined_at ASC, user_id ASC);

CREATE TABLE IF NOT EXISTS team_challenge_definitions (
  code text PRIMARY KEY,
  name_key text NOT NULL,
  description_key text NOT NULL,
  metric text NOT NULL DEFAULT 'game_rounds',
  target integer NOT NULL,
  reward_hp integer NOT NULL DEFAULT 0,
  reward_xp integer NOT NULL DEFAULT 0,
  enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT team_challenge_definitions_code_fmt_chk CHECK (code ~ '^[a-z0-9_]{1,64}$'),
  CONSTRAINT team_challenge_definitions_metric_chk CHECK (metric = 'game_rounds'),
  CONSTRAINT team_challenge_definitions_target_chk CHECK (target > 0),
  CONSTRAINT team_challenge_definitions_reward_hp_chk CHECK (reward_hp >= 0),
  CONSTRAINT team_challenge_definitions_reward_xp_chk CHECK (reward_xp >= 0)
);

CREATE TABLE IF NOT EXISTS team_challenge_progress (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  challenge_code text NOT NULL REFERENCES team_challenge_definitions(code),
  period_key text NOT NULL DEFAULT 'lifetime',
  progress integer NOT NULL DEFAULT 0,
  target integer NOT NULL,
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, challenge_code, period_key),
  CONSTRAINT team_challenge_progress_progress_chk CHECK (progress >= 0),
  CONSTRAINT team_challenge_progress_target_chk CHECK (target > 0)
);

CREATE TABLE IF NOT EXISTS team_challenge_claims (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  challenge_code text NOT NULL REFERENCES team_challenge_definitions(code),
  period_key text NOT NULL DEFAULT 'lifetime',
  user_id uuid NOT NULL REFERENCES users(id),
  claimed_at timestamptz NOT NULL DEFAULT now(),
  granted_hp integer NOT NULL DEFAULT 0,
  granted_xp integer NOT NULL DEFAULT 0,
  PRIMARY KEY (team_id, challenge_code, period_key, user_id),
  CONSTRAINT team_challenge_claims_granted_hp_chk CHECK (granted_hp >= 0),
  CONSTRAINT team_challenge_claims_granted_xp_chk CHECK (granted_xp >= 0)
);
CREATE INDEX IF NOT EXISTS team_challenge_claims_user_idx ON team_challenge_claims (user_id, claimed_at DESC);

-- ============ 2. 哈希闯关 ============
CREATE TABLE IF NOT EXISTS stage_definitions (
  stage_no integer PRIMARY KEY,
  code text NOT NULL,
  name_key text NOT NULL,
  description_key text NOT NULL,
  rule_json jsonb NOT NULL,
  rules_version integer NOT NULL DEFAULT 1,
  reward_hp integer NOT NULL DEFAULT 0,
  reward_xp integer NOT NULL DEFAULT 0,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stage_definitions_stage_no_chk CHECK (stage_no > 0),
  CONSTRAINT stage_definitions_code_fmt_chk CHECK (code ~ '^[a-z0-9_]{1,64}$'),
  CONSTRAINT stage_definitions_rules_version_chk CHECK (rules_version > 0),
  CONSTRAINT stage_definitions_reward_hp_chk CHECK (reward_hp >= 0),
  CONSTRAINT stage_definitions_reward_xp_chk CHECK (reward_xp >= 0),
  CONSTRAINT stage_definitions_rule_object_chk CHECK (jsonb_typeof(rule_json) = 'object')
);
CREATE UNIQUE INDEX IF NOT EXISTS stage_definitions_code_uq ON stage_definitions (code);

CREATE TABLE IF NOT EXISTS user_stage_progress (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stage_no integer NOT NULL REFERENCES stage_definitions(stage_no),
  best_roll integer,
  cleared_at timestamptz,
  claimed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, stage_no),
  CONSTRAINT user_stage_progress_best_roll_chk CHECK (best_roll IS NULL OR best_roll BETWEEN 0 AND 9999),
  CONSTRAINT user_stage_progress_claimed_requires_cleared_chk CHECK (claimed_at IS NULL OR cleared_at IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS user_stage_plays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stage_no integer NOT NULL REFERENCES stage_definitions(stage_no),
  rules_version integer NOT NULL DEFAULT 1,
  evaluation text NOT NULL,
  target text NOT NULL,
  client_seed text NOT NULL,
  server_seed text NOT NULL,
  server_seed_hash text NOT NULL,
  nonce integer NOT NULL,
  roll integer NOT NULL,
  outcome text NOT NULL,
  hit boolean NOT NULL,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_stage_plays_rules_version_chk CHECK (rules_version > 0),
  CONSTRAINT user_stage_plays_client_seed_len_chk CHECK (char_length(client_seed) BETWEEN 1 AND 128),
  CONSTRAINT user_stage_plays_server_seed_fmt_chk CHECK (server_seed ~ '^[a-f0-9]{64}$'),
  CONSTRAINT user_stage_plays_hash_fmt_chk CHECK (server_seed_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT user_stage_plays_nonce_chk CHECK (nonce >= 0),
  CONSTRAINT user_stage_plays_roll_chk CHECK (roll BETWEEN 0 AND 9999),
  CONSTRAINT user_stage_plays_idem_len_chk CHECK (idempotency_key IS NULL OR char_length(idempotency_key) BETWEEN 1 AND 128)
);
CREATE UNIQUE INDEX IF NOT EXISTS user_stage_plays_idempotency_uq
  ON user_stage_plays (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS user_stage_plays_nonce_uq ON user_stage_plays (user_id, stage_no, nonce);
CREATE INDEX IF NOT EXISTS user_stage_plays_user_stage_created_idx ON user_stage_plays (user_id, stage_no, created_at DESC);

-- 挑战记录只追加（复算凭据不可改删）
CREATE OR REPLACE FUNCTION user_stage_plays_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'user_stage_plays_immutable' USING ERRCODE = 'check_violation';
END;
$$;
DROP TRIGGER IF EXISTS user_stage_plays_immutable ON user_stage_plays;
CREATE TRIGGER user_stage_plays_immutable
  BEFORE UPDATE OR DELETE ON user_stage_plays
  FOR EACH ROW EXECUTE FUNCTION user_stage_plays_immutable();

-- ============ 3. 探索宝箱（仅免费；无价格/购买/付费开箱字段） ============
CREATE TABLE IF NOT EXISTS chest_pools (
  code text PRIMARY KEY,
  name_key text NOT NULL,
  description_key text NOT NULL,
  loot_table_json jsonb NOT NULL,
  cooldown_seconds integer NOT NULL DEFAULT 3600,
  daily_limit integer NOT NULL DEFAULT 3,
  enabled boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chest_pools_code_fmt_chk CHECK (code ~ '^[a-z0-9_]{1,64}$'),
  CONSTRAINT chest_pools_cooldown_chk CHECK (cooldown_seconds >= 0),
  CONSTRAINT chest_pools_daily_limit_chk CHECK (daily_limit >= 1),
  CONSTRAINT chest_pools_loot_array_chk CHECK (jsonb_typeof(loot_table_json) = 'array' AND jsonb_array_length(loot_table_json) >= 1)
);

-- 概率表校验：每档 probability 为 1–100 整数且所有档位合计必须严格等于 100；
-- kind 仅允许 hp / xp / cosmetic（固定平台内 HP/XP 或内置装饰，无现金/可交易物）。
CREATE OR REPLACE FUNCTION chest_loot_table_valid(loot jsonb) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  i integer;
  item jsonb;
  total integer := 0;
  p integer;
  k text;
BEGIN
  IF jsonb_typeof(loot) <> 'array' OR jsonb_array_length(loot) = 0 THEN
    RETURN false;
  END IF;
  FOR i IN 0 .. jsonb_array_length(loot) - 1 LOOP
    item := loot -> i;
    IF jsonb_typeof(item) <> 'object' THEN RETURN false; END IF;
    k := item->>'kind';
    IF k IS NULL OR k NOT IN ('hp', 'xp', 'cosmetic') THEN RETURN false; END IF;
    IF (item->>'probability') IS NULL OR (item->>'probability') !~ '^[0-9]{1,3}$' THEN RETURN false; END IF;
    p := (item->>'probability')::integer;
    IF p < 1 OR p > 100 THEN RETURN false; END IF;
    total := total + p;
    IF k = 'cosmetic' THEN
      IF (item->>'cosmeticCode') IS NULL OR (item->>'cosmeticCode') !~ '^[a-z0-9_]{1,64}$' THEN RETURN false; END IF;
    ELSE
      IF (item->>'amount') IS NULL OR (item->>'amount') !~ '^[0-9]{1,6}$' OR (item->>'amount')::integer < 1 THEN RETURN false; END IF;
    END IF;
  END LOOP;
  RETURN total = 100;
END;
$$;

CREATE OR REPLACE FUNCTION chest_pools_loot_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT chest_loot_table_valid(NEW.loot_table_json) THEN
    RAISE EXCEPTION 'chest_loot_table_invalid' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS chest_pools_loot_guard ON chest_pools;
CREATE TRIGGER chest_pools_loot_guard
  BEFORE INSERT OR UPDATE ON chest_pools
  FOR EACH ROW EXECUTE FUNCTION chest_pools_loot_guard();

CREATE TABLE IF NOT EXISTS chest_commitments (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  server_seed text NOT NULL,
  server_seed_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chest_commitments_seed_fmt_chk CHECK (server_seed ~ '^[a-f0-9]{64}$'),
  CONSTRAINT chest_commitments_hash_fmt_chk CHECK (server_seed_hash ~ '^[a-f0-9]{64}$')
);

CREATE TABLE IF NOT EXISTS user_chest_openings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pool_code text NOT NULL REFERENCES chest_pools(code),
  server_seed text NOT NULL,
  server_seed_hash text NOT NULL,
  client_seed text NOT NULL,
  nonce integer NOT NULL DEFAULT 0,
  roll integer NOT NULL,
  loot_code text NOT NULL,
  reward_json jsonb NOT NULL,
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_chest_openings_server_seed_fmt_chk CHECK (server_seed ~ '^[a-f0-9]{64}$'),
  CONSTRAINT user_chest_openings_hash_fmt_chk CHECK (server_seed_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT user_chest_openings_client_seed_len_chk CHECK (char_length(client_seed) BETWEEN 1 AND 128),
  CONSTRAINT user_chest_openings_nonce_chk CHECK (nonce >= 0),
  CONSTRAINT user_chest_openings_roll_chk CHECK (roll BETWEEN 0 AND 9999),
  CONSTRAINT user_chest_openings_idem_len_chk CHECK (char_length(idempotency_key) BETWEEN 1 AND 128),
  CONSTRAINT user_chest_openings_reward_object_chk CHECK (jsonb_typeof(reward_json) = 'object')
);
CREATE UNIQUE INDEX IF NOT EXISTS user_chest_openings_idempotency_uq
  ON user_chest_openings (user_id, idempotency_key);
CREATE INDEX IF NOT EXISTS user_chest_openings_user_pool_created_idx
  ON user_chest_openings (user_id, pool_code, created_at DESC);
CREATE INDEX IF NOT EXISTS user_chest_openings_user_created_idx
  ON user_chest_openings (user_id, created_at DESC);

-- 抽取记录只追加（禁止 UPDATE/DELETE）
CREATE OR REPLACE FUNCTION user_chest_openings_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'user_chest_openings_immutable' USING ERRCODE = 'check_violation';
END;
$$;
DROP TRIGGER IF EXISTS user_chest_openings_immutable ON user_chest_openings;
CREATE TRIGGER user_chest_openings_immutable
  BEFORE UPDATE OR DELETE ON user_chest_openings
  FOR EACH ROW EXECUTE FUNCTION user_chest_openings_immutable();

-- ============ 4. 种子配置（ON CONFLICT DO NOTHING，幂等） ============
INSERT INTO team_challenge_definitions (code, name_key, description_key, metric, target, reward_hp, reward_xp, enabled, sort_order) VALUES
 ('team_rounds_10', 'teamChallenges.team_rounds_10.name', 'teamChallenges.team_rounds_10.description', 'game_rounds', 10, 5, 10, true, 10),
 ('team_rounds_30', 'teamChallenges.team_rounds_30.name', 'teamChallenges.team_rounds_30.description', 'game_rounds', 30, 10, 20, true, 20)
ON CONFLICT (code) DO NOTHING;

INSERT INTO stage_definitions (stage_no, code, name_key, description_key, rule_json, rules_version, reward_hp, reward_xp, enabled) VALUES
 (1, 'stage_01_parity_even', 'stages.stage_01_parity_even.name', 'stages.stage_01_parity_even.description',
  '{"derivation":"hmac-sha256-first8-mod10000-v1","evaluation":"parity","options":["even","odd"],"target":"even","dailyPlayLimit":3,"summaryKey":"stages.stage_01_parity_even.rule"}',
  1, 2, 5, true),
 (2, 'stage_02_high_low_high', 'stages.stage_02_high_low_high.name', 'stages.stage_02_high_low_high.description',
  '{"derivation":"hmac-sha256-first8-mod10000-v1","evaluation":"high-low","options":["low","high"],"target":"high","dailyPlayLimit":3,"summaryKey":"stages.stage_02_high_low_high.rule"}',
  1, 3, 6, true),
 (3, 'stage_03_lucky_seven', 'stages.stage_03_lucky_seven.name', 'stages.stage_03_lucky_seven.description',
  '{"derivation":"hmac-sha256-first8-mod10000-v1","evaluation":"lucky-number","options":["0","1","2","3","4","5","6","7","8","9"],"target":"7","dailyPlayLimit":3,"summaryKey":"stages.stage_03_lucky_seven.rule"}',
  1, 4, 8, true),
 (4, 'stage_04_color_red', 'stages.stage_04_color_red.name', 'stages.stage_04_color_red.description',
  '{"derivation":"hmac-sha256-first8-mod10000-v1","evaluation":"hash-color","options":["red","blue","green","yellow"],"target":"red","dailyPlayLimit":3,"summaryKey":"stages.stage_04_color_red.rule"}',
  1, 5, 10, true),
 (5, 'stage_05_flip_heads', 'stages.stage_05_flip_heads.name', 'stages.stage_05_flip_heads.description',
  '{"derivation":"hmac-sha256-first8-mod10000-v1","evaluation":"hash-flip","options":["heads","tails"],"target":"heads","dailyPlayLimit":3,"summaryKey":"stages.stage_05_flip_heads.rule"}',
  1, 6, 12, true)
ON CONFLICT (stage_no) DO NOTHING;

INSERT INTO chest_pools (code, name_key, description_key, loot_table_json, cooldown_seconds, daily_limit, enabled, sort_order) VALUES
 ('explore_basic', 'chests.explore_basic.name', 'chests.explore_basic.description',
  '[{"code":"hp_small","nameKey":"chests.loot.hp_small","kind":"hp","amount":2,"cosmeticCode":null,"probability":55},{"code":"xp_small","nameKey":"chests.loot.xp_small","kind":"xp","amount":5,"cosmeticCode":null,"probability":30},{"code":"badge_first","nameKey":"chests.loot.badge_first","kind":"cosmetic","amount":0,"cosmeticCode":"badge_first_challenge","probability":10},{"code":"frame_bronze","nameKey":"chests.loot.frame_bronze","kind":"cosmetic","amount":0,"cosmeticCode":"frame_bronze","probability":5}]',
  3600, 3, false, 10),
 ('explore_frame', 'chests.explore_frame.name', 'chests.explore_frame.description',
  '[{"code":"hp_mid","nameKey":"chests.loot.hp_mid","kind":"hp","amount":3,"cosmeticCode":null,"probability":50},{"code":"xp_mid","nameKey":"chests.loot.xp_mid","kind":"xp","amount":8,"cosmeticCode":null,"probability":30},{"code":"frame_silver","nameKey":"chests.loot.frame_silver","kind":"cosmetic","amount":0,"cosmeticCode":"frame_silver","probability":20}]',
  86400, 1, false, 20)
ON CONFLICT (code) DO NOTHING;

-- ============ 5. V1.0 开关种子（全部默认关闭，无需批准） ============
INSERT INTO feature_flags(key, description, requires_approval) VALUES
 ('v10.team_challenge', '团队挑战（免费娱乐；单人限 1 队防套利，仅固定 HP/XP 奖励）', false),
 ('v10.hash_stages', '哈希闯关（免费娱乐；承诺-揭示可独立复算，固定 HP/XP 奖励）', false),
 ('v10.explore_chest', '探索宝箱（免费开箱；公开概率表严格 100%，无付费开箱/可交易奖励）', false)
ON CONFLICT (key) DO NOTHING;

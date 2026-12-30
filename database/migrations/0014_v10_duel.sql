-- V1.0 第二批（M4-B14）：好友对战 duel（免费娱乐；双 seed 揭示、可独立复算）。
-- 红线：无任何 HP 扣除或输赢转移；仅固定参与 HP/XP（每人每局一次，幂等账本）。
-- 幂等迁移：不改写 0000–0013。

CREATE TABLE IF NOT EXISTS duel_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  game_code text NOT NULL DEFAULT 'duel',
  creator_id uuid NOT NULL REFERENCES users(id),
  opponent_id uuid REFERENCES users(id),
  status text NOT NULL DEFAULT 'waiting',
  server_seed text NOT NULL,
  server_seed_hash text NOT NULL,
  creator_seed text NOT NULL,
  opponent_seed text,
  creator_roll integer,
  opponent_roll integer,
  winner_id uuid REFERENCES users(id),
  expires_at timestamptz NOT NULL,
  revealed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT duel_matches_code_len_chk CHECK (char_length(code) BETWEEN 4 AND 32),
  CONSTRAINT duel_matches_code_fmt_chk CHECK (code ~ '^[A-Z0-9]+$'),
  CONSTRAINT duel_matches_game_chk CHECK (game_code = 'duel'),
  CONSTRAINT duel_matches_status_chk CHECK (status IN ('waiting', 'ready', 'revealed', 'expired', 'cancelled')),
  CONSTRAINT duel_matches_no_self_chk CHECK (opponent_id IS NULL OR opponent_id <> creator_id),
  CONSTRAINT duel_matches_creator_roll_chk CHECK (creator_roll IS NULL OR creator_roll BETWEEN 0 AND 9999),
  CONSTRAINT duel_matches_opponent_roll_chk CHECK (opponent_roll IS NULL OR opponent_roll BETWEEN 0 AND 9999),
  CONSTRAINT duel_matches_hash_fmt_chk CHECK (server_seed_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT duel_matches_seed_len_chk CHECK (
    char_length(creator_seed) BETWEEN 1 AND 128
    AND (opponent_seed IS NULL OR char_length(opponent_seed) BETWEEN 1 AND 128)
  ),
  CONSTRAINT duel_matches_revealed_chk CHECK (
    status <> 'revealed' OR (
      opponent_id IS NOT NULL AND opponent_seed IS NOT NULL
      AND creator_roll IS NOT NULL AND opponent_roll IS NOT NULL
      AND revealed_at IS NOT NULL
    )
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS duel_matches_code_uq ON duel_matches (code);
CREATE INDEX IF NOT EXISTS duel_matches_creator_idx ON duel_matches (creator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS duel_matches_opponent_idx ON duel_matches (opponent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS duel_matches_status_expires_idx ON duel_matches (status, expires_at);
CREATE INDEX IF NOT EXISTS duel_matches_pair_revealed_idx ON duel_matches (creator_id, opponent_id, revealed_at DESC);

-- 种子与双方身份固化；终态（revealed/expired/cancelled）不可再迁移
CREATE OR REPLACE FUNCTION duel_seeds_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.server_seed <> OLD.server_seed OR NEW.server_seed_hash <> OLD.server_seed_hash
     OR NEW.creator_id <> OLD.creator_id OR NEW.code <> OLD.code OR NEW.creator_seed <> OLD.creator_seed
     OR (OLD.opponent_id IS NOT NULL AND NEW.opponent_id IS DISTINCT FROM OLD.opponent_id)
     OR (OLD.opponent_seed IS NOT NULL AND NEW.opponent_seed IS DISTINCT FROM OLD.opponent_seed) THEN
    RAISE EXCEPTION 'duel_seeds_immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IN ('revealed', 'expired', 'cancelled') AND NEW.status <> OLD.status THEN
    RAISE EXCEPTION 'duel_terminal_state_immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'revealed' AND (
       NEW.creator_roll IS DISTINCT FROM OLD.creator_roll
       OR NEW.opponent_roll IS DISTINCT FROM OLD.opponent_roll
       OR NEW.winner_id IS DISTINCT FROM OLD.winner_id
       OR NEW.revealed_at IS DISTINCT FROM OLD.revealed_at
     ) THEN
    RAISE EXCEPTION 'duel_result_immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS duel_matches_seeds_immutable ON duel_matches;
CREATE TRIGGER duel_matches_seeds_immutable
  BEFORE UPDATE ON duel_matches
  FOR EACH ROW EXECUTE FUNCTION duel_seeds_immutable();

-- V1.0 开关种子（默认关闭）
INSERT INTO feature_flags(key, description, requires_approval) VALUES
 ('v10.games.duel','好友对战（免费娱乐；仅固定参与 HP/XP，无任何 HP 扣除或输赢转移）',false)
ON CONFLICT (key) DO NOTHING;

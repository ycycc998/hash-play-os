-- HASH PLAY OS — M3 娱乐积分（HP）/ 成长经验（XP）/ 统一账本 / 任务系统
-- PostgreSQL 17 方言（兼容 PGlite），可重复幂等执行。
-- 红线：HP 仅用于平台内部非现金娱乐权益，无充值/提现/交易/投注/返佣字段。

CREATE TABLE IF NOT EXISTS point_accounts (
  user_id uuid PRIMARY KEY REFERENCES users(id),
  hp_balance integer NOT NULL DEFAULT 0,
  xp integer NOT NULL DEFAULT 0,
  level integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT point_accounts_hp_non_neg_chk CHECK (hp_balance >= 0),
  CONSTRAINT point_accounts_xp_non_neg_chk CHECK (xp >= 0),
  CONSTRAINT point_accounts_level_min_chk CHECK (level >= 1)
);

CREATE TABLE IF NOT EXISTS point_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  currency text NOT NULL,
  delta integer NOT NULL,
  reason text NOT NULL,
  ref_type text,
  ref_id text,
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT point_ledger_currency_chk CHECK (currency IN ('HP', 'XP')),
  CONSTRAINT point_ledger_delta_nonzero_chk CHECK (delta <> 0),
  CONSTRAINT point_ledger_xp_positive_chk CHECK (currency <> 'XP' OR delta > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS point_ledger_user_idempotency_uq ON point_ledger (user_id, idempotency_key);
CREATE INDEX IF NOT EXISTS point_ledger_user_created_idx ON point_ledger (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS point_ledger_created_idx ON point_ledger (created_at DESC);

CREATE TABLE IF NOT EXISTS task_definitions (
  code text PRIMARY KEY,
  name text NOT NULL,
  name_key text NOT NULL,
  description_key text NOT NULL,
  kind text NOT NULL,
  target integer NOT NULL DEFAULT 1,
  reward_hp integer NOT NULL DEFAULT 0,
  reward_xp integer NOT NULL DEFAULT 0,
  daily_limit integer,
  enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT task_definitions_kind_chk CHECK (kind IN ('newbie', 'daily', 'achievement')),
  CONSTRAINT task_definitions_target_pos_chk CHECK (target > 0),
  CONSTRAINT task_definitions_reward_hp_non_neg_chk CHECK (reward_hp >= 0),
  CONSTRAINT task_definitions_reward_xp_non_neg_chk CHECK (reward_xp >= 0),
  CONSTRAINT task_definitions_daily_limit_pos_chk CHECK (daily_limit IS NULL OR daily_limit > 0),
  CONSTRAINT task_definitions_version_pos_chk CHECK (version > 0)
);

CREATE TABLE IF NOT EXISTS user_task_progress (
  user_id uuid NOT NULL REFERENCES users(id),
  task_code text NOT NULL REFERENCES task_definitions(code),
  period_key text NOT NULL,
  progress integer NOT NULL DEFAULT 0,
  target integer NOT NULL DEFAULT 1,
  claimed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, task_code, period_key),
  CONSTRAINT user_task_progress_non_neg_chk CHECK (progress >= 0),
  CONSTRAINT user_task_progress_target_pos_chk CHECK (target > 0)
);
CREATE INDEX IF NOT EXISTS user_task_progress_user_idx ON user_task_progress (user_id, period_key);

-- 账本只追加：禁止 UPDATE / DELETE（与 game_rounds 同款做法）
CREATE OR REPLACE FUNCTION point_ledger_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'point_ledger_immutable' USING ERRCODE = 'check_violation';
END;
$$;

DROP TRIGGER IF EXISTS point_ledger_immutable ON point_ledger;
CREATE TRIGGER point_ledger_immutable
  BEFORE UPDATE OR DELETE ON point_ledger
  FOR EACH ROW EXECUTE FUNCTION point_ledger_append_only();

-- 初始任务种子（幂等）：每日任务 period_key 使用 Asia/Phnom_Penh 日期 YYYY-MM-DD；新手任务使用 'lifetime'
INSERT INTO task_definitions (
  code, name, name_key, description_key, kind, target, reward_hp, reward_xp, daily_limit, enabled, sort_order, version
) VALUES
  ('newbie_bind_invite', '绑定邀请人', 'tasks.newbie_bind_invite.name', 'tasks.newbie_bind_invite.desc', 'newbie', 1, 10, 20, NULL, true, 10, 1),
  ('newbie_first_game', '完成首次挑战', 'tasks.newbie_first_game.name', 'tasks.newbie_first_game.desc', 'newbie', 1, 5, 15, NULL, true, 20, 1),
  ('newbie_set_nickname', '设置昵称', 'tasks.newbie_set_nickname.name', 'tasks.newbie_set_nickname.desc', 'newbie', 1, 3, 10, NULL, true, 30, 1),
  ('daily_signin', '每日签到', 'tasks.daily_signin.name', 'tasks.daily_signin.desc', 'daily', 1, 2, 10, 1, true, 110, 1),
  ('daily_play_3', '完成 3 次免费挑战', 'tasks.daily_play_3.name', 'tasks.daily_play_3.desc', 'daily', 3, 3, 15, 1, true, 120, 1)
ON CONFLICT (code) DO NOTHING;

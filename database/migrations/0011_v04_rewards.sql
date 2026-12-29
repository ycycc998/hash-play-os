-- M4 B07 / V0.4 平台内部虚拟权益兑换。幂等，可重复执行。
-- 红线：仅平台内部非现金虚拟权益；数据库 CHECK 锁定 grant_type 白名单（cosmetic/title/event_pass），
-- 不包含任何真实资金、实物、卡密或可交易字段。兑换记录只追加（触发器禁止 UPDATE / DELETE）。

CREATE TABLE IF NOT EXISTS reward_items (
  code text PRIMARY KEY,
  name text NOT NULL,
  name_key text NOT NULL,
  description_key text NOT NULL,
  cost_hp integer NOT NULL,
  grant_type text NOT NULL,
  grant_ref text NOT NULL,
  stock integer,
  per_user_limit integer,
  enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reward_items_code_fmt_chk CHECK (code ~ '^[a-z0-9_]{1,64}$'),
  CONSTRAINT reward_items_cost_pos_chk CHECK (cost_hp > 0),
  CONSTRAINT reward_items_grant_type_chk CHECK (grant_type IN ('cosmetic', 'title', 'event_pass')),
  CONSTRAINT reward_items_grant_ref_nonempty_chk CHECK (char_length(grant_ref) > 0),
  CONSTRAINT reward_items_stock_non_neg_chk CHECK (stock IS NULL OR stock >= 0),
  CONSTRAINT reward_items_per_user_limit_pos_chk CHECK (per_user_limit IS NULL OR per_user_limit > 0)
);
CREATE INDEX IF NOT EXISTS reward_items_enabled_sort_idx ON reward_items (enabled, sort_order, code);

CREATE TABLE IF NOT EXISTS reward_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  reward_code text NOT NULL REFERENCES reward_items(code),
  cost_hp integer NOT NULL,
  grant_type text NOT NULL,
  grant_ref text NOT NULL,
  status text NOT NULL DEFAULT 'completed',
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reward_redemptions_cost_pos_chk CHECK (cost_hp > 0),
  CONSTRAINT reward_redemptions_grant_type_chk CHECK (grant_type IN ('cosmetic', 'title', 'event_pass')),
  CONSTRAINT reward_redemptions_status_chk CHECK (status IN ('completed')),
  CONSTRAINT reward_redemptions_idempotency_nonempty_chk CHECK (char_length(idempotency_key) BETWEEN 1 AND 128)
);
CREATE UNIQUE INDEX IF NOT EXISTS reward_redemptions_user_idempotency_uq ON reward_redemptions (user_id, idempotency_key);
CREATE INDEX IF NOT EXISTS reward_redemptions_user_created_idx ON reward_redemptions (user_id, created_at);
CREATE INDEX IF NOT EXISTS reward_redemptions_reward_idx ON reward_redemptions (reward_code, user_id);

CREATE OR REPLACE FUNCTION reward_redemptions_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'reward_redemptions_immutable' USING ERRCODE = 'check_violation';
END;
$$;

DROP TRIGGER IF EXISTS reward_redemptions_immutable ON reward_redemptions;
CREATE TRIGGER reward_redemptions_immutable
  BEFORE UPDATE OR DELETE ON reward_redemptions
  FOR EACH ROW EXECUTE FUNCTION reward_redemptions_append_only();

-- 初始内部虚拟权益种子（幂等）。全部为非现金虚拟内容；cosmetic 引用内置装饰 code。
INSERT INTO reward_items (
  code, name, name_key, description_key, cost_hp, grant_type, grant_ref, stock, per_user_limit, enabled, sort_order
) VALUES
  ('reward_avatar_nova', '新星头像', 'rewards.reward_avatar_nova.name', 'rewards.reward_avatar_nova.desc', 20, 'cosmetic', 'avatar_nova', NULL, 1, true, 10),
  ('reward_frame_bronze', '青铜头像框', 'rewards.reward_frame_bronze.name', 'rewards.reward_frame_bronze.desc', 30, 'cosmetic', 'frame_bronze', NULL, 1, true, 20),
  ('reward_title_veteran', '资深挑战者称号', 'rewards.reward_title_veteran.name', 'rewards.reward_title_veteran.desc', 50, 'title', 'title_veteran', NULL, 1, true, 30),
  ('reward_event_pass_weekly', '周活动入场标记', 'rewards.reward_event_pass_weekly.name', 'rewards.reward_event_pass_weekly.desc', 40, 'event_pass', 'weekly_event_pass', 100, 1, true, 40)
ON CONFLICT (code) DO NOTHING;

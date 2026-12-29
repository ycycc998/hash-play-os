-- V0.5 增长激励（G04）：被邀请人完成首局后给邀请人发放固定娱乐激励。
-- 只追加账本；负数为冲正流水（被邀请人封禁时）。幂等，可重复执行。
-- 红线：奖励只有平台内 HP / XP，固定值与输赢无关，不可交易、不可兑现。

CREATE TABLE IF NOT EXISTS growth_rewards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inviter_id uuid NOT NULL REFERENCES users(id),
  invitee_id uuid NOT NULL REFERENCES users(id),
  kind text NOT NULL,
  amount_hp integer NOT NULL,
  amount_xp integer NOT NULL,
  status text NOT NULL,
  reason text,
  round_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT growth_rewards_kind_chk CHECK (kind IN ('invite_activation', 'invite_activation_reversal')),
  CONSTRAINT growth_rewards_status_chk CHECK (status IN ('granted', 'pending_review')),
  CONSTRAINT growth_rewards_amount_chk CHECK (amount_hp >= 0 AND amount_xp >= 0),
  CONSTRAINT growth_rewards_self_chk CHECK (inviter_id <> invitee_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS growth_rewards_inviter_invitee_kind_uq
  ON growth_rewards (inviter_id, invitee_id, kind);
CREATE INDEX IF NOT EXISTS growth_rewards_inviter_created_idx ON growth_rewards (inviter_id, created_at DESC);
CREATE INDEX IF NOT EXISTS growth_rewards_invitee_idx ON growth_rewards (invitee_id);

CREATE OR REPLACE FUNCTION growth_rewards_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'growth_rewards_immutable' USING ERRCODE = 'check_violation';
END;
$$;

DROP TRIGGER IF EXISTS growth_rewards_immutable ON growth_rewards;
CREATE TRIGGER growth_rewards_immutable
  BEFORE UPDATE OR DELETE ON growth_rewards
  FOR EACH ROW EXECUTE FUNCTION growth_rewards_append_only();

INSERT INTO feature_flags(key, description, requires_approval) VALUES
 ('v05.growth_rewards','邀请激活激励（被邀请人完成首局后向邀请人发放固定 HP/XP）',false)
ON CONFLICT (key) DO NOTHING;

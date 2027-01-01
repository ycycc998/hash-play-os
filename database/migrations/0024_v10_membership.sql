-- V1.0 M4-B20（会员权益 + 合规订阅骨架）：默认关闭且需审批。只追加、幂等；不改写 0000–0023。
-- 红线：权益仅限外观/体验层；不存价格、银行卡、钱包地址；不接任何真实支付网关。

CREATE TABLE IF NOT EXISTS membership_plans (
  code text PRIMARY KEY,
  name text NOT NULL,
  tier integer NOT NULL,
  perks_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  enabled boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES admins(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT membership_plans_code_chk CHECK (code ~ '^[a-z][a-z0-9_]{1,31}$'),
  CONSTRAINT membership_plans_name_chk CHECK (char_length(name) BETWEEN 1 AND 64),
  CONSTRAINT membership_plans_tier_chk CHECK (tier BETWEEN 1 AND 9)
);

CREATE TABLE IF NOT EXISTS subscription_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  plan_code text NOT NULL REFERENCES membership_plans(code),
  provider text NOT NULL,
  provider_ref text NOT NULL,
  status text NOT NULL,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT subscription_orders_ref_uq UNIQUE (provider, provider_ref),
  CONSTRAINT subscription_orders_idem_uq UNIQUE (provider, idempotency_key),
  CONSTRAINT subscription_orders_status_chk CHECK (status IN ('pending', 'active', 'refunded', 'cancelled', 'expired')),
  CONSTRAINT subscription_orders_period_chk CHECK (period_end > period_start)
);
CREATE INDEX IF NOT EXISTS subscription_orders_user_idx ON subscription_orders (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  plan_code text NOT NULL REFERENCES membership_plans(code),
  status text NOT NULL DEFAULT 'active',
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  source text NOT NULL,
  order_id uuid REFERENCES subscription_orders(id),
  granted_by uuid REFERENCES admins(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_memberships_status_chk CHECK (status IN ('active', 'expired', 'cancelled')),
  CONSTRAINT user_memberships_source_chk CHECK (source IN ('manual_grant', 'approved_subscription')),
  CONSTRAINT user_memberships_period_chk CHECK (ends_at > starts_at),
  CONSTRAINT user_memberships_order_uq UNIQUE (order_id)
);
CREATE INDEX IF NOT EXISTS user_memberships_user_idx ON user_memberships (user_id, ends_at DESC);

INSERT INTO feature_flags(key, description, requires_approval) VALUES
  ('v10.membership', '会员权益（默认关闭；需创始人批准 + 法务与平台政策审核；仅外观/体验权益）', true),
  ('v10.subscription', '合规订阅骨架（默认关闭；需创始人批准 + 法务与平台政策审核；不接真实支付）', true)
ON CONFLICT (key) DO NOTHING;

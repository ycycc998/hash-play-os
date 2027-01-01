-- V1.0 M4-B21：第三方游戏接入骨架（受 v10.third_party 门禁：默认关闭且 requires_approval=true）
-- 只追加、幂等，可重复执行；不改写 0000–0022。
-- 红线：仅免费娱乐。第三方只能通过 HMAC 签名回调上报「完成一次娱乐局」触发固定限额 HP/XP；
-- 不提供任何资金/充值/提现/转账/扣分接口；票据与密钥均只存哈希（非明文），不存 telegramId / initData / 会话 token。

-- ============ 1. 第三方应用 ============
CREATE TABLE IF NOT EXISTS third_party_apps (
  code text PRIMARY KEY,
  name text NOT NULL,
  name_key text NOT NULL,
  origin_url text NOT NULL,
  secret_hash text NOT NULL,
  icon_key text NOT NULL DEFAULT 'third_party',
  sort_order integer NOT NULL DEFAULT 100,
  enabled boolean NOT NULL DEFAULT false,
  daily_hp_cap integer NOT NULL DEFAULT 0,
  allowed_scopes text[] NOT NULL DEFAULT '{}'::text[],
  created_by uuid REFERENCES admins(id),
  approved_by uuid REFERENCES admins(id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT third_party_apps_code_fmt_chk CHECK (code ~ '^[a-z][a-z0-9_]{1,31}$'),
  CONSTRAINT third_party_apps_name_len_chk CHECK (char_length(name) BETWEEN 1 AND 64),
  -- origin_url 只允许 https://host[:port]（服务层另做白名单与 IP/localhost 校验）
  CONSTRAINT third_party_apps_origin_https_chk CHECK (
    origin_url ~ '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?([.][a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?$'
    AND origin_url NOT LIKE '%localhost%'
  ),
  CONSTRAINT third_party_apps_secret_hash_chk CHECK (secret_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT third_party_apps_icon_key_chk CHECK (icon_key ~ '^[a-z0-9_-]{1,32}$'),
  CONSTRAINT third_party_apps_sort_order_chk CHECK (sort_order BETWEEN 0 AND 9999),
  -- 日 HP 上限：0 = 不发放（最保守默认值）；硬上限 20 HP/日/用户
  CONSTRAINT third_party_apps_daily_hp_cap_chk CHECK (daily_hp_cap BETWEEN 0 AND 20),
  -- 仅允许非资金类 scope 白名单
  CONSTRAINT third_party_apps_allowed_scopes_chk CHECK (allowed_scopes <@ ARRAY['session_completed']::text[]),
  CONSTRAINT third_party_apps_approval_pair_chk CHECK ((approved_by IS NULL) = (approved_at IS NULL))
);
CREATE INDEX IF NOT EXISTS third_party_apps_enabled_sort_idx ON third_party_apps (enabled, sort_order ASC, code ASC);

-- ============ 2. 一次性启动票据（只存 sha256(ticket) 哈希，不存明文） ============
CREATE TABLE IF NOT EXISTS third_party_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_code text NOT NULL REFERENCES third_party_apps(code),
  user_id uuid NOT NULL REFERENCES users(id),
  nonce text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT third_party_tickets_nonce_uq UNIQUE (nonce),
  CONSTRAINT third_party_tickets_nonce_fmt_chk CHECK (nonce ~ '^[a-f0-9]{64}$'),
  CONSTRAINT third_party_tickets_expiry_chk CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS third_party_tickets_app_user_idx ON third_party_tickets (app_code, user_id, created_at DESC);

-- ============ 3. 第三方完成局回调记录（只追加；触发器禁止 UPDATE/DELETE；幂等 key） ============
CREATE TABLE IF NOT EXISTS third_party_rounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_code text NOT NULL REFERENCES third_party_apps(code),
  user_id uuid NOT NULL REFERENCES users(id),
  ticket_id uuid NOT NULL REFERENCES third_party_tickets(id),
  game_round_external_id text NOT NULL,
  idempotency_key text NOT NULL,
  nonce text NOT NULL,
  status text NOT NULL,
  granted_hp integer NOT NULL DEFAULT 0,
  granted_xp integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT third_party_rounds_status_chk CHECK (status IN ('granted', 'capped')),
  CONSTRAINT third_party_rounds_grant_chk CHECK (granted_hp BETWEEN 0 AND 20 AND granted_xp BETWEEN 0 AND 40),
  CONSTRAINT third_party_rounds_ext_id_chk CHECK (char_length(game_round_external_id) BETWEEN 1 AND 128),
  CONSTRAINT third_party_rounds_idem_fmt_chk CHECK (idempotency_key ~ '^[A-Za-z0-9_.:-]{8,128}$'),
  CONSTRAINT third_party_rounds_nonce_fmt_chk CHECK (nonce ~ '^[A-Za-z0-9_-]{8,64}$'),
  CONSTRAINT third_party_rounds_app_idem_uq UNIQUE (app_code, idempotency_key),
  CONSTRAINT third_party_rounds_app_nonce_uq UNIQUE (app_code, nonce)
);
CREATE INDEX IF NOT EXISTS third_party_rounds_user_created_idx ON third_party_rounds (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS third_party_rounds_app_created_idx ON third_party_rounds (app_code, created_at DESC);

CREATE OR REPLACE FUNCTION third_party_rounds_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'third_party_rounds_immutable' USING ERRCODE = 'check_violation';
END;
$$;
DROP TRIGGER IF EXISTS third_party_rounds_immutable ON third_party_rounds;
CREATE TRIGGER third_party_rounds_immutable
  BEFORE UPDATE OR DELETE ON third_party_rounds
  FOR EACH ROW EXECUTE FUNCTION third_party_rounds_immutable();

-- ============ 4. 种子：默认关闭且需审批的功能开关 ============
INSERT INTO feature_flags(key, description, requires_approval) VALUES
  ('v10.third_party', '第三方游戏接入（默认关闭；需 super_admin 审批 + 供应商安全/合规审核；仅免费娱乐与固定限额 HP/XP，无资金/扣分）', true)
ON CONFLICT (key) DO NOTHING;

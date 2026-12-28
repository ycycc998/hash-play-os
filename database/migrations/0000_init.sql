-- HASH PLAY OS — V0.1 初始结构（PostgreSQL 17 方言，PGlite 测试同款）
-- 所有时间均为 timestamptz；主键由数据库 gen_random_uuid() 生成。

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_id bigint NOT NULL,
  username text,
  first_name text NOT NULL DEFAULT '',
  last_name text,
  nickname text,
  language_code text NOT NULL DEFAULT 'zh',
  status text NOT NULL DEFAULT 'active',
  invite_code text NOT NULL,
  invited_by uuid REFERENCES users(id),
  invite_bound_at timestamptz,
  notify_opt_in boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_telegram_positive_chk CHECK (telegram_id > 0),
  CONSTRAINT users_status_chk CHECK (status IN ('active', 'banned')),
  CONSTRAINT users_language_chk CHECK (language_code IN ('zh', 'en')),
  CONSTRAINT users_invite_code_fmt_chk CHECK (invite_code ~ '^[A-Z0-9]{8}$'),
  CONSTRAINT users_no_self_invite_chk CHECK (invited_by IS NULL OR invited_by <> id),
  CONSTRAINT users_nickname_len_chk CHECK (nickname IS NULL OR char_length(nickname) BETWEEN 1 AND 32)
);
CREATE UNIQUE INDEX IF NOT EXISTS users_telegram_id_uq ON users (telegram_id);
CREATE UNIQUE INDEX IF NOT EXISTS users_invite_code_uq ON users (invite_code);
CREATE INDEX IF NOT EXISTS users_invited_by_idx ON users (invited_by);
CREATE INDEX IF NOT EXISTS users_created_at_idx ON users (created_at);

CREATE TABLE IF NOT EXISTS invite_bindings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invitee_id uuid NOT NULL REFERENCES users(id),
  inviter_id uuid NOT NULL REFERENCES users(id),
  invite_code text NOT NULL,
  channel text NOT NULL DEFAULT 'telegram',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invite_bindings_no_self_chk CHECK (invitee_id <> inviter_id),
  CONSTRAINT invite_bindings_channel_chk CHECK (channel IN ('telegram', 'share_link', 'direct', 'unknown'))
);
CREATE UNIQUE INDEX IF NOT EXISTS invite_bindings_invitee_uq ON invite_bindings (invitee_id);
CREATE INDEX IF NOT EXISTS invite_bindings_inviter_idx ON invite_bindings (inviter_id);
CREATE INDEX IF NOT EXISTS invite_bindings_channel_idx ON invite_bindings (channel);
CREATE INDEX IF NOT EXISTS invite_bindings_created_at_idx ON invite_bindings (created_at);

CREATE TABLE IF NOT EXISTS invite_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL,
  invite_code text,
  user_id uuid REFERENCES users(id),
  inviter_id uuid REFERENCES users(id),
  channel text NOT NULL DEFAULT 'telegram',
  meta jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invite_events_code_idx ON invite_events (invite_code);
CREATE INDEX IF NOT EXISTS invite_events_type_idx ON invite_events (type);
CREATE INDEX IF NOT EXISTS invite_events_user_idx ON invite_events (user_id);

CREATE TABLE IF NOT EXISTS admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'super_admin',
  status text NOT NULL DEFAULT 'active',
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT admins_username_fmt_chk CHECK (char_length(username) BETWEEN 3 AND 32),
  CONSTRAINT admins_role_chk CHECK (role IN ('super_admin', 'operator', 'viewer')),
  CONSTRAINT admins_status_chk CHECK (status IN ('active', 'disabled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS admins_username_uq ON admins (username);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_type text NOT NULL,
  subject_id uuid NOT NULL,
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_used_at timestamptz,
  ip text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sessions_subject_type_chk CHECK (subject_type IN ('user', 'admin'))
);
CREATE UNIQUE INDEX IF NOT EXISTS sessions_token_hash_uq ON sessions (token_hash);
CREATE INDEX IF NOT EXISTS sessions_subject_idx ON sessions (subject_type, subject_id);
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_type text NOT NULL,
  actor_id text,
  actor_label text,
  action text NOT NULL,
  target_type text,
  target_id text,
  meta jsonb,
  ip text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT audit_logs_actor_type_chk CHECK (actor_type IN ('user', 'admin', 'system'))
);
CREATE INDEX IF NOT EXISTS audit_logs_action_idx ON audit_logs (action);
CREATE INDEX IF NOT EXISTS audit_logs_created_at_idx ON audit_logs (created_at);

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  type text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notifications_type_chk CHECK (type IN ('friend_joined', 'system'))
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, created_at);
CREATE INDEX IF NOT EXISTS notifications_unread_idx ON notifications (user_id, read_at);

CREATE TABLE IF NOT EXISTS events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id),
  name text NOT NULL,
  payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_name_idx ON events (name);

-- ============ 反作弊触发器（数据库层双保险） ============

-- 1) 邀请关系首绑不可改；禁止自邀；禁止 A→B→A 循环
CREATE OR REPLACE FUNCTION hashplay_guard_invite_binding() RETURNS trigger AS $$
DECLARE
  cur uuid;
  depth integer := 0;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.invited_by IS NOT NULL AND NEW.invited_by IS DISTINCT FROM OLD.invited_by THEN
      RAISE EXCEPTION 'invite_binding_immutable' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW.invited_by IS NOT NULL THEN
    IF NEW.invited_by = NEW.id THEN
      RAISE EXCEPTION 'invite_self_not_allowed' USING ERRCODE = 'check_violation';
    END IF;
    cur := NEW.invited_by;
    WHILE cur IS NOT NULL AND depth < 1000 LOOP
      IF cur = NEW.id THEN
        RAISE EXCEPTION 'invite_cycle_detected' USING ERRCODE = 'check_violation';
      END IF;
      SELECT u.invited_by INTO cur FROM users u WHERE u.id = cur;
      depth := depth + 1;
    END LOOP;
  END IF;

  IF NEW.invited_by IS NOT NULL AND NEW.invite_bound_at IS NULL THEN
    NEW.invite_bound_at := now();
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS users_invite_binding_guard ON users;
CREATE TRIGGER users_invite_binding_guard
  BEFORE INSERT OR UPDATE OF invited_by ON users
  FOR EACH ROW EXECUTE FUNCTION hashplay_guard_invite_binding();

-- 2) invite_bindings 只允许新增，不允许改写或删除（绑定记录即事实）
CREATE OR REPLACE FUNCTION hashplay_forbid_binding_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'invite_binding_immutable' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS invite_bindings_immutable ON invite_bindings;
CREATE TRIGGER invite_bindings_immutable
  BEFORE UPDATE OR DELETE ON invite_bindings
  FOR EACH ROW EXECUTE FUNCTION hashplay_forbid_binding_mutation();

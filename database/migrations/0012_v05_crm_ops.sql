-- V0.5 第一批：轻量 CRM（标签/备注）、活动/参与、消息模板/派发、用户反馈工单、日指标快照。
-- 幂等，可重复执行。PostgreSQL 17 方言（兼容 PGlite）。
-- 红线：无任何敏感隐私列（手机号/证件/地址/支付/钱包/卡密）与资金字段；
-- 备注、反馈正文仅存纯文本（长度上限 2000，前端渲染需转义）；奖励仅平台内固定 HP/XP 与内置装饰键。

-- ============ 1. 用户标签（字典 + 关联） ============
CREATE TABLE IF NOT EXISTS user_tags (
  code text PRIMARY KEY,
  name text NOT NULL,
  color text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_tags_code_fmt_chk CHECK (code ~ '^[a-z0-9_]{1,64}$'),
  CONSTRAINT user_tags_name_len_chk CHECK (char_length(name) BETWEEN 1 AND 32),
  CONSTRAINT user_tags_color_len_chk CHECK (color IS NULL OR char_length(color) BETWEEN 1 AND 32)
);
CREATE UNIQUE INDEX IF NOT EXISTS user_tags_name_uq ON user_tags (name);
CREATE INDEX IF NOT EXISTS user_tags_created_at_idx ON user_tags (created_at);

CREATE TABLE IF NOT EXISTS user_tag_links (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tag_code text NOT NULL REFERENCES user_tags(code) ON DELETE CASCADE,
  assigned_by uuid REFERENCES admins(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, tag_code)
);
CREATE INDEX IF NOT EXISTS user_tag_links_tag_created_idx ON user_tag_links (tag_code, created_at DESC);
CREATE INDEX IF NOT EXISTS user_tag_links_user_created_idx ON user_tag_links (user_id, created_at DESC);

-- ============ 2. 用户备注（只存纯文本） ============
CREATE TABLE IF NOT EXISTS user_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_admin_id uuid NOT NULL REFERENCES admins(id),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_notes_body_len_chk CHECK (char_length(body) BETWEEN 1 AND 2000)
);
CREATE INDEX IF NOT EXISTS user_notes_user_created_idx ON user_notes (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS user_notes_admin_created_idx ON user_notes (author_admin_id, created_at DESC);

-- ============ 3. 活动配置与参与（M4-B11 消费；本批只建表） ============
CREATE TABLE IF NOT EXISTS campaigns (
  code text PRIMARY KEY,
  name text NOT NULL,
  name_key text,
  description_key text,
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  reward_hp integer NOT NULL DEFAULT 0,
  reward_xp integer NOT NULL DEFAULT 0,
  reward_cosmetic_code text REFERENCES cosmetic_items(code),
  enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT campaigns_code_fmt_chk CHECK (code ~ '^[a-z0-9_]{1,64}$'),
  CONSTRAINT campaigns_name_len_chk CHECK (char_length(name) BETWEEN 1 AND 64),
  CONSTRAINT campaigns_window_chk CHECK (ends_at > starts_at),
  CONSTRAINT campaigns_reward_hp_non_neg_chk CHECK (reward_hp >= 0),
  CONSTRAINT campaigns_reward_xp_non_neg_chk CHECK (reward_xp >= 0)
);
CREATE INDEX IF NOT EXISTS campaigns_enabled_window_idx ON campaigns (enabled, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS campaigns_created_at_idx ON campaigns (created_at DESC);

CREATE TABLE IF NOT EXISTS campaign_participations (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  campaign_id text NOT NULL REFERENCES campaigns(code) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  PRIMARY KEY (user_id, campaign_id),
  CONSTRAINT campaign_participations_claim_after_join_chk CHECK (claimed_at IS NULL OR claimed_at >= joined_at)
);
CREATE INDEX IF NOT EXISTS campaign_participations_campaign_joined_idx ON campaign_participations (campaign_id, joined_at DESC);
CREATE INDEX IF NOT EXISTS campaign_participations_user_joined_idx ON campaign_participations (user_id, joined_at DESC);

-- ============ 4. 消息模板与幂等派发批次（M4-B11 消费；本批只建表） ============
CREATE TABLE IF NOT EXISTS message_templates (
  code text PRIMARY KEY,
  title_key text NOT NULL,
  body text NOT NULL,
  audience_filter jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT message_templates_code_fmt_chk CHECK (code ~ '^[a-z0-9_]{1,64}$'),
  CONSTRAINT message_templates_title_key_nonempty_chk CHECK (char_length(title_key) BETWEEN 1 AND 128),
  CONSTRAINT message_templates_body_len_chk CHECK (char_length(body) BETWEEN 1 AND 2000),
  CONSTRAINT message_templates_audience_object_chk CHECK (jsonb_typeof(audience_filter) = 'object')
);
CREATE INDEX IF NOT EXISTS message_templates_created_at_idx ON message_templates (created_at DESC);

CREATE TABLE IF NOT EXISTS message_dispatches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_code text NOT NULL REFERENCES message_templates(code),
  admin_id uuid NOT NULL REFERENCES admins(id),
  idempotency_key text NOT NULL,
  total integer NOT NULL DEFAULT 0,
  enqueued_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT message_dispatches_idempotency_len_chk CHECK (char_length(idempotency_key) BETWEEN 1 AND 128),
  CONSTRAINT message_dispatches_counts_non_neg_chk CHECK (total >= 0 AND enqueued_count >= 0 AND skipped_count >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS message_dispatches_idempotency_uq ON message_dispatches (idempotency_key);
CREATE INDEX IF NOT EXISTS message_dispatches_template_created_idx ON message_dispatches (template_code, created_at DESC);
CREATE INDEX IF NOT EXISTS message_dispatches_admin_created_idx ON message_dispatches (admin_id, created_at DESC);

-- ============ 5. 用户反馈工单与回复（M4-B12 消费；本批只建表） ============
CREATE TABLE IF NOT EXISTS feedback_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT feedback_tickets_body_len_chk CHECK (char_length(body) BETWEEN 1 AND 2000),
  CONSTRAINT feedback_tickets_status_chk CHECK (status IN ('open', 'replied', 'closed'))
);
CREATE INDEX IF NOT EXISTS feedback_tickets_user_created_idx ON feedback_tickets (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS feedback_tickets_status_created_idx ON feedback_tickets (status, created_at DESC);
CREATE INDEX IF NOT EXISTS feedback_tickets_created_at_idx ON feedback_tickets (created_at DESC);

CREATE TABLE IF NOT EXISTS feedback_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES feedback_tickets(id) ON DELETE CASCADE,
  admin_id uuid NOT NULL REFERENCES admins(id),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT feedback_replies_body_len_chk CHECK (char_length(body) BETWEEN 1 AND 2000)
);
CREATE INDEX IF NOT EXISTS feedback_replies_ticket_created_idx ON feedback_replies (ticket_id, created_at ASC);

-- ============ 6. 日指标快照（可选只读缓存；源头始终可重算） ============
CREATE TABLE IF NOT EXISTS daily_metrics_snapshots (
  date date NOT NULL,
  metric_key text NOT NULL,
  value_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (date, metric_key),
  CONSTRAINT daily_metrics_snapshots_metric_nonempty_chk CHECK (char_length(metric_key) BETWEEN 1 AND 64)
);

-- ============ 7. V0.5 开关种子（全部默认关闭） ============
INSERT INTO feature_flags(key, description, requires_approval) VALUES
 ('v05.crm','轻量 CRM：用户标签、备注与按标签/等级筛选（管理端）',false),
 ('v05.analytics','渠道分析与运营统计看板（管理端只读聚合）',false),
 ('v05.campaigns','定时活动配置与参与（固定 HP/XP/内置装饰；商业化活动须另行审批）',false),
 ('v05.feedback','用户反馈工单与后台回复（站内通知）',false)
ON CONFLICT (key) DO NOTHING;

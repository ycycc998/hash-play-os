-- V1.0 M4-B18：风控审计（规则 + 只追加告警；默认仅告警不自动封禁）
-- 仅站内风控告警与处置审计；不存多余隐私指纹（不复制完整 IP/联系方式）。

-- ============ 1. 风控规则 ============
CREATE TABLE IF NOT EXISTS risk_rules (
  code text PRIMARY KEY,
  threshold_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  severity text NOT NULL,
  action text NOT NULL DEFAULT 'alert_only',
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT risk_rules_code_chk CHECK (code ~ '^[a-z0-9_]{1,64}$'),
  CONSTRAINT risk_rules_threshold_obj_chk CHECK (jsonb_typeof(threshold_json) = 'object'),
  CONSTRAINT risk_rules_severity_chk CHECK (severity IN ('low', 'medium', 'high')),
  CONSTRAINT risk_rules_action_chk CHECK (action IN ('alert_only', 'flag_review'))
);

INSERT INTO risk_rules (code, threshold_json, severity, action, enabled) VALUES
 ('high_frequency_invite', '{"maxEvents":10,"windowMinutes":60}'::jsonb, 'high', 'alert_only', true),
 ('invite_rejected_burst', '{"maxEvents":5,"windowMinutes":10}'::jsonb, 'medium', 'alert_only', true),
 ('puzzle_abuse', '{"maxFailedAttempts":10,"windowMinutes":60}'::jsonb, 'medium', 'alert_only', true),
 ('admin_write_denied_burst', '{"maxDenied":5,"windowMinutes":10}'::jsonb, 'low', 'alert_only', true)
ON CONFLICT (code) DO NOTHING;

-- ============ 2. 风控告警 ============
CREATE TABLE IF NOT EXISTS risk_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  rule_code text NOT NULL REFERENCES risk_rules(code),
  severity text NOT NULL,
  evidence_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'open',
  handled_by uuid REFERENCES admins(id),
  handled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT risk_alerts_severity_chk CHECK (severity IN ('low', 'medium', 'high')),
  CONSTRAINT risk_alerts_status_chk CHECK (status IN ('open', 'confirmed', 'dismissed')),
  CONSTRAINT risk_alerts_evidence_obj_chk CHECK (jsonb_typeof(evidence_json) = 'object'),
  CONSTRAINT risk_alerts_handled_chk CHECK (
    (status = 'open' AND handled_by IS NULL AND handled_at IS NULL)
    OR (status IN ('confirmed', 'dismissed') AND handled_by IS NOT NULL AND handled_at IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS risk_alerts_status_created_idx ON risk_alerts (status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS risk_alerts_severity_created_idx ON risk_alerts (severity, created_at DESC);
CREATE INDEX IF NOT EXISTS risk_alerts_user_created_idx ON risk_alerts (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS risk_alerts_rule_user_created_idx ON risk_alerts (rule_code, user_id, created_at DESC);

-- ============ 3. V1.0 开关种子（默认关闭，无需批准） ============
INSERT INTO feature_flags(key, description, requires_approval) VALUES
 ('v10.risk', '风控审计：异常行为告警与处置（默认仅告警不自动封禁，免费）', false)
ON CONFLICT (key) DO NOTHING;

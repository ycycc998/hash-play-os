-- V1.0 M4-B17：客服中心多轮工单（演进自 V0.5 feedback_tickets）
-- 仅免费站内客服与满意度评价；无支付/隐私证件字段。

-- ============ 1. 扩展 feedback_tickets（幂等） ============
ALTER TABLE feedback_tickets ADD COLUMN IF NOT EXISTS assigned_admin_id uuid REFERENCES admins(id);
ALTER TABLE feedback_tickets ADD COLUMN IF NOT EXISTS priority text NOT NULL DEFAULT 'normal';
ALTER TABLE feedback_tickets ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'general';
ALTER TABLE feedback_tickets ADD COLUMN IF NOT EXISTS rating integer;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'feedback_tickets_priority_chk') THEN
    ALTER TABLE feedback_tickets
      ADD CONSTRAINT feedback_tickets_priority_chk CHECK (priority IN ('low', 'normal', 'high'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'feedback_tickets_category_chk') THEN
    ALTER TABLE feedback_tickets
      ADD CONSTRAINT feedback_tickets_category_chk CHECK (category IN ('general', 'account', 'invite', 'points', 'game', 'other'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'feedback_tickets_rating_chk') THEN
    ALTER TABLE feedback_tickets
      ADD CONSTRAINT feedback_tickets_rating_chk CHECK (rating IS NULL OR rating BETWEEN 1 AND 5);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS feedback_tickets_priority_created_idx ON feedback_tickets (priority, created_at DESC);
CREATE INDEX IF NOT EXISTS feedback_tickets_assigned_admin_idx ON feedback_tickets (assigned_admin_id, created_at DESC);

-- ============ 2. 多轮工单消息（用户 / 客服 / 系统；纯文本 ≤1000 字） ============
CREATE TABLE IF NOT EXISTS ticket_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES feedback_tickets(id) ON DELETE CASCADE,
  sender_type text NOT NULL,
  sender_id uuid NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ticket_messages_sender_type_chk CHECK (sender_type IN ('user', 'admin', 'system')),
  CONSTRAINT ticket_messages_body_len_chk CHECK (char_length(body) BETWEEN 1 AND 1000)
);
CREATE INDEX IF NOT EXISTS ticket_messages_ticket_created_idx ON ticket_messages (ticket_id, created_at ASC, id ASC);

-- ============ 3. 历史 V0.5 反馈工单/回复回填为初始消息（幂等） ============
INSERT INTO ticket_messages (ticket_id, sender_type, sender_id, body, created_at)
SELECT t.id, 'user', t.user_id, t.body, t.created_at
FROM feedback_tickets t
WHERE NOT EXISTS (SELECT 1 FROM ticket_messages m WHERE m.ticket_id = t.id);
-- 若存在历史工单但仅补齐系统迁移标记，确保再次执行不重复插入：通过上方 NOT EXISTS 按工单整体跳过。

INSERT INTO ticket_messages (ticket_id, sender_type, sender_id, body, created_at)
SELECT r.ticket_id, 'admin', r.admin_id, r.body, r.created_at
FROM feedback_replies r
WHERE NOT EXISTS (
  SELECT 1 FROM ticket_messages m
  WHERE m.ticket_id = r.ticket_id
    AND m.sender_type = 'admin'
    AND m.sender_id = r.admin_id
    AND m.body = r.body
    AND m.created_at = r.created_at
);

-- ============ 4. V1.0 开关种子（默认关闭，无需批准） ============
INSERT INTO feature_flags(key, description, requires_approval) VALUES
 ('v10.support', '客服中心：多轮工单、FAQ 与满意度评价（站内通知，免费）', false)
ON CONFLICT (key) DO NOTHING;

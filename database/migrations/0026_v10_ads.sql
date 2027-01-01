-- V1.0 M4-B20（广告管理骨架，M4_SPEC 6.10）：默认关闭且需审批。只追加、幂等；不改写 0000–0025。
-- 红线：不接任何第三方广告 SDK / 外链素材；统计只来自 ad_events 真实记录；不发放任何 HP/XP。

CREATE TABLE IF NOT EXISTS ad_placements (
  code text PRIMARY KEY,
  slot_type text NOT NULL,
  provider text NOT NULL DEFAULT 'none',
  daily_cap integer NOT NULL DEFAULT 0,
  enabled boolean NOT NULL DEFAULT false,
  config_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ad_placements_code_chk CHECK (code ~ '^[a-z][a-z0-9_]{1,31}$'),
  CONSTRAINT ad_placements_slot_type_chk CHECK (slot_type IN ('banner', 'rewarded_placeholder', 'interstitial')),
  CONSTRAINT ad_placements_provider_chk CHECK (provider ~ '^[a-z][a-z0-9_]{1,31}$'),
  CONSTRAINT ad_placements_daily_cap_chk CHECK (daily_cap BETWEEN 0 AND 100)
);

ALTER TABLE ad_placements ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES admins(id);

CREATE TABLE IF NOT EXISTS ad_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  placement_code text NOT NULL REFERENCES ad_placements(code),
  event_type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ad_events_type_chk CHECK (event_type IN ('impression', 'complete', 'skip'))
);
CREATE INDEX IF NOT EXISTS ad_events_user_placement_idx ON ad_events (user_id, placement_code, created_at);
CREATE INDEX IF NOT EXISTS ad_events_placement_idx ON ad_events (placement_code, created_at);

CREATE OR REPLACE FUNCTION ad_events_block_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ad_events_immutable';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS ad_events_immutable ON ad_events;
CREATE TRIGGER ad_events_immutable BEFORE UPDATE OR DELETE ON ad_events
  FOR EACH ROW EXECUTE FUNCTION ad_events_block_mutation();

INSERT INTO ad_placements (code, slot_type) VALUES
  ('home_banner', 'banner'),
  ('rewarded_slot', 'rewarded_placeholder'),
  ('interstitial_slot', 'interstitial')
ON CONFLICT (code) DO NOTHING;

INSERT INTO feature_flags(key, description, requires_approval) VALUES
  ('v10.ads', '广告管理骨架（默认关闭；需创始人批准 + 法务与平台政策审核；不接第三方广告 SDK）', true)
ON CONFLICT (key) DO NOTHING;

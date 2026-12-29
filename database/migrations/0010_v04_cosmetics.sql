-- M4 B06 / V0.4 内置头像、头像框与徽章。幂等，可重复执行。
-- 红线：只接受内置资源白名单键，不存外部 URL；装饰不可交易、不可转赠、不可变现。

CREATE TABLE IF NOT EXISTS cosmetic_items (
  code text PRIMARY KEY,
  type text NOT NULL,
  name text NOT NULL,
  name_key text NOT NULL,
  asset_key text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cosmetic_items_type_chk CHECK (type IN ('avatar', 'frame', 'badge')),
  CONSTRAINT cosmetic_items_code_fmt_chk CHECK (code ~ '^[a-z0-9_]{1,64}$'),
  CONSTRAINT cosmetic_items_asset_fmt_chk CHECK (asset_key ~ '^[a-z0-9_]{1,64}$')
);
CREATE INDEX IF NOT EXISTS cosmetic_items_type_asset_idx ON cosmetic_items (type, asset_key);
CREATE INDEX IF NOT EXISTS cosmetic_items_type_idx ON cosmetic_items (type, sort_order);

CREATE TABLE IF NOT EXISTS user_cosmetics (
  user_id uuid NOT NULL REFERENCES users(id),
  cosmetic_code text NOT NULL REFERENCES cosmetic_items(code),
  acquired_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, cosmetic_code)
);
CREATE INDEX IF NOT EXISTS user_cosmetics_cosmetic_idx ON user_cosmetics (cosmetic_code);

-- 用户当前佩戴（可空，表示使用默认外观）；实际生效时若物品被禁用则回退默认。
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_cosmetic text REFERENCES cosmetic_items(code);
ALTER TABLE users ADD COLUMN IF NOT EXISTS frame_cosmetic text REFERENCES cosmetic_items(code);
ALTER TABLE users ADD COLUMN IF NOT EXISTS badge_cosmetic text REFERENCES cosmetic_items(code);

-- 内置白名单装饰种子（幂等）。asset_key 与 shared-types COSMETIC_ASSET_KEYS 保持一致。
INSERT INTO cosmetic_items (code, type, name, name_key, asset_key, enabled, sort_order) VALUES
  ('avatar_default', 'avatar', '默认头像', 'cosmetics.avatar_default.name', 'avatar_default', true, 10),
  ('avatar_nova', 'avatar', '新星头像', 'cosmetics.avatar_nova.name', 'avatar_nova', true, 20),
  ('avatar_pixel', 'avatar', '像素头像', 'cosmetics.avatar_pixel.name', 'avatar_pixel', true, 30),
  ('avatar_leaf', 'avatar', '绿叶头像', 'cosmetics.avatar_leaf.name', 'avatar_leaf', true, 40),
  ('frame_bronze', 'frame', '青铜头像框', 'cosmetics.frame_bronze.name', 'frame_bronze', true, 110),
  ('frame_silver', 'frame', '白银头像框', 'cosmetics.frame_silver.name', 'frame_silver', true, 120),
  ('frame_gold', 'frame', '黄金头像框', 'cosmetics.frame_gold.name', 'frame_gold', true, 130),
  ('frame_neon', 'frame', '霓虹头像框', 'cosmetics.frame_neon.name', 'frame_neon', true, 140),
  ('badge_first_challenge', 'badge', '初次挑战徽章', 'cosmetics.badge_first_challenge.name', 'badge_first_challenge', true, 210),
  ('badge_veteran', 'badge', '资深挑战者徽章', 'cosmetics.badge_veteran.name', 'badge_veteran', true, 220),
  ('badge_inviter', 'badge', '邀请者徽章', 'cosmetics.badge_inviter.name', 'badge_inviter', true, 230),
  ('badge_level2', 'badge', 'L2 成长徽章', 'cosmetics.badge_level2.name', 'badge_level2', true, 240),
  ('badge_hp100', 'badge', '百点徽章', 'cosmetics.badge_hp100.name', 'badge_hp100', true, 250),
  ('badge_collector', 'badge', '探索者徽章', 'cosmetics.badge_collector.name', 'badge_collector', true, 260)
ON CONFLICT (code) DO NOTHING;

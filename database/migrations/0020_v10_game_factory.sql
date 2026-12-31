-- V1.0 M4-B16：游戏工厂配置器（白名单模板草稿 + 校验 + 发布；仅免费娱乐元数据，禁任意脚本）
-- 不新增业务玩法表；发布仅向既有 game_modules / game_rule_versions 写入不可变快照（触发器见 0001）。

CREATE TABLE IF NOT EXISTS game_factory_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_code text NOT NULL,
  template_type text NOT NULL,
  params_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft',
  created_by uuid NOT NULL REFERENCES admins(id),
  approved_by uuid REFERENCES admins(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT game_factory_drafts_code_chk CHECK (game_code ~ '^[a-z][a-z0-9_]{2,31}$'),
  CONSTRAINT game_factory_drafts_template_chk CHECK (template_type IN ('mod_bucket', 'range_split', 'wheel_sector', 'coin_flip')),
  CONSTRAINT game_factory_drafts_status_chk CHECK (status IN ('draft', 'validated', 'published', 'archived')),
  CONSTRAINT game_factory_drafts_params_obj_chk CHECK (jsonb_typeof(params_json) = 'object')
);
CREATE INDEX IF NOT EXISTS game_factory_drafts_status_created_idx ON game_factory_drafts (status, created_at DESC);
CREATE INDEX IF NOT EXISTS game_factory_drafts_code_idx ON game_factory_drafts (game_code);

INSERT INTO feature_flags(key, description, requires_approval) VALUES
 ('v10.factory', '游戏工厂配置器：白名单模板草稿/校验/发布（仅 super_admin 可发布，默认关闭）', false)
ON CONFLICT (key) DO NOTHING;

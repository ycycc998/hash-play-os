-- V1.1 / M5-B11：游戏工厂白名单模板扩展 —— 新增 range_split_multi（range_split 多区间变体）
-- 只追加、幂等，可重复执行；不新增表/列/flag，不改写 0000–0021，不触碰既有 game_modules / game_rule_versions 数据。
-- 约束语义：template_type ∈ 既有 4 种白名单模板 + range_split_multi（默认停用，发布仍由服务层 super_admin + 校验门禁）。

ALTER TABLE game_factory_drafts DROP CONSTRAINT IF EXISTS game_factory_drafts_template_chk;
ALTER TABLE game_factory_drafts ADD CONSTRAINT game_factory_drafts_template_chk CHECK (template_type IN (
  'mod_bucket', 'range_split', 'wheel_sector', 'coin_flip', 'range_split_multi'
));

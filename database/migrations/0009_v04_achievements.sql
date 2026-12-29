-- M4 B05 / V0.4 成就定义与用户领取记录。幂等，可重复执行。
-- 红线：奖励只有平台内非现金 HP / XP 与内置徽章键；无可交易/可兑现字段。

CREATE TABLE IF NOT EXISTS achievement_definitions (
  code text PRIMARY KEY,
  name text NOT NULL,
  name_key text NOT NULL,
  description_key text NOT NULL,
  metric_key text NOT NULL,
  threshold integer NOT NULL,
  reward_hp integer NOT NULL DEFAULT 0,
  reward_xp integer NOT NULL DEFAULT 0,
  badge_key text,
  enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT achievement_definitions_metric_chk CHECK (metric_key IN (
    'roundsCount', 'inviteCount', 'level', 'streakDays',
    'distinctGamesPlayed', 'puzzleSolvedCount', 'hp', 'xp'
  )),
  CONSTRAINT achievement_definitions_threshold_pos_chk CHECK (threshold > 0),
  CONSTRAINT achievement_definitions_reward_hp_non_neg_chk CHECK (reward_hp >= 0),
  CONSTRAINT achievement_definitions_reward_xp_non_neg_chk CHECK (reward_xp >= 0),
  CONSTRAINT achievement_definitions_version_pos_chk CHECK (version > 0)
);

CREATE TABLE IF NOT EXISTS user_achievements (
  user_id uuid NOT NULL REFERENCES users(id),
  achievement_code text NOT NULL REFERENCES achievement_definitions(code),
  unlocked_at timestamptz,
  claimed_at timestamptz,
  period_key text NOT NULL DEFAULT 'lifetime',
  PRIMARY KEY (user_id, achievement_code),
  CONSTRAINT user_achievements_period_chk CHECK (period_key = 'lifetime'),
  CONSTRAINT user_achievements_claimed_requires_unlock_chk CHECK (claimed_at IS NULL OR unlocked_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS user_achievements_user_idx ON user_achievements (user_id);

-- 初始成就种子（幂等）：全部与真实行为指标对齐，启用状态仍由 v04.achievements 开关控制。
INSERT INTO achievement_definitions (
  code, name, name_key, description_key, metric_key, threshold,
  reward_hp, reward_xp, badge_key, enabled, sort_order, version
) VALUES
  ('first_round', '首次挑战', 'achievements.first_round.name', 'achievements.first_round.desc', 'roundsCount', 1, 5, 10, 'badge_first_challenge', true, 10, 1),
  ('rounds_10', '完成 10 次挑战', 'achievements.rounds_10.name', 'achievements.rounds_10.desc', 'roundsCount', 10, 10, 20, 'badge_veteran', true, 20, 1),
  ('rounds_50', '完成 50 次挑战', 'achievements.rounds_50.name', 'achievements.rounds_50.desc', 'roundsCount', 50, 20, 50, 'badge_veteran', true, 30, 1),
  ('invite_1', '邀请 1 位好友', 'achievements.invite_1.name', 'achievements.invite_1.desc', 'inviteCount', 1, 10, 20, 'badge_inviter', true, 40, 1),
  ('level_2', '成长至 L2', 'achievements.level_2.name', 'achievements.level_2.desc', 'level', 2, 10, 20, 'badge_level2', true, 50, 1),
  ('hp_100', '累计获得 100 HP', 'achievements.hp_100.name', 'achievements.hp_100.desc', 'hp', 100, 0, 0, 'badge_hp100', true, 60, 1),
  ('explorer_3', '体验 3 款免费挑战', 'achievements.explorer_3.name', 'achievements.explorer_3.desc', 'distinctGamesPlayed', 3, 15, 30, 'badge_collector', true, 70, 1)
ON CONFLICT (code) DO NOTHING;

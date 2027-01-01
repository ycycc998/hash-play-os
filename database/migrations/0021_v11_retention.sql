-- V1.1 / M5.0（M5-B01）：免费赛季 / 7 日连签 / 隐私 / 通知偏好共用基础表
-- 只追加、幂等，可重复执行；不改写 0000–0020。
-- 红线：仅免费娱乐与固定平台内 HP/XP；无付费赛季、无排名奖励、无真实资金或可交易字段。
-- 时间口径统一 Asia/Phnom_Penh（UTC+7，db 以 timestamptz 存绝对时刻）。

-- ============ 1. 赛季 ============
CREATE TABLE IF NOT EXISTS seasons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  created_by uuid REFERENCES admins(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT seasons_code_fmt_chk CHECK (code ~ '^[a-z0-9_]{2,32}$'),
  CONSTRAINT seasons_name_len_chk CHECK (char_length(name) BETWEEN 1 AND 64),
  CONSTRAINT seasons_status_chk CHECK (status IN ('draft', 'active', 'ended')),
  CONSTRAINT seasons_window_chk CHECK (ends_at > starts_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS seasons_code_uq ON seasons (code);
CREATE INDEX IF NOT EXISTS seasons_status_starts_idx ON seasons (status, starts_at DESC);
-- 同一时间最多 1 个 active 赛季（数据库层兜底；发布时服务层先校验返回 409 SEASON_OVERLAP）
CREATE UNIQUE INDEX IF NOT EXISTS seasons_single_active_uq ON seasons (status) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS season_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  season_id uuid NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  code text NOT NULL,
  metric text NOT NULL,
  target integer NOT NULL,
  reward_hp integer NOT NULL,
  reward_xp integer NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT season_tasks_code_fmt_chk CHECK (code ~ '^[a-z0-9_]{2,64}$'),
  CONSTRAINT season_tasks_metric_chk CHECK (metric IN ('game_rounds', 'daily_signin', 'puzzle_solved', 'duel_revealed', 'explore_activity')),
  CONSTRAINT season_tasks_target_chk CHECK (target BETWEEN 1 AND 100),
  CONSTRAINT season_tasks_reward_hp_chk CHECK (reward_hp BETWEEN 1 AND 20),
  CONSTRAINT season_tasks_reward_xp_chk CHECK (reward_xp BETWEEN 1 AND 40),
  CONSTRAINT season_tasks_sort_order_chk CHECK (sort_order >= 0),
  CONSTRAINT season_tasks_season_code_uq UNIQUE (season_id, code)
);
CREATE INDEX IF NOT EXISTS season_tasks_season_sort_idx ON season_tasks (season_id, sort_order ASC, code ASC);

-- 赛季任务领取记录：只追加（触发器禁止 UPDATE / DELETE）
CREATE TABLE IF NOT EXISTS user_season_claims (
  user_id uuid NOT NULL REFERENCES users(id),
  season_id uuid NOT NULL REFERENCES seasons(id),
  task_id uuid NOT NULL REFERENCES season_tasks(id),
  claimed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, task_id)
);
CREATE INDEX IF NOT EXISTS user_season_claims_season_idx ON user_season_claims (season_id);
CREATE INDEX IF NOT EXISTS user_season_claims_user_claimed_idx ON user_season_claims (user_id, claimed_at DESC);

CREATE OR REPLACE FUNCTION user_season_claims_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'user_season_claims_immutable' USING ERRCODE = 'check_violation';
END;
$$;
DROP TRIGGER IF EXISTS user_season_claims_immutable ON user_season_claims;
CREATE TRIGGER user_season_claims_immutable
  BEFORE UPDATE OR DELETE ON user_season_claims
  FOR EACH ROW EXECUTE FUNCTION user_season_claims_immutable();

-- ============ 2. 7 日连签 ============
CREATE TABLE IF NOT EXISTS user_streaks (
  user_id uuid PRIMARY KEY REFERENCES users(id),
  current_streak integer NOT NULL DEFAULT 0,
  longest_streak integer NOT NULL DEFAULT 0,
  last_claim_date date,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_streaks_current_non_neg_chk CHECK (current_streak >= 0),
  CONSTRAINT user_streaks_longest_chk CHECK (longest_streak >= 0 AND longest_streak >= current_streak)
);

-- ============ 3. 隐私设置（榜单默认不展示） ============
CREATE TABLE IF NOT EXISTS user_privacy_settings (
  user_id uuid PRIMARY KEY REFERENCES users(id),
  leaderboard_opt_in boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============ 4. 通知分类偏好（默认全开；system 固定开启） ============
CREATE TABLE IF NOT EXISTS user_notification_prefs (
  user_id uuid PRIMARY KEY REFERENCES users(id),
  task_enabled boolean NOT NULL DEFAULT true,
  social_enabled boolean NOT NULL DEFAULT true,
  season_enabled boolean NOT NULL DEFAULT true,
  system_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_notification_prefs_system_on_chk CHECK (system_enabled = true)
);

-- ============ 5. 索引（若已存在等价索引则复用） ============
CREATE INDEX IF NOT EXISTS point_ledger_user_currency_created_idx
  ON point_ledger (user_id, currency, created_at);

-- ============ 6. 种子：6 个默认关闭的功能开关 ============
INSERT INTO feature_flags(key, description, requires_approval) VALUES
  ('v11.seasons', 'V1.1 免费赛季：赛季任务与固定 HP/XP 奖励（默认关闭）', false),
  ('v11.streak', 'V1.1 七日连签：连签状态与第 7 日固定 HP/XP 额外奖励（默认关闭）', false),
  ('v11.leaderboard', 'V1.1 真实榜单与隐私开关（默认关闭）', false),
  ('v11.featured', 'V1.1 今日精选玩法与每日首次固定 HP/XP 额外奖励（默认关闭）', false),
  ('v11.collection', 'V1.1 收藏只读聚合（默认关闭）', false),
  ('v11.notify_prefs', 'V1.1 站内通知分类偏好（默认关闭）', false)
ON CONFLICT (key) DO NOTHING;

-- ============ 7. 种子：示例免费赛季（draft，未发布；由 v11.seasons 开关与后台发布控制） ============
-- 周期 14 天；starts_at 对齐周一 00:00（Asia/Phnom_Penh，UTC+7）。
-- 7 条任务合计 +25 HP / +50 XP（保守上限，无装饰奖励、无排名奖励）。
INSERT INTO seasons(code, name, starts_at, ends_at, status) VALUES
  ('v11_s1_free', '免费赛季 S1', timestamptz '2027-01-04 00:00:00+07', timestamptz '2027-01-18 00:00:00+07', 'draft')
ON CONFLICT (code) DO NOTHING;

INSERT INTO season_tasks(season_id, code, metric, target, reward_hp, reward_xp, sort_order)
SELECT s.id, t.code, t.metric, t.target, t.reward_hp, t.reward_xp, t.sort_order
FROM seasons s
CROSS JOIN (VALUES
  ('s_play_5',    'game_rounds',      5,  3,  6, 10),
  ('s_play_15',   'game_rounds',      15, 5, 10, 20),
  ('s_signin_3',  'daily_signin',     3,  2,  4, 30),
  ('s_puzzle_1',  'puzzle_solved',    1,  3,  6, 40),
  ('s_duel_1',    'duel_revealed',    1,  3,  6, 50),
  ('s_explore_1', 'explore_activity', 1,  3,  6, 60),
  ('s_play_25',   'game_rounds',      25, 6, 12, 70)
) AS t(code, metric, target, reward_hp, reward_xp, sort_order)
WHERE s.code = 'v11_s1_free'
ON CONFLICT (season_id, code) DO NOTHING;

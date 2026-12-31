-- V1.0 M4-B22：查询索引优化（纯增量；只补索引，不改表结构/数据）
-- 覆盖高频查询：游戏历史（含游标分页）、通知列表、审计日志、活跃用户统计、会话清理。

CREATE INDEX IF NOT EXISTS game_rounds_user_created_id_idx ON game_rounds (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS game_rounds_user_game_created_id_idx ON game_rounds (user_id, game_code, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS game_rounds_created_idx ON game_rounds (created_at DESC);
CREATE INDEX IF NOT EXISTS users_last_seen_idx ON users (last_seen_at DESC);
CREATE INDEX IF NOT EXISTS notifications_user_created_id_idx ON notifications (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS audit_logs_created_id_idx ON audit_logs (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS sessions_expires_id_idx ON sessions (expires_at, id);

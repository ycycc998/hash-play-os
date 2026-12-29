-- V0.5 增长埋点（G03）：漏斗查询按 (name, created_at) 聚合。幂等。
CREATE INDEX IF NOT EXISTS events_name_created_at_idx ON events (name, created_at);

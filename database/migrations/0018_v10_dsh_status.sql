-- V1.0 M4-B19：DSH 只读监控接口开关（默认关闭；需配 DSH_READONLY_TOKEN）
-- 无需新表：/api/dsh/status 只读现有事实表与进程内滑窗统计。

INSERT INTO feature_flags(key, description, requires_approval) VALUES
 ('v10.dsh_status', 'DSH 只读监控接口（独立只读 token；默认关闭）', false)
ON CONFLICT (key) DO NOTHING;

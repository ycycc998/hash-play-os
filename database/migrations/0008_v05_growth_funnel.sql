-- V0.5 增长漏斗（G06）：只读聚合看板开关，默认关闭。幂等。
INSERT INTO feature_flags(key, description, requires_approval) VALUES
 ('v05.growth_funnel','增长漏斗看板（只读聚合 events / invite_bindings / growth_rewards）',false)
ON CONFLICT (key) DO NOTHING;

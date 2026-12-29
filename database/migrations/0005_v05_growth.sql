-- V0.5 增长归因（G02）：startapp payload 细分渠道。幂等，可重复执行。
-- 只新增可空列与一个默认关闭的开关，不改动已验收的 channel 取值与统计 SQL。
ALTER TABLE invite_bindings ADD COLUMN IF NOT EXISTS share_channel text;

INSERT INTO feature_flags(key, description, requires_approval) VALUES
 ('v05.growth_attribution','邀请细分渠道归因（startapp <邀请码>--<渠道>）',false)
ON CONFLICT (key) DO NOTHING;

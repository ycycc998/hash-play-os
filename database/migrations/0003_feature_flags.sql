-- M4 共用开关；重复执行保留已审批及运行配置。
CREATE TABLE IF NOT EXISTS feature_flags (
 key text PRIMARY KEY,
 description text NOT NULL,
 enabled boolean NOT NULL DEFAULT false,
 requires_approval boolean NOT NULL DEFAULT false,
 approved_by text,
 approved_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT feature_flags_approval_pair_chk CHECK ((approved_by IS NULL) = (approved_at IS NULL))
);
INSERT INTO feature_flags(key, description, requires_approval) VALUES
 ('v04.hash_color','哈希猜色',false),
 ('v04.lucky_wheel','幸运转盘',false),
 ('v04.hash_flip','哈希翻牌',false),
 ('v04.achievements','成就',false),
 ('v04.cosmetics','内部装饰',false),
 ('v04.rewards','内部虚拟权益；启用前确认无实物与卡券',true)
ON CONFLICT (key) DO NOTHING;

-- 复用消息表；兼容历史两种类型。
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_chk;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_chk CHECK (type IN (
 'friend_joined','system','achievement_unlocked','reward_redeemed',
 'campaign_notice','duel_invite','support_reply','risk_notice'
));

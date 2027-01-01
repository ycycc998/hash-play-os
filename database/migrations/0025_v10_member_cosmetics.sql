-- M4-B20 会员权益接线：会员专属装饰标记。默认 false（现有装饰行为不变）；幂等、只追加。
ALTER TABLE cosmetic_items ADD COLUMN IF NOT EXISTS member_only boolean NOT NULL DEFAULT false;

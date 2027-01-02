-- M4-F12 O1：记录用户是否手动选过界面语言。手动选过的，Telegram 登录不再用 language_code 覆盖。
-- 历史数据无法区分来源，默认 false（继续跟随 Telegram，直到用户下一次手动选择）。
ALTER TABLE users ADD COLUMN IF NOT EXISTS language_manual boolean NOT NULL DEFAULT false;

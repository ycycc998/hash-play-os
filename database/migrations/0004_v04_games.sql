-- 本批仅追加游戏种子；B05–B07 的业务表留待后续迁移。
INSERT INTO game_modules(code,name,enabled,rules_version,sort_order) VALUES
 ('hash-color','哈希猜色',false,1,4),
 ('lucky-wheel','幸运转盘',false,1,5),
 ('hash-flip','哈希翻牌',false,1,6)
ON CONFLICT (code) DO NOTHING;
INSERT INTO game_rule_versions(game_code,version,rules_json) VALUES
 ('hash-color',1,'{"derivation":"hmac-sha256-first8-mod10000-v1","options":["red","blue","green","yellow"],"summaryKey":"games.hash-color.rules"}'),
 ('lucky-wheel',1,'{"derivation":"hmac-sha256-first8-mod10000-v1","options":["s0","s1","s2","s3","s4","s5","s6","s7"],"summaryKey":"games.lucky-wheel.rules"}'),
 ('hash-flip',1,'{"derivation":"hmac-sha256-first8-mod10000-v1","options":["heads","tails"],"summaryKey":"games.hash-flip.rules"}')
ON CONFLICT (game_code,version) DO NOTHING;

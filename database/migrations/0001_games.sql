CREATE TABLE game_modules (
 code text PRIMARY KEY, name text NOT NULL, enabled boolean NOT NULL DEFAULT true,
 rules_version integer NOT NULL DEFAULT 1 CHECK(rules_version > 0), sort_order integer NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE game_rule_versions (
 game_code text NOT NULL REFERENCES game_modules(code), version integer NOT NULL CHECK(version > 0),
 rules_json jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(game_code,version)
);
CREATE TABLE game_commitments (
 user_id uuid PRIMARY KEY REFERENCES users(id), server_seed text NOT NULL, server_seed_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE user_game_state (
 user_id uuid NOT NULL REFERENCES users(id), game_code text NOT NULL REFERENCES game_modules(code),
 nonce integer NOT NULL DEFAULT 0 CHECK(nonce >= 0), client_seed text NOT NULL, PRIMARY KEY(user_id,game_code)
);
CREATE TABLE game_rounds (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id),
 game_code text NOT NULL, rules_version integer NOT NULL, option text NOT NULL,
 roll integer NOT NULL CHECK(roll BETWEEN 0 AND 9999), hit boolean NOT NULL,
 client_seed text NOT NULL, server_seed text NOT NULL, server_seed_hash text NOT NULL,
 nonce integer NOT NULL CHECK(nonce >= 0), status text NOT NULL DEFAULT 'revealed' CHECK(status = 'revealed'),
 idempotency_key text, created_at timestamptz NOT NULL DEFAULT now(), revealed_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(game_code,rules_version) REFERENCES game_rule_versions(game_code,version)
);
CREATE UNIQUE INDEX game_rounds_idempotency_uq ON game_rounds(user_id,idempotency_key);
CREATE UNIQUE INDEX game_rounds_nonce_uq ON game_rounds(user_id,game_code,nonce);
CREATE INDEX game_rounds_history_idx ON game_rounds(user_id,created_at DESC);
INSERT INTO game_modules(code,name,sort_order) VALUES
 ('parity','哈希单双',1), ('high-low','哈希大小',2), ('lucky-number','幸运数字',3);
INSERT INTO game_rule_versions(game_code,version,rules_json) SELECT code,1,
 jsonb_build_object('derivation','hmac-sha256-first8-mod10000-v1','options',
 CASE code WHEN 'parity' THEN '["even","odd"]'::jsonb WHEN 'high-low' THEN '["low","high"]'::jsonb ELSE '["0","1","2","3","4","5","6","7","8","9"]'::jsonb END,
 'summaryKey','games.' || code || '.rules') FROM game_modules;
-- 历史与规则只追加，防止历史验证随配置漂移。
CREATE FUNCTION game_append_only() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 RAISE EXCEPTION 'game_history_immutable'; END $$;
CREATE TRIGGER game_rounds_immutable BEFORE UPDATE OR DELETE ON game_rounds FOR EACH ROW EXECUTE FUNCTION game_append_only();
CREATE TRIGGER game_rules_immutable BEFORE UPDATE OR DELETE ON game_rule_versions FOR EACH ROW EXECUTE FUNCTION game_append_only();

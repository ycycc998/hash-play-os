-- 0017_down.sql · M4-B18 风控审计迁移的人工回滚脚本
--
-- ⚠️ 警告（执行前必读）：
-- 1. 本脚本不会被 database/src/migrate.ts 或任何启动流程自动执行；仅用于经确认后的手工回滚。
-- 2. 执行前必须先停 API/停止一切写入，并按 docs/ROLLBACK.md 先做备份（deploy/backup.sh）。
-- 3. 会永久删除 risk_alerts（全部风控告警与处置记录）与 risk_rules（含种子规则），
--    并移除 v10.risk 开关与 _migrations 中 0017 记录；确认可以丢弃这些数据后再执行。
-- 4. 仅适用于已应用 0017_v10_risk_audit.sql 的数据库。未应用时执行各 DROP/DELETE 无副作用，
--    但不要对正在运行的服务执行。
-- 5. 若只是回滚代码、不需要删除表：不需要运行本脚本。0017 为纯增量，旧代码不会查询
--    risk_rules / risk_alerts，保持 v10.risk=false 即可继续运行且不丢数据。
--
-- 用法（PostgreSQL 示例）：
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f database/rollbacks/0017_down.sql
-- PGlite 本地示例（停服后）：
--   pnpm_config_verify_deps_before_run=false pnpm exec tsx -e "import {connectDb} from '@hash-play/database'; import {readFileSync} from 'node:fs'; const h = await connectDb({pgliteDir: process.env.PGLITE_DIR}); await (h.raw as any).exec(readFileSync('database/rollbacks/0017_down.sql','utf8')); await h.close();"

BEGIN;

-- 1) 移除 V1.0 风控开关种子
DELETE FROM feature_flags WHERE key = 'v10.risk';

-- 2) 先删子表 risk_alerts（FK -> risk_rules），再删 risk_rules
DROP TABLE IF EXISTS risk_alerts;
DROP TABLE IF EXISTS risk_rules;

-- 3) 移除迁移记录，使 0017 回到「未应用」状态，便于后续按同样编号重新迁移
DELETE FROM _migrations WHERE name = '0017_v10_risk_audit.sql';

COMMIT;

-- 可选核验（只读）：
-- SELECT to_regclass('public.risk_rules') IS NULL AS rules_dropped,
--        to_regclass('public.risk_alerts') IS NULL AS alerts_dropped;
-- SELECT COUNT(*) AS remaining_flag FROM feature_flags WHERE key = 'v10.risk';
-- SELECT COUNT(*) AS remaining_migration FROM _migrations WHERE name = '0017_v10_risk_audit.sql';

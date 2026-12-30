-- 0016_down.sql · M4-B17 客服中心多轮工单迁移的人工回滚脚本
--
-- ⚠️ 警告（执行前必读）：
-- 1. 本脚本不会被 database/src/migrate.ts 或任何启动流程自动执行；仅用于经确认后的手工回滚。
-- 2. 执行前必须先停 API/停止一切写入，并按 docs/ROLLBACK.md 先做备份（deploy/backup.sh）。
-- 3. 会永久删除 ticket_messages（全部多轮工单消息）并移除 feedback_tickets 的
--    rating/category/priority/assigned_admin_id 列（全部评分、分类、优先级与分派信息），
--    同时移除 v10.support 开关与 _migrations 中 0016 记录；确认可以丢弃这些数据后再执行。
-- 4. 仅适用于已应用 0016_v10_support_tickets.sql 的数据库。若已应用 0017，请先执行
--    0017_down.sql 再执行本脚本（两者无外键依赖，但按逆序回滚更清晰）。
-- 5. 若只是回滚代码、不需要删除表/列：不需要运行本脚本。0016 为纯增量，旧代码不会查询
--    新增列/表，保持 v10.support=false 即可继续运行且不丢数据。
--    注意：0016 曾把历史 feedback_tickets.body 与 feedback_replies 回填到 ticket_messages；
--    回滚 drop ticket_messages 不会改动 feedback_tickets / feedback_replies 原表数据。
--
-- 用法（PostgreSQL 示例）：
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f database/rollbacks/0016_down.sql
-- PGlite 本地示例（停服后，显式指定独立库目录，勿误触线上 .pglite）：
--   PGLITE_DIR=artifacts/tmp-rollback pnpm_config_verify_deps_before_run=false pnpm exec tsx -e "import {connectDb} from '@hash-play/database'; import {readFileSync} from 'node:fs'; const h = await connectDb({pgliteDir: process.env.PGLITE_DIR}); await (h.raw as any).exec(readFileSync('database/rollbacks/0016_down.sql','utf8')); await h.close();"

BEGIN;

-- 1) 移除 V1.0 客服开关种子
DELETE FROM feature_flags WHERE key = 'v10.support';

-- 2) 删除多轮消息表（会丢失工单消息历史；原 feedback_tickets / feedback_replies 不受影响）
DROP TABLE IF EXISTS ticket_messages;

-- 3) 移除 feedback_tickets 上 0016 追加的列（相关 CHECK/索引随列自动删除）
ALTER TABLE feedback_tickets
  DROP COLUMN IF EXISTS rating,
  DROP COLUMN IF EXISTS category,
  DROP COLUMN IF EXISTS priority,
  DROP COLUMN IF EXISTS assigned_admin_id;

-- 4) 移除迁移记录，使 0016 回到「未应用」状态，便于后续按同样编号重新迁移
DELETE FROM _migrations WHERE name = '0016_v10_support_tickets.sql';

COMMIT;

-- 可选核验（只读）：
-- SELECT to_regclass('public.ticket_messages') IS NULL AS messages_table_dropped;
-- SELECT column_name FROM information_schema.columns
--  WHERE table_name = 'feedback_tickets'
--    AND column_name IN ('assigned_admin_id','priority','category','rating');
-- SELECT COUNT(*) AS remaining_flag FROM feature_flags WHERE key = 'v10.support';
-- SELECT COUNT(*) AS remaining_migration FROM _migrations WHERE name = '0016_v10_support_tickets.sql';

# database/rollbacks

本目录存放**人工执行**的迁移回滚脚本，不参与 `database/src/migrate.ts` 的自动迁移流程（迁移器只读取 `database/migrations/*.sql`）。

| 脚本 | 对应迁移 | 说明 |
| --- | --- | --- |
| `0016_down.sql` | `0016_v10_support_tickets.sql`（M4-B17 客服中心） | 删除 `ticket_messages`、移除 `feedback_tickets` 追加列、移除 `v10.support` 开关与 `_migrations` 记录（仅手工、会丢弃消息/评分/分类/优先级/分派数据） |
| `0017_down.sql` | `0017_v10_risk_audit.sql`（M4-B18 风控审计） | 删除 `risk_alerts` / `risk_rules`、移除 `v10.risk` 开关与 `_migrations` 记录（仅手工、会丢弃告警数据） |

逆序回滚建议：先 `0017_down.sql` 再 `0016_down.sql`。

执行前请阅读 `docs/ROLLBACK.md`：停写入 → 备份 → 执行 → 核验；只回滚代码无需执行 down 脚本（新迁移均为纯增量，旧代码可兼容已迁移库）。

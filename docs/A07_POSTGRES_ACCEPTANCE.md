# A07 · PostgreSQL 17 验证 · 2026-12-29

结论：**执行验证 PASS，待 Agent 03 复核**。本轮由 Agent 02 按用户指令执行；不替代后续 Telegram 真机验收与最终发布结论。

## 环境与隔离

- 使用本地已有 `postgres:17-alpine`，实际版本 **PostgreSQL 17.11 / aarch64 / Alpine**，与部署模板的目标大版本一致。
- 镜像 ID：`sha256:3540c0362c809df084ffac0ae69fe794515f9de92692f02178bcdce0ef0302ac`。
- 专用数据库 `hashplay_a07_acceptance`，仅绑定 `127.0.0.1:55437`；数据目录为容器 tmpfs，全部合成数据，无生产数据。
- 使用真实 `pg.Pool` / `postgres` 驱动。API 在 `127.0.0.1:4010` 监听；业务请求通过 Fastify inject，另做真实 TCP 健康检查。
- 未读取或修改 `.env`，未使用项目 compose，未操作 4000、bot、cloudflared、线上 `.pglite`。两端 dist 与此前备份的文件哈希仍一致。

## 实际结果

| 检查 | 结果 |
| --- | --- |
| `bash scripts/verify-a07-postgres.sh` | 退出 0；1 文件、17 项通过、0 失败/跳过；用例内 expect 断言合计 153 |
| `pnpm --config.manage-package-manager-versions=false --config.verify-deps-before-run=false test` | 16 文件、199/199 通过；PostgreSQL 专用套件独立运行，不混入默认回归 |
| `pnpm --config.manage-package-manager-versions=false --config.verify-deps-before-run=false typecheck` | 退出 0 |
| `bash -n scripts/verify-a07-postgres.sh` | 退出 0 |
| 清理与产物检查 | A07 标签容器 0；4010 已关闭；web/admin dist 未变化 |

## 已验证的行为

- M3 SQL 直接重复执行两次不重复任务种子；正常迁移器重跑返回 `applied: []`。
- 初始积分为真实 0；邀请、昵称、挑战与新手/每日任务联动；签到、重复领取和错误码；用户/管理员 token 隔离。
- 12 个并发签到：1 次成功、11 次已领取；只写 2 条币种账本、1 条领取标记，账户为 2 HP / 10 XP。
- 两个并发 HP 全额扣减：1 次成功、1 次不足，账户不为负；8 次同 key 调整：1 次成功、7 次幂等冲突，无丢失更新。
- 8 次相同 key 并发挑战：返回同一轮，历史仅 1 轮，自动奖励仅 1 HP / 2 XP，每日进度仅加 1；另验证第 6 局不再发每日限额奖励。
- 在测试库临时注入 XP 写入故障：HP、XP、账户创建和领取进度整笔回滚；移除故障后可正常领取。故障触发器在 finally 中删除。
- 通过服务层显式时间参数验证 UTC+7 午夜边界，不修改系统时钟：旧日重复领取被拒，新日可领取，今日统计仅计新日奖励。
- 数据库拒绝负账户、非法币种、零 delta、负 XP 账本；后台 API 拒绝 XP 扣减及无效 delta；账本 UPDATE/DELETE 被触发器拒绝。
- viewer 写入拒绝留审计、正常调整与任务启停留审计；真实领取统计、用户/币种过滤、静态数据分页无重复/遗漏且顺序匹配数据库。
- 最终全库逐账户 HP/XP 与账本净变动一致，后台累计发放和总额与 SQL 聚合一致。

## 复跑与证据

运行 `bash scripts/verify-a07-postgres.sh`：要求 Docker 可用且本地已有镜像，4010/55437 空闲。脚本创建全新临时容器，在 EXIT 时只删除自己创建的容器；不会安装依赖、拉取镜像或操作其他容器。

独立配置 `vitest.postgres.config.ts` 只收集 `tests/postgres/*.acceptance.ts`。套件必须提供专用本机 URL，否则失败，不会回退到 PGlite。脚本中的凭据仅用于一次性测试库。

原始证据位于 `artifacts/a07/`（gitignore）：`postgres-run.log`、`postgres-results.json`、`postgres-version.txt`、`postgres-image.txt`、`regression.log`、`typecheck.log`。未构建或部署，因此本轮无 dist 更新。

## 边界与下一步

- 未在生产集群执行迁移；未验证生产网络/TLS、备份恢复、运维参数或长期负载。
- 分页验证针对固定数据集，不宣称并发新增时 offset 分页具备快照一致性。
- A08 Telegram iOS/Android 真机仍为 TODO；A09 需等真机验收及 Agent 03 复核后汇总。

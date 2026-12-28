# M2 第一批后端验收 · 2026-12-29

交付范围：Agent 01 后端与共享契约。全部为免费娱乐挑战，无资金/可交易奖励模型；没有单次结果控制接口。前端游戏页面与邀请拒绝 toast 尚待 Agent 02。

## 实际验证

| 命令 | 结果 |
| --- | --- |
| `pnpm install --lockfile-only --offline --ignore-scripts` | 成功更新 workspace lockfile，无新增第三方依赖 |
| `pnpm --config.manage-package-manager-versions=false --config.verify-deps-before-run=false test` | 148 passed / 0 failed / 0 skipped，10 文件（既有 129 + 新增 19） |
| `pnpm --config.manage-package-manager-versions=false --config.verify-deps-before-run=false typecheck` | 退出 0，workspace 和根 tsc 均通过 |
| `git diff --check` | 通过 |

使用 CLI 参数的原因：本机 pnpm 11 普通命令触发依赖预检，尝试重建 node_modules，并因无 TTY 中止；为保护运行中服务，跳过依赖预检与包管理器自动切换。未强制重建依赖；本地仅添加新 workspace 包的 symlink。首次测试 146 通过/2 失败（既有文案覆盖约束），补齐字典后全量重跑通过；首次新增测试的类型辅助函数不兼容已修复。

新增测试：`games-engine.test.ts` 6 项（独立 SHA/HMAC、确定性、0/4999/5000/9999 三款命中/未命中、非法值）；`games-api.test.ts` 13 项（大厅、事前承诺/轮换、独立复算、幂等/并发、分页/统计、越权/401、非法参数、RBAC/启停、规则不激活及不可改、无结果控制接口、signed start_param、全局限流）。真实 PGlite 内存库 + Fastify inject；无伪造历史/统计。

## 设计边界与待接入

- 必须先 GET commitment，前端保存并展示 hash，play 建议带 commitmentHash；下一轮使用 nextCommitment。跨标签页过期需重新读取并让用户重新发起。
- 规则版本新增仅为已实现规则的同义快照，默认不激活，无激活 UI/API。本批不实现任意规则编辑。
- pending seed 明文保存在受控数据库（不返回/不记日志），不防数据库泄露；派生为指定的前 8 hex 取模，有极小模偏差，不宣称完全无偏。
- PostgreSQL 方言迁移由 PGlite 实际执行通过；本批未连接独立 PostgreSQL 实例做运行验证。
- 未启动/重启 API、机器人或隧道；未操作 `.env` 和既有 `.pglite`；未启动临时进程。新迁移和 UI 尚未进入运行中的 4000 服务。
- Agent 02 按 API_SPEC 和 shared-types 接大厅/三款表单/历史/验证/后台模块开关；老用户登录后读取 inviteBinding.rejected 并提示。
- 本批代码交付无需新增创始人批准；更新运行环境/正式上线按既有发布流程另行批准，本批没有执行。
- 共享工作区另有并行提交 `96e929b` / `99df8ab`；其 `deploy/check-live.mjs` 已由对应工作提交，本批没有修改或重复提交。M2 仅使用精确文件列表提交。

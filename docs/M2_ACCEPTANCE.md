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


## Agent 02 · M2 前端验收 · 2026-12-29 04:28

代码提交：`29aa567 feat(frontend): add M2 free challenges and game administration`；`5d4a9d9 test(frontend): cover M2 challenges verification sharing and RBAC`。

### 命令与实际结果

本机沿用后端批次的 pnpm 参数，避免预检重建运行服务所用 node_modules；没有安装或新增依赖。

| 命令 | 实际结果 |
| --- | --- |
| `pnpm --config.manage-package-manager-versions=false --config.verify-deps-before-run=false test` | 12 文件，164 passed / 0 failed / 0 skipped，17.80s；既有 148 + 新增 16 |
| `pnpm --config.manage-package-manager-versions=false --config.verify-deps-before-run=false typecheck` | workspace 与根 tsc 全通过，退出 0 |
| `pnpm --config.manage-package-manager-versions=false --config.verify-deps-before-run=false build` | 退出 0；web 2435 modules / 235ms；admin 2396 modules / 176ms |
| `git diff --check` | 通过 |

最终产物：web HTML 1.28 kB，CSS 45.11 kB（gzip 8.19），主 JS 510.31 kB（gzip 160.62），GamesPage chunk 6.96 kB（gzip 2.43）；admin HTML 0.53 kB，CSS 36.83 kB（gzip 7.29），JS 429.17 kB（gzip 133.65）。web 主包仍有 Vite >500 kB 提醒，不影响成功构建。

新增 `tests/web/games.test.tsx` 9 项：大厅/灰态/免费提示，三款表单先承诺后 play，完整幂等请求重试、下一轮重取、GAME_DISABLED、verify 成功/失败、历史分页/空态及真实分享文案。新增 `tests/admin/games.test.tsx` 4 项：统计/确认 PATCH、viewer、字典与英文切换、记录分页与 ID 截断。既有 web-app 文件新增邀请状态 3 项；更新原 games 占位断言为大厅跳转/入口，测试数未减少。既有 unit 测试覆盖 zh/en 全 key 对齐。

### 浏览器真实交互

Browser plugin not available：按 frontend-testing-debugging 技能使用已安装 playwright-core + 本机 Chrome，无额外浏览器下载。

- 实例：`http://127.0.0.1:4010`；独立 `PGLITE_DIR=artifacts/tmp-pglite-m2-front`，合成测试账号；没有读取实际运行服务的认证配置。
- 390×844：旧路由 → 大厅 → 每款选择 → POST play → 结果 → verify；深色主题 `darkTheme=true`。SDK 仅模拟主题输入，play/history/verify 全部调用真实隔离 API。
- 最终三轮：parity roll=925 / hit=false；high-low roll=2710 / hit=true；lucky-number roll=1928 / hit=false；各 nonce=2。两项指定校验均 ✓；历史 9 条来自此独立库多次验收。
- 1440×900 后台：真实启停两次并确认响应/按钮变更，恢复启用，英文切换通过。
- 检查：页面身份/非空通过，框架错误遮罩 0，相关页面错误 0，所有检查无横向溢出。真实 Telegram 客户端内的分享投递未执行，分享 URL/文案由组件测试验证。
- 本地证据：`/tmp/hash-play-m2-browser-evidence.json`、`/tmp/hash-play-m2-{lobby,result,verify,admin}.png`；命令日志 `/tmp/m2-{tests,typecheck,build}.log`。这些是临时本机证据，不入 git。

### 环境保护与 Agent 03 复验

- 构建由临时 wrapper 备份 apps/web/dist、apps/admin/dist，运行完整 pnpm build，复制到 `/tmp/hash-play-m2-build` 后恢复原 dist。4000 的 M1 页面与接口保持原状；新功能没有部署。
- 静态插件 `wildcard:false` 在启动时登记 assets；最终构建替换临时产物后曾出现新 JS 404，已只重启自己的 4010 并复验通过。运行中的 4000 / bot / cloudflared 未停止或重启。4010 已在验收后 SIGINT 正常关闭。
- Agent 03 优先复验：先承诺再提交；网络重试同 key/同 body；跨标签页承诺失效后重新确认；三款边界选项、命中/未命中及 verify boolean；历史第二页/空态/分享实际 roll；viewer 无开关、确认 PATCH 及审计；邀请 rejected 提示而 ignored/bound 不误报；中英文案和 390×844 深色。
- 正式更新需另行按发布流程部署 M2 后端/迁移和成套静态资源并重启目标 API；本批未迁移现有库、未修改 .env、未 push。没有未完成的本批前端功能；真实客户端验收和部署留给下一环节。

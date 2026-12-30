# M4-F05 / M4-F06 前端开发自测证据（2026-12-29，未部署）

> 仅开发自测记录，不是 Agent 03 独立验收。全部验证使用独立端口 4010 与独立 PGlite 目录
> `artifacts/tmp-pglite-v05-front`（临时目录已 gitignore），未触碰线上 4000、`.pglite`、`.env`、
> `apps/web/dist`、`apps/admin/dist` 与任何线上开关；未 push。

## 1. 定向新增测试（7 文件 52 项全部通过）

| 文件 | 覆盖 |
| --- | --- |
| `tests/web/v05-campaigns.test.tsx` | 活动列表/奖励/进行中·未开始·已结束状态、参与 POST 防双击、409/403 错误、空态、flag 关闭零业务请求、MePage 入口 flag 门禁、i18n key 对齐与禁词 |
| `tests/web/v05-feedback.test.tsx` | 提交纯文本/长度与控制字符校验/防重复提交、429 限流文案、历史与回复、XSS 纯文本断言、空态、flag 关闭零请求 |
| `tests/admin/v05-crm.test.tsx` | 标签列表/创建/重名 409/删除二次确认与解除关联数、viewer 只读、用户列表按标签/等级筛选与 `level`/`tags` 列、用户详情标签分配 PUT 与备注 GET/POST（隐私提示+纯文本防 XSS）、flag 关闭零请求 |
| `tests/admin/v05-analytics.test.tsx` | overview + channels 真实数据展示、UTC+7 标注、时间范围 ≤90 天前端预校验（超限/倒置不发请求）、空库全 0/空态、viewer 仅 GET、flag 关闭零请求、403 提示、时间窗转换工具 |
| `tests/admin/v05-campaigns.test.tsx` | 活动列表/新建二次确认与 UTC+7→UTC、校验错误、启停二次确认、编辑 PATCH；消息模板创建/409、受众人数预览与确认弹窗、受众筛选合并/矛盾/403、幂等 key 失败重试复用与成功轮换、409 冲突、viewer 只读、flag 关闭零请求 |
| `tests/admin/v05-feedback.test.tsx` | 反馈列表/状态筛选/详情、回复 PATCH 与 support_reply 通知说明、状态更新、XSS 纯文本断言、404/FEATURE_DISABLED、viewer 只读 |
| `tests/admin/v05-nav.test.tsx` | 后台导航 V0.5 入口按 `v05.*` 开关显示/隐藏；直接访问关闭态页面只展示未开启且不发业务请求 |

定向命令：`pnpm_config_verify_deps_before_run=false pnpm exec vitest run <上述 7 文件>` → **7 passed / 52 passed**。

## 2. 既有前端回归（9 文件 117 项通过）

`tests/web/features.test.tsx`、`tests/web/web-app.test.tsx`、`tests/web/cosmetics.test.tsx`、
`tests/web/achievements.test.tsx`、`tests/web/points.test.tsx`、`tests/admin/admin-app.test.tsx`、
`tests/admin/features.test.tsx`、`tests/admin/growth.test.tsx`、`tests/admin/v04.test.tsx` → **117 passed**。

## 3. 全量测试与类型检查（如实记录）

- 全量 `pnpm_config_verify_deps_before_run=false pnpm test`：**47 文件 / 509 项：504 passed、5 failed**
  （基线 457 + 本次新增 52 = 509，本次新增 52 项 0 失败）。
- 5 项失败全部来自**同一工作区中另一 chat 未提交的 V1.0 改动**（不在本次 M4-F05/F06 提交内、本次未修改）：

| # | 失败测试（完整用例名） | 归属改动（另一 chat 工作区） | 失败原因 / 责任范围 |
| --- | --- | --- | --- |
| 1 | `tests/features-api.test.ts` › 六个种子全部关闭，内部权益需批准；用户仅见 key/enabled；双向鉴权隔离 | `apps/api/src/services/features.ts` + `database/migrations/0013_v10_social_factory.sql`（未提交、未跟踪） | 新增 V1.0 flag 种子使实际 flag 数 15 ≠ 既有断言 13；应由 V1.0 改动方同步 `tests/features-api.test.ts` 断言 |
| 2 | `tests/features-api.test.ts` › 0003/0004 幂等，保留配置与批准、规则种子与引擎一致 | `database/migrations/0013_v10_social_factory.sql`（未提交、未跟踪） | 迁移数实际 14（含 0013）≠ 既有断言 13；应由 V1.0 改动方同步迁移计数断言 |
| 3 | `tests/games-api.test.ts` › 三款真实模块、规则/选项/名称 key 与启用状态 | `packages/shared-types/src/index.ts` + `database/src/schema.ts` + `packages/game-engine/src/index.ts` + `apps/api/src/services/games.ts`（均未提交） | 新增 `hash-racing` GameCode 与模块规则种子使模块列表多 1 项 ≠ 既有断言；应由 V1.0（M4-B13）改动方同步测试与 admin Games 页面字典 |
| 4 | `tests/web/unit.test.ts` › shared-types 中每个 ERROR_CODE 都有 key，且 zh/en 文案都存在 | `packages/shared-types/src/index.ts`（未提交） | 新增 `PUZZLE_NOT_FOUND` / `PUZZLE_ALREADY_SOLVED` 错误码但 `apps/web/src/i18n/locales/{zh,en}.ts` 未同步文案；属 V1.0 解谜功能（M4-B13）对应改动方职责，不在 M4-F05/F06 范围 |
| 5 | `tests/web/unit.test.ts` › 所有 shared-types 错误码和管理端补充码都有中文文案 | `packages/shared-types/src/index.ts`（未提交） | 同上，`apps/admin/src/lib/errors.ts` 缺少 `PUZZLE_*` 文案；属 V1.0 解谜功能（M4-B13）对应改动方职责 |

> 复跑确认：上述 5 项在本次 M4-F05/F06 提交前后失败集合一致，均为另一 chat 未提交文件引起；本次新增的 52 项测试与既有前端 9 文件 117 项回归均 0 失败。另一 chat 后续提交/修复这些文件后需重新运行全量 `pnpm test`。
- 类型检查：`pnpm --filter web typecheck` **退出 0**；`pnpm --filter admin typecheck` 与根
  `tsc --noEmit -p tsconfig.json` 仅剩 `apps/admin/src/pages/GamesPage.tsx` 4 条错误（因另一 chat 的
  `GameCode` 新增 `hash-racing` 但 admin Games 页面字典未同步，非本次文件）；本次新增/修改文件 0 类型错误。
- 构建（输出到 `/tmp`，不改 dist）：`vite build --outDir /tmp/hash-v05-web-dist` 成功（581.32 kB / gzip 179.57 kB）；
  `vite build --outDir /tmp/hash-v05-admin-dist` 成功（573.64 kB / gzip 168.34 kB）。构建前已备份
  `apps/web/dist`、`apps/admin/dist` 到 `artifacts/tmp-dist-backup`，构建后 `diff -r` 无差异，线上 dist 未更新。

## 4. 独立 4010 HTTP 契约冒烟（57 项断言通过）

脚本（临时，gitignore）：`artifacts/tmp-v05-front-smoke.ts`；`createTestApp` + 端口 4010 + 独立 PGlite
`artifacts/tmp-pglite-v05-front`。真实 HTTP 验证前端实际依赖的契约：4 个 `v05.*` 开关默认关闭 403；
开启后标签创建/分配/筛选/备注（含中文名回退 code）、overview/channels（UTC+7、>90 天与倒置 400）、
活动创建/停用可见性/PATCH 启用/用户参与/重复参与 409、模板创建/受众预览 `GET /api/admin/users?status=active&minLevel=`
/派发 `notify_opt_in` 跳过/同 key 409 campain_notice 写入、反馈创建/用户历史/后台列表/回复 PATCH
→ 用户侧可见回复且写入 `support_reply` 通知。结果：`{ "result": "PASS", "checks": 57 }`，结束后临时 API 已关闭。

## 5. 真实浏览器 4010 冒烟（29 项断言通过）

脚本（临时，gitignore）：`artifacts/tmp-v05-front-browser.ts`，使用本次构建到 `/tmp` 的 web/admin 产物 +
4010 + 同一独立 PGlite，真实 Chrome headless：

- Mini App 390×844 深色：MePage 入口、活动卡片（真实活动数据）、反馈历史 XSS 文本显示且无 `<script>` 节点、
  浏览器内提交新反馈、页面 `scrollWidth ≤ 390` 无横向溢出、控制台无页面错误（仅忽略已知 favicon 404 噪声）。
- 后台：仪表盘导航按开启的 `v05.*` 显示 5 个 V0.5 入口；运营统计 UTC+7 标注；标签表；活动状态；模板表无伪造派发结果；
  反馈表 `userDisplayName`；用户详情隐私提示；上述 5 个新页面在 390 宽度下无横向溢出；控制台无页面错误。
- 结果：`{ "result": "PASS", "checks": 29 }`；临时 API 已关闭，临时 PGlite 目录保存在 ignored `artifacts/`。

## 6. 内测站部署记录（2026-12-29 22:22，用户授权）

- 授权范围：用户选择「部署内测站（4000）」；v05 开关默认保持关闭，未开任何线上新开关。
- 部署源：`git archive 3df3768` → `.runtime/deploy-v05-3df3768`（干净已提交 main，隔离另一 chat 未提交的 V1.0 文件；快照依赖链接主仓 `.pnpm` store，但 workspace 包解析到快照自身已提交源码）。
- 备份：`.runtime/backups/pglite-pre-v05-front-20261229-222047.tar.gz`（5.0M）、`.runtime/backups/dist-pre-v05-front-20261229-222047.tar.gz`（334K）。
- 迁移：`[db:migrate] applied: 0012_v05_crm_ops.sql (driver=pglite)`；二次执行 `up to date`；未应用 0013（快照无 0013）。
- 新产物：web `index-Bwv4voo_.js` / `index-DTTJTIb-.css` / `GamesPage-MfWWI7Sg.js`；admin `index-srBAVjH_.js` / `index-DZpJEvP4.css`；已同步到主仓 `apps/web/dist`、`apps/admin/dist`。
- 运行：API 从快照 `apps/api` 启动（listener pid 91347，wrapper pid 91340，`.runtime/api.pid`=91340）；`/api/health` 200、`/api/status` healthy + telegram connected、`/` 200、`/admin/` 200、匿名 `/api/features` 401；部署前后 dashboard 一致（totalUsers 4 / activeUsers 4 / banned 0 / boundInvites 2）；flags 13 个，既有 9 个开启不变，`v05.crm`/`v05.analytics`/`v05.campaigns`/`v05.feedback` 均 false；4 个新管理接口返回 403 `FEATURE_DISABLED`。
- 公网入口：cloudflared 未动；quick tunnel 域名不可达（另一 chat 已记录的 Cloudflare quick tunnel 故障），`.env` 的 `WEBAPP_URL` 与 bot 未改；本地 `http://127.0.0.1:4000` 可用。
- 回滚：停 API → 还原 dist tar → 还原 .pglite tar（可选）→ 待主仓未提交文件处理后再用主仓代码重启；勿删除快照目录（当前 API cwd）。


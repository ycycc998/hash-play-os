# HASH PLAY OS — V0.1

全球轻娱乐与用户增长平台 · 首发入口 Telegram Mini App（机器人 **@hashtoy_bot**）。
V0.1 只做：Telegram 登录 → 注册 → 平台 USER ID → 专属邀请码 → 分享链接/二维码 → 首次有效邀请绑定 → 好友列表 → 站内通知 → 邀请统计 → 个人中心 → 基础运营后台。

> 红线：无真实资金投注/充值/提现/可交易奖励；不展示任何虚假数据；未开放功能只显示「即将开放」。

## 目录
```
apps/api             Fastify + TypeScript 后端（端口 4000，同源托管前端）
apps/bot             grammY 机器人（长轮询；TELEGRAM_LIVE=1 才连 Telegram）
apps/web             Telegram Mini App（React + Vite，dev 7878，构建到 apps/web/dist）
apps/admin           运营管理后台（React + Vite，dev 7879，构建到 apps/admin/dist）
database             Drizzle schema + 迁移 SQL + PGlite/PostgreSQL 工厂
packages/shared-types 前后端共享类型、错误码、API 路径
deploy               docker-compose、Caddyfile、.env.example、tunnel/backup/rollback 脚本
tests                vitest 集成测试（PGlite）+ 前端组件测试（jsdom）
docs                 项目文档（先看 docs/API_SPEC.md 与 docs/DEPLOYMENT.md）
```
各目录的职责与端口也见 `apps/README.md`。

## 安装
要求：Node ≥ 22、pnpm 11.x。
```bash
pnpm install --frozen-lockfile
cp .env.example .env        # 填 BOT_TOKEN、ADMIN_PASSWORD 等；.env 永不提交
```
本地默认用 PGlite（`.pglite/` 目录，免 Docker）；设置了 `DATABASE_URL` 则连 PostgreSQL。

## 运行
```bash
pnpm --filter @hash-play/database migrate   # 可选，API 启动时也会自动迁移
pnpm start:api                              # http://127.0.0.1:4000
pnpm dev:api                                # 开发热重载
pnpm start:bot                              # 需要 BOT_TOKEN 且 TELEGRAM_LIVE=1 才连 Telegram，否则打印提示退出
```
自检：
```bash
curl -s http://127.0.0.1:4000/api/health
curl -s http://127.0.0.1:4000/api/status
```
管理员首次启动自动 seed（`admins` 表为空且 `.env` 有 `ADMIN_USERNAME`/`ADMIN_PASSWORD`）；也可手动 `pnpm admin:seed`。

## 前端（apps/web · apps/admin）
开发（Vite dev server，`/api` 代理到 `http://127.0.0.1:4000`，先把 API 跑起来）：
```bash
pnpm web:dev                 # Mini App    http://127.0.0.1:7878
pnpm admin:dev               # 管理后台    http://127.0.0.1:7879（自动跳 /admin/）
```
构建与同源托管：
```bash
pnpm web:build               # → apps/web/dist（base '/'）
pnpm admin:build             # → apps/admin/dist（base '/admin/'）
pnpm build                   # 等价于 web:build + admin:build
```
构建后 `apps/web/dist` 与 `apps/admin/dist` 由 Fastify 同源托管：`/` = Mini App，`/admin` = 管理后台；**构建后需重启 API**。

## 截图（本地验收取证）
用本机 Chrome 打开真实 API 托管的构建产物逐页截图（playwright-core 驱动，不下载浏览器）；输出 `artifacts/screenshots/*.png`，页面有 console 错误则退出码非 0：
```bash
pnpm build
HASH_PLAY_DEV_AUTH=1 PGLITE_DIR=artifacts/screenshots-pglite pnpm start:api   # 另开一个终端
pnpm screenshots             # 可选 SCREENSHOT_BASE_URL / CHROME_PATH / SCREENSHOT_OUT_DIR
```
需要根 `.env` 里有 `DEV_AUTH_SECRET`、`ADMIN_USERNAME`、`ADMIN_PASSWORD`（脚本不打印任何密钥 / 密码 / token）；`HASH_PLAY_DEV_AUTH=1` 的实例只用于本地演示，不要暴露到公网。

## 测试
```bash
pnpm test          # vitest：179 项 / 14 文件（后端 PGlite + app.inject 真实走路由、前端 jsdom + @testing-library/react），输出 artifacts/test-summary.md
pnpm typecheck     # 全部 workspace 类型检查
```
覆盖：initData 合法/篡改/过期/错误 token、注册建号、带 ref 首次绑定、自邀/重复/循环被拒、无效 ref 忽略、重复登录不换关系、好友列表与统计、通知与已读、个人设置、管理后台登录/401/403/分页/封禁/渠道/审计、数据库触发器直写校验、限流 429、body 413、CORS、安全头、dev 登录开关（含生产模式 404）、/api/status、二维码 SVG/PNG、同源静态托管、grammY Bot（/start deep-link 与优雅退出）、Mini App（登录与 dev 卡片探测、首页、分享、好友分页、通知、个人中心、占位与 404、i18n 中英对齐与错误码文案）、管理后台（会话与 401、仪表盘、用户列表筛选分页、详情与封禁解封 RBAC、渠道、审计只读）。

## 内测（Cloudflare 免费隧道）
```bash
pnpm start:api
deploy/tunnel.sh start      # 打印 https://<随机>.trycloudflare.com → 写入 .env 的 WEBAPP_URL，重启 API
deploy/tunnel.sh status | stop
```
隧道指向 `http://127.0.0.1:4000`（单域名同源，`TRUST_PROXY=1`）。完整步骤与「切换正式域名」见 docs/DEPLOYMENT.md；备份/回滚见 docs/ROLLBACK.md。

## 文档
docs/PROJECT_MASTER.md · PRODUCT_PRD.md · ROADMAP.md · TASKS.md · ARCHITECTURE.md · API_SPEC.md · DATABASE.md · PROGRESS.md · DECISIONS.md · RISKS.md · CHANGELOG.md · ACCEPTANCE.md · LICENSE_AUDIT.md · DEPLOYMENT.md · ROLLBACK.md

## 安全要点
- `BOT_TOKEN`、`ADMIN_PASSWORD`、`DEV_AUTH_SECRET` 只从环境变量读取；`.env` 已进 `.gitignore`。
- dev 登录只在 `HASH_PLAY_DEV_AUTH=1` 且 `NODE_ENV != production` 时存在，否则路由 404。
- 管理后台只显示掩码 telegram_id；管理员操作与邀请绑定写 `audit_logs`。
- 所有接口错误统一为 `{ code, message, requestId }`，不返回堆栈。

### M2 游戏后端测试

`packages/game-engine` 提供三款免费哈希挑战；接口契约见 [API_SPEC](docs/API_SPEC.md)，交付范围见 [M2_ACCEPTANCE](docs/M2_ACCEPTANCE.md)。先 GET `/api/games/commitment`，再 POST `/api/games/:code/play`；前端尚待 Agent 02 接入。

- 全量：`pnpm test`（当前 179 项 / 14 文件，含 M1/M2/M3；PGlite 内存库，不访问运行中 `.pglite`）。
- 类型：`pnpm typecheck`。
- 仅新测试：`pnpm exec vitest run tests/games-engine.test.ts tests/games-api.test.ts`。
- 当前 pnpm 11 若预检试图重建运行环境依赖，可用 `pnpm --config.manage-package-manager-versions=false --config.verify-deps-before-run=false test`（typecheck 同样添加这两个命令行参数），避免重建依赖目录；不修改 `.env`。
- 新增 workspace 后正常离线/部署环境执行 `pnpm install --frozen-lockfile` 链接包。不要在本机运行中的服务旁重建 node_modules 或迁移 `.pglite`；后续批准部署时统一进行。

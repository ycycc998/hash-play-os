# CHANGELOG

格式参考 Keep a Changelog；版本号遵循 `MAJOR.MINOR.PATCH`。所有日期为 Asia/Phnom_Penh。

## [0.1.0] — 2026-12-29 · V0.1 开发中（M1）
### Added
- pnpm workspace 骨架：`apps/api`、`apps/bot`、`database`、`packages/shared-types`
- `packages/shared-types`：`API_PATHS`、`ERROR_CODES`、邀请码规则、全部请求/响应 DTO
- 数据库（Drizzle + PostgreSQL 方言）：`users`、`invite_bindings`、`invite_events`、`sessions`、`admins`、`audit_logs`、`notifications`、`events`
- 迁移 `0000_init.sql`：唯一索引 + 反作弊触发器（首绑不可改、自邀、循环、绑定表只追加）
- `database`：`connectDb` / `createDb` 工厂（`DATABASE_URL`→PostgreSQL，否则 PGlite）、迁移 CLI
- API：
  - `GET /api/status`、`GET /api/health`
  - `POST /api/auth/telegram`、`POST /api/auth/dev`（仅 dev 开关）、`POST /api/auth/logout`
  - `GET /api/me`、`PATCH /api/me/settings`
  - `GET /api/invite/me`、`GET /api/invite/qr.svg`、`GET /api/invite/qr.png`、`POST /api/invite/bind`
  - `GET /api/invites`、`GET /api/notifications`、`POST /api/notifications/read`
  - `POST /api/admin/login|logout`、`GET /api/admin/dashboard|users|users/:id|invite-channels|audit-logs`、`PATCH /api/admin/users/:id/status`
- 安全：initData 校验（WebAppData HMAC + 恒定时间比较 + 过期）、helmet、CORS 白名单、限流、body 上限、统一错误结构、可吊销会话、scrypt 管理员密码、RBAC 预留
- 机器人：grammY `@hashtoy_bot`，`/start` 带 ref 用 web_app 按钮打开 Mini App；无 token / `TELEGRAM_LIVE=0` 优雅退出
- 同源静态托管：Fastify 托管 `apps/web/dist`（`/`）与 `apps/admin/dist`（`/admin/`），SPA 回退，`/api/*` 永远 JSON；资源长缓存
- 部署：`deploy/tunnel.sh`（Cloudflare 免费隧道启停）、`deploy/backup.sh`、`deploy/rollback.sh`、`docker-compose.yml`（postgres:17-alpine + api + bot + caddy）、`Caddyfile`、`.env.example`
- 测试：67 项（initData、注册/绑定/反作弊、好友列表、通知、个人设置、管理后台与 RBAC、数据库触发器直写、限流/CORS/413/安全头、dev 开关、/api/status、同源静态托管、grammY Bot）
- 文档：PROJECT_MASTER、PRODUCT_PRD、ROADMAP、TASKS、ARCHITECTURE、API_SPEC、DATABASE、PROGRESS、DECISIONS、RISKS、CHANGELOG、ACCEPTANCE、LICENSE_AUDIT、DEPLOYMENT、ROLLBACK + 根 README

### Changed
- 机器人从原计划的 `@ycycc998_BOT` 改为创始人提供的 `@hashtoy_bot`（id 9272022162）；`BOT_USERNAME` 默认值同步修改
- 部署方案按创始人批准改为「Cloudflare 免费隧道 + 单域名同源」，`TRUST_PROXY=1`

### Fixed
- 管理后台 `invitedCount` 子查询外层列限定（`users.id`），此前绑定到子查询别名导致邀请人数恒为 0
- 已绑定用户再次携带他人 ref 登录时，`inviteBinding` 如实返回 `rejected / INVITE_ALREADY_BOUND`（此前返回 `ignored`）
- 好友列表展示好友当前 Telegram 资料（改名后同步）

### Not yet
- 前端 `apps/web`、`apps/admin`（Agent 02）
- 真实 Telegram 联调（`TELEGRAM_LIVE=1`）、正式域名与生产 PostgreSQL

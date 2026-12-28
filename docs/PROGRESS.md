# PROGRESS · 进度记录

> 以 Asia/Phnom_Penh 本地时间记。每条只写「确实完成并有证据」的事。

## 2026-12-29 02:10 · Agent 01 后端批次完成
**完成**
- workspace 骨架、shared-types、Drizzle schema + 迁移 SQL（含反作弊触发器）
- Fastify API 全部 V0.1 接口 + 同源静态托管（/、/admin、/api/*）
- grammY 机器人 @hashtoy_bot（无 token/TELEGRAM_LIVE=0 时优雅退出）
- 67 项自动化测试全绿（`pnpm test`），typecheck 全通过（`pnpm typecheck`）
- deploy/：docker-compose.yml、Caddyfile、.env.example、tunnel.sh、backup.sh、rollback.sh
- docs 15 份 + README.md
- 本地 `.env` 已生成（BOT_TOKEN 为 @hashtoy_bot，已 chmod 600、被 gitignore）；`BOT_USERNAME` 默认值统一改为 `hashtoy_bot`，原 @ycycc998_BOT 作废

**实测证据**
- `pnpm test` → Test Files 5 passed (5)，Tests 67 passed (67)，0 failed
- `pnpm typecheck` → database / shared-types / apps/api / apps/bot 全部 Done
- 实跑 `pnpm start:api` → `GET http://127.0.0.1:4000/api/status` 200（database.healthy=true, engine=pglite, telegram.connected=false, mode=standby）；`/api/health` 200；`/api/me` 无 token 401
- 实跑 `pnpm start:bot`（TELEGRAM_LIVE=0）→ 打印 `[bot] not started (TELEGRAM_LIVE_NOT_ENABLED)...` 后正常退出

**未完成 / 阻塞**
- 前端 apps/web、apps/admin：Agent 02 负责（10 项 TODO，见 TASKS.md）
- 真实 Telegram 联调（TELEGRAM_LIVE=1）：等待前端构建 + 隧道 + BotFather 设置 Mini App 地址
- 生产 PostgreSQL 与 Docker：本机 Docker 暂停，且需创始人批准

## 2026-12-29 02:05 · 决策变更
- 创始人批准 Cloudflare 免费隧道内测（cloudflared 2026.12.2），单域名同源；部署文档与脚本按此规划（见 DECISIONS.md D-08）。
- 创始人提供新机器人 @hashtoy_bot（id 9272022162）的 token 到本机 `.env`；代码默认 `BOT_USERNAME` 改为 `hashtoy_bot`。

## 2026-12-29 01:16 · M0 → M1
- 创始人确认 M0 只读审计通过，正式批准 M1（V0.1）开发；M0 结论为有条件 GO（Bot Token、Docker、公网 HTTPS 三项待定）。

## 2026-12-29 01:00 前 · M0
- 只读审计、范围与红线确认（见 PRODUCT_PRD.md）。本仓库此前为空仓库，无代码。

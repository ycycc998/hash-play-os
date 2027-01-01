# DEPLOYMENT · 部署手册（内测：Cloudflare 免费隧道 / 正式：域名 + HTTPS）

> 架构：**单域名 + 同源**。一个 Fastify 进程（`127.0.0.1:4000`）同时提供：
> - `/api/*` → API
> - `/` → Mini App（`apps/web/dist`）
> - `/admin`、`/admin/*` → 管理后台（`apps/admin/dist`）
>
> 不需要 Caddy、不需要开新端口、不需要跨域。外网只有一个入口：Cloudflare 隧道 → `http://127.0.0.1:4000`。

## 0. 前置条件
- Node ≥ 22（本机 v24.22.1）、pnpm 11.7.0、`~/.local/bin/cloudflared`（2026.12.2，已装）
- `.env` 已配置（chmod 600，不进 git）：`BOT_TOKEN`（@hashtoy_bot）、`BOT_USERNAME=hashtoy_bot`、`ADMIN_USERNAME` / `ADMIN_PASSWORD`、`TRUST_PROXY=1`、`CORS_ORIGINS`（同上）
- 前端已构建（Agent 02）：`pnpm --filter web build` → `apps/web/dist/index.html`；`pnpm --filter admin build` → `apps/admin/dist/index.html`（Vite `base: '/admin/'`）
- **关键**：Fastify 在启动时枚举静态文件路由，所以**每次重新构建前端后都要重启 API**。

## 1. 启动本机服务
```bash
cd hash-play-os
pnpm install --frozen-lockfile
pnpm --filter @hash-play/database migrate      # 可选：API 启动时也会自动迁移
pnpm start:api                                  # 监听 127.0.0.1:4000
```
自检：
```bash
curl -s http://127.0.0.1:4000/api/health        # {"status":"ok",...,"database":"ok"}
curl -s http://127.0.0.1:4000/api/status        # 版本/阶段/任务计数/测试摘要
curl -sI -H 'Accept: text/html' http://127.0.0.1:4000/        # 200，Mini App index.html
curl -sI -H 'Accept: text/html' http://127.0.0.1:4000/admin   # 200，管理后台 index.html
```
前端未构建时 `/` 会返回 JSON 404（属正常，API 不受影响）。

## 2. 启动 / 停止 Cloudflare 隧道
脚本：`deploy/tunnel.sh`（日志 `.runtime/cloudflared.log`，地址 `.runtime/cloudflared.url`，pid `.runtime/cloudflared.pid`，均已 gitignore）。

```bash
deploy/tunnel.sh start     # 后台启动：cloudflared tunnel --no-autoupdate --url http://127.0.0.1:4000 --protocol http2
                           # 成功后会打印 https://<随机>.trycloudflare.com
deploy/tunnel.sh url       # 查看当前公网地址
deploy/tunnel.sh status    # 是否在运行 + 地址
deploy/tunnel.sh stop      # 停止隧道
```
- 默认 `--protocol http2`（走 TCP 443）。**诊断结论（2026-12-29）**：本机到 Cloudflare 边缘的 QUIC(UDP 443) 连接不稳定，日志反复出现 `Failed to dial a quic connection ... timeout` / `Register tunnel error`（网络探测显示 UDP/TCP 初始均可达、`suggested_protocol=http2`），表现为 cloudflared 进程还在但 trycloudflare 域名在 Cloudflare 侧失效、公网返回 530；改用 HTTP/2 后 `Registered tunnel connection ... protocol=http2` 保持稳定且日志无 ERR。需要切回 QUIC 时用 `TUNNEL_PROTOCOL=quic deploy/tunnel.sh start`。
等价的手动命令（调试用）：
```bash
~/.local/bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:4000 --protocol http2
```
**每次 `start` 得到的 `*.trycloudflare.com` 域名都不同**（免费快速隧道不保留域名）。

### 拿到隧道地址后（每次重启隧道都要做）
1. 改 `.env`：
   ```ini
   WEBAPP_URL=https://<你的隧道域名>
   TRUST_PROXY=1
   TELEGRAM_LIVE=0        # 先在 0 跑通页面，再改 1 连机器人
   CORS_ORIGINS=https://<你的隧道域名>,http://localhost:7878,http://127.0.0.1:7878,http://localhost:7879,http://127.0.0.1:7879
   ```
   （同源页面调 `/api/*` 不发跨域；保留本地 dev 地址方便调试。）
2. 重启 API（`Ctrl-C` 后 `pnpm start:api`），让 `WEBAPP_URL` 生效（邀请链接里的 bot 用户名与状态接口会随之更新）。
3. Telegram 侧（创始人 / BotFather）：
   - `/mybots` → @hashtoy_bot → Bot Settings → Menu Button → 设置 Mini App URL 为 `https://<隧道域名>/`（Main Mini App，`?startapp=<CODE>` 深链依赖它）。
   - 机器人内联按钮（`web_app`）也用同一个 https 地址，由 `WEBAPP_URL` 决定。
4. 验证：
   ```bash
   curl -s https://<隧道域名>/api/health
   curl -sI -H 'Accept: text/html' https://<隧道域名>/ | head -1
   curl -sI -H 'Accept: text/html' https://<隧道域名>/admin | head -1
   ```
5. 联调机器人（可选）：`.env` 改 `TELEGRAM_LIVE=1` → `pnpm start:bot`；日志出现 `[bot] connected as @hashtoy_bot` 即可。不联调时 `pnpm start:bot` 会打印提示自行退出，不影响 API。

### 停止
```bash
deploy/tunnel.sh stop          # 停隧道（公网立即不可访问）
# 停 API：在前台终端 Ctrl-C，或 pkill -f "tsx src/index.ts"
```
内测结束务必 `deploy/tunnel.sh stop`，不要留下指向本机的公网入口。

## 3. 切换正式域名
需要创始人批准「配置正式域名 + 对外长期开放」。有两条路，任选其一：

### 方案 A：Cloudflare 命名隧道（推荐，零服务器）
```bash
cloudflared tunnel login                              # 浏览器授权，生成 ~/.cloudflared/cert.pem
cloudflared tunnel create hash-play                   # 生成 <TUNNEL_ID>.json 凭证
cloudflared tunnel route dns hash-play play.example.com
# ~/.cloudflared/config.yml:
#   tunnel: <TUNNEL_ID>
#   credentials-file: ~/.cloudflared/<TUNNEL_ID>.json
#   ingress:
#     - hostname: play.example.com
#       service: http://127.0.0.1:4000
#     - service: http_status:404
cloudflared tunnel run hash-play
```
### 方案 B：自备 VPS + Docker Compose + Caddy
```bash
cp deploy/.env.example deploy/.env    # 填 DOMAIN、POSTGRES_PASSWORD、ADMIN_PASSWORD、BOT_TOKEN、WEBAPP_URL=https://<域名>
docker compose -f deploy/docker-compose.yml up -d
```
`deploy/Caddyfile` 会把该域名的全部请求 `reverse_proxy api:4000`（同样走 Fastify 同源托管）；`postgres:17-alpine` 只绑 `127.0.0.1:5439`。

### 切换清单
1. 先 `deploy/tunnel.sh stop` 停掉内测隧道。
2. `.env`（或 `deploy/.env`）：`WEBAPP_URL=https://<正式域名>`、`CORS_ORIGINS=https://<域名>`、`NODE_ENV=production`、`HASH_PLAY_DEV_AUTH=0`、`TRUST_PROXY=1`、`DATABASE_URL=postgres://...`（若用 Postgres）。
3. 执行迁移、启动 API/机器人（`TELEGRAM_LIVE=1`），BotFather 的 Menu Button / Mini App 地址改为正式域名。
4. 验证 `https://<域名>/api/health`、`/`、`/admin`、证书有效期、`/api/status` 的 `telegram.connected=true`。
5. 填写 `RELEASE_TAG` / `RELEASE_PUBLISHED_AT` 后重启，`/api/status.lastRelease` 才会显示发布信息（不填就是 null，不伪造）。
6. 备份演练：`deploy/backup.sh` 生成备份，再按 ROLLBACK.md 演练一次恢复。

## 3.1 质量门禁一键脚本（M5-OPS01，发布前必跑）

一条命令按序执行：`typecheck` → `test` → `/tmp` 前端构建（校验线上 `dist` 未变）→ 禁词扫描（web/admin/api `src`）→ 独立 PGlite 迁移幂等（`0000..最新` 重复执行）→ 隔离 4010 + 独立库 + `/tmp` 构建的 390×844 浅/深色真实 Chrome 验收。任一项失败退出非 0，并输出每项 PASS/FAIL 与耗时。

```bash
pnpm_config_verify_deps_before_run=false pnpm quality-gate   # 等价 node scripts/quality-gate.mjs
```

- **不触碰线上**：不访问/不重启 4000，不读写 `.env` / `.pglite` / `apps/*/dist`，不改任何线上开关；浏览器验收使用隔离端口 4010（运行前需空闲）与 `artifacts/tmp-pglite-m5f3`。
- 日志与摘要：`artifacts/quality-gate/<step>.log`、`artifacts/quality-gate/summary.json`（已忽略，不提交）。
- 完整用法、环境变量（`QUALITY_GATE_BROWSER_SCRIPT` / `QUALITY_GATE_WEB_OUT` / `QUALITY_GATE_ADMIN_OUT` / `CHROME_PATH` 等）、禁词黑名单豁免口径与失败处理见 [M5_OPS01_QUALITY_GATE.md](M5_OPS01_QUALITY_GATE.md)。

## 4. 运维小抄
| 场景 | 操作 |
| --- | --- |
| 改了后端代码 | 重启 API（tsx 非 watch 的 start 模式；开发用 `pnpm dev:api` 自动重载） |
| 重新构建了前端 | **重启 API**（静态路由在启动时注册） |
| 隧道断了 | `deploy/tunnel.sh status` → `deploy/tunnel.sh start`，域名变了要重做「拿到隧道地址后」1–3 步 |
| 看隧道日志 | `tail -f .runtime/cloudflared.log` |
| 备份 | `deploy/backup.sh` → `backups/<时间戳>/` |
| 回滚 | 见 ROLLBACK.md |

## 5. 安全注意
- 隧道只转发到 `127.0.0.1:4000`，不要改成 `0.0.0.0` 或把 4000 端口映射到公网。
- 管理后台 `/admin` 在公网可达：上线前务必使用强管理员密码；`.env` 不进 git。
- 生产 `.env` 永远 `HASH_PLAY_DEV_AUTH=0`（代码层在 `NODE_ENV=production` 下也会强制关闭）。
- 日志不打印 token / initData / 密码；不要把人 `.env` 贴进聊天或工单。

## 已跑通的内测链路（2026-12-29）

Telegram @hashtoy_bot → 已启用 Main Mini App（创始人确认）/ web_app 菜单 → https://verbal-pollution-ripe-tri.trycloudflare.com → 127.0.0.1:4000 同源前端/API → PGlite。现有机器人长轮询中，status connected=true、mode=live。后台实测 3 用户、1 次手动邀请绑定；邀请人通知已读。老号 startapp 不换绑符合规则。

本批次不重启任何服务、不改 .env；临时链接重启会失效，本机 DNS 异常先用 1.1.1.1 核对。正式上线另需域名、PostgreSQL、Token 轮换、进程托管与创始人批准。验收/备份限制见 ACCEPTANCE.md；不要在现有实例旁直接执行 rollback.sh。

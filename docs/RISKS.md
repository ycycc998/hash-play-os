# RISKS · 风险清单（V0.1）

> 等级：高 = 不解决会阻塞上线或造成安全/合规问题；中 = 影响体验或运维；低 = 可接受/后续优化。

| # | 风险 | 等级 | 现状 | 缓解 / 对策 | 责任 |
| --- | --- | --- | --- | --- | --- |
| R-01 | Cloudflare 免费隧道域名每次重启都会变（`*.trycloudflare.com`） | 中 | 未开始联调 | 每次换地址需同步改 `WEBAPP_URL`、BotFather 的 Mini App 地址；正式上线切正式域名/命名隧道（见 DEPLOYMENT.md） | ALMA / 创始人 |
| R-02 | 免费隧道无 SLA、可能限速或中断 | 中 | — | 仅用于内测；不在内测期做正式推广；中断时重启 `deploy/tunnel.sh start` | ALMA |
| R-03 | Telegram 要求 Mini App 为 HTTPS 且需在 BotFather 配置；`?startapp=` 深链依赖 Main Mini App 设置 | 高 | 待配置 | 用隧道 https 地址配置 BotFather；未配置前链接只能走 `t.me/<bot>?startapp=` 失败 → 先验证 inline web_app 按钮 | 创始人 / ALMA |
| R-04 | Bot Token 泄露 | 高 | token 只在本机 `.env`（chmod 600，已 gitignore） | 不入库、不写日志（日志 redact Authorization/Cookie）、不返回前端；如泄露立即 BotFather `/revoke` | 全体 |
| R-05 | dev 登录被误开在生产 | 高 | 生产强制关闭（代码层 `isProduction` 拒绝） | 启动日志打印 `devAuth` 状态；生产 `.env` 固定 `HASH_PLAY_DEV_AUTH=0`；测试覆盖 | Agent 01 |
| R-06 | 本机 PGlite 单文件数据丢失 | 中 | 本地 `.pglite` 目录 | 内测期定期 `deploy/backup.sh`；正式上线切 PostgreSQL + 定时备份 | ALMA |
| R-07 | 限流在代理后按代理 IP 计数（所有用户共享配额） | 中 | 通道走隧道时需 `TRUST_PROXY=1` | 已在 `.env` 设为 1；限流按 `request.ip` | Agent 01 |
| R-08 | 用户通过多个 Telegram 账号刷邀请 | 中 | 「同一 telegram_id 换号算同一人」已实现；无法阻止多账号 | V0.1 只做基础反作弊；后续风控（设备/IP/速率）放 M3 | 后续 |
| R-09 | 前端未完成导致无法端到端演示 | 中 | 已缓解：前端已构建，本地 `/` 与 `/admin` 及 assets 均 200（2026-12-29） | 仍缺真机 Telegram 联调（隧道 + BotFather）做端到端演示 | Agent 02 / ALMA |
| R-10 | 管理员初始密码强度不足 / 默认密码 | 中 | 代码无默认密码，必须 `.env` 提供 | `.env.example` 占位为 `change-me-...`；生产首次部署后建议更换；seed 不覆盖已有管理员 | 运维 |
| R-11 | 审计日志表无限增长 | 低 | V0.1 无清理 | 后续加保留策略（如 180 天）与归档 | 后续 |
| R-12 | 会话表不自动清理 | 低 | — | 过期会话不命中查询；后续定时清理 | 后续 |
| R-13 | 正式域名/公网暴露需要额外审批与加固 | 高 | 未开始 | 仅创始人批准后才做；启用 HSTS/Caddy、监控、备份演练 | ALMA |
| R-14 | 合规红线被后续版本突破（资金/投注） | 高 | 当前无任何资金相关代码 | PRD/ROADMAP 明令禁止；任何商业化需单独审批 | 创始人 / ALMA |

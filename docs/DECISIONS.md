# DECISIONS · 关键决策记录

> 格式：编号 · 日期 · 决定 · 理由 · 影响。日期均为 2026-12-29（Asia/Phnom_Penh），除非另注。

| 编号 | 决定 | 理由 | 影响 |
| --- | --- | --- | --- |
| D-01 | 模块化单体 + pnpm workspace（apps/api、apps/bot、database、packages/shared-types） | 小团队交付快、部署简单；禁止微服务/K8s/MQ 等过度设计 | 一个 API 进程同时托管 API 与前端静态文件 |
| D-02 | 本地/测试用 PGlite，生产用 PostgreSQL 17，同一份迁移 SQL | 本机 Docker 暂停、不能共用别的项目数据库；PGlite 与 PG 方言一致 | `connectDb` 由 `DATABASE_URL` 决定驱动；测试零外部依赖 |
| D-03 | 用户会话用不透明随机 token（库中只存 SHA-256），不用 JWT | 需要可立即吊销（登出、封禁） | `sessions` 表；`Authorization: Bearer` |
| D-04 | 管理员独立账号表 + 独立会话 + scrypt 密码（Node 内置） | 不引入 argon2 原生编译依赖；与用户体系隔离 | RBAC `super_admin/operator/viewer`，viewer 只读 |
| D-05 | 邀请反作弊「服务层 + 数据库触发器」双保险 | 服务层给用户友好错误码；触发器防绕过（脚本/未来代码路径） | 首绑不可改、自邀、循环、绑定表只追加在库层强制 |
| D-06 | 无效/不存在的 ref 静默忽略（`ignored`），不报错 | 分享链接被截断、旧码等不应阻断注册 | 响应 `inviteBinding.status = ignored`，`reason = INVITE_NOT_FOUND` |
| D-07 | 好友动态只写站内通知，机器人绝不发私信 | 隐私与反骚扰；尊重 `notify_opt_in` | `notifications` 表；bot 只响应 /start、/help |
| D-08 | 内测期用 Cloudflare 免费隧道，**单域名 + 同源** | 无需服务器/域名费用、无需开放本机端口；同源免跨域、Cookie/CORS 简单 | Fastify 托管 `apps/web/dist`（/）与 `apps/admin/dist`（/admin）；隧道 → `http://127.0.0.1:4000`；`TRUST_PROXY=1`；见 DEPLOYMENT.md |
| D-09 | 机器人改用 **@hashtoy_bot**（id 9272022162） | 创始人提供的新机器人；原任务里的 @ycycc998_BOT 作废 | 代码默认 `BOT_USERNAME=hashtoy_bot`，链接形如 `https://t.me/hashtoy_bot?startapp=<CODE>`；`.env` 已写入 token（不入 git） |
| D-10 | 邀请码格式 8 位 `[A-Z0-9]`（去 I/O/0/1），链接用 Telegram `?startapp=<CODE>` | `startapp` 直接把参数带进 Mini App initData 的 `start_param`，无需 `?start=` 私聊 | 前端无需拼 ref 参数；`/start` 也支持 `ref_<CODE>` 形式 |
| D-11 | 管理后台只返回掩码 telegram_id（`12****89`） | 最小可见原则，运营看板不需要完整 tg id | 列表/详情均无 telegramId 字段 |
| D-12 | 后端只返回错误码，不返回多语言文案 | i18next 只在前端；避免后端文案与语言漂移 | `message` 仅作英文调试，前端按 `code` 映射 |
| D-13 | `/api/status` 解析 `docs/TASKS.md` 与 `artifacts/vitest-results.json`，文件缺失时如实返回 0 / `available:false` | DSH 只读监控需要真实进度；不伪造数字 | 未跑测试、未发布时显示 0 / null |
| D-14 | 静态托管目录不存在时自动跳过 | 前端尚未构建时 API 与测试仍可独立运行 | 未构建时 `/` 返回 JSON 404 |
| D-15 | dev 登录仅 `HASH_PLAY_DEV_AUTH=1` 且非 production 才注册路由 | 测试/演示需要；生产绝不能存在后门 | 关闭时 `/api/auth/dev` 直接 404（路由不存在） |
| D-16 | 早期计划里的 Caddy 保留给「正式域名」阶段，内测不用 | 隧道已提供 HTTPS；少一个组件 | `deploy/Caddyfile` 仅作为正式域名时 `reverse_proxy api:4000` 配置 |

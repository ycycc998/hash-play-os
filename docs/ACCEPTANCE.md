# ACCEPTANCE · V0.1 验收清单（20 项）

> 状态说明：✅ 已有自动化测试或实跑证据；⬜ 待完成（上线前）。「证据」列可复查。
> 最近一次 `pnpm test`：**8 个测试文件，129 项全部通过**（0 failed），见 `artifacts/test-summary.md`。

| # | 验收项 | 状态 | 证据 |
| --- | --- | --- | --- |
| 1 | Telegram initData 服务端校验（合法通过 / 篡改拒绝 / 过期拒绝 / 错误 token 拒绝 / 未来时间拒绝） | ✅ | `tests/telegram-auth.test.ts`（11 项）+ `tests/auth-invite.test.ts` |
| 2 | 首次登录自动注册并生成平台 USER ID（UUID）、返回会话 token | ✅ | `telegram-auth.test.ts`「首次注册建号」；`auth-invite.test.ts` |
| 3 | 每个用户有唯一专属邀请码（8 位，唯一索引） | ✅ | `users_invite_code_uq`；`auth-invite.test.ts` |
| 4 | 分享链接格式 `https://t.me/hashtoy_bot?startapp=<CODE>` 与二维码（SVG/PNG） | ✅ | `GET /api/invite/me`、`/qr.svg`、`/qr.png` 测试（PNG 魔数校验） |
| 5 | 首次带有效 ref 自动绑定邀请人，返回 `status: bound`，记录 `invite_bindings` / `invite_events` / `audit_logs` | ✅ | `auth-invite.test.ts`「带 ref 首次注册自动绑定」 |
| 6 | 自邀被拒（不建立绑定） | ✅ | `auth-invite.test.ts`「自邀被拒」+ 数据库触发器用例 |
| 7 | 重复绑定/更换邀请人被拒（首绑不可改） | ✅ | 重复登录用例 + `POST /api/invite/bind` 409 用例 + 触发器直接写库用例 |
| 8 | 循环邀请 A→B→A 被拒 | ✅ | `auth-invite.test.ts`「循环绑定被拒」+ 触发器用例 |
| 9 | 无效/不存在的 ref 被忽略且正常注册（不报错） | ✅ | 「格式错误 / 不存在」两类用例 |
| 10 | 重复登录不换号、不换邀请码、不换邀请关系 | ✅ | 「重复登录同一 telegram_id…」用例 |
| 11 | 我的好友列表（仅授权字段、分页、不含对方 telegramId）与邀请统计 | ✅ | `GET /api/invites`、`GET /api/invite/me` 用例（含 400 分页参数） |
| 12 | 新增好友站内通知 + 未读计数 + 标记已读；尊重 `notify_opt_in`；不发私信 | ✅ | `GET /api/notifications`、`POST /api/notifications/read` 用例；`tests/bot.test.ts` 验证 /start web_app 深链、运行开关与仅 /start、/help |
| 13 | 个人中心：通知开关、语言（zh/en）、昵称修改与清除 | ✅ | `PATCH /api/me/settings` 用例（含 400 校验） |
| 14 | 管理后台：登录、核心指标、用户列表/详情、封禁解封、邀请渠道、审计日志 | ✅ | `tests/admin-system.test.ts`（26 项） |
| 15 | 权限：未登录/伪造 token/用户 token 访问管理接口 → 401；viewer 写操作 → 403；封禁后会话失效、禁止登录 | ✅ | 同上；`mapDbError` 兜底断言 |
| 16 | 安全基线：helmet 安全头、限流 429、CORS 白名单、body 上限 413、统一错误结构无堆栈、requestId 透传 | ✅ | `tests/admin-system.test.ts` HTTP 安全组 |
| 17 | dev 登录仅显式开关可用，生产模式不存在 | ✅ | 默认关闭 404 / 开启可登录 + 篡改 401 / `NODE_ENV=production` 404 三组用例 |
| 18 | `GET /api/status` 只读监控（版本、阶段、任务计数、测试摘要、uptime、telegram、database、lastRelease）不含敏感信息；`/api/health` | ✅ | `tests/admin-system.test.ts` 状态组；实跑 `curl` 见 PROGRESS.md |
| 19 | 同源静态托管：`/` Mini App、`/admin` 后台、`/api/*` 永远 JSON；未构建时自动跳过 | ✅ | `tests/static-hosting.test.ts`（6 项，临时 dist 目录真实走路由） |
| 20 | 前端页面（Mini App + 管理后台）可用、移动端适配、中英双语，经 Cloudflare 隧道公网访问走通全流程 | ⬜ | 页面部分已验：`pnpm build` 通过，`/` 与 `/admin/` 及其 js/css assets 均 200（2026-12-29）；`tests/web`（44 项）+ `tests/admin`（18 项）通过。仍待启动隧道 + BotFather 配置后走公网全流程（TASKS.md R01–R02） |

## 红线自查
- [x] 无任何资金投注/充值/提现/可交易奖励代码
- [x] 无虚假用户/收益/在线数据（`/api/status`、后台指标全部来自真实查询，空库为 0）
- [x] 未开放功能（M2/M3/M4）只在路线图中标注「即将开放」，后端无假接口
- [x] 未触碰其他项目目录；本机仅使用本项目目录与 127.0.0.1:4000
- [x] `.env` 未提交（`.gitignore`）；`.env.example` 只有占位符
- [x] 无付费模型/API 调用；未新增服务器费用；未开放公网端口（隧道为出站连接）

## 上线前必须补齐
1. ~~前端构建产物就位~~（已完成 2026-12-29）：`apps/web/dist`、`apps/admin/dist` 已构建，重启 API 后本地 `/` 与 `/admin` 及其 assets 均 200。
2. 启动隧道 + 更新 `.env`（`WEBAPP_URL`）+ BotFather 配置 Mini App 地址；完成第 20 项的公网部分。
3. 上线申请：把本文件 + `artifacts/test-summary.md` + 运行截图提交创始人审批后，才可 `TELEGRAM_LIVE=1` / 切正式域名。

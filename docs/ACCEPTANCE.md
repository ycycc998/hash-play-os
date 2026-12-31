# ACCEPTANCE · V0.1 验收清单（20 项）

> 历史文档说明（2027-01-01）：本清单为 V0.1 验收记录。V0.2–V1.0 的验收结论见 `docs/M2_ACCEPTANCE.md`、`docs/M3_ACCEPTANCE.md`、`docs/M4_V04_ACCEPTANCE.md`、`docs/M4_A04_ACCEPTANCE.md`、`docs/M4_A06_ACCEPTANCE.md`、`docs/M4_A07_ACCEPTANCE.md`；当前上线申请见 `docs/V1_LAUNCH_APPLICATION.md`。

> 状态说明：✅ 已有自动化测试或实跑证据；⬜ 待完成（上线前）。「证据」列可复查。
> 本批次实跑 `pnpm test`：**8 个测试文件，129 项全部通过**（0 failed / 0 skipped，11.55s）；`pnpm typecheck` 退出 0。归档：`evidence/acceptance-2026-12-29/`。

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
| 20 | 前端页面（Mini App + 管理后台）可用、移动端适配、中英双语，经 Cloudflare 隧道公网访问走通全流程 | ✅ 内测链路；部分真机待补 | 前端测试本次全绿；公网 /、/admin/、/api/status 均 200；真实 Telegram 注册 3 人、手动绑定 1 次、通知已读。未新增移动端/双语逐屏人工验收；新用户 startapp 自动首绑仍只有自动化证据，不能以老号不换绑代替新号验证 |

## 红线自查
- [x] 无任何资金投注/充值/提现/可交易奖励代码
- [x] 无虚假用户/收益/在线数据（`/api/status`、后台指标全部来自真实查询，空库为 0）
- [x] 未开放功能（M2/M3/M4）只在路线图中标注「即将开放」，后端无假接口
- [x] 未触碰其他项目目录；本机仅使用本项目目录与 127.0.0.1:4000
- [x] `.env` 未提交（`.gitignore`）；`.env.example` 只有占位符
- [x] 无付费模型/API 调用；未新增服务器费用；未开放公网端口（隧道为出站连接）

## 本批次真实联调证据（2026-12-29 04:04–04:08，本地 UTC+7）

- 交接中的真实操作发生于 2026-12-28 20:40–21:00 UTC。`.runtime/api.log` 41/85/115/149 行等为 Telegram 登录请求；369 行手动绑定请求；405 行通知已读请求。登录与通知已读对应请求完成状态为 200；369 行绑定尝试完成为 404，不能认定这条请求成功。成功手动绑定来自创始人交接，后台总数独立确认已有绑定，但不能仅凭请求日志定位成功入口；本批次后台查询复核用户 3、active 3、banned 0、boundInvites 1、todayBindings 1、渠道 telegram=1、邀请转化率 33.33%；用户列表 total=3，返回 3 条。只归档汇总，不保存用户身份字段。
- `.runtime/bot.log:4`：`connected as @hashtoy_bot`；`/api/status.telegram` 为 connected=true、mode=live。长轮询与 BotFather Enable Mini App 为既有运行状态/创始人交接；本批次 Bot API getChatMenuButton 只读复核 type=web_app 且 URL 为当前隧道；不重启或重复设置。
- 另一手机使用已注册老号点击 startapp，按规则不换绑；不是新用户自动首绑的真机证据。第 5 项的自动首绑当前由自动化覆盖，第 7/10 项由测试及老号行为佐证。第 12 项有真实通知已读证据。
- `curl` 本地 `/api/health` 200、`/api/status` 200、`/` 200；管理员登录后只读查询 dashboard/users（会话只保留内存，不归档凭据）。健康 status=ok、database=ok。
- 本批次无构建、无源码变更；第 1–19 项证据均经 129 项回归重跑，其中 16 包含独立实例 429 / Retry-After 测试，17 额外在独立 production 实例验证开关请求为 1 仍返回 404。

### 安全 / 许可

- 对前端 dist、docs、.runtime 共 33 文件做本机实际秘密值扫描：0 命中；`git log --all -p` 也无当前秘密值；`git log --all -p -- .env` 输出 0 字节；`.env` 权限 0600 且 `git check-ignore .env` 命中。额外 `rg` 扫描前端四种敏感变量名无命中。范围仅本地可达历史及当前配置值，不能证明未知旧密钥或外部聊天无泄漏。
- 本地 POST `/api/auth/dev` → 404。Helmet 头实测包含 HSTS、nosniff、no-referrer、SAMEORIGIN；当时代码显式关闭 CSP；2026-12-31 M4-B22 已启用收紧后的 CSP（见 API_SPEC M4-B22）。
- 全局限流头 limit=300、remaining=274；避免影响真实用户，未在运行实例打到 429；独立自动化限流 429 与 Retry-After 已通过。
- `pnpm licenses list --json` 成功：328 条许可证包记录，含构建依赖 lightningcss 的 MPL-2.0；不再沿用“全部宽松”旧结论，详见 LICENSE_AUDIT.md。
- `pnpm audit --prod --json` 成功：221 dependencies（213 普通 + 8 optional），info/low/moderate/high/critical 均 0。只代表采集时 registry 审计结果，不是绝对无漏洞保证。
- 已知聊天中曾暴露 Bot Token：上线阻塞项，要求创始人批准并安排重置；本批次未重置，避免中断现有联调。

### 备份恢复

`pnpm exec tsx artifacts/acceptance/drill.ts`：独立目录创建并正常关闭合成 PGlite → 原 `deploy/backup.sh` 的逐字副本（独立 ROOT、无 .env）实际执行 → `tar -tzf` 校验 → `tar -xzf` 解包到另一临时目录 → 用当前 API createApp 启动随机本机端口 → `/api/health` HTTP 200、status=ok、database=ok → 正常关闭临时实例。备份目录约 4.4M。未碰 `.pglite`；没有复制正在写入的真实库。完整 `deploy/rollback.sh` 会停现有进程，故未执行；真实库一致性、真实用户数据恢复与生产 PostgreSQL 恢复仍未验，不能据此认定 R04 完成。

### 性能冒烟（本机 curl；顺序 20 次，nearest-rank 分位数）

| 路径 | 次数 | p50 ms | p95 ms | 错误 |
| --- | --- | --- | --- | --- |
| /api/status | 20 | 1.487 | 1.771 | 0 |
| /api/health | 20 | 1.356 | 1.597 | 0 |
| / | 20 | 1.438 | 3.090 | 0 |

仅本机轻量抽样，不代表公网延迟、并发容量或 SLA。

### /api/status 原始快照（修改任务前）

完整 JSON 见 [live.json](evidence/acceptance-2026-12-29/live.json)：tasks total=35、done=29、todo=5、blocked=1；tests 129/129；database pglite healthy=true；lastRelease tag/publishedAt 均 null。更新 TASKS 后计数会变化，最终快照另存 status-final.json。

## 上线前仍需补齐

1. 创始人批准正式域名/HTTPS、生产 PostgreSQL、正式发布、Token 重置。
2. 真实库维护窗口内完成一致性备份恢复，以及正式发布环境回滚；新 Telegram 账号 startapp 自动首绑真机验收、移动端/双语人工逐屏复核。
3. 正式域名、进程托管、监控及许可声明清单落地。当前结论为“内测验收有条件通过，正式上线待批准”，不等于已经正式发布。

# TASKS · V0.1 任务清单（真实状态）

> 状态取值：`TODO` / `RUNNING` / `TESTING` / `PASS` / `FAIL` / `BLOCKED` / `DONE`。
> `GET /api/status` 会解析本文件的「状态」列做计数：`DONE`/`PASS` 计入完成，`RUNNING`/`TESTING` 计入进行中。
> 最近更新：2027-01-01（Asia/Phnom_Penh）
>
> **当前状态快照（2027-01-02 01:15 · V1.1 已获创始人批准内测上线；M4-B21 骨架开发完成未部署）**：
> - **2027-01-02 02:01 更新**：M4-B21 / M4-F11（第三方部分）已部署内测，迁移 0023 已应用，`v10.third_party` 已批准并开启（30/30）。下列「未部署 / 未批准」表述为此前状态，详见 `PROGRESS.md` 顶部。
> - 代码：`main` @ `ebdc522` + M4-B21 提交（`APP_VERSION=1.1.0`、`CURRENT_STAGE=M5 / V1.1`、根与 9 个 workspace `package.json` 共 10 个均为 `1.1.0`）；全量测试 **89 文件 865 passed / 0 failed / 0 skipped**；`pnpm typecheck` 退出 0；迁移新增 `0023_v10_third_party.sql`（仅代码与测试内存 PGlite 验证，**未对运行库/`.pglite` 应用**）；flag 30 个（新增 `v10.third_party` 默认 `enabled=false` 且 `requires_approval=true`；线上 29 个已开启未动）。**M4-B21 骨架默认关闭、未部署**：大厅第三方卡片/iframe 由 Agent 02（M4-F11）后续接入，启用需创始人批准 + 供应商安全/合规审核。
> - 内测站：`127.0.0.1:4000` / `https://www.hashtoy.shop` 已部署 `main @ ebdc522`（2027-01-01 22:54 重新构建并起 API，listener PID 16172；web `index-DSdK6soJ.js` / `index-BDKuxAJd.css`、admin `index-DBhOTfCl.js` / `index-Cf5a--I7.css`；`/api/status` version **1.1.0** / stage `M5 / V1.1`、`schemaVersion=0022_v11_factory_template.sql`、`tests 845/845`、**29/29 flag 开启**、免费赛季 S1 `active`；公网 `/`、`/admin/` 200、新路由未登录 401；bot 与隧道未动；部署记录见 `docs/PROGRESS.md`；设计规范见 `docs/DESIGN_SYSTEM.md`）。
> - 创始人审批（2027-01-02 01:07）：已书面批准 V1.1 内测上线（内测站部署 + 6 个 `v11.*` 开关开启 + 发布免费赛季 S1 真机自测，接受 R-26/R-27/R-28）；正式发布/正式域名/生产 PostgreSQL/Bot Token 重置/商业化/M5-OPS02 的 V1.0 门禁项/M4-B21 第三方接入部署与 `v10.third_party` 开启均未批准，需另行书面批准。审批记录见 `docs/V11_LAUNCH_APPLICATION.md` 第八节、`docs/DECISIONS.md` D-82。
> - 已完成：V0.4（M4-A02 隔离验收 PASS）、V0.5 开发并上线（M4-A03 独立验收未做）、V1.0 的 M4-B13/B14/B15/B17/B18/B19/B22/B16 与 M4-F07/F08/F10/F12 已合并 main 并部署内测站（OPS-F08 起 23/23 flag 开启、宝箱池启用）；**M4-A04 独立验收 PASS、M4-A06 独立验收 PASS**；**M4-A07 部分通过（非真机部分 PASS，真机端到端 BLOCKED 无设备通道）**（2027-01-01，证据见 `docs/M4_A04_ACCEPTANCE.md` / `docs/M4_A06_ACCEPTANCE.md` / `docs/M4_A07_ACCEPTANCE.md`、`docs/V1_LAUNCH_APPLICATION.md`）；**V1.1（M5）M5-A01..A05 独立验收 PASS（`docs/M5_ACCEPTANCE.md`）并已部署内测站（迁移 `0021`/`0022`、6 个 `v11.*` 开关开启、免费赛季 S1 已发布），版本号与阶段口径已校准到 `1.1.0` / `M5 / V1.1`**；**M3 A09 汇总 DONE**（`docs/M3_ACCEPTANCE.md`）。
> - 未完成：M4-B20、M4-F11 与 M4-A05（需创始人批准 + 法务/平台政策审核，默认关闭；M4-A05 依赖 M4-B20/F11）；M4-B21 后端骨架已开发自测完成但**未部署、默认关闭且需审批**（待创始人批准 + 供应商安全/合规审核 + Agent 03 独立验收，见下文本批章节）；M4-A07 真机端到端部分 BLOCKED；M3 A08 真机 BLOCKED；R03 正式域名 / R04 生产 PostgreSQL TODO。正式发布、切域名、迁生产库、商业化与 Bot Token 重置均待创始人书面批准（见 `docs/V1_LAUNCH_APPLICATION.md`）。
> - 说明：下文历史批次标题中的「未部署」是该批次交付当时状态；内测站已更新到 Apple HIG 设计优化版（2027-01-01 01:27），部署记录见 `docs/PROGRESS.md`，后续版本设计规范见 `docs/DESIGN_SYSTEM.md`。

## Agent 01 · 后端 / 数据库 / 机器人 / 文档

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| B01 | pnpm workspace 骨架（apps/api、apps/bot、database、packages/shared-types） | Agent 01 | DONE | 提交 ba7bc41 |
| B02 | packages/shared-types：API 路径、错误码、DTO、邀请码格式 | Agent 01 | DONE | 前后端唯一事实来源 |
| B03 | Drizzle schema + PostgreSQL 迁移 SQL（含触发器） | Agent 01 | DONE | database/migrations/0000_init.sql |
| B04 | createDb 工厂：DATABASE_URL→node-postgres，否则 PGlite | Agent 01 | DONE | database/src/index.ts |
| B05 | initData 服务端校验（HMAC + 恒定时间比较 + 过期） | Agent 01 | DONE | tests/telegram-auth.test.ts 11 项 |
| B06 | Telegram 登录/注册、平台 USER ID、会话 token（可吊销） | Agent 01 | DONE | POST /api/auth/telegram |
| B07 | 邀请码生成 + 唯一索引 + 分享链接 + 二维码 SVG/PNG | Agent 01 | DONE | tests/auth-invite.test.ts |
| B08 | 邀请绑定 + 反作弊（自邀/重复/循环/无效 ref 忽略） | Agent 01 | DONE | 服务层 + 数据库触发器双保险 |
| B09 | 好友列表、邀请统计、站内通知、个人中心 | Agent 01 | DONE | tests/auth-invite.test.ts |
| B10 | 管理后台 API（登录、指标、用户、封禁、渠道、审计） | Agent 01 | DONE | tests/admin-system.test.ts |
| B11 | 管理员 scrypt 密码 + 独立会话 + RBAC 预留 | Agent 01 | DONE | super_admin / operator / viewer |
| B12 | HTTP 安全（helmet、限流、CORS 白名单、请求体上限、统一错误） | Agent 01 | DONE | tests/admin-system.test.ts |
| B13 | dev 登录（仅 HASH_PLAY_DEV_AUTH=1 且非生产） | Agent 01 | DONE | 生产模式 404 已测 |
| B14 | GET /api/status + /api/health（DSH 只读接入） | Agent 01 | DONE | 解析 TASKS.md 与测试摘要 |
| B15 | grammY 机器人 @hashtoy_bot（/start 带 ref、无 token 优雅退出） | Agent 01 | PASS | typecheck 通过；TELEGRAM_LIVE=0 时打印提示退出 |
| B16 | 自动化测试（vitest + PGlite） | Agent 01 | PASS | `pnpm test`：179 passed / 0 failed（14 文件） |
| B17 | 同源静态托管（/ → Mini App，/admin → 后台，/api/* → API） | Agent 01 | PASS | tests/static-hosting.test.ts |
| B18 | 部署文件（compose、Caddyfile、.env.example、tunnel/backup/rollback） | Agent 01 | DONE | deploy/ |
| B19 | 文档 15 份 + 根 README | Agent 01 | DONE | docs/、README.md |
| B20 | 真实 Telegram 机器人联调（TELEGRAM_LIVE=1） | Agent 01 | DONE | @hashtoy_bot 长轮询；3 真实用户、1 次手动绑定、通知已读；.runtime/api.log / bot.log；验收归档 live.json |

## Agent 02 · 前端

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| F01 | apps/web Mini App 脚手架（React + Vite + shadcn/ui + i18next zh/en） | Agent 02 | DONE | 提交 ae9efd9；Vite dev 端口 7878，`base: '/'`；`tests/web/unit.test.ts` i18n zh/en key 对齐 3 项通过 |
| F02 | 登录页：取 Telegram.WebApp.initData 调 /api/auth/telegram | Agent 02 | DONE | `tests/web/web-app.test.tsx`「登录落地页与 dev 登录开关探测」2 项 +「Telegram initData 登录（F02）」7 项通过（含 it.each 4 个错误码/封禁用例）；token 存 sessionStorage |
| F03 | 首页：平台 USER ID、邀请码、复制链接、二维码、分享 | Agent 02 | DONE | 「首页（F03）」2 项通过：真实 /api/me 数据、二维码带 Authorization 取图、统计缺数据时显示 0 不发假请求；2027-01-01 恢复游戏大厅下方 RhinoxCoin 外部链接卡片（`HomeEntryCard` 同卡样式，`home-external-link.test.tsx` 5 项） |
| F04 | 好友列表 + 分页 + 空状态 | Agent 02 | DONE | 「好友页（F04）」3 项通过：用户名掩码、空状态、加载更多追加下一页 |
| F05 | 站内通知列表 + 未读红点 + 已读 | Agent 02 | DONE | 「通知页（F05）」2 项通过：未读红点、单条与全部已读均 POST /api/notifications/read |
| F06 | 个人中心：通知开关、语言、昵称 | Agent 02 | DONE | 「我的页（F06）」3 项通过：PATCH /api/me/settings（开关/昵称/语言）、退出登录、输入邀请码绑定 |
| F07 | 「即将开放」占位（M2/M3/M4 功能不做假入口） | Agent 02 | DONE | 「占位页与未知路由（F07）」M1 原 4 项通过；M2 的 games 已由 F11 替换；/points、/tasks 仍只显示「即将开放 + 计划版本」且不发业务请求，未知路由展示 404 页 |
| F08 | apps/admin 管理后台（登录、指标、用户、详情、封禁、渠道、审计） | Agent 02 | DONE | 提交 239cbac；Vite dev 端口 7879，`base: '/admin/'`；`tests/admin/admin-app.test.tsx` 18 项全部通过（会话/401、仪表盘、搜索筛选分页、详情、封禁解封 + RBAC、渠道、审计只读） |
| F09 | 移动端适配 + 中英双语 + 错误码文案 | Agent 02 | DONE | `tests/web/unit.test.ts`「错误码 → i18next key 映射」2 项 +「通知文案」3 项 +「管理后台工具与文案映射」6 项通过；截图脚本按 390×844 移动端视口取图 |
| F10 | 构建产物输出到 apps/web/dist 与 apps/admin/dist | Agent 02 | PASS | `pnpm build` 成功；curl 实测 `/` 200 且其 js/css 2 个 assets 均 200、`/admin/` 200 且其 js/css 2 个 assets 均 200 |

## 上线前（需创始人批准）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| R01 | 启动 API + 隧道，验证公网 https 访问 /、/admin、/api/status | ALMA | DONE | 既有隧道运行；公网 /、/admin/、/api/status 均 200 |
| R02 | BotFather 设置 Mini App 地址为隧道 https 地址 | 创始人 | DONE | 创始人确认 Enable Mini App；本批次 Bot API 只读复核菜单 web_app 指向当前隧道 |
| R03 | 切换正式域名 + HTTPS（Caddy 或 Cloudflare 命名隧道） | ALMA | TODO | 需批准正式域名 |
| R04 | 生产数据库 PostgreSQL 与备份演练 | ALMA | TODO | 需批准 Docker/服务器 |
| R05 | 上线申请与验收确认 | ALMA → 创始人 | DONE | 创始人已确认免费隧道入口发布（04:12）；2026-12-29 04:35 已上线 v0.2.0（M2），公网 /、/admin/、/api/status 均 200；正式长期生产发布仍待域名/数据库/安全待办；LAUNCH_APPLICATION.md |

## Agent 03 · 测试与交付

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| A01 | 安全与许可证体检 | Agent 03 | PASS | 密钥扫描无命中；audit 生产漏洞 0；含 MPL-2.0 构建依赖，见 LICENSE_AUDIT.md |
| A02 | 独立备份恢复演练 | Agent 03 | PASS | 合成 PGlite 离线备份恢复 /health 200；未演练真实用户库及整套 rollback.sh，见 ROLLBACK.md |
| A03 | 轻量性能冒烟 | Agent 03 | PASS | 3 路径各 20 次，错误 0；见 ACCEPTANCE.md |
| A04 | 验收报告与上线申请 | Agent 03 | DONE | 已归档脱敏证据；待创始人批准正式上线 |

## Agent 01 · M2 第一批后端

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| B21 | 统一哈希引擎与三款免费挑战 | Agent 01 | DONE | 无 IO，SHA-256/HMAC v1，边界测试 |
| B22 | 游戏表与 PostgreSQL/PGlite 迁移 | Agent 01 | DONE | 5 表，承诺单独存储，历史/规则只追加；未迁移运行库 |
| B23 | 大厅/事前承诺/play/历史/复算 | Agent 01 | DONE | 用户隔离，跨游戏承诺轮换，分游戏 nonce |
| B24 | 数据库事务与并发幂等 | Agent 01 | DONE | 用户行锁、唯一约束，4 个并发重试只生成一轮 |
| B25 | 后台模块启停/统计/分页/规则版本 | Agent 01 | DONE | RBAC、审计；规则追加不激活，无结果控制入口 |
| B26 | 老用户 startapp 邀请提示契约 | Agent 01 | DONE | 原 inviteBinding.rejected 字段可用，新增 signed start_param 回归；UI 提示待 Agent 02 |
| B27 | 保留既有测试与类型检查 | Agent 01 | PASS | 148/148（129+19），10 文件；typecheck 通过；命令参数见 M2_ACCEPTANCE |
| B28 | M2 文档与 Agent 02 契约交接 | Agent 01 | DONE | API_SPEC / DATABASE / ARCHITECTURE / DECISIONS / M2_ACCEPTANCE 等 |

## Agent 02 · M2 前端 / V0.2

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| F11 | 真实游戏大厅、旧入口跳转、四导航保留 | Agent 02 | DONE | 29aa567；3 模块/排序/规则/版本/灰态/免费提示；tests/web/games.test.tsx |
| F12 | 三款共享挑战页、事前承诺与幂等重试 | Agent 02 | DONE | 29aa567；保留完整请求体、同步防双击、过期重新读取；3 款真实浏览器挑战通过 |
| F13 | 真实历史、分页与空状态 | Agent 02 | DONE | 5d4a9d9；测试 page=2 与空态，浏览器 9 条真实合成用户记录 |
| F14 | 验证详情及服务端校验结果 | Agent 02 | DONE | 成功 ✓ 与失败 ✗ 均有测试；不在前端重算；按当前用户权限查询 |
| F15 | 成绩卡片及 Telegram 分享 | Agent 02 | DONE | RoundCard 展示真实 roll/hit/规则版本；分享真实文案和邀请链接；禁用词断言 |
| F16 | 后台游戏模块统计、确认启停与记录分页 | Agent 02 | DONE | 29aa567 / 5d4a9d9；viewer 无开关，userId 截断，无单轮结果编辑；真实 PATCH 双向验证 |
| F17 | 新页中英、深色移动端、邀请拒绝提示 | Agent 02 | DONE | 两套 key 对齐；390×844 无横向溢出；静默登录仅 rejected 提示，ignored/bound 不误报 |
| F18 | M2 回归、类型与构建、安全交接 | Agent 02 | PASS | 164/164（既有 148 + 新增 16），12 文件；typecheck/build 退出 0；详见 M2_ACCEPTANCE 前端章节 |

## Agent 03 · M2 独立复验

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| A05 | F11–F18 独立验收 | Agent 03 | PASS | 165/165，12 文件；typecheck/build 通过；有条件通过，缺口见 M2_ACCEPTANCE.md |
| A06 | viewer 拒绝审计与过期承诺回归 | Agent 03 | DONE | 最小修复 audit + PGlite 断言；新增前端过期重新确认测试 |

## Agent 01 · M3 第一批后端（HP/XP 积分、账本、任务与等级）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| B29 | packages/point-engine 纯 TS 积分与等级引擎 | Agent 01 | DONE | 无 IO/无依赖；LEVEL_THRESHOLDS 与 shared-types 对齐；余额非负/XP 只增/周期键（Asia/Phnom_Penh） |
| B30 | M3 积分/账本/任务表与幂等迁移 0002_points.sql | Agent 01 | DONE | 4 表 + 5 任务种子；point_ledger 触发器禁止 UPDATE/DELETE；未迁移运行中 .pglite |
| B31 | 用户积分/历史/任务列表/领取 API | Agent 01 | DONE | /api/points/me、/api/points/history、/api/tasks、/api/tasks/:code/claim；事务幂等防重领 |
| B32 | 挑战/邀请/昵称事件自动联动 | Agent 01 | DONE | play 同事务推进 newbie_first_game、daily_play_3 并发放固定 game_complete（+1 HP/+2 XP，日限 5 次）；绑定邀请/设昵称推进新手任务 |
| B33 | 后台积分总览/账本筛选/调整/任务启停 API | Agent 01 | DONE | RBAC（super_admin/operator 可写，viewer 403 留审计）；调整写 audit_logs；无提现/兑换/转赠/返佣接口 |
| B34 | M3 单元与 PGlite 集成测试 + 4010 冒烟 | Agent 01 | PASS | 新增 14 项（engine 6 + api 8）；全量 179/179（14 文件），typecheck 通过；4010 独立库实测通过 |
| B35 | M3 文档与 Agent 02 契约交接 | Agent 01 | DONE | API_SPEC / DATABASE / ARCHITECTURE / DECISIONS / PROGRESS / CHANGELOG / M3_ACCEPTANCE |

## Agent 02 · M3 前端

| ID | 任务 | 负责 | 状态 | 证据 |
| --- | --- | --- | --- | --- |
| F20 | 首页等级/HP/今日积分与入口，保留四导航 | Agent 02 | DONE | PointsSummary；4010 home.png；旧路由重定向测试 |
| F21 | 积分中心、等级进度/满级、账本分页/空态 | Agent 02 | DONE | tests/web/points.test.tsx；真实签到后账本 +2 HP/+10 XP |
| F22 | 新手/每日任务、签到、领取防重与错误刷新 | Agent 02 | DONE | 四类任务错误、成功刷新、2/3 进度、停用、英文测试 |
| F23 | 游戏结果任务入口，不推算奖励 | Agent 02 | DONE | play 契约无奖励字段；仅显示任务引导 |
| F24 | 后台概览、账本过滤分页、积分调整确认 | Agent 02 | DONE | tests/admin/points.test.tsx；真实调整 +3 HP 后 HP=5/XP=10 |
| F25 | 后台任务启停确认、viewer 只读 | Agent 02 | DONE | 真实 PATCH 停用签到；沿用后端审计；viewer 无写入口 |
| F26 | 中英、全前端禁词扫描、390×844 主题 | Agent 02 | PASS | 新 key 对齐；移动端无横向溢出；进度条主题修正 |
| F27 | 回归、类型、构建与交付 | Agent 02 | PASS | 16 文件 199/199；typecheck/build 通过；dist 备份恢复；无后端改动 |

## 下一轮 · M3 独立验收与发布前验证

按 A07 → A08 → A09 执行；A07 复核 PASS、A08 前置条件阻塞（BLOCKED）、A09 汇总本批 DONE，以表内状态为准。不操作现有 4000、bot、隧道、.env、.pglite 或 dist；不包含正式部署授权。

| ID | 任务 | 负责 | 状态 | 前置条件与完成证据 |
| --- | --- | --- | --- | --- |
| A07 | PostgreSQL 独立实例验证 | Agent 02 执行 / Agent 03 复核（Agent 01 协助） | PASS | PostgreSQL 17.11 独立容器；17/17、153 次用例断言；并发、回滚、日界、约束、账本对账通过；容器/4010 已清理；**Agent 03 于 2027-01-01 复核确认 PASS**（并与 M4-A06 独立 PG17.12 迁移/恢复演练互证），见 A07_POSTGRES_ACCEPTANCE.md、M3_ACCEPTANCE.md A09 汇总 |
| A08 | Telegram 真机端到端验收 | Agent 03 主验 / Agent 02 已做预检 | BLOCKED | 未发现可控真机通道/移动 USB 设备；无独立测试 bot 与 M3 HTTPS 配置；真机执行 0 项。已备 T01–T12 清单与记录模板，待提供设备执行方式及测试入口；见 A08_TELEGRAM_ACCEPTANCE.md（2027-01-01 M4-A07 复核仍 BLOCKED） |
| A09 | 汇总 M3 验收结论与发布建议 | Agent 03 | DONE | 2027-01-01 本批完成：`docs/M3_ACCEPTANCE.md` 追加「A09 验收汇总」（A07 PASS / A08 BLOCKED·真机执行 0 项 / A09 DONE）；全量回归重跑 `pnpm test` **71 文件 700 passed / 0 failed / 0 skipped**、`pnpm typecheck` 退出 0；发布建议：M3 后端/前端与 PostgreSQL 可移植性 PASS，真机项 BLOCKED 不记为通过，正式发布待创始人批准（`docs/V1_LAUNCH_APPLICATION.md`）；未改代码/测试/版本号，未部署、未 push |

## Agent 01 · M4 / V0.4 第一批后端（未部署）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-B01 | 默认关闭功能开关、批准门禁、用户/后台 API 与审计 | Agent 01 | PASS | features-api 13 项含迁移/通知/游戏；[验收](M4_V04_ACCEPTANCE.md)、[测试证据](evidence/m4-b01-b04/test.txt) |
| M4-B02 | 八种站内通知枚举、SQL CHECK 与原样透传 | Agent 01 | PASS | 八种真实读写/已读/用户隔离；无 Bot 私信 |
| M4-B03 | achievement-engine 纯 TS 与类型 | Agent 01 | PASS | 12 项单测；全仓 typecheck 通过 |
| M4-B04 | 三款新游戏 v1、0004 种子、双开关与跨游戏日限 | Agent 01 | PASS | 引擎新增 12 项 + API 集成；全量 236/236；4010 独立库冒烟 11 断言 |

本批由创始人明确授权提前开发；M3 A08/A09 状态不因此改变。M4-B05–B07 与 Agent 02 页面、Agent 03 独立验收未在本批完成；所有新 flag/模块种子默认关闭，未部署或迁移运行库。

## Agent 01 · M4 / V0.4 第二批后端（B05–B07，未部署）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-B05 | 成就表（0009）、真实事实聚合、`/api/achievements` + `/claim` + 后台启停 API | Agent 01 | PASS | `tests/achievements-api.test.ts` 10 项：flag 默认关闭、GET 只读对齐真实进度、领取写账本/徽章/通知、重复与并发 409、viewer 拒绝审计、operator/super_admin 启停、关闭恢复 403；[验收](M4_V04_ACCEPTANCE.md)、[证据](evidence/m4-b05-b07/test.txt) |
| M4-B06 | 装饰表（0010）与 `users` 可空佩戴列、`/api/cosmetics`（别名 `/api/profile/cosmetics`）、`PATCH /api/me/cosmetics`、后台管理与发放 API | Agent 01 | PASS | `tests/cosmetics-api.test.ts` 8 项：内置白名单目录 14 条、未拥有 403、外部 URL/未知字段 400、管理端 RBAC/审计/发放、好友列表脱敏装饰键不含 telegramId、禁用回退与 flag 关闭恢复；[证据](evidence/m4-b05-b07/test.txt) |
| M4-B07 | 内部权益表（0011，只追加触发器）、`/api/rewards` + `/redeem` + `/history`、后台 CRUD/兑换记录 API | Agent 01 | PASS | `tests/rewards-api.test.ts` 12 项：flag 默认关闭、未批准 403 `FEATURE_APPROVAL_REQUIRED`、HP 不足不扣款、扣 HP 不动 XP、幂等重试/冲突、限购与并发不超卖、title/event_pass 记录、触发器只追加与 grant_type CHECK、无现金/提现路由；[证据](evidence/m4-b05-b07/test.txt) |

第二批验证实跑：定向 3 文件 30 passed；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 31 文件 378 passed / 0 failed / 0 skipped；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。`tests/features-api.test.ts` 迁移数更新为 12 并重跑 0009–0011 幂等。所有新 flag 仍默认关闭；未部署、未 push、未迁移运行库；M4-F03/F04 前端与 Agent 03 独立验收未做。

## Agent 02 · M4 / V0.4 第一批前端（未部署）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-F01 | `useFeatureFlags()` 钩子与后台「功能开关」管理页 | Agent 02 | PASS | 提交 `10d850a` / `d946f98`；`tests/web/features.test.tsx` 12 项 + `tests/admin/features.test.tsx` 11 项：六个 key 默认关闭、失败/缺失/未知 key 一律关闭、登出与换用户清空重取；大厅关闭态零业务请求；仅 super_admin 有写控件、启用二次确认（取消不请求）、需批准项先批准后开启（批准不自动启用）、operator/viewer 只读零写请求、错误码 `FEATURE_APPROVAL_REQUIRED`/`FEATURE_FLAG_NOT_FOUND`/`ADMIN_FORBIDDEN` 映射与失败重取；[复核证据](evidence/m4-f01-f02/verification.md) |
| M4-F02 | 大厅接入哈希猜色（4 色）、幸运转盘（8 扇区）、哈希翻牌（正反） | Agent 02 | PASS | 提交 `10d850a`；`tests/web/games-v04.test.tsx` 8 项：先 GET 承诺再 play、选项按 code 映射、请求体含 commitmentHash 与幂等 key、网络重试复用同一请求体、`FEATURE_DISABLED`/`GAME_DISABLED`/`FEATURE_APPROVAL_REQUIRED` 提示、中英选项对齐；[复核证据](evidence/m4-f01-f02/verification.md) |

本批只做前端：flag 关不渲染入口且不发业务请求，flag 与 `/api/games` 模块 enabled 双开才可进入；未改 apps/api、database、packages 后端逻辑，未部署、未 push，未触碰线上 4000、.env 与 .pglite；新 flag 仍全部默认关闭。M4-F03/F04 与 Agent 03 独立验收未在本批范围内。

2026-12-30 复核：定向 3 文件 31 passed（12+8+11）；相关前后端 7 文件 90 passed；禁词扫描 0 命中；web/admin 构建到 `/tmp` 成功且线上 dist 未变。同工作区另一 chat 未提交 V1.0 改动引出的 5 项测试失败与 admin `GamesPage.tsx` 4 条类型错误已同步修复（未改其后端实现），复跑全量 47 文件 509 passed / 0 failed / 0 skipped、`pnpm typecheck` 退出 0；详见 [verification](evidence/m4-f01-f02/verification.md)。

## Agent 02 · M4 / V0.4 第二批前端（F03–F04，未部署）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-F03 | Mini App 成就页、个人中心装饰展示/佩戴与好友列表脱敏装饰展示 | Agent 02 | PASS | `tests/web/achievements.test.tsx` 9 项 + `tests/web/cosmetics.test.tsx` 7 项：成就 flag 关闭无导航入口且零业务请求、名称 `nameKey` 缺 key 回退 `name`、进度/奖励/三态、领取刷新顶部 HP/XP 与徽章并防双击、5 类错误码文案；装饰 flag 关闭零请求、仅白名单内置 SVG/不渲染外部 URL、未拥有不可佩戴/卸下 `null`、好友脱敏装饰键不含 `telegramId`；中英 key 对齐且禁词 0 命中；[验收](M4_V04_ACCEPTANCE.md)、[证据](evidence/m4-f03-f04/targeted.txt)；2026-12-29 17:52 已随 V0.4 内测上线（`v04.achievements`、`v04.cosmetics` 已启用，新 dist `index-DKewEYMD.js`） |
| M4-F04 | Mini App 内部权益兑换商城/记录页 + 后台成就/装饰/权益管理页 | Agent 02 | PASS | `tests/web/rewards.test.tsx` 14 项 + `tests/admin/v04.test.tsx` 13 项：非现金声明、二次确认取消零写、防双击、网络重试复用同一 `idempotencyKey` 与 `replayed` 处理、409/400 与审批/关闭错误文案、记录分页追加；后台三页列表/创建/启停/发放/兑换记录筛选分页，白名单 `assetKey`，viewer 只读零写、operator/super_admin 可写、二次确认、错误映射，管理列表不受业务 flag 门禁；[证据](evidence/m4-f03-f04/targeted.txt)；2026-12-29 17:52 已随 V0.4 内测上线（后台三页已上线；`v04.rewards` 因 `requiresApproval=true` 保持关闭，待创始人单独确认后再批准启用） |

第二批前端验证实跑：定向 4 文件 43 passed；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 35 文件 421 passed / 0 failed / 0 skipped（基线 378 + 新 43）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。未改 apps/api、database、packages/shared-types 后端逻辑，未改迁移 0000–0011；已随 V0.4 内测上线（2026-12-29 17:52，未 push；`v04.rewards` 与 `v05.*` 保持关闭）；M4-A02 独立验收仍未做。

## M4 / V0.4 页面独立验收（M4-A02，隔离环境）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-A02 | V0.4 页面隔离独立验收（4010 + artifacts/tmp-pglite-v04b + /tmp 构建，不改线上 dist/开关） | 本轮会话（隔离验收） | PASS（隔离验收完成；Telegram 真机抽检未做） | 全量 36 文件 426 passed / 0 failed / 0 skipped，typecheck 退出 0；web/admin 临时构建成功（dist 未改）；`scripts/v04-acceptance-browser.ts` 在 4010 隔离环境执行 **78 项检查全过**（flag 关闭态隔离、成就领取刷新、装饰白名单/未拥有限制、好友脱敏、非现金声明、二次确认/取消零 POST、幂等重试、兑换记录、后台三页、viewer 只读零写、深色 390×844 无溢出）；禁词扫描 0 命中；9 张截图与日志见 [验收小节](M4_V04_ACCEPTANCE.md) / [证据](evidence/m4-a02/browser.txt)；真机抽检/线上前端重建未做 |

独立验收实跑：`pnpm_config_verify_deps_before_run=false pnpm test` 36 文件 426 passed；`typecheck` 退出 0；线上 dist 时间戳保持 12:24:31 / 12:38:17，9 个线上 flag 仍全为 `false`。

## Agent 01 · M4 / V0.5 第一批后端（B08–B10，未部署）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-B08 | 迁移 `0012_v05_crm_ops.sql`：标签/备注、活动/参与、消息模板/派发、反馈工单、日指标快照表；4 个 `v05.*` flag 默认 false | Agent 01 | PASS | 10 张新表 + 复合索引；幂等重复执行（含 features-api 重复执行校验）；无手机号/证件/地址/支付/钱包列；`v05.crm/analytics/campaigns/feedback` 默认关闭；`tests/v05-crm.test.ts` 迁移用例、`docs/evidence/m4-b08-b10/` |
| M4-B09 | 轻量 CRM API：`GET/POST /api/admin/tags`、`DELETE /api/admin/tags/:code`、`PUT /api/admin/users/:id/tags`、`GET/POST /api/admin/users/:id/notes`、用户列表 `?tag=&level=&minLevel=&maxLevel=&status=` 与详情 `tags/notes` | Agent 01 | PASS | 受 `v05.crm` 门禁；全部管理员可读，写仅 super_admin/operator，viewer 403 并持久审计 `admin.crm.write_denied`；覆盖式标签审计 `admin.user.tags_updated`；备注纯文本 1–2000 字、审计不复制正文；列表分页/筛选准确且不含完整 `telegramId`；`tests/v05-crm.test.ts` 9 项 |
| M4-B10 | 渠道分析与运营统计 API：`GET /api/admin/analytics/channels`、`GET /api/admin/analytics/overview`（按 `invite_bindings.channel` 统计新增/绑定/转化/7 日留存；DAU/WAU/留存/HP 通胀比） | Agent 01 | PASS | 受 `v05.analytics` 门禁；UTC+7 自然日（`Asia/Phnom_Penh`，`utcOffsetMinutes: 420`）；跨度强制 ≤90 天（超限 400）；空库 0/[]；与库内原始 SQL 对账误差 0；复用 `events`/`resolveFunnelRange`；`tests/v05-analytics.test.ts` 8 项 |

验证实跑：定向 2 文件 17 passed；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 38 文件 443 passed / 0 failed / 0 skipped（基线 426 + 新 17）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；4010 + `artifacts/tmp-pglite-v05b` 隔离 HTTP 冒烟通过并已停止临时进程（证据 `docs/evidence/m4-b08-b10/`）。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot 与隧道，未开启任何线上开关，未 push。M4-B11/B12 仅建表与 flag 种子（API 未做）；M4-F05/F06 与 M4-A03 未做。

## Agent 01 · M4 / V0.5 第二批后端（B11–B12，未部署）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-B11 | 活动配置 API（`/api/campaigns`、`/join`、`/api/admin/campaigns`）与消息自动化 API（模板 + 幂等批量写 `notifications`） | Agent 01 | PASS | `tests/v05-campaigns.test.ts` 7 项：受 `v05.campaigns` 门禁；活动校验（时间窗/负奖励/现金赔率多余字段/未知装饰键 400）；参与发固定 HP/XP/白名单装饰并写幂等账本 `campaign:<code>:HP|XP`，重复 409、过期/未开始/未启用 403、未知 404；模板创建/重复 409/筛选校验；派发尊重 `notify_opt_in` 与等级筛选、单批上限 5000、同 `idempotencyKey` 409 不重复写，真实计数与审计；[证据](evidence/m4-b11-b12/targeted.txt) |
| M4-B12 | 用户反馈 API（`POST /api/feedback`、`GET /api/feedback/me`、`/api/admin/feedback` 回复触发 `support_reply` 通知） | Agent 01 | PASS | `tests/v05-feedback.test.ts` 7 项：受 `v05.feedback` 门禁；纯文本 1–2000 校验、5 条/小时限频 429、用户仅见本人且含回复；后台列表状态筛选/分页/`userDisplayName` 不含 `telegramId`；回复写 `feedback_replies`、置 `replied`、写 `support_reply` 通知，审计不复制正文；`viewer` 拒绝审计、未知 404；[证据](evidence/m4-b11-b12/targeted.txt) |

验证实跑：定向 2 文件 14 passed（7+7）；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 40 文件 457 passed / 0 failed / 0 skipped（基线 443 + 新 14）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；证据 `docs/evidence/m4-b11-b12/`。未新增迁移/flag（复用 `0012` 与既有表）；未触碰线上 4000、`.env`、`.pglite`、`dist`、bot 与隧道，未开启任何线上开关，未 push。M4-F05/F06 与 M4-A03 未做。

## Agent 02 · M4 / V0.5 前端（F05–F06，未部署）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-F05 | 后台轻量 CRM 标签/备注 UI + 渠道趋势图与运营统计看板 UI（零模拟值） | Agent 02 | PASS（开发自测完成；Agent 03 独立验收未做） | `tests/admin/v05-crm.test.tsx` + `tests/admin/v05-analytics.test.tsx` + `tests/admin/v05-nav.test.tsx`：`v05.crm` 用户标签页（GET/POST/DELETE、重名 409、删除二次确认显示解除关联数）、用户列表按标签/等级筛选与 `level/tags` 列、用户详情标签分配 `PUT /api/admin/users/:id/tags` 与备注 `GET/POST /api/admin/users/:id/notes`（隐私提示「请勿填写证件号/手机号等敏感信息」、纯文本防 XSS）；`v05.analytics` 运营统计页（overview+channels、时间范围 ≤90 天前端预校验超限不发请求、UTC+7 标注、空库 0/空态）；viewer 只读零写请求、flag 关闭零业务请求；后台导航按 `v05.*` 开关渲染。证据见 [verification](evidence/m4-f05-f06/verification.md) |
| M4-F06 | Mini App 活动卡片/参与页 + 用户反馈提交/历史页；后台活动配置、消息模板派发与反馈处理页 | Agent 02 | PASS（开发自测完成；Agent 03 独立验收未做） | `tests/web/v05-campaigns.test.tsx` + `tests/web/v05-feedback.test.tsx` + `tests/admin/v05-campaigns.test.tsx` + `tests/admin/v05-feedback.test.tsx` + `tests/admin/v05-nav.test.tsx`：活动列表/状态（进行中/未开始/已结束）/参与 `POST /api/campaigns/:code/join` 防双击与错误码、空态、`v05.campaigns` 关不渲染不发请求、MePage 入口按开关显示；反馈提交（纯文本 1–2000、防重复提交、429 文案）、历史与回复、XSS 纯文本断言；后台活动新建/启停/编辑二次确认、UTC+7 时间窗、HP/XP/白名单装饰下拉（GET `/api/admin/cosmetics`）；消息模板创建、受众预览（`GET /api/admin/users?status=active&minLevel=&maxLevel=` 真实 total）确认弹窗、`notify_opt_in` 说明、同一 `idempotencyKey` 失败重试复用/成功后轮换、409 冲突处理、单批 5000 说明；反馈列表/状态筛选/详情/回复 PATCH 触发 support_reply 说明；写操作仅 super_admin/operator、viewer 只读；中英 key 对齐与禁词扫描；真实 Chrome 390×844 无横向溢出。证据见 [verification](evidence/m4-f05-f06/verification.md) |

V0.5 前端验证实跑：定向新增 7 文件 52 passed；既有前端回归 9 文件 117 passed；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 47 文件 509 项中 **504 passed / 5 failed**（457 基线 + 本次 52 项全部通过；5 项失败均来自同一工作区另一 chat 未提交的 V1.0 改动：`0013_v10_social_factory.sql`/新增 flag 与 `GameCode`/新错误码未同步文案，详见 [verification](evidence/m4-f05-f06/verification.md) §3）；`pnpm_config_verify_deps_before_run=false pnpm --filter web typecheck` 退出 0，admin/根 tsc 仅剩另一 chat `GamesPage.tsx` 因 `hash-racing` 的 4 条错误；4010 + `artifacts/tmp-pglite-v05-front` 独立 HTTP 冒烟 57 项通过、真实 Chrome 冒烟 29 项通过（390×844 无横向溢出）；web/admin 构建到 `/tmp` 成功且线上 `dist` 未变。未改 apps/api、database、packages 后端逻辑（仅 admin API 客户端 `HttpMethod` 增加 `PUT` 以调用既有 `PUT /api/admin/users/:id/tags`）。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关，未 push。M4-A03 独立验收未做。

## Agent 01 · M4 / V1.0 第一批后端（M4-B13，已部署内测站 2026-12-30 11:30）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-B13 | 迁移 `0013_v10_social_factory.sql` + 哈希赛车（`hash-racing` + `/trace`）与哈希解谜（`hash-puzzle`）API | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | `tests/v10-racing.test.ts` 10 项 + `tests/v10-puzzle.test.ts` 8 项：新 flag `v10.games.racing` / `v10.games.puzzle` 与 `hash-racing` 模块默认 false，flag 关 403 `FEATURE_DISABLED`、flag 开+模块关 403 `GAME_DISABLED`；赛车复用承诺-揭示与跨游戏 5 次/日 `game_complete`，轨迹与 `verify` 由 `deriveRacingTrace` 复算并与独立 Node crypto 逐帧一致，篡改轮次 `valid=false`，幂等重试返回原轮，无投注/赔率/奖池字段；解谜 `GET /api/puzzles/today` 响应无 `answer/answerHash`，库内仅存 `sha256(period:n)` 答案哈希，错误计次 5 次/人/题，用尽 409 `PUZZLE_ATTEMPTS_EXHAUSTED`、已解出 409 `PUZZLE_ALREADY_SOLVED`，固定 3 HP/8 XP 幂等账本（`puzzle:<id>:HP|XP`），并发正确仅 1 次发奖，同用户 60 秒 20 次跨题提交 429 `RATE_LIMITED`；管理端 `GET/POST /api/admin/puzzles`、`PATCH /api/admin/puzzles/:id` 写审计、viewer 403 并审计；证据见 `docs/evidence/m4-b13/` |

验证实跑：定向 2 文件 18 passed；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 49 文件 527 passed / 0 failed / 0 skipped（基线 509 + 新 18）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；4010 + `artifacts/tmp-pglite-v10b13` 独立 HTTP 冒烟 25 项通过并已停止临时进程。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot 与隧道，未开启任何线上开关，未 push。M4-F07/F08 前端、M4-B14..B18、M4-A04 未做。

## Agent 02 · M4 / V1.0 第一批前端（M4-F07：哈希赛车 + 每日哈希解谜 + 好友对战页，已随 V1.0 部署赛车/解谜；对战页已合入 main）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-F07 | Mini App 哈希赛车（含低端降级进度条）、哈希解谜、好友对战页 | Agent 02 | PASS（开发自测完成；Agent 03 独立验收未做） | 全部完成：哈希赛车（含低端/减少动态降级）+ 每日哈希解谜 + **好友对战页 `/duel`**（`tests/web/v10-duel.test.tsx` 12 项：flag 门禁零业务请求、建房/按码或链接加入/等待/揭示双 seed 复算与分享/取消二次确认/过期、`DUEL_SELF_NOT_ALLOWED`·`DUEL_FULL`·`DUEL_NOT_FOUND`·`DUEL_INVALID_STATE` 映射、入口显隐、i18n 对齐与禁词）；`tests/web/v10-racing.test.tsx` 6 项 + `tests/web/v10-puzzle.test.tsx` 9 项；证据见 [m4-f07](evidence/m4-f07/verification.md)、[m4-f08](evidence/m4-f08/verification.md) |

M4-F07 验证实跑（收口）：好友对战页已按 M4-B14 契约补齐（见 M4-F08 行，`tests/web/v10-duel.test.tsx` 12 项）；定向 3 文件 27 passed（racing 6 + puzzle 9 + duel 12）；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 59 文件 632 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0；禁词扫描 0 命中；web 构建到 `/tmp` 成功且线上 `dist` 未变。未改后端逻辑与迁移；未部署、未 push。

## Agent 01 · M4 / V1.0 第二批后端（M4-B14，后端已部署内测站；好友对战前端已合入 main 未部署）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-B14 | 好友对战（`duel`）API：建房、双 seed 揭示、取消、超时过期与同对手日限 | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | 迁移 `0014_v10_duel.sql` + flag `v10.games.duel` 默认 false；`tests/v10-duel.test.ts` 9 项：`deriveDuelRolls` 与独立 Node crypto 复算一致（平分 draw）；禁自战 400 `DUEL_SELF_NOT_ALLOWED`；并发加入仅 1 人成功、其余 409 `DUEL_FULL`（`FOR UPDATE`）；揭示前不泄露 `serverSeed`/双方 seed，揭示后返回 `serverSeed/creatorSeed/opponentSeed/rolls/winnerId` 与 `verification.valid`；仅固定参与奖励 1 HP / 2 XP（双方相同、与输赢无关、幂等账本 `duel:<id>:<uid>:HP|XP`，无任何 HP 扣除或输赢转移）；取消仅创建者且限 waiting/ready（他人 403 `FORBIDDEN`）；waiting/ready 超时自动 `expired` 且不可加入/揭示/取消、不发奖；同对手每日有效战绩上限 3 局（第 4 局加入 409 `DUEL_INVALID_STATE`，换对手不受影响）；加入/揭示写 `duel_invite` 通知（尊重 `notify_opt_in`）；DB 触发器固化种子/结果/终态；证据见 `docs/evidence/m4-b14/` |

验证实跑：定向 2 文件 22 passed（duel 9 + features 13）；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 见 `docs/evidence/m4-b14/`（本批新增 9 项）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；4010 + `artifacts/tmp-pglite-v10b14` 独立 HTTP 冒烟 22 项通过并已停止临时进程。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot 与隧道，未开启任何线上开关，未 push。M4-F08 前端（另一 chat 并行进行中）与 M4-B15..B20、M4-A04 未做。

## Agent 02 · M4 / V1.0 前端性能优化（M4-F12，已随 V1.0 部署上线）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-F12 | 前端性能优化：路由级懒加载代码分割、首屏体积检查与暗色/浅色视觉回归 | Agent 02 | PASS（Agent 03 已独立复核主包回归修复） | web/admin 除登录与 404 外全部路由改为 `React.lazy` + 外壳内 `Suspense`；`vite build`（输出 `/tmp`）无 >500 kB chunk 警告：web 主入口 450,229 bytes（原 581.32 kB）、admin 主入口 343,402 bytes（原 573.64 kB）；`scripts/f12-frontend-check.ts` 4010 隔离环境真实 Chrome **43 项 PASS**（web 10 路由 × 浅/深色 × 390×844 横向溢出 delta 0；admin 5 路由 1440 溢出 0；console error 0）；证据见 [verification](evidence/m4-f12/verification.md)；2027-01-02 修复主包回归（507.20→460.23 kB，`en` 语言包按需加载，`5da9daa`，未部署，见 PROGRESS）；2027-01-02 Agent 03 复核 PASS，遗留低级项 D1–D3 见 [M4_F12_RECHECK](M4_F12_RECHECK.md) |

M4-F12 验证实跑：`pnpm_config_verify_deps_before_run=false pnpm test` 52 文件 551 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0；web/admin 临时构建（`/tmp`，随后删除）均通过且线上 `dist` 未变；禁词扫描 0 命中。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关，未 push。

## Agent 01 · M4 / V1.0 第三批后端（M4-B15，已部署内测站 2026-12-30 20:42）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-B15 | 团队挑战（`team-challenge`）、哈希闯关（`hash-stages`）、探索宝箱（`explore-chest`）API | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | 已部署内测（2026-12-30 20:42，内测站 www.hashtoy.shop，迁移 0015 已应用，`v10.team_challenge` / `v10.hash_stages` / `v10.explore_chest` 已开启；种子宝箱池仍默认停用待按需启用）；迁移 `0015_v10_team_stages_chest.sql` + flags `v10.team_challenge` / `v10.hash_stages` / `v10.explore_chest` 默认 false（`requires_approval=false`，全免费）；`tests/v10-team.test.ts` 6 项 + `tests/v10-stages.test.ts` 7 项 + `tests/v10-chest.test.ts` 10 项：flag 关闭用户/管理端接口 403 `FEATURE_DISABLED`、跨身份 401；团队单人限 1 队（`team_members_user_uq` + `TEAM_ALREADY_IN_TEAM`，加入第二队被拒）、重复加入 `TEAM_ALREADY_JOINED`、满员 `TEAM_FULL`、并发加入仅 1 人成功（`FOR UPDATE`）、进度按真实 `game_rounds`（仅入队后轮次）聚合、每成员每挑战领取一次固定 HP/XP（幂等账本 `team:<id>:<code>:<uid>:HP\|XP`）、队长离职转让/散队、viewer 403 审计、写审计；闯关 5 个种子关顺序解锁、未通关前关 403 `STAGE_LOCKED`、承诺-揭示派生 roll 与独立 HMAC 一致、`/verify` 兼容、每关每日 3 次限次 409 `STAGE_DAILY_LIMIT_REACHED`、幂等重试返回原记录（409 `IDEMPOTENCY_CONFLICT` 冲突）、通关一次性领取固定 HP/XP 写账本（`stage:<no>:<uid>:HP\|XP`）、挑战记录只追加触发器；宝箱公开概率表与种子合计严格 100%、管理端概率和≠100 等配置错误 400 `VALIDATION_ERROR`、DB 触发器兜底 `chest_loot_table_invalid`、免费开箱（承诺-揭示轮换、无付费字段/strict 拒绝）、冷却与日限在用户行锁内强校验且并发仅成功 1 次（409 `CHEST_COOLDOWN` / `CHEST_DAILY_LIMIT_REACHED`）、抽中写固定 HP/XP 账本（`chest:<openingId>:HP\|XP`）或内置装饰 `user_cosmetics`、抽取记录只追加触发器 `user_chest_openings_immutable`、幂等与承诺不匹配（409 `IDEMPOTENCY_CONFLICT` / `COMMITMENT_MISMATCH` / `COMMITMENT_REQUIRED`）；证据见 `docs/evidence/m4-b15/verification.md` |

验证实跑：定向 3 文件 21 passed（team 6 + stages 7 + chest 10）；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 55 文件 582 passed / 0 failed / 0 skipped（基线 561 + 新 21）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；4010 + `artifacts/tmp-pglite-v10b15` 独立 HTTP 冒烟 23/23 通过并已停止临时进程。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot 与隧道，未开启任何线上开关，未 push。M4-F08 前端（另一 chat 进行中）与 M4-B16..B20、M4-A04 未做。

## Agent 02 · M4 / V1.0 第二/三批前端（M4-F08，已合入 main bf8a466；未部署到内测站）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-F08 | Mini App 团队挑战 `/team`、哈希闯关 `/stages`、探索宝箱 `/chest` 页 + 游戏大厅入口 + 好友对战页 `/duel`（收口 M4-F07） | Agent 02 | PASS（开发自测完成；Agent 03 独立验收未做） | `apps/web/src/lib/features.ts` 增加 `v10.team_challenge` / `v10.hash_stages` / `v10.explore_chest` / `v10.games.duel`；新增 `TeamPage.tsx`（未入队创建/按码加入、已入队成员/进度/领取/离队均二次确认、入第二队 `TEAM_ALREADY_IN_TEAM` 文案并回读、请求锁防并发）、`StagesPage.tsx`（顺序解锁锁定态、每日限次、挑战页规则版本/选项来自 API、play 幂等重试、`/verify` 复算、分享、通关领取固定 HP/XP、`STAGE_LOCKED`/`STAGE_DAILY_LIMIT_REACHED`）、`ChestPage.tsx`（免费开箱无付费入口声明、公开概率表来自接口且合计 100%、冷却倒计时每秒刷新、二次确认、结果展示、`nextCommitment` 更新、`CHEST_COOLDOWN`/`CHEST_DAILY_LIMIT_REACHED`/`COMMITMENT_MISMATCH` 与幂等重试）、`DuelPage.tsx`（建房/按码或链接加入/等待/揭示双 seed 与复算链接/取消/过期/我的对战）；`GamesPage` 4 入口按 flag 显隐；`App.tsx` 全部路由 `React.lazy` 懒加载；i18n zh/en 新增 `team.*`/`teamChallenges.*`/`stages.*`/`chests.*`/`duel.*` 全 key 对齐；新增 `tests/web/v10-team.test.tsx`(13)、`v10-stages.test.tsx`(13)、`v10-chest.test.tsx`(12)、`v10-duel.test.tsx`(12)；证据见 `docs/evidence/m4-f08/verification.md` |

M4-F08 验证实跑：定向 4 文件 50 passed（team 13 / stages 13 / chest 12 / duel 12）；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 59 文件 632 passed / 0 failed / 0 skipped（基线 582 + 新 50）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；禁词扫描 0 命中；web `vite build` 输出 `/tmp`（后删除）成功、新增 4 个懒加载 chunk、主入口 476.68 kB、线上 `dist` mtime 未变（2026-12-30 20:41:33）；未改 `apps/api`/`database`/`packages` 后端逻辑；未部署、未 push。M4-B16..B20、M4-A04 未做。

## Agent 01 · M4 / V1.0 第四批后端（M4-B17 客服中心，未部署）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-B17 | 迁移 `0016_v10_support_tickets.sql` + 客服中心多轮工单 API（演进自 V0.5 反馈表） | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | 迁移扩展 `feedback_tickets`（`assigned_admin_id/priority/category/rating`）并新增 `ticket_messages`（1–1000 字纯文本、`sender_type ∈ user/admin/system`），历史反馈/回复幂等回填；seed `v10.support` 默认 false（`requires_approval=false`）；`GET /api/support/faq`、`GET/POST /api/support/tickets`、`GET /api/support/tickets/:id`、`POST .../messages`、`POST .../rate`、`GET /api/admin/support/tickets`（筛选/分页/无 telegramId）、`POST .../reply`、`PATCH ...`；跨用户 404 `TICKET_NOT_FOUND`、关闭工单用户/客服追加 409 `TICKET_CLOSED`、创建 5 条/小时 429、用户追问重开 `open`、评价 1–5；客服回复写 `support_reply` 通知（豁免 `notify_opt_in`）与审计 `admin.support.replied`（不含正文），更新写 `admin.support.updated`，viewer 拒绝审计 `admin.support.write_denied`；`tests/v10-support.test.ts` 7 项；证据 `docs/evidence/m4-b17/verification.md` |

M4-B17 验证实跑：定向 `tests/v10-support.test.ts` 7 passed；相关回归 `features-api` + `v10-duel` + `v05-feedback` + `web/unit` + `admin/features` 5 文件 60 passed；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 60 文件 639 passed / 0 failed / 0 skipped（基线 632 + 新 7）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；未改线上 4000/`.env`/`.pglite`/`dist`/bot/隧道与线上开关；未部署、未 push。M4-F10 前端、M4-B18 风控、M4-B19–B22、M4-A04 未做。

## Agent 01 · M4 / V1.0 第五批后端（M4-B18 风控审计，未部署）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-B18 | 迁移 `0017_v10_risk_audit.sql` + 风控审计 API（规则/告警/扫描；默认仅告警不自动封禁） | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | `risk_rules` 种子 4 条（high_frequency_invite / invite_rejected_burst / puzzle_abuse / admin_write_denied_burst，均 `alert_only`），`risk_alerts` 带 `open/confirmed/dismissed` 与处理人 CHECK；seed `v10.risk` 默认 false；`GET /api/admin/risk/rules`、`PATCH /api/admin/risk/rules/:code`（仅 super_admin，写 `admin.risk.rule_updated`，拒绝审计 `admin.risk.write_denied`）、`GET /api/admin/risk/alerts`（status/severity 筛选 + 分页，读取前惰性扫描，时间窗去重）、`PATCH /api/admin/risk/alerts/:id`（confirmed/dismissed + 可选 note，写 `admin.risk.alert_updated`，未知 404 `RISK_ALERT_NOT_FOUND`）、`POST /api/admin/risk/scan`（写 `admin.risk.scanned`）；检测来源真实事实表（`invite_events` 高频绑定/被拒突发、`user_puzzle_attempts` 失败尝试、`audit_logs` 后台越权写拒绝），不修改用户状态、不存完整 IP；`tests/v10-risk.test.ts` 5 项；证据 `docs/evidence/m4-b18/verification.md` |

M4-B18 验证实跑：定向 `tests/v10-risk.test.ts` 5 passed；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 61 文件 644 passed / 0 failed / 0 skipped（基线 632 + B17 7 + B18 5）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；未改线上 4000/`.env`/`.pglite`/`dist`/bot/隧道与线上开关；未部署、未 push。M4-F10 前端、M4-B19–B22、M4-A04 未做。

## Agent 02 · M4 / V1.0 前端（M4-F10 客服中心 + 风控告警处置，未部署）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-F10 | Mini App 客服多轮工单 + FAQ 页；后台客服工作台与风控告警处置页 | Agent 02 | PASS（开发自测完成；Agent 03 独立验收未做） | web 新增 `SupportPage`（`/support`，受 `v10.support` 门禁；`FEATURE_KEYS` 增加 `v10.support`；MePage 入口按 flag 显隐；FAQ、我的工单列表与空态 0、提交新工单、多轮消息、1–5 满意度评价、关闭工单禁追加提示、纯文本防 XSS、`RATE_LIMITED`/`TICKET_CLOSED`/`FEATURE_DISABLED` 等错误码；zh/en `support.*` 全 key 对齐）；admin 新增 `SupportPage`（`/support`，`v10.support` 门禁：筛选状态/优先级/分类、分页、纯文本消息、回复写 `support_reply` 通知、状态/优先级/分类保存、关闭工单二次确认、分配给我、viewer 只读零写）与 `RiskPage`（`/risk`，`v10.risk` 门禁：规则列表与 super_admin 二次确认启停、告警筛选/分页、证据纯文本展示、显式扫描、告警确认/误报弹窗 + 可选原因、viewer 只读零写）；`AdminLayout` 增加按 flag 显隐的「客服中心」「风控审计」导航；admin 路由懒加载；新增 `tests/web/v10-support.test.tsx`(9)、`tests/admin/v10-support.test.tsx`(5)、`tests/admin/v10-risk.test.tsx`(5)、`tests/admin/v10-nav.test.tsx`(4)；证据 `docs/evidence/m4-f10/verification.md` |

M4-F10 验证实跑：定向 4 文件 23 passed（web 9 + admin support 5 + admin risk 5 + admin nav 4）；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 65 文件 667 passed / 0 failed / 0 skipped（基线 632 + B17 7 + B18 5 + F10 23）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；禁词扫描通过；web/admin `vite build` 输出 `/tmp`（后删除）成功且线上 `dist` 未变（mtime 2026-12-30 20:41:33 / 20:41:35）；未部署、未 push。M4-B16、M4-B19–B22、M4-F09/F11、M4-A04 未做。

## Agent 01 · M4 / V1.0 第六批后端（M4-B19 DSH 只读监控，未部署）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-B19 | `GET /api/dsh/status` 只读监控接口（独立只读 token + 进程内滑窗 + 迁移动态 + `/api/status` 兼容字段） | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | 迁移 `0018_v10_dsh_status.sql` 仅种子 `v10.dsh_status` 默认 false；`DSH_READONLY_TOKEN` 配置（`.env.example` 补充，留空全 401）；Bearer 凭据 SHA-256 + `timingSafeEqual` 恒定时间比较，先 token 后 flag（`401 DSH_UNAUTHORIZED` / `403 DSH_DISABLED`）；豁免全局限流 + 自带 60 次/分钟限流（超限 429 `RATE_LIMITED`）；返回版本/阶段/`schemaVersion`（最新 `_migrations`）/数据库健康与连接池（PostgreSQL 真实 `pg.Pool` 计数，PGlite null）/300s 滑窗 P95 与 5xx 计数/flag 有效启用与待批准数/24h 活跃·新增·局数·未决告警/telegram 模式；DB 异常 `503 degraded`；零 PII/密钥/pending seed、只读不写库；`/api/status` 兼容追加 `schemaVersion` 与 `featureFlagsEnabled`（6.13 命名）；错误码 `DSH_UNAUTHORIZED`/`DSH_DISABLED` 同步 web/admin 与开关名称；`tests/v10-dsh.test.ts` 5 项；证据 `docs/evidence/m4-b19/verification.md` |

M4-B19 验证实跑：定向 `tests/v10-dsh.test.ts` 5 passed；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 66 文件 672 passed / 0 failed / 0 skipped（基线 632 + B17 7 + B18 5 + F10 23 + B19 5）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；未改线上 4000/`.env`/`.pglite`/`dist`/bot/隧道与线上开关；未部署、未 push。M4-B16、M4-B20–B22、M4-F09/F11、M4-A04 未做。

## Agent 01 · M4 / V1.0 第七批后端（M4-B22 安全与性能加固，未部署）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-B22 | 安全与性能后端专项：查询索引优化、游标分页、过期 `sessions` 清理、路由分级限流、CSP 收口、补齐 M2 `verify` 篡改 false 分支测试 | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | 迁移 `0019_perf_indexes.sql` 仅补 7 个索引；游标分页 `lib/pagination.ts` 接入 `/api/games/history` 与 `/api/admin/games/rounds`（`cursor` + `nextCursor`，非法 400）；`cleanupSessions` + `pnpm sessions:cleanup`（`SESSION_REVOKED_RETENTION_DAYS` 默认 7）；`lib/route-rate-limits.ts` 路由分级限流（adminLogin 10/min、auth 30/min、gamesPlay/stagePlay/chestOpen 120/min、puzzleSubmit 30/min、duelCreate 60/min、teamCreate 30/min，已认证按用户）；helmet CSP 收口（同源脚本、object-src none、frame-ancestors 允许 Telegram、无 unsafe-eval、关闭 upgrade-insecure-requests）；`tests/v10-verify-tamper.test.ts` 6 项补 verify/trace 篡改 false 分支；`tests/v10-b22.test.ts` 5 项（CSP、游标分页+并发插入不漂移、路由限流、会话清理等）；`scripts/b22-load-check.ts` 100 并发 `/api/health` P95 14.5ms、`/api/status` P95 168.9ms、错误率 0%；`pnpm audit --prod` high/critical 0（1 moderate）；`features-api` 迁移计数同步 20；证据 `docs/evidence/m4-b22/verification.md` |

M4-B22 验证实跑：定向 `tests/v10-b22.test.ts` + `tests/v10-verify-tamper.test.ts` 2 文件 11 passed；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 68 文件 683 passed / 0 failed / 0 skipped（基线 632 + B17 7 + B18 5 + F10 23 + B19 5 + B22 11）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；`pnpm audit --prod` 0 high/critical；100 并发内存压测 PASS；未触碰线上 4000/`.env`/`.pglite`/`dist`/bot/隧道与线上开关；未部署、未 push。M4-B16、M4-B20–B21、M4-F09/F11、M4-A04 未做。

## Agent 01 / 02 · M4 / V1.0 第八批（M4-B16 游戏工厂 API + M4-F09 后台配置器页，未部署）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-B16 | 游戏工厂配置器草稿/模板校验/发布 API（白名单模板，禁任意脚本执行） | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | 迁移 `0020_v10_game_factory.sql`（`game_factory_drafts` + seed `v10.factory` 默认 false）；4 种白名单模板（mod_bucket / range_split / wheel_sector / coin_flip）`.strict()` 校验 + 1000 样本边界模拟 + 全量可达性；脚本/原型污染/非等分参数 400 `FACTORY_CONFIG_INVALID`；`GET/POST /api/admin/factory/drafts`、`POST .../:id/validate`、`POST .../:id/publish`（仅 super_admin，需先校验，生成 `game_modules(enabled=false)` + 不可变 `game_rule_versions` 快照，目标已存在 409 `FACTORY_MODULE_EXISTS`）；审计 `draft_created`/`draft_validated`/`published`/`write_denied`；大厅 `modules()` 仅返回 `GAME_CODES` 白名单，历史局复算不受影响；`tests/v10-factory.test.ts` 5 项；证据 `docs/evidence/m4-b16-f09/verification.md` |
| M4-F09 | 后台游戏工厂配置器 UI（模板表单、校验预览、仅 super_admin 可发布） | Agent 02 | PASS（开发自测完成；Agent 03 独立验收未做） | 后台 `/admin/factory`（`FactoryPage.tsx`，`v10.factory` 门禁与导航/懒加载路由）：结构化表单（无脚本/textarea 输入）创建 4 类模板草稿、校验、super_admin 二次确认发布并展示已发布模块（默认停用）；operator 不可发布并提示「仅超级管理员可发布」，viewer 只读零写；错误码 `FACTORY_CONFIG_INVALID`/`FACTORY_MODULE_EXISTS`/`FEATURE_DISABLED` 映射；`tests/admin/v10-factory.test.tsx` 6 项 + `tests/admin/v10-nav.test.tsx` 扩展游戏工厂显隐；证据 `docs/evidence/m4-b16-f09/verification.md` |

M4-B16 / M4-F09 验证实跑：定向 3 文件 16 passed（后端 factory 5 + admin factory 6 + admin nav 5）；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 70 文件 695 passed / 0 failed / 0 skipped（基线 632 + B17 7 + B18 5 + F10 23 + B19 5 + B22 11 + B16/F09 12）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；未触碰线上 4000/`.env`/`.pglite`/`dist`/bot/隧道与线上开关；未部署、未 push。剩余：M4-B20–B21 + M4-F11（需批准）、M4-A04–A07 验收。

## Agent 01 · M5 / V1.1 第一批（M5-B01..B04 共用基础 + 免费赛季 + 7 日连签，已部署内测 2027-01-01，flag 已开启 29/29）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M5-B01 | 迁移 `0021_v11_retention.sql`：`seasons`、`season_tasks`、`user_season_claims`（只追加触发器）、`user_streaks`、`user_privacy_settings`、`user_notification_prefs` + 索引（含 `point_ledger(user_id,currency,created_at)` IF NOT EXISTS）+ 6 个 `v11.*` flag 种子（默认 false，`requires_approval=false`） | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | 迁移 `database/migrations/0021_v11_retention.sql` 幂等可重复执行（`CREATE TABLE/INDEX IF NOT EXISTS` + `ON CONFLICT DO NOTHING`）；CHECK：`ends_at > starts_at`、status/metric 枚举、target 1–100、reward_hp 1–20、reward_xp 1–40、`longest_streak >= current_streak`、`system_enabled = true`；`seasons_single_active_uq` 部分唯一索引兜底唯一 active；`user_season_claims_immutable` 触发器禁止 UPDATE/DELETE（`mapDbError` → 409）；索引 `point_ledger_user_currency_created_idx`、`user_season_claims_season_idx`；种子 6 flag 全 false + 示例免费赛季 `v11_s1_free`（draft，2027-01-04 00:00 +07 → 2027-01-18 00:00 +07，14 天）+ 7 条任务（合计 25 HP / 50 XP，逐条与 M5_SPEC §4.1 一致）；不写任何用户数据；Drizzle 映射/行类型同步 `database/src/schema.ts`；`features-api` 迁移计数 21→22、flag 23→29 同步；`tests/m5-seasons.test.ts` 迁移套件 2 项；**已部署内测 2027-01-01** |
| M5-B02 | `packages/shared-types` 契约（赛季/榜单/隐私/精选/连签/收藏/通知偏好 DTO 与 API_PATHS）、新增错误码与 zh/en 错误文案；i18n 新命名空间底座 | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | `V11_FEATURE_FLAGS`、`SEASON_STATUSES/EFFECTIVE_STATUSES/METRICS/LIMITS`、`SEASON_CODE_REGEX`、`STREAK_CYCLE_DAYS/STREAK_BONUS`、`LEADERBOARD_SCOPES`、`FEATURED_BONUS`、`NOTIFICATION_PREF_CATEGORIES` 与全部 M5 DTO 导出；`API_PATHS` 新增 `seasonsCurrent/seasonsMe/seasonClaim/streak/leaderboard/mePrivacy/featuredToday/collection/meNotificationPrefs/adminSeasons/adminSeason/adminSeasonPublish/adminSeasonEnd`；`ERROR_CODES` 新增 11 码（规格 9 码 + `SEASON_ALREADY_EXISTS`/`SEASON_INVALID_STATE`）；web `locales/zh.ts`/`en.ts` 补全 11 码文案与 `seasons/streak/leaderboard/featured/collection/notifyPrefs` 命名空间底座（zh/en key 全量对齐、禁词 0）；admin `errors.ts`、`features-i18n.ts`（6 个 v11 开关名）、`labels.ts`（5 个赛季审计动作）同步；既有 `tests/web/unit.test.ts` 20 项全绿；**已部署内测 2027-01-01** |
| M5-B03 | 赛季 API：`GET /api/seasons/current`、`GET /api/seasons/me`、`POST /api/seasons/:code/claim`（受 `v11.seasons`；进度真实事实只读派生；领取写幂等账本 + `user_season_claims`）；含管理端赛季管理（M5-B10 范围） | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | `apps/api/src/services/seasons.ts` + `routes/seasons.ts`（`app.ts` 注册）；`requireUser + makeFeatureFlagGuard('v11.seasons')`，关闭 403 `FEATURE_DISABLED`，未登录 401；领取事务锁 `users` 行，幂等账本 `season:<code>:<task>:<uid>:HP\|XP`（reason `season_reward`，refType `season_task`），并发 8 请求仅 1 成功其余 409 `SEASON_ALREADY_CLAIMED`；未达标 409 `SEASON_TASK_NOT_COMPLETED`；窗口外/未开始/draft 403 `SEASON_ENDED`；未知 404 `SEASON_NOT_FOUND`/`SEASON_TASK_NOT_FOUND`；`seasonClaim` 限流 60/min；进度 7 项指标与独立 SQL 对账误差 0；Asia/Phnom_Penh 边界 `[starts_at, ends_at)` 测试通过；管理端 `GET/POST /api/admin/seasons`、`PATCH /:id`、`POST /:id/publish`、`POST /:id/end`（受 `v11.seasons`，viewer 403 + `admin.season.write_denied` 审计，operator/super_admin 可写；`.strict()` + 上限校验；唯一 active → 409 `SEASON_OVERLAP`；状态冲突 409 `SEASON_INVALID_STATE`；code 重复 409 `SEASON_ALREADY_EXISTS`；审计 `admin.season.created/updated/published/ended` 不含 PII；真实统计 participantCount/claimCount/grantedHp/grantedXp）；无任何扣费/解锁字段；`tests/m5-seasons.test.ts` 5 项；**已部署内测 2027-01-01** |
| M5-B04 | 连签：`GET /api/streak`（受 `v11.streak`）+ 扩展既有 `POST /api/tasks/daily_signin/claim` 同事务推进 `user_streaks` 并在第 7 日额外发放 +3 HP / +6 XP（幂等键 `streak7:<cycle_start_date>:<uid>:HP\|XP`），响应增量追加 `streak` 字段（关闭 flag 时与 V1.0 完全一致） | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | `apps/api/src/services/streak.ts` + `routes/streak.ts`；`claimTask` 在 `v11.streak` 开启且 `daily_signin` 领取成功后同事务推进 `user_streaks`（`current_streak`/`longest_streak`/`last_claim_date`），第 7/14 日额外 +3 HP / +6 XP（reason `streak_bonus`，refType `streak`，cycle_start_date 为周期第 1 日 UTC+7 日期），响应追加 `streak: { currentStreak, cycleDay, bonusGranted, bonusHp, bonusXp }`；关闭 flag 时不写 `user_streaks`、响应无 `streak` 键；同日重复 409 `TASK_ALREADY_CLAIMED`；跨日推进、断签重置为 1 且 longest 只增不减、UTC+7 自然日边界、14 日额外奖励合计 6 HP / 12 XP（≤ 上限）；`GET /api/streak` 只读，过期连签显示 `currentStreak:0` 不写库；`tests/m5-streak.test.ts` 6 项；**已部署内测 2027-01-01** |

M5-B01..B04 验证实跑（2027-01-01）：定向 `tests/m5-seasons.test.ts` + `tests/m5-streak.test.ts` → 2 文件 **13 passed**（7 + 6）；全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **73 文件 713 passed / 0 failed / 0 skipped**（基线 700 + 新 13）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。同步既有断言：`tests/features-api.test.ts` 迁移 21→22 / flag 23→29 / 0021 重复执行、`tests/v10-duel.test.ts` flag 列表 23→29（未删除或放宽任何既有断言）。仅内存 PGlite 验证，未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关（23/23 保持）；未部署、未 push。剩余：Agent 03 独立验收（M5-A01/A02）、Agent 02 前端 M5-F01/F02、后续切片 M5-B05..B12。

## Agent 01 · M5 / V1.1 第二批后端（M5-B05..B07 榜单聚合 + 隐私设置 + 今日精选，已部署内测 2027-01-01，flag 已开启 29/29）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M5-B05 | 榜单聚合 API：`GET /api/leaderboard?scope=friends\|team`（受 `v11.leaderboard`）：周榜（周一起 UTC+7）sum(`point_ledger.currency=XP AND delta>0 AND reason<>'admin_adjust'`)；好友范围 = 我邀请的好友 + 我；团队范围 = 同队成员 + 我；默认仅 opt-in 用户可见（本人始终可见自己）；Top50 + 我的排名；并列按最早入账时间、userId 升序；60s 进程内短缓存 | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | `apps/api/src/services/leaderboard.ts` + `routes/leaderboard.ts`（`app.ts` 注册）；`requireUser + makeFeatureFlagGuard('v11.leaderboard')`，flag 关 403 `FEATURE_DISABLED`、未登录 401；周榜周期 `[周一 00:00, 下周一 00:00)`（`Asia/Phnom_Penh` UTC+7 纯函数 `getLeaderboardWeekPeriod`，响应 `periodStart/periodEnd/timezone`）；原始 SQL 一次聚合（`currency='XP' AND delta>0 AND reason<>'admin_adjust'`，`MIN(created_at)` 作并列最早入账时间；排序 `score DESC, earliest ASC NULLS LAST, user_id ASC`）；可见集合 = 范围（`invite_bindings.inviter_id=我` / 同 `team_members.team_id`）∩ opt-in ∪ 我；未入队时团队榜仅我；Top50 截断 + `me.rank`（50 名外仍给出名次）+ `total` 为可见真实人数；展示名 `nickname` → 名+姓 → `玩家`（不回退 username）；响应零 `telegramId`/`username`；零奖励（只读，不写账本）；未知/缺失/多余 query 参数 400 `LEADERBOARD_SCOPE_INVALID`；60s 进程内短缓存（key=viewer:scope:weekStart，隐私变更时整体清空保证即时生效）；`leaderboard` 限流 60/min（按用户）；`tests/m5-leaderboard.test.ts` 10 项（含独立原始 SQL 对账误差 0、`admin_adjust` 不计、周界 UTC+7、并列规则、Top50 截断、缓存）；**已部署内测 2027-01-01** |
| M5-B06 | 隐私设置 API：`GET/PATCH /api/me/privacy`（受 `v11.leaderboard`），`leaderboard_opt_in` 默认 false，`.strict()` 校验，写 `privacy_updated` 审计（不含敏感信息） | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | `services/leaderboard.ts` `getPrivacySettings/updatePrivacySettings` + `routes/leaderboard.ts`；无记录默认 `{ leaderboardOptIn: false }`；PATCH body zod `.strict()` 仅 `{ leaderboardOptIn: boolean }`，多余/非法/缺失字段 400 `PRIVACY_UPDATE_INVALID`；Upsert `user_privacy_settings` 与 `audit_logs` 审计同事务写入（`actorType='user'`, `actorId=userId`, `action='privacy_updated'`, `targetType='user_privacy'`, `meta={ leaderboardOptIn }`，无 telegramId/username）；未登录 401；切换后清空榜单缓存即时生效；`mePrivacy` 限流 30/min（按用户）；无新增迁移（复用 0021 `user_privacy_settings`）；`tests/m5-leaderboard.test.ts` 覆盖；**已部署内测 2027-01-01** |
| M5-B07 | 今日精选 API：`GET /api/featured/today`（受 `v11.featured`）：`sha256("featured:<date>")` 确定性轮换（仅启用且可玩玩法）；当日首次结算该玩法额外 +1 HP / +2 XP（幂等键 `featured:<date>:<uid>:HP\|XP`，每日 1 次）；不改 `game-engine` 与既有结算/日限 | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | `apps/api/src/services/featured.ts` + `routes/featured.ts`（`app.ts` 注册）；`requireUser + makeFeatureFlagGuard('v11.featured')`，flag 关 403 `FEATURE_DISABLED`、未登录 401；`pickFeaturedGameCode` 纯函数取 `sha256("featured:<Asia/Phnom_Penh YYYY-MM-DD>")` 首字节对可玩玩法数取模；可玩列表 = `GAME_CODES` 白名单 ∩ `game_modules.enabled=true` ∩（对应玩法 flag 生效，与大厅 `isGamePlayable` 一致），按 `sort_order ASC, code ASC` 排序；无可用玩法 200 `{ gameCode: null, completedToday: false }`（不返回 `FEATURED_UNAVAILABLE`）；`completedToday` 以 `point_ledger` 幂等键 `featured:<date>:<uid>:HP` 是否存在判定；后置奖励在既有 `games.play` 结算事务内 `handleGameRoundCompletedTx` 之后调用 `applyFeaturedBonusTx`（flag 开且今日精选 === 本次玩法），幂等键 `featured:<date>:<uid>:HP\|XP`（reason `featured_bonus`，refType `featured`，refId date），并发/重复仅 1 次；不触碰 `game-engine`、roll/命中/复算、`game_complete` 日限（日限达 5 次仍发后置 +1/+2）与 `play` 响应字段（`{ round, nextCommitment }` 不变）；`tests/m5-featured.test.ts` 6 项；**已部署内测 2027-01-01** |

M5-B05..B07 验证实跑（2027-01-01）：定向 `tests/m5-leaderboard.test.ts` + `tests/m5-featured.test.ts` → 2 文件 **16 passed**（10 + 6）；相关回归 `tests/games-api.test.ts`、`tests/games-engine.test.ts`、`tests/points-api.test.ts`、`tests/points-engine.test.ts`、`tests/m5-seasons.test.ts`、`tests/m5-streak.test.ts`、`tests/features-api.test.ts`、`tests/v10-duel.test.ts`、`tests/v10-racing.test.ts` → 9 文件 **90 passed**；全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **77 文件 759 passed / 0 failed / 0 skipped**（含本批新增 16 项与另一个 chat 并行未提交的前端 `tests/web/v11-*`、`tests/admin/v11-seasons` 测试）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。未新增迁移（复用 0021）、未改 `packages/shared-types`（M5-B02 已备齐 DTO/`API_PATHS`/错误码）与 `apps/web`、`apps/admin`、`tests/web`。仅内存 PGlite 验证，未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关（23/23 保持）；未部署、未 push。剩余：Agent 03 独立验收（M5-A03）、Agent 02 前端 M5-F03/F04、后续切片 M5-B08..B12。

## Agent 01 · M5 / V1.1 第三批后端（M5-B08 收藏聚合 + M5-B09 通知分类偏好，已部署内测 2027-01-01，flag 已开启 29/29）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M5-B08 | 收藏聚合 API：`GET /api/collection`（受 `v11.collection`）：只读聚合已获成就、已拥有内置装饰（`user_cosmetics`）、已通关关卡数、历史赛季已领任务计数 | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | `apps/api/src/services/collection.ts` + `routes/collection.ts`（`app.ts` 注册）；`requireUser + makeFeatureFlagGuard('v11.collection')`，flag 关 403 `FEATURE_DISABLED`、未登录 401、管理员/viewer token 401；`cache-control: no-store`；只读聚合真实事实表：成就 = `achievement_definitions(enabled)` ∩ `user_achievements.unlockedAt != null`（按 `sort_order, code`）；装饰 = `cosmetic_items(enabled)`（`avatar/frame/badge`）∩ `user_cosmetics`（按 `sort_order, code`）；闯关 = `stage_definitions(enabled)` 总数与 `user_stage_progress.clearedAt != null` 且启用关卡数；赛季 = `user_season_claims` 本人计数；空数据计数 0 / 空目录 `[]`；无写入口（POST/PATCH 404）、不写库不发奖励、不新增可交易物；响应零 `telegramId`/`username`/`userId` 等敏感字段；无新增迁移（复用 0021 既有表）与错误码；`tests/m5-collection.test.ts` 5 项；**已部署内测 2027-01-01** |
| M5-B09 | 通知偏好 API：`GET/PATCH /api/me/notification-prefs`（受 `v11.notify_prefs`）；后端创建站内通知时按 `task/social/season/system` 偏好过滤（`system` 固定开启不可关）；既有总开关 `notify_opt_in` 语义不变 | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | `apps/api/src/services/notification-prefs.ts` + `routes/notification-prefs.ts`（`app.ts` 注册）；`requireUser + makeFeatureFlagGuard('v11.notify_prefs')`，flag 关 403、未登录 401、管理员/viewer token 401；GET 无记录默认全 `true`（不写库）；PATCH zod `.strict()` 仅 `taskEnabled/socialEnabled/seasonEnabled` 且至少 1 字段，空 body / 多余字段 / 传入 `systemEnabled` / 非布尔一律 400 `VALIDATION_ERROR`；Upsert `user_notification_prefs` + `audit_logs`（`notification_prefs_updated`，meta 仅 4 布尔）；`systemEnabled` 恒 `true`（DB CHECK `system_enabled = true` 兜底，直接改库 false 被拒）；`meNotificationPrefs` 限流 30/min；通知过滤 `isNotificationAllowed(db,userId,type)` 接入 `duels.ts`（`duel_invite`→social）、`invite.ts`（`friend_joined`→social）、`achievements.ts`（`achievement_unlocked`→task）、`rewards.ts`（`reward_redeemed`→task）；system 类（`system`/`support_reply`/`campaign_notice`/`risk_notice`）固定放行；`season*`/`featured*` 前缀预留归入 season；flag 关时不过滤（既有行为不变）；`notify_opt_in` 语义不变（关闭仍拦截、既有豁免不变）；不新增通知 type 与 Bot 私信；`tests/m5-notify-prefs.test.ts` 9 项；**已部署内测 2027-01-01** |

M5-B08/B09 验证实跑（2027-01-01）：定向 `tests/m5-collection.test.ts` + `tests/m5-notify-prefs.test.ts` → 2 文件 **14 passed**（5 + 9）；相关回归 `tests/achievements-api.test.ts`、`tests/cosmetics-api.test.ts`、`tests/rewards-api.test.ts`、`tests/v05-campaigns.test.ts`、`tests/v05-feedback.test.ts`、`tests/v10-support.test.ts`、`tests/v10-duel.test.ts`、`tests/v10-stages.test.ts`、`tests/m5-seasons.test.ts`、`tests/m5-streak.test.ts`、`tests/m5-leaderboard.test.ts`、`tests/m5-featured.test.ts`、`tests/points-api.test.ts`、`tests/games-api.test.ts`、`tests/auth-invite.test.ts` → 15 文件 **134 passed**；全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **83 文件 813 passed / 0 failed / 0 skipped**（基线 776 + 本批 14 + 并行 Agent 02 未提交的前端 `tests/web/v11-*` 测试 23，运行期间全部绿；本批首次全量 81 文件 790 passed）；`pnpm --filter @hash-play/api typecheck` 与根 `tsc --noEmit -p tsconfig.json`（含 apps/api、packages、tests）退出 0，完整 `pnpm_config_verify_deps_before_run=false pnpm typecheck` 最终退出 0（首次运行时 `apps/web` 因并行 Agent 02 未提交 WIP 暂缺 `FeaturedTodayCard` 失败，其补齐后复跑通过）。未新增迁移与 `packages/shared-types` 改动；未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关（23/23 保持）；未改 Agent 02 文件；未部署、未 push。剩余：Agent 03 独立验收（M5-A04）、Agent 02 前端 M5-F05/F06、M5-B11（P2 跳过）、M5-F07/F08 与 M5-B12/M5-A05。

## Agent 01 · M5 / V1.1 可选后端（M5-B11 游戏工厂白名单模板 `range_split_multi`，已部署内测 2027-01-01，默认停用）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M5-B11 | （P2 可选，不阻塞主线）游戏工厂新增 1 个白名单模板（`range_split` 多区间变体或可配扇区 `wheel_sector`）：`.strict()` 校验 + 1000 样本可达性模拟、复用承诺-揭示与复算、发布模块默认 `enabled=false` | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | 新增模板 `range_split_multi`（`range_split` 多区间变体）：单个 option 可占多个互不相交半开区间 `[start, end)`，`ranges` 2–32 段须无重叠无空隙精确覆盖 `[0,10000)`、每段 option ∈ `options`、每个声明 option 至少覆盖一段；`options`/`ranges`/每段均 zod `.strict()`，额外字段与权重/概率/赔率/押注/脚本/原型污染键一律 400 `FACTORY_CONFIG_INVALID`；`factoryOutcomeFor(spec, roll)` 纯函数确定性求值（既有 4 模板口径不变）；1000 样本边界模拟 + 全量 0–9999 可达性；草稿/快照 `templateParams.ranges` 规范化按 `start` 升序；迁移 `0022_v11_factory_template.sql` 仅放宽 `game_factory_drafts_template_chk` 枚举（幂等、只追加，无新表/列/flag/错误码）；复用既有 factory 路由与 RBAC（operator 创建/校验、仅 super_admin 发布、viewer/operator 拒绝审计）；发布 `game_modules(enabled=false)` + 不可变 `game_rule_versions` 快照（`derivation='hmac-sha256-first8-mod10000-v1'`），重复发布 409 `FACTORY_MODULE_EXISTS`；新模块不进 `GAME_CODES` 白名单/大厅、`play` 400、既有 `game_rounds` 复算不受影响；测试中与 `game-engine` `commitment/deriveRoll` 及独立 Node HMAC 逐位复算一致（100 nonce + 边界 roll）；`packages/shared-types` 追加 `range_split_multi` 与 `FactoryRangeSplitMultiParams/Segment`；后台 `/admin/factory` 同步模板标签与结构化区间输入（`parseFactoryRanges`，无脚本输入框）；`tests/features-api.test.ts` 迁移计数 22→23 与 `0022` 重复执行、`tests/m5-seasons.test.ts` 迁移计数 23 同步；`tests/m5-factory.test.ts` 6 项；**已部署内测 2027-01-01** |

M5-B11 验证实跑（2027-01-01）：定向 `tests/m5-factory.test.ts` + `tests/v10-factory.test.ts` + `tests/features-api.test.ts` + `tests/m5-seasons.test.ts` → 4 文件 **31 passed**（含新增 `tests/m5-factory.test.ts` 6 项）；后台工厂/导航回归 `tests/admin/v10-factory.test.tsx` + `tests/admin/v10-nav.test.tsx` → 2 文件 **11 passed**；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关；未部署、未 push。

## Agent 02 · M5 / V1.1 第一批前端（M5-F01 赛季页 + 后台赛季管理 / M5-F02 连签日历，已部署内测 2027-01-01，flag 已开启 29/29）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M5-F01 | Mini App 赛季页 `/season`（`React.lazy`）：赛季头/状态/倒计时（`endsAt - serverTime`，UTC+7 展示）、进度卡、任务列表（进度条 + 奖励胶囊 + 领取防双击）、空态「暂无进行中的赛季」、历史赛季只读；首页/「我的」入口按 `v11.seasons` 显隐；领奖后刷新顶部 HP/XP；后台赛季管理页 `/admin/seasons`（列表筛选/分页、新建/编辑草稿、发布/结束二次确认、RBAC viewer 只读零写、真实统计） | Agent 02 | PASS（开发自测完成；Agent 03 独立验收未做） | `apps/web/src/pages/SeasonPage.tsx` + `apps/web/src/lib/v11.ts`（UTC+7 时间/倒计时服务端时钟偏移/日历算法/进度统计纯函数）+ `apps/web/src/lib/features.ts`（`FEATURE_KEYS` 增加 6 个 `v11.*`，与 `V11_FEATURE_FLAGS` 对齐）；`App.tsx` 懒加载路由 `/season`；`HomePage.tsx`（`home-season-link`）与 `MePage.tsx`（`me-link-season`）按 `v11.seasons` 显隐；flag 关直链显示「该功能暂未开放」且零业务请求；`GET /api/seasons/current` 空态「暂无进行中的赛季」+ `GET /api/seasons/me` 历史只读（无历史显示空态 0）；赛季头名称/状态徽章/倒计时（`endsAt/ startsAt - serverTime` + 本地流逝，每秒刷新）/UTC+7 时间范围/顶部真实 HP·XP（`AnimatedNumber`）；进度卡「已完成 done / total」+ 已领合计 + `<progress>`；任务列表进度条 `progress/target` + 奖励胶囊 `+rewardHp HP · +rewardXp XP` + 状态（未达标/已达标/可领取/已领取）；领取 `POST /api/seasons/:code/claim` body 严格 `{ taskCode }`（API_SPEC `.strict()`，无 `idempotencyKey` 字段；在途锁 + 禁用防双击、失败同 body 重试、幂等由服务端账本键保证），成功用响应 `points` 刷新顶部 HP/XP、回填 `task`/`season`、派发 `POINTS_CHANGED_EVENT`、toast；错误码 `SEASON_TASK_NOT_COMPLETED`/`SEASON_ALREADY_CLAIMED`/`SEASON_ENDED`/`SEASON_NOT_FOUND`/`FEATURE_DISABLED` 等映射 `errors.*` 并回读真实列表；已结束/未开始只读；后台 `apps/admin/src/pages/SeasonsPage.tsx` + `apps/admin/src/lib/v11.ts` + `AdminLayout` 导航按 flag 显隐：`GET /api/admin/seasons?status=&page=&pageSize=20` 筛选/分页/真实统计（参与人数/领取次数/已发 HP·XP）/UTC+7 时间展示，结构化新建草稿（UTC+7 `datetime-local` → 带时区 ISO 8601；本地校验任务 1–10、目标 1–100、HP 1–20、XP 1–40、时长 3–60 天、编码正则/唯一）、仅草稿可编辑 `PATCH`（code 只读）、发布/结束 `ConfirmDialog` 二次确认（取消零写）、`SEASON_OVERLAP`/`SEASON_INVALID_STATE` 等文案映射 + 回读；`viewer` 只读提示、无表单/写按钮、零写请求；`tests/web/v11-seasons.test.tsx` 16 项 + `tests/admin/v11-seasons.test.tsx` 13 项 + `tests/admin/v11-seasons-nav.test.tsx` 3 项；**已部署内测 2027-01-01** |
| M5-F02 | 连签日历组件：首页成长卡下方连签胶囊（`Flame` 图标 + 「已连续签到 N 天」）+ 底部 Sheet 7 日日历（已领/今日可领/未来三态、第 7 日额外奖励标注、断签提示）；领取复用 `daily_signin/claim` | Agent 02 | PASS（开发自测完成；Agent 03 独立验收未做） | `apps/web/src/components/StreakCapsule.tsx`（受 `v11.streak`）：flag 关返回 `null`、不渲染不请求且既有每日签到 UI 不变；首页成长卡下方连签胶囊（`Flame` Lucide 图标 +「已连续签到 N 天」+ 今日已签到/今日可签到提示），数据来自 `GET /api/streak`，基础奖励来自 `GET /api/tasks` 的 `daily_signin.rewardHp/rewardXp`（不写死）；底部 Sheet 复用 `ui/dialog`：7 格三态 `data-state=claimed|today|future` 且同时有文字（已领/今日可领/未到）、每格基础奖励、第 7 日额外奖励「额外 +3 HP / +6 XP」+ 下方 `STREAK_BONUS` 说明；三态算法对齐交接（`claimedToday` 1..cycleDay 已领；未领且 `currentStreak>0` 1..cycleDay 已领 + 下一天今日可领，`cycleDay=7` 时第 1 日为新一轮今日可领并提示；`currentStreak=0` 全空第 1 日可领）；断签提示（`currentStreak=0` 且 `lastClaimDate` 非空）；领取复用 `POST /api/tasks/daily_signin/claim`（在途锁防双击）；成功先 toast `points.reward`，`streak.bonusGranted=true` 补充 toast 额外奖励，断签后回 1 提示「连签已重置」，随后 `GET /api/streak` 刷新真实数字与日历并派发 `POINTS_CHANGED_EVENT`；错误码映射并回读；i18n `streak.*`/`seasons.*` zh/en 全量对齐（含 7 条任务名/说明与三态文案）且禁词值 0 命中；`tests/web/v11-streak.test.tsx` 15 项；**已部署内测 2027-01-01** |

M5-F01 / M5-F02 验证实跑（2027-01-01）：定向 4 文件 `tests/web/v11-seasons.test.tsx` + `tests/web/v11-streak.test.tsx` + `tests/admin/v11-seasons.test.tsx` + `tests/admin/v11-seasons-nav.test.tsx` → **47 passed**（16 + 15 + 13 + 3）；全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **79 文件 776 passed / 0 failed / 0 skipped**（M5-B01..B04 基线 713 + 本批前端新增 47 + 同工作区并行 Agent 01 已提交 M5-B05..B07 的 16 项）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；`pnpm_config_verify_deps_before_run=false pnpm build` 成功（web/admin 新增懒加载 chunk `SeasonPage` / `SeasonsPage`），构建产物仅复制到 `/tmp/hash-m5f1-{web,admin}-dist`，`apps/*/dist` 构建前备份 `artifacts/tmp-dist-backup` 并已还原（还原前后 90 文件 sha256 一致）；隔离 4010 + `artifacts/tmp-pglite-m5f1` + 真实 Chrome headless（脚本 `scripts/m5-f01-f02-acceptance-browser.ts`）**120/120 断言 PASS**（flag 关零入口零请求/直链未开放；浅/深色 390×844 无溢出、console error 0、禁词 0；真实领取赛季任务 +3 HP、签到 +2 HP 与连签刷新；后台 1440 真实统计）；禁词扫描 `apps/web/src`、`apps/admin/src` 0 命中；证据见 [m5-f01-f02](evidence/m5-f01-f02/verification.md)。未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关（23/23 保持）；未改 `apps/api`、`database`、`packages`；未部署、未 push。剩余：Agent 03 独立验收（M5-A01 / M5-A02）、后续切片 M5-F03..F08。

## Agent 02 · M5 / V1.1 第二批前端（M5-F03 榜单页 + M5-F04 今日精选卡片，已部署内测 2027-01-01，flag 已开启 29/29）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M5-F03 | 榜单页 `/leaderboard`（`React.lazy`）：好友/团队滑动分段、我的排名固定条、Top50 列表（名次渐变圆片 + 展示名 + 分数 `tabular-nums`）、未 opt-in 隐私引导卡 + 开关（`PATCH /api/me/privacy`）、团队未入队引导、周期与口径说明；首页/我的入口按 flag 显隐 | Agent 02 | PASS（开发自测完成；Agent 03 独立验收未做） | `apps/web/src/pages/LeaderboardPage.tsx` + `App.tsx` 懒加载路由 `/leaderboard`；`HomePage.tsx`（`home-leaderboard-link`）与 `MePage.tsx`（`me-link-leaderboard`）按 `v11.leaderboard` 显隐；flag 关直链显示「该功能暂未开放」且零业务请求；双 tab 滑动分段（`role=tablist/tab` + `aria-selected`，按 scope 请求 `/api/leaderboard?scope=friends|team`）；我的排名固定条（`glass-bar sticky`，真实 `me.rank`/`me.score`/`total`，50 名外仍显示 `#rank`，`rank=null` 显示「未上榜」）；列表行名次渐变圆片（1 金 `bg-grad-gold` / 2 暖 `bg-grad-warm` / 3 冷 `bg-grad-cool` / 其余中性）+ `displayName` 直接展示（不拼接 username/telegramId）+ 分数 `tabular-nums` + 本人高亮与「我」徽章；空列表「暂无排名数据」空态；未 opt-in（`me.optIn===false`）展示隐私引导卡 + 开关（`PATCH /api/me/privacy` 严格 `{ leaderboardOptIn: boolean }`，在途锁防双击，成功 toast 后重新拉取当前 scope 榜单，失败展示 `PRIVACY_UPDATE_INVALID` 等错误码文案且开关不变）；仅自己时好友榜「去邀请好友」引导（`/share`）、团队榜「去团队挑战」引导（`/team`）；周期 `periodStart/periodEnd` 按 UTC+7 展示 + 口径说明「仅统计真实获得的 XP，不含管理员调整，不发放任何奖励」；读取错误 `LEADERBOARD_SCOPE_INVALID`/`FEATURE_DISABLED` 用 `InlineError` + 重试；i18n `leaderboard.*` 扩展（zh/en 对齐、禁词 0）；`tests/web/v11-leaderboard.test.tsx` 15 项；**已部署内测 2027-01-01** |
| M5-F04 | 「今日精选」卡片：大厅游戏列表上方 + 首页快捷入口区（玩法图标/名称、固定奖励 `+bonusHp HP · +bonusXp XP`、已完成勾）；点击进入 `/games/:code`；`gameCode===null` 整卡不渲染；完成后刷新 `GET /api/featured/today`；flag 关零请求零入口 | Agent 02 | PASS（开发自测完成；Agent 03 独立验收未做） | `apps/web/src/components/FeaturedTodayCard.tsx` + `apps/web/src/lib/gameMeta.ts`（从 `GamesPage.tsx` 抽出 `GAME_META`/`gameMeta()`，玩法图标渐变与大厅一致，玩法页逻辑不变）；`GamesPage.tsx` 在游戏列表上方渲染（`featured-card`），`HomePage.tsx` 快捷入口区最上方渲染（`home-featured-card`）；受 `v11.featured` 门禁（flag 关返回 `null` 且不请求 `/api/featured/today`）；`gameCode===null` 或请求失败整卡不渲染（无假入口）；展示玩法图标块 + 名称（`games.<code>.name`）+ `featured.reward`（数值来自响应 `bonusHp/bonusXp`，非写死）+ `completedToday=true` 时「今日已完成」勾徽章；整卡为 `Link` → `/games/:code`；监听 `POINTS_CHANGED_EVENT` 重新请求（重新进入页面亦重新挂载拉取）；i18n `featured.reward` 补齐（zh/en 对齐、禁词 0）；`tests/web/v11-featured.test.tsx` 9 项；**已部署内测 2027-01-01** |

M5-F03 / M5-F04 验证实跑（2027-01-01）：定向 `tests/web/v11-leaderboard.test.tsx` + `tests/web/v11-featured.test.tsx` → 2 文件 **24 passed**（15 + 9）；全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **84 文件 820 passed / 0 failed / 0 skipped**（既有 776 基线 + 本批新增 24 + 同工作区并行 Agent 01 已提交 M5-B08/B09/B11 的 20 项）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；`pnpm_config_verify_deps_before_run=false pnpm build` 成功（web 新增懒加载 chunk `LeaderboardPage` / `FeaturedTodayCard`），`apps/*/dist` 构建前备份 `artifacts/tmp-dist-backup` 并在构建后还原（90 文件 sha256 一致）；隔离 4010 + `artifacts/tmp-pglite-m5f3` + 真实 Chrome headless（脚本 `scripts/m5-f03-f04-acceptance-browser.ts`）**116/116 断言 PASS**（flag 关零入口零请求/直链未开放；真实好友绑定 + 真实对局 XP；未 opt-in 隐私引导 → 开关 PATCH → 回读；Bob 未 opt-in 不出现在他人榜单；团队未入队引导；大厅/首页精选卡片位置、已完成勾、点击进入玩法页；浅/深色 390×844 无溢出、console error 0、禁词 0；英文界面）；禁词扫描 `apps/web/src`、`apps/admin/src` 0 命中；证据见 [m5-f03-f04](evidence/m5-f03-f04/verification.md)。未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关（23/23 保持）；未改 `apps/api`、`database`、`packages/shared-types`；未部署、未 push。剩余：Agent 03 独立验收（M5-A03）、后续切片 M5-F05..F08。

## Agent 02 · M5 / V1.1 第三批前端 + 收尾（M5-F05 收藏页 + M5-F06 通知设置 + M5-F08 可访问性与弱网，已部署内测 2027-01-01，flag 已开启 29/29）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M5-F05 | 收藏/徽章墙页 `/collection`（`React.lazy`，入口在「我的」，flag 显隐）：成就、装饰（复用 `CosmeticIcon`）、闯关、赛季四组卡片与收集度；只读，无交易/赠送入口 | Agent 02 | PASS（开发自测完成；Agent 03 独立验收未做） | `apps/web/src/pages/CollectionPage.tsx` + `App.tsx` 懒加载路由 `/collection`；`MePage.tsx` 按 `v11.collection` 渲染 `me-link-collection` 入口；flag 关直链显示「该功能暂未开放」且零业务请求、不渲染入口；flag 开 `GET /api/collection`：成就卡（`已解锁 unlocked/total` + 进度条 + 三态：已解锁含 UTC+7 `unlockedAt` / 已解锁未记录时间 / 未解锁，`nameKey` 走 i18n）、装饰卡（`已拥有 owned/total`，复用 `CosmeticIcon` 内置 SVG，`owned` 决定已拥有/未拥有，无 `<img>`/外链）、闯关卡（`已通关 cleared/total` 只读计数）、赛季卡（`已领赛季任务 claimedTaskCount` 只读计数），空目录/空数据显示 0 与空态说明不编造；主内容仅 1 个「刷新」按钮（重新 GET），无链接/交易/赠送/领取入口；读取失败复用 `InlineError` + 重试；i18n `collection.*` 补齐 zh/en；`tests/web/v11-collection.test.tsx` 8 项；**已部署内测 2027-01-01** |
| M5-F06 | 「我的 → 通知设置」分类开关 UI：保留既有总开关，新增 4 类开关（系统类置灰说明），保存失败回滚并 toast | Agent 02 | PASS（开发自测完成；Agent 03 独立验收未做） | `apps/web/src/components/NotificationPrefsSection.tsx` 挂载于 `MePage.tsx` 设置卡既有总开关下方（总开关 `PATCH /api/me/settings { notifyOptIn }` 不变）；受 `v11.notify_prefs`：flag 关返回 `null` 不渲染且零请求；flag 开 `GET /api/me/notification-prefs` 渲染 4 类开关（task/social/season/system，`role="group"` + `aria-label`/`aria-checked`）；仅变化字段 `PATCH /api/me/notification-prefs`（`taskEnabled` / `socialEnabled` / `seasonEnabled` 之一，绝不传 `systemEnabled`）；乐观更新，成功 toast `notifyPrefs.saved`，失败回滚并 toast `errors.*`（如 `VALIDATION_ERROR`）；在途锁 + 禁用防连点；`systemEnabled` 恒 true、置灰不可关并显示 `notifyPrefs.systemLocked`；读取失败复用 `InlineError` + 重试；i18n `notifyPrefs.*` 补齐 zh/en；`tests/web/v11-notify-prefs.test.tsx` 7 项；**已部署内测 2027-01-01** |
| M5-F08 | 可访问性与弱网：全局 `ErrorBoundary`（重试不白屏）、新页面焦点/aria/触控 ≥44px/标题层级、离线重试复用 `InlineError`、骨架一致；扩展浏览器验收覆盖 `/season`、`/leaderboard`、`/collection`（浅/深色对比度 ≥4.5、溢出 0、console error 0、reduced-motion 内容可见） | Agent 02 | PASS（开发自测完成；Agent 03 独立验收未做） | `apps/web/src/components/ErrorBoundary.tsx`（`role="alert"` 兜底 + 重试 + 返回首页，不暴露堆栈），`main.tsx` 全局包裹 `<App />`，`AppShell.tsx` `<main>` 内 `RouteErrorBoundary`（按路径 key 自动重置）；`ui/switch.tsx` 命中区域 48×44（可见轨道仍为 48×28）；新路由 `/collection`、`/season`、`/leaderboard` 浅/深色 390×844 自动校验：唯一 main/h1、标题层级不跳级、可访问名称、`aria-labelledby` 有效、switch `aria-checked`、`:focus-visible` 可见焦点、触控 ≥44px、对比度 ≥4.5、溢出 ≤1px、console error 0、禁词 0、reduced-motion 内容可见；弱网读取失败复用 `InlineError`、保存失败回滚；新增 `scripts/m5-f05-f06-f08-acceptance-browser.ts`（隔离 4010 + `artifacts/tmp-pglite-m5f3` + `/tmp/hash-m5f5-{web,admin}-dist`）；`tests/web/error-boundary.test.tsx` 3 项；**已部署内测 2027-01-01** |

M5-F05 / M5-F06 / M5-F08 验证实跑（2027-01-01）：定向 `tests/web/v11-collection.test.tsx` + `tests/web/v11-notify-prefs.test.tsx` + `tests/web/error-boundary.test.tsx` → 3 文件 **18 passed**（8 + 7 + 3）；全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **88 文件 845 passed / 0 failed / 0 skipped**（HEAD 基线 820 + 本批新增 18 + 同工作区并行未提交 `tests/m5-dsh-v11.test.ts` 7 项；未触碰/未暂存对方文件）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；web/admin 临时构建到 `/tmp/hash-m5f5-{web,admin}-dist` 成功（web 新增懒加载 chunk `CollectionPage-*.js`），`apps/*/dist` 未被覆盖；隔离 4010 + `artifacts/tmp-pglite-m5f3` + 真实 Chrome headless（脚本 `scripts/m5-f05-f06-f08-acceptance-browser.ts`）**233/233 断言 PASS**（flag 关零入口零请求/直链未开放；`/collection` 四组计数与 API 逐项一致、只读无交易入口、空数据用户全 0；通知设置 4 类开关、系统类置灰、PATCH 仅传变化字段并持久化、失败回滚 + toast；`/season`、`/leaderboard`、`/collection` 浅/深色 390×844 对比度 ≥4.5、溢出 0、console error 0、标题/aria/焦点/触控 ≥44px；reduced-motion 内容可见；英文界面）；禁词扫描 `apps/web/src`、`apps/admin/src` 0 命中；证据见 [m5-f05-f06](evidence/m5-f05-f06/verification.md)。未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关；未改 `apps/api`、`database`、`packages/shared-types`；未部署、未 push。剩余：Agent 03 独立验收（M5-A04 / M5-A05）。

## Agent 01 · M5 / V1.1 第四批后端 + 门禁（M5-B12 DSH 只读指标扩展 + M5-OPS01 质量门禁一键脚本，已部署内测 2027-01-01）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M5-B12 | DSH 只读指标扩展：`/api/dsh/status` 追加 `v11.seasonsActive`、`v11.seasonClaims24h`、`v11.streakActiveUsers24h`、`v11.leaderboardOptInCount`（白名单零 PII/密钥）；慢查询日志 | Agent 01 | PASS（开发自测完成；Agent 03 独立验收未做） | `apps/api/src/lib/dsh.ts` 新增 `getV11Metrics`：`v11.seasonsActive` = `seasons.status='active' AND starts_at <= now < ends_at` 的赛季数（唯一 active 约束下 0/1，seed draft 不计）；`v11.seasonClaims24h` = 近 24h `user_season_claims.claimed_at` 记录数；`v11.streakActiveUsers24h` = `current_streak > 0 AND last_claim_date >= 昨日(Asia/Phnom_Penh 自然日)` 的用户数（与 `GET /api/streak` 活跃判定一致，断签不计）；`v11.leaderboardOptInCount` = `user_privacy_settings.leaderboard_opt_in = true` 用户数；无数据返回 0、不随 `v11.*` flag 变化、只读不写库；`apps/api/src/routes/dsh.ts` 响应追加 `v11` 嵌套对象（JSON 字段 `v11.seasonsActive` 等恰好 4 键），401/403/200/503/429 语义不变；`packages/shared-types` 追加 `DshV11Metrics` 与 `DshStatusResponse.v11`；慢查询日志复用现有 Fastify pino `request.log.warn`（无新依赖），阈值 `SLOW_QUERY_LOG_MS`（默认 200，0–60000，0 表示全部记录；`apps/api/src/config.ts`），逻辑查询名 `dsh.flag_gate`/`dsh.schema_version`/`dsh.feature_flags`/`dsh.activity24h`/`dsh.v11_metrics`，仅记 `{ event:'slow_query', query, durationMs, thresholdMs }`，不记 SQL 文本/参数/URL/IP/token/PII；无新增迁移与 flag；`docs/API_SPEC.md` 更新 `GET /api/dsh/status` 响应字段白名单表与慢查询日志说明；`tests/m5-dsh-v11.test.ts` 7 项（401/403 语义不变、无数据全 0 与字段类型、真实数据与独立 SQL 对账且 active 窗口外不计、零敏感字段白名单、只读行数不变、`timedQuery` 单元 + pino 集成慢查询日志）；既有 `tests/v10-dsh.test.ts` 5 项未改动；**已部署内测 2027-01-01** |
| M5-OPS01 | 质量门禁一键脚本：`typecheck` + `test` + `build` + 禁词扫描 + 390×844 浅/深色浏览器验收 + 迁移幂等检查 | ALMA | PASS（开发自测完成；Agent 03 独立验收未做） | `scripts/quality-gate.mjs`（根 `package.json` 增加 `quality-gate` 入口，`node scripts/quality-gate.mjs` 等价）+ `scripts/quality-gate-migrations.ts`；单命令顺序执行：① `pnpm typecheck` ② `pnpm test` ③ web/admin `vite build` 仅输出 `/tmp/hash-m5f3-{web,admin}-dist` 并比对 `apps/web/dist`、`apps/admin/dist` 整目录 sha256 前后一致 ④ 禁词扫描 `apps/web/src`、`apps/admin/src`、`apps/api/src`（12 词：提现/兑换现金/充值/下注/押注/赔率/奖金/返现/返佣/投注；唯一豁免：`apps/api/src/services/team-challenges.ts:45` 内部敏感词黑名单 `SENSITIVE_TEAM_WORDS` 纯字符串字面量行，日志打印 ALLOW 行，其余命中一律 FAIL，沿用 M4_A04/A07 口径） ⑤ 迁移幂等：独立 PGlite 目录 `artifacts/tmp-quality-gate-migrate`（脚本拒绝 `artifacts/` 之外与 `.pglite` 路径）应用 `0000..最新` 全部迁移 → 同连接重复 migrate → 关闭重开目录重复 migrate，断言首跑应用数=文件数、两次重复均 0 新增不报错、`_migrations` 记录数=文件数 ⑥ 隔离浏览器验收：运行前检测 4010 空闲，默认调用既有 `scripts/m5-f03-f04-acceptance-browser.ts`（真实 Chrome headless 390×844 浅/深色，4010 + `artifacts/tmp-pglite-m5f3` + 上一步 `/tmp` 构建）；逐项输出 PASS/FAIL 与耗时，任一项失败退出非 0，步骤日志与 `summary.json` 写 `artifacts/quality-gate/`（已忽略）；可用 `QUALITY_GATE_BROWSER_SCRIPT`/`QUALITY_GATE_WEB_OUT`/`QUALITY_GATE_ADMIN_OUT`/`QUALITY_GATE_PGLITE_DIR`/`QUALITY_GATE_LOG_DIR`/`CHROME_PATH` 覆盖；不读取/改写 `.env`，不访问线上 4000 / `.pglite` / `dist` / 开关；文档 `docs/M5_OPS01_QUALITY_GATE.md`、`docs/DEPLOYMENT.md` §3.1、`docs/DECISIONS.md` D-80；**已部署内测 2027-01-01** |

M5-B12 / M5-OPS01 验证实跑（2027-01-01）：定向 `tests/m5-dsh-v11.test.ts` + `tests/v10-dsh.test.ts` → 2 文件 **12 passed**（7 + 5，既有 DSH 测试未改动）；`pnpm --filter @hash-play/api typecheck`、`pnpm --filter @hash-play/shared-types typecheck`、根 `tsc --noEmit -p tsconfig.json` 均退出 0；质量门禁 `node scripts/quality-gate.mjs`（等价 `pnpm quality-gate`）→ **6/6 PASS，总耗时 244.1s，退出码 0**：typecheck PASS 47.5s；test PASS 174.2s（全量 **88 文件 845 passed / 0 failed / 0 skipped**，含并行 Agent 02 已提交的前端 `tests/web/*` 测试与本批 7 项）；build PASS 1.3s（web/admin 仅写 `/tmp/hash-m5f3-{web,admin}-dist`，线上 `apps/*/dist` 哈希未变）；banned PASS 0.0s（0 处违规，1 处内部黑名单定义行豁免 `apps/api/src/services/team-challenges.ts:45`）；migrate PASS 3.4s（23 个迁移 `0000_init.sql`..`0022_v11_factory_template.sql` 首跑应用 23 / 同连接重复 0 / 重开目录重复 0）；browser PASS 17.7s（隔离 4010 + 独立库 + `/tmp` 构建，`scripts/m5-f03-f04-acceptance-browser.ts` 退出 0，**116 项断言 PASS**，390×844 浅/深色）。未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关；未新增迁移与 `v11.*` flag；未部署、未 push。门禁实跑时默认验收脚本重写的 `docs/evidence/m5-f03-f04/` 3 张截图已还原为 HEAD；证据与说明见 [M5_OPS01_QUALITY_GATE.md](M5_OPS01_QUALITY_GATE.md) §6。剩余：Agent 03 独立验收（含 M5-B12 字段白名单/慢查询日志复验与 M5-OPS01 复跑；接入 M5-F05/F06/F08 验收脚本时通过 `QUALITY_GATE_BROWSER_SCRIPT=scripts/m5-f05-f06-f08-acceptance-browser.ts` + `QUALITY_GATE_WEB_OUT=/tmp/hash-m5f5-web-dist` + `QUALITY_GATE_ADMIN_OUT=/tmp/hash-m5f5-admin-dist` 覆盖）。

## Agent 03 · M5 / V1.1 独立验收（M5-A01..A05，已部署内测 2027-01-01，flag 已开启 29/29）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M5-A01 | M5.0 共用基础独立测试：PGlite + PostgreSQL 17 双验证迁移幂等、触发器、错误码 403 隔离、隐私默认值（opt-in=false、通知偏好默认开、system 不可关） | Agent 03 | PASS | 2027-01-01 独立验收 PASS：PGlite **18/18**、PostgreSQL **17.12**（/tmp 独立实例 127.0.0.1:55438）**18/18**（同脚本 `artifacts/m5-a/a01-db.ts`：迁移 `0000..0022` 23 文件含 0021 首跑全应用、同连接重复 0、重开重复 0、`_migrations` 23；6 个 `v11.*` flag 默认 false、总数 29；种子赛季 draft + 7 任务 25 HP/50 XP；零用户数据；0021 SQL 重复两次幂等；索引/CHECK/唯一 active/只追加触发器全通过；隐私默认 opt-in=false；通知偏好默认全开且 `system_enabled=false` 被 CHECK 拒绝）；隔离 4010 HTTP **45/45 PASS**（11 个用户端接口 + 管理端 seasons 未登录 401 / flag 关 403 `FEATURE_DISABLED`；隐私默认 false 不写库、`PRIVACY_UPDATE_INVALID` 400、审计无敏感 PII；通知偏好默认全开、携带 `systemEnabled` 400）。证据 `docs/evidence/m5-a01/`；**已部署内测 2027-01-01** |
| M5-A02 | M5.1 独立验收：并发幂等、跨日/跨窗口、flag 关闭隔离、奖励总量上限核对（≤25 HP / 50 XP 赛季、≤3 HP / 6 XP 连签额外）、禁词/隐私扫描、真实 Chrome 390×844 浅/深色 | Agent 03 | PASS | 2027-01-01 独立验收 PASS：隔离 4010 真实 HTTP **83/83**（8 并发领取 1×200/7×409；重复 409；未达标 409；未知任务/赛季 404；全 7 任务合计 **25 HP / 50 XP**、账本 14 行、API=账户=SUM(账本)；窗口边界独立 SQL 对账误差 0、draft/ended/upcoming 403、active 冲突 409；6 并发同日签到 1×200/5×409 仅 +2/+10；跨日 2→3；断签重置 1 且 longest 保持；第 7 日 6 并发 1×200/5×409 发 **3 HP / 6 XP** 仅一次、第 8 天无额外、第 14 天再发、14 日额外 6 HP/12 XP；flag 关既有签到响应无 `streak` 键且不写 `user_streaks`）；真实 Chrome headless 390×844 浅/深色 `/season` + 连签 Sheet（双击领取 +3/+6 一次、签到 +2/+10 一次、7 格/第 7 日额外、溢出 0、console error 0、禁词 0、对比度 ≥4.5、i18n；本项浏览器视图 **67/67**）；禁词扫描 web/admin 0 命中、api 仅队名黑名单 1 行。证据 `docs/evidence/m5-a02/`；**已部署内测 2027-01-01** |
| M5-A03 | M5.2 独立验收：榜单对账、隐私扫描（他人看不到未 opt-in 用户）、并列规则、精选轮换确定性、额外奖励并发、flag 隔离、浏览器验收 | Agent 03 | PASS | 2027-01-01 独立验收 PASS：隔离 4010 真实 HTTP **47/47**（榜单与独立 SQL 对账**误差 0**；`admin_adjust` 不计、负 XP 被 CHECK 拒绝、周外/HP 不计；未 opt-in 不出现于他人结果、非好友/非队友不出现；并列按最早入账再 userId 升序；展示名 nickname→名+姓→`玩家`；零 `telegramId/username/serverSeed`；未知/缺失/多余 scope 400；隐私开关清缓存即时生效（队友榜单 1↔2 行）；零奖励写库；Top50 items=50/total=56/me.rank=56；精选 `sha256("featured:<date>")%3` 与独立计算一致（2027-01-01 → parity）、跨日 2027-01-03 → lucky-number、非精选仅 +1/+2、精选首次本局 +2/+4、同日再次不发、6 并发加奖仅 1 次 granted、无玩法 `gameCode:null`、`play` 响应字段不变、verify valid）；真实 Chrome 390×844 浅/深色 `/leaderboard`（隐私引导→开关→队友即时可见、周期口径说明、无用户名）+ 精选卡（`/games` 列表上方、首页、已完成勾、点击进入玩法页）；本项浏览器视图 **68/68**。证据 `docs/evidence/m5-a03/`；**已部署内测 2027-01-01** |
| M5-A04 | M5.3 独立验收：RBAC/审计/越权、通知过滤、收藏只读、后台校验上限、XSS/纯文本、禁词、全路由浏览器（浅/深色 390×844 + 后台 1440） | Agent 03 | PASS | 2027-01-01 独立验收 PASS：隔离 4010 真实 HTTP **68/68**（viewer 零写 403 + `admin.season.write_denied`/`admin.factory.write_denied` 审计、零数据；operator 创建/编辑/发布/结束 200 + 4 类审计无 PII、状态冲突 409、唯一 active 409 `SEASON_OVERLAP`（DB active=1）；上限/`.strict()` **17/17** 400（任务 1–10、target 1–100、HP 1–20、XP 1–40、时长 3–60 天、ends>starts、多余字段、积分/账本字段）；后台全程 point_ledger 不变；`range_split_multi` 非法参数 **16/16** 400 `FACTORY_CONFIG_INVALID`、operator 发布 403、super_admin 发布 `enabled=false` 不进大厅；收藏计数与独立 SQL 误差 0、空数据全 0、POST/PATCH/DELETE 404、GET 不写库、无交易/赠送；通知过滤 flag 关不变、social/task 关 0 条开 1 条、总开关不变、system 全关+总开关关仍创建 `support_reply`；XSS 赛季名/昵称/榜单 displayName 原样纯文本）；真实 Chrome 390×844 浅/深色 `/collection`、`/me` 通知 4 开关（系统置灰无法关闭、PATCH 持久化）+ 后台 1440 `/admin/seasons`、`/admin/factory` 溢出 0/禁词 0/console error 0 + XSS 浏览器断言（无 `img[src=x]`/无脚本执行）；全量浏览器 **166/166**（本项视图 **73/73**）。证据 `docs/evidence/m5-a04/`；**已部署内测 2027-01-01** |
| M5-A05 | 全量回归 + 独立验收 + 交付文档：全量 `pnpm test` / `pnpm typecheck` / `pnpm build`、PG17 迁移幂等、隔离 4010 HTTP 断言、禁词/隐私扫描、更新《M5 / V1.1 交付验收报告》与《V1.1 上线申请书》+ 回滚方案（关闭全部 `v11.*` 即回到 V1.0 行为） | Agent 03 | PASS | 2027-01-01 独立验收 PASS：全量 `pnpm test` **88 文件 845 passed / 0 failed / 0 skipped**（修复前 171.90s、最小修复后 108.44s）、`pnpm typecheck` 退出 0、web/admin `/tmp` 构建退出 0；质量门禁 `node scripts/quality-gate.mjs` 修复前 3 次 **5/6**（typecheck/build/banned/migrate 23 迁移/browser 116 断言 PASS；`test` 暴露 `NotificationPrefsSection` 加载骨架复用 `data-testid="notify-prefs"` 导致 `tests/web/v11-notify-prefs.test.tsx` 高负载竞态，另 `web-app.test.tsx:455` 1s findBy 与 `static-hosting` 30s hook 极端负载超时）→ **最小修复独立提交 `704da6c`**（1 行：加载态 testid 改 `notify-prefs-loading`，无用户可见行为变化，未改测试）→ 修复后质量门禁 **6/6 PASS（138.2s，退出 0；test 845/845）**、全量 845/845、typecheck exit 0、独立浏览器最终 HEAD 重跑 **166/166**；M5-B12 DSH 独立复核 **10/10 PASS**（401/403/200、v11 四键与独立 SQL 一致、零 PII、慢查询日志 5 条仅逻辑名+耗时）；PG17 双库验证 18/18；禁词/隐私扫描 web/admin 0 命中；新增 `docs/M5_ACCEPTANCE.md`、`docs/V11_LAUNCH_APPLICATION.md`（含回滚方案）、`docs/evidence/m5-a01..a05/`、`docs/RISKS.md` R-26/R-27/R-28；未部署/未开线上开关/未触碰线上 4000/`.env`/`.pglite`/`dist`；**已部署内测 2027-01-01** |

M5-A01..A05 独立验收实跑（2027-01-01）：`docs/M5_ACCEPTANCE.md`（逐项 PASS + 证据 + 数字）；隔离环境 4010 + 独立 PGlite + `/tmp` 构建 + 临时 PostgreSQL 17.12，全部临时进程/容器/目录已停止并清理；线上 4000 `/api/health` 仍 200，线上保持 V1.0 / schema 0020 / 23 flags，未开启任何 `v11.*`，未部署、未 push。最小修复单独提交 `704da6c`（`NotificationPrefsSection` 加载态 testid，1 行，无用户可见行为变化）；未修改任何测试或迁移。观察项 R-26（内部标识符 `streak.bonus`）/R-27（极端负载下既有前端限时测试偶发超时；notify-prefs 竞态已修）/R-28（榜单 60s 缓存昵称延迟）见 `docs/RISKS.md`，均为低风险非阻塞。

## Agent 01 · M4 / V1.0 第九批后端（M4-B21 游戏大厅插件接口 + 第三方游戏接入骨架，未部署、默认关闭且需审批）

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-B21 | 第三方游戏接入规范落地骨架（`third_party_apps` / 一次性票据 / HMAC 回调限额，严禁资金/扣分）+ 大厅插件接口（`provider` / `entry` / 内置注册表 `BUILTIN_GAMES` / `GET /api/games` 合并） | Agent 01 | PASS（开发自测完成；**未部署，`v10.third_party` 默认关闭且 `requires_approval=true`**；创始人批准 + 供应商安全/合规审核 + Agent 03 独立验收未做） | 迁移 `0023_v10_third_party.sql`（幂等，不改 0000–0022）：`third_party_apps`（`code` PK、`name/name_key/origin_url/secret_hash`（只存 sha256 哈希）/`icon_key/sort_order/enabled=false/daily_hp_cap=0..20/allowed_scopes<@['session_completed']/approved_by/approved_at/created_by/updated_at`，`origin_url` 仅 `https://host[:port]`、禁 `localhost`）、`third_party_tickets`（`id` PK、`app_code/user_id/nonce=sha256(ticket) UNIQUE/expires_at/used_at/created_at`）、`third_party_rounds`（`id/app_code/user_id/ticket_id/game_round_external_id/idempotency_key/nonce/status granted\|capped/granted_hp/granted_xp/created_at`，`(app_code, idempotency_key)` 与 `(app_code, nonce)` 唯一，触发器 `third_party_rounds_immutable` 禁 UPDATE/DELETE）；flag `v10.third_party` 默认 `false` + `requires_approval=true`。共享类型：`GameModule` 追加 `provider/entry/category/badgeKey/iconKey`（旧字段语义不变，内置 7 款全为 `builtin/route`）；新增错误码 `THIRD_PARTY_NOT_ALLOWED`(403) / `THIRD_PARTY_SIGNATURE_INVALID`(401)（web zh/en + admin 字典 + 后台开关名 `name_v10_third_party`）。内置游戏真源收敛到 `packages/game-engine` 的 `BUILTIN_GAMES`/`BUILTIN_GAME_LIST`（`ruleDefinition` 由其导出），`services/games.ts` 由 adapter + `lobbyModules()` 合并内置与第三方（`sortOrder ASC, code ASC`；第三方仅当 flag 生效 + 已审批 + `enabled` + origin 在白名单内才出现）。用户端：`POST /api/third-party/apps/:code/ticket` → `{ appCode, ticket, expiresAt }`（300s TTL、一次性、只存哈希、零会话/身份字段）；`GET .../launch` → `{ appCode, name, nameKey, originUrl, ticket, expiresAt }`。回调 `POST .../callback`：`x-third-party-secret/timestamp/nonce/signature`，`sha256(secret)` 恒定时间比对 + `HMAC_SHA256(secret, `${timestamp}.${nonce}.${event}.${ticket}.${gameRoundExternalId}.${idempotencyKey}`)` 恒定时间比对 + ±300s 时间窗 + nonce 防重放 + strict body 仅 `event='session_completed'`（扣分/转账/充值/userId 等字段 400）+ 幂等 `(app_code, idempotency_key)`（重试 200 `duplicate:true` 不重发，冲突 409）+ 固定 `+1 HP / +2 XP`（账本 reason `third_party_complete`）受 `daily_hp_cap`（单用户单应用 UTC+7 自然日 HP 上限，默认 0=不发，超限 200 `status:'capped'` 落库）。管理端 `GET/POST/PATCH /api/admin/third-party-apps`、`POST .../:code/approve`、`POST .../:code/rotate-secret`（全部角色可读；写仅 `super_admin`，`operator`/`viewer` 先写审计 `admin.third_party.write_denied` 再 403；未审批应用启用 403 `THIRD_PARTY_NOT_ALLOWED`；创建/轮换明文 `secret` 仅返回一次、不落库不入日志；审计 `admin.third_party.created/updated/approved/secret_rotated` 不含密钥）。安全：`THIRD_PARTY_ORIGIN_ALLOWLIST` 环境变量（默认空=拒绝一切第三方 origin）+ CSP `frame-src 'self' <allowlist>` + pino redact `x-third-party-secret` + `thirdPartyTicket` 30/min（按用户）/`thirdPartyCallback` 120/min（按 IP）限流；`docs/THIRD_PARTY_GAME_INTEGRATION.md`（接入规范 + 新增内置游戏 4 步）、`docs/API_SPEC.md` 新章节与 Agent 02 交接要点（大厅第三方卡片角标/`GET launch` → 沙盒 iframe/关闭后回调已自动完成；后台 M4-F11 管理页说明）、`docs/DATABASE.md`、`docs/DECISIONS.md` D-81、`.env.example`。**注意：实际内置游戏为 7 款（`GAME_CODES` 7 项；旧文档「8 款」含每日解谜），测试按 7 款内置 + 1 个启用第三方 = 8 项合并断言**；**2027-01-02 已部署内测，`v10.third_party` 已批准并开启**；Agent 03 验收有条件通过（`M4_B21_ACCEPTANCE.md`）；S1–S3 已修复（`5ee0e3b`，全量 893 passed），未部署、待复验；2027-01-02 Agent 03 复验 S1–S3 通过（`M4_B20_ACCEPTANCE.md` 第三节） |

M4-B21 验证实跑（2027-01-01）：定向 `tests/v10-third-party.test.ts`（**13 项**）+ 契约回归 `tests/features-api.test.ts`、`tests/games-api.test.ts`、`tests/games-engine.test.ts` → 4 文件 **56 passed**；全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **89 文件 858 passed / 0 failed / 0 skipped**（110.13s 测试耗时，159.36s 总耗时）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。契约测试同步（仅计数/名单）：`tests/features-api.test.ts`、`tests/v10-duel.test.ts`、`tests/m5-seasons.test.ts` 迁移数 23→24、flag 数 29→30 并追加 `v10.third_party`；`tests/v10-dsh.test.ts` pendingApproval 1→2。未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关（**未对 `.pglite` 跑迁移 0023、未开 `v10.third_party`**）；未部署、未 push。前端大厅第三方卡片/iframe 与后台占位页由 Agent 02（M4-F11）后续接入（接入前不要开启 `v10.third_party`）。

覆盖复核补测（2027-01-01）：`tests/v10-third-party.test.ts` 由 13 项增至 18 项（super_admin 写审计、跨用户归属、篡改请求体/未来时间戳、并发日限、总开关关闭后下架与拒绝）；全量 **89 文件 863 passed / 0 failed / 0 skipped**，typecheck 退出 0。

开启前修复（2027-01-01）：① 修改应用 `originUrl` 即清除批准（`approved_by/approved_at`）并停用，写审计 `admin.third_party.approval_revoked`，须重新审批才能启用（同一请求改域名并启用返回 403）；② `ticket` / `launch` 限流改在登录校验之后执行，各自按用户 30/min（此前 `ticket` 实际按 IP 计数，`launch` 仅受全局限流）。`tests/v10-third-party.test.ts` 增至 20 项；全量 **89 文件 865 passed / 0 failed / 0 skipped**，typecheck 退出 0。

补充（2027-01-02）：修改 `originUrl` 时同时自动轮换密钥（旧密钥立即失效，`PATCH` 响应一次性返回 `secret`，审计 `secret_rotated` 不含明文）。

## M4 / V1.0 剩余任务（未开始，迁自 docs/M4_TASKS.md）

> 规格见 `docs/M4_SPEC.md` 第 6 节；任务拆分与依赖见 `docs/M4_TASKS.md`。商业化/第三方/正式发布项需创始人书面批准 + 法务/平台政策审核，默认关闭。

| ID | 任务 | 负责 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| M4-B20 | 会员权益（`membership`）、合规订阅（`subscription`）、广告管理（`ads`）框架与默认关门禁 API | Agent 01 | 部分完成（会员+订阅已部署内测、开关关闭；广告部分开发自测完成、未部署） | P2；**需创始人批准 + 法务/平台政策审核，默认关闭**；未批准/flag 关全部 403，不接真实支付 SDK；见 M4_SPEC 6.8–6.10；**Agent 03 独立验收（2027-01-02）：有条件通过**，开启订阅前须修 D1（`M4_B20_ACCEPTANCE.md`）；D1 修复（`aa35097`）独立复核 PASS（全量 911 passed），未部署；开启订阅前另需定 O6、O7 口径；广告骨架（迁移 0026、`v10.ads` 默认关闭需审批）已与后台页对齐，全量 930 passed，未部署、未经独立验收；开启前须接线 `adFree`（D-85）；**Agent 03 独立验收广告部分（2027-01-02）：PASS，带 2 项低级缺陷**（D1 声明链接过滤不完整，开启前须修；D2 上报限流实际按 IP），见 `M4_B20_ADS_ACCEPTANCE.md`；D1、D2 已修复（D-86，全量 933 passed），未部署；**Agent 03 复核 D1、D2（2027-01-02）：PASS**，残留 N1（不可见字符绕过声明过滤，低级，建议开启 `v10.ads` 前修），见 `M4_B20_D1_D2_RECHECK.md`；Agent 03 复核 D1/D2 PASS（残留 N1）；Agent 01 已修 N1–N3（D-86）并接线 `adFree`（D-87，开启前置件完成），开发自测通过、未独立复验、未部署；**Agent 03 复核 N1–N3 与 `adFree` 接线（2027-01-02）：PASS**，1 项低级文档缺陷（D-86 误拒口径不全），见 `M4_B20_N1_ADFREE_RECHECK.md`；开启 `v10.ads` 仍须创始人批准 |
| M4-B21 | 第三方游戏接入规范骨架（`third_party_apps` / 一次性票据 / HMAC 回调限额，严禁资金/扣分） | Agent 01 | PASS（开发自测完成；未部署、默认关闭且需审批；创始人批准 + 供应商安全/合规审核 + Agent 03 独立验收未做） | P2；**需创始人批准 + 供应商安全/合规审核，默认关闭**；已开发自测完成（见上文本批章节：非白名单 origin 拒绝、错签/过期票据 401、单应用单用户日发 HP 封顶、无扣分/资金接口、大厅插件接口 `provider/entry`）；见 M4_SPEC 6.14；**2027-01-02 已部署内测，`v10.third_party` 已批准并开启**；Agent 03 验收有条件通过（`M4_B21_ACCEPTANCE.md`）；S1–S3 已修复（`5ee0e3b`，全量 893 passed），未部署、待复验；2027-01-02 Agent 03 复验 S1–S3 通过（`M4_B20_ACCEPTANCE.md` 第三节） |
| M4-F11（第三方部分） | 大厅第三方卡片 + 沙盒 iframe + 后台 `/admin/third-party-apps` | Agent 02 | PASS（开发自测完成；**未部署**，`v10.third_party` 未开启；Agent 03 独立验收未做） | 全量 91 文件 889 passed（新增 web 13 + admin 11）、typecheck 0 错、构建到临时目录成功；4010 隔离 + 真实 Chrome 390×844 浅/深色通过，截图 `docs/evidence/m4-b21-fe/`，脚本 `scripts/m4-b21-fe-acceptance-browser.ts`。会员/订阅/广告占位部分仍未做（下一行）；**2027-01-02 已部署内测，`v10.third_party` 已批准并开启**；Agent 03 验收有条件通过（`M4_B21_ACCEPTANCE.md`），接入前须修 S1；2027-01-02 Agent 03 复验 S1–S3 通过（`M4_B20_ACCEPTANCE.md` 第三节） |
| M4-F11 | 后台会员/订阅/广告/第三方接入占位与受控开关页（未批准仅展示「需审批，默认关闭」，不加载外部 SDK） | Agent 02 | 开发完成（会员/订阅后台页已部署内测，开关关闭；广告后台页 `/admin/ads` 开发自测通过、未部署、未独立验收，证据 `docs/evidence/m4-f11-ads/`、`tests/admin/ads.test.tsx`） | P2；依赖 M4-B20/B21（B20/B21 后端与交接要点已就绪）；**需批准 + 法务审核，默认关闭**；接入前不要开启 `v10.third_party`；交接见 `API_SPEC.md`「Agent 02 交接要点」第 4 条：编辑应用改 `originUrl` 时，保存前须二次确认（清除审批、停用、更换密钥，旧密钥立即失效），保存后一次性展示响应里的 `secret`；**Agent 03 独立验收（2027-01-02）：会员/订阅后台页通过**（`M4_B20_ACCEPTANCE.md`）；广告后台页交接见 `API_SPEC.md`「M4-B20 广告管理骨架」；**Agent 03 独立验收广告部分（2027-01-02）：PASS，带 2 项低级缺陷**（D1 声明链接过滤不完整，开启前须修；D2 上报限流实际按 IP），见 `M4_B20_ADS_ACCEPTANCE.md`；D1、D2 已修复（D-86，全量 933 passed），未部署；**Agent 03 复核 D1、D2（2027-01-02）：PASS**，残留 N1（不可见字符绕过声明过滤，低级，建议开启 `v10.ads` 前修），见 `M4_B20_D1_D2_RECHECK.md`；**Agent 03 复核 N1–N3 与 `adFree` 接线（2027-01-02）：PASS**，1 项低级文档缺陷（D-86 误拒口径不全），见 `M4_B20_N1_ADFREE_RECHECK.md`；开启 `v10.ads` 仍须创始人批准 |
| M4-A04 | V1.0 扩展玩法、客服与风控独立验收（并发/复算/越权/XSS/禁词扫描） | Agent 03 | PASS | P0；依赖 M4-B13–B18、M4-F07–F10。2027-01-01 独立验收 PASS：全量 `pnpm test` 71 文件 **700 passed / 0 failed / 0 skipped**、`pnpm typecheck` 退出 0；隔离 4010 + `artifacts/tmp-pglite-a04` 真实 HTTP 独立复算/并发/幂等/越权/flag 403/客服/风控 **9/9 检查组 PASS**（含赛车解谜对战团队闯关宝箱、客服 XSS/关闭 409/viewer 审计、风控 3 类真实告警与处置审计）；真实 Chrome headless 390×844 浅/深色 7 路由溢出 0、页面 JS error 0、XSS 断言通过（**3/3 检查 41 断言**，截图 4 张）；禁词扫描 web/admin 0 命中、api 仅 1 行敏感词黑名单定义（附注）；详见 `docs/M4_A04_ACCEPTANCE.md` 与 `docs/evidence/m4-a04/`；未发现阻塞缺陷、未改代码 |
| M4-A05 | 商业化默认关闭与第三方安全红线审查（未获批时入口/SDK/API 必须关闭与 403） | Agent 03 | TODO | P0；依赖 M4-B20/B21/F11，需创始人书面批准（+ 法务/平台政策审核）；**审查结论呈创始人**；上述任务未开发前无可审查对象，本批保持 TODO；当前全仓零支付/广告 SDK、无商业化入口 |
| M4-A06 | DSH 接口安全核验、性能压测与独立 PostgreSQL 17 备份恢复演练 | Agent 03 | PASS | P0；依赖 M4-B19/B22/F12。2027-01-01 独立验收 PASS：`GET /api/dsh/status` 无/错/会话 token 401 `DSH_UNAUTHORIZED`、flag 关 403 `DSH_DISABLED`、正确 token 200、23 字段白名单零密钥/PII/`serverSeed`、DB 异常 503 degraded（3/3 组 PASS）；100 并发 × 30s 隔离压测 PGlite 25,128 请求/0 错误/整体 P95 **163.6ms**、PG17 34,478 请求/0 错误/整体 P95 **167.2ms**（达标；PG17 分接口 3 项 ~205–206ms 见 RISKS R-21）；独立 PostgreSQL **17.12** 迁移 21 文件幂等（1,049ms / 重跑 553ms up to date）、`pg_dump` 146ms 备份 121,888 bytes、`psql` 恢复 270ms、恢复后 `/api/health` **200** 且备份前会话/战绩找回；详见 `docs/M4_A06_ACCEPTANCE.md` 与 `docs/evidence/m4-a06/` |
| M4-A07 | V1.0 完整交付验收（Telegram iOS/Android 真机端到端 + 全仓回归 + 红线复核 + 上线申请书） | Agent 03 | 部分通过：非真机部分 PASS，真机端到端 BLOCKED（无设备通道） | P0；依赖 M4-A04/A05/A06（A05 因商业化未开发保持 TODO，不阻塞）。2027-01-01 实跑：`pnpm test` **71 文件 700 passed / 0 failed / 0 skipped**、`pnpm typecheck` 退出 0、web/admin `/tmp` 构建成功（主包 484.33/348.80 kB）；红线全项 PASS（禁词 web/admin 0、api 仅队名黑名单 1 行；无支付/广告 SDK；后台无单局结果操控接口；HP 不可交易；telegramId 管理端脱敏/好友列表不含；dist/日志/文档/git 无密钥、`.env` 0600 未跟踪；线上 23/23 flag、匿名新端点 401、公网 200）；15/15 必备文档齐全，同步 ROADMAP/PROJECT_MASTER/TASKS/ACCEPTANCE 说明；新增 `docs/M4_A07_ACCEPTANCE.md`、`docs/V1_LAUNCH_APPLICATION.md`、`docs/evidence/m4-a07/`；**真机端到端 BLOCKED：无 adb/devicectl/USB 设备、无独立测试 bot 与 HTTPS 测试入口，真机执行 0 项**；M3 A09 汇总 DONE；未改代码/版本号/线上环境，未 push |
| OPS-F08 | 用最新 `main` 重新构建并部署内测站（含 M4-F08 团队/闯关/宝箱页与 `/duel` 好友对战页）、按需启用宝箱池、补 390×844 真实浏览器验收 | ALMA | DONE | 2027-01-01 03:28 完成：`main` @ `99636b7` 重新构建（web `index-DKoyJA3m.js` / `index-D6Ut7Q2S.css`、admin `index-BGRfQryP.js` / `index-Bc306ciR.css`）并重启 4000 API（wrapper 95979 / listener 96013）；备份 `.runtime/backups/{dist,pglite}-pre-opsf08-20270101-032559.tar.gz`；宝箱池 `explore_basic` / `explore_frame` 与 4 个开关 `v10.support` / `v10.risk` / `v10.factory` / `v10.dsh_status` 经管理员 API 逐项启用并复核，**23/23 flag enabled=true**、`featureFlagsEnabled=23`；匿名接口 401、公网 `/api/health` `/` `/admin/` 200、`/api/status` stage `M4 / V1.0` tests 700/700 schema `0020`、新日志 0 error；隔离 4010 真实 Chrome 390×844 **11 路由 88 断言 PASS**（溢出 0、console error 0），截图 4 张与结果见 `docs/evidence/ops-f08/`，脚本 `scripts/ops-f08-acceptance-browser.ts`；未 push、未改 `.env`、未动 bot/cloudflared |
| OPS-F09 | 版本号 1.0.0 受控部署到内测站并验证（干净 worktree 构建、备份、仅重启 API、公网/日志核对） | ALMA | DONE | 2027-01-01 03:59 完成：`main` @ `5c9cc0c` 干净 worktree 构建（未含主工作区并行任务未提交的 `apps/web/src` 改动），web `assets/index-BFuk4Y-E.js`（484.33 kB）/ `index-D6Ut7Q2S.css`，admin `index-BGRfQryP.js` / `index-Bc306ciR.css`；备份 `.runtime/backups/{dist,pglite}-pre-v100-20270101-035513.tar.gz` 与 `git-commit-pre-v100-20270101-035513.txt`；仅停旧 API 链 95979/95992/96007/96013，新 API wrapper 12525 / listener 12564；bot 33909 与 cloudflared 63838/63841 未动；未改 `.env` 与线上 flag（23/23）；本地与公网 `/api/health` 200 `version=1.0.0`、`/api/status` `version=1.0.0` / `stage=M4 / V1.0` / schema `0020` / flags 23 / tests 700/700 / telegram live、`/` 与 `/admin/` 200 且引用新资产、公网 Chrome 渲染「HASH PLAY · v1.0.0」、匿名 8 端点 401、运行实例启动后 58 行日志 0 error / 0 5xx；证据 `docs/evidence/ops-f09/deploy-verification.txt`；未 push |
| OPS-F10 | M5 / V1.1 内测站部署（按 `docs/V11_ROLLOUT.md`：备份、重建前端、迁移 0021/0022、按序开 6 个 `v11.*` 开关、发布免费赛季 S1） | ALMA | DONE | 2027-01-01 22:43 完成（已部署内测）：`main` @ `4240e0a` 构建（web `assets/index-Bl2iUvsE.js` / `index-BDKuxAJd.css`，admin `assets/index-DBhOTfCl.js` / `index-Cf5a--I7.css`）；备份 `.runtime/backups/pglite-pre-v11-20270101-2241.tar.gz`（6.2M / 约 58M，1320 条目校验通过）；仅按 4000 端口停旧 API（54192）并起新 API（90541），bot 与 cloudflared 未动；`/api/status` schema `0022_v11_factory_template.sql` / tests 845/845 / telegram=true / database=true / flags 29；按序启用 `v11.streak`→`v11.seasons`→`v11.leaderboard`→`v11.featured`→`v11.collection`→`v11.notify_prefs` 并逐项复核，最终 **29/29 enabled=true**（原有 23 个未动）；种子赛季 `v11_s1_free` 由 draft 改为 `2027-01-01T00:00:00+07:00` → `2027-01-15T00:00:00+07:00`（14 天）并发布为 `active`（7 任务、零用户数据写入）；未登录 6 个新路由 401（部署前 `seasons/current` 404）；公网 `/` `/admin/` `/api/status` 200 且引用新资产、`/api/seasons/current` 未登录 401；新 API 日志 0 error；未改 `.env` / `WEBAPP_URL`、未写真实用户数据、未 push |

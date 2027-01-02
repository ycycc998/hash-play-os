# CHANGELOG

格式参考 Keep a Changelog；版本号遵循 `MAJOR.MINOR.PATCH`。所有日期为 Asia/Phnom_Penh。

## 2027-01-02 · 广告声明中英双份独立复核

- 复核通过（PASS）。已知低级问题：只含不可见字符的声明可通过启用门禁（R1），见 `M4_F11_ADS_DISCLAIMER_RECHECK.md`。

## 2027-01-02 · 内测站更新（main `797fe90`）

- 以下此前标注「未部署」的改动已上内测站：广告位声明中英双语、广告位关闭按钮无障碍、语言切换前端修复。三个广告位保持停用。

## 2027-01-02 · 广告位声明中英双语（未部署）

- 广告位声明分中文、英文两份，用户端按界面语言显示；两份齐全才能启用（新错误码 `AD_DISCLAIMER_REQUIRED`）。

## 2027-01-02 · 广告位关闭按钮无障碍（未部署）

- 关闭按钮的读屏名称带广告位名；关闭后焦点回到页面主区域。补广告红线与页面接线测试。

## 2027-01-02 · 用户端站内广告位（未部署）

- Mini App 在 `v10.ads` 开启且广告位启用时展示站内自营占位卡（首页、游戏结果、任务领取后），带声明与关闭按钮；无第三方广告、无奖励。

## 2027-01-02 · 广告位后台页（未部署）

- 新增后台「广告位管理」`/admin/ads`；`v10.ads` 默认关闭且需审批。
- 接口：一键关停改为 `POST /api/admin/ads/kill-switch`（受开关门禁）；超过每日上限返回 429 `AD_DAILY_CAP_REACHED`；广告位返回 `updatedBy`。

## 新增 · 广告管理骨架（2027-01-02）

- `v10.ads`（默认关闭且需审批）、迁移 `0026_v10_ads.sql`、`/api/ads/*` 与 `/api/admin/ads/*`；未部署。

## 复核 · 订阅 pending 订单退款（2027-01-02）

- `aa35097` 独立复核通过；记录两项开启订阅前须定口径的观察（O6、O7）。无代码变更。

## 修复 · 订阅 pending 订单退款（2027-01-02）

- `pending` 订单收到退款回调现在受理为 `refunded`，之后的开通回调被拒。

## 验收 · M4-B20 会员与订阅 / B21 S1–S3（2027-01-02）

- Agent 03 独立验收：会员与订阅有条件通过（遗留缺陷 D1，开启订阅前须修），S1–S3 复验通过。无代码变更。

## 未发布 · 会员权益接线（2027-01-02）

- 迁移 `0025`：装饰新增 `member_only`；后台可设为会员专属（仅 super_admin）。
- 专属装饰按会员权益下发与佩戴；会员客服工单默认高优先级。

## [Unreleased] — 2027-01-02 · M4-B20 会员与订阅骨架（未部署，默认关闭且需审批）

### Added
- 会员套餐、手动授予/取消、订阅回调状态机（HMAC + 幂等）、后台 `/admin/membership`；flag `v10.membership`、`v10.subscription`。

## [Unreleased] — 2027-01-02 · M4-B21 回调安全修复（未部署）

### Security
- 被封禁用户此前签发的票据经回调返回 403 `USER_BANNED`，不发放、不记账。
- 回调先验密钥与签名：应用不存在与密钥错误统一 401；停用/未批准的 403 仅返回给认证通过的请求。改域名后旧密钥的回调由 403 变为 401。

### Fixed
- 并发撞 `idempotencyKey` / nonce 唯一约束由 500 改为 409 `IDEMPOTENCY_CONFLICT`。

## [Deployed] — 2027-01-02 · M4-B21 / M4-F11（第三方部分）部署内测站

### Notes
- 经创始人批准部署到 `https://www.hashtoy.shop`：应用迁移 `0023_v10_third_party.sql`，重建 web/admin，`v10.third_party` 已批准并开启（30/30）。
- `THIRD_PARTY_ORIGIN_ALLOWLIST` 未配置，暂无可接入的第三方应用。下方条目中的「未部署」为开发时状态。

## [1.1.0] — 2027-01-02 · 创始人批准 V1.1 内测上线（审批记录，无代码变更）

### Notes
- 创始人 2027-01-02 01:07 回复「批准上线」：批准 V1.1（M5）部署到内测站 `https://www.hashtoy.shop` 并开启 6 个 `v11.*` 开关（`v11.streak`、`v11.seasons`、`v11.leaderboard`、`v11.featured`、`v11.collection`、`v11.notify_prefs`），接受观察项 R-26/R-27/R-28（`docs/DECISIONS.md` D-82、`docs/V11_LAUNCH_APPLICATION.md` 第八节）。
- 上线状态复核：V1.1 已于 2027-01-01 22:41–22:54 按 `docs/V11_ROLLOUT.md` 完成内测站部署；本次只读复核 `/api/status` → `version=1.1.0` / `stage=M5 / V1.1` / `schemaVersion=0022_v11_factory_template.sql` / `featureFlagsEnabled=29`；29/29 flag 开启；免费赛季 S1 `active`（2027-01-01 00:00 → 2027-01-15 00:00 UTC+7，7 任务）；公网 `/`、`/admin/`、`/api/status` 200，新路由未登录 401；API 进程日志无 5xx/error；bot 与隧道在线。本次未重启 API、未改 `.env`/`.pglite`/开关/`dist`、未部署、未 push。
- 未包含在本次批准内（需另行书面批准）：正式域名/生产 PostgreSQL/Bot Token 重置/Telegram 真机端到端（R-23）/商业化/M5-OPS02 的 V1.0 门禁项/M4-B21 第三方接入部署与 `v10.third_party` 开启。
- 回滚：关闭全部 6 个 `v11.*` 开关即回到 V1.0 行为，无需回滚数据库（迁移 `0021` 只加表不改旧表）。

## [Unreleased] — 2027-01-02 · M4-F11（第三方部分）前端（未部署）

### Added
- 游戏大厅第三方卡片（角标/图标回退/名称回退）与受限沙盒 iframe 弹层；旧接口缺 `provider`/`entry` 时按内置处理。
- 后台 `/admin/third-party-apps` 接入管理页（`v10.third_party` 关闭/未批准仅占位；改域名二次确认；密钥一次性展示）。

### Changed
- `THIRD_PARTY_SIGNATURE_INVALID` 用户端文案改为面向玩家的说明。

## [Unreleased] — 2027-01-01 · M4-B21 游戏大厅插件接口 + 第三方游戏接入骨架（未部署，默认关闭且需审批）

### Added
- 游戏大厅插件接口：`GET /api/games` 的 `GameModule` 向后兼容追加 `provider`（`'builtin' | 'third_party'`）、`entry`（`'route' | 'ticket'`）、`category`、`badgeKey`、`iconKey`；内置游戏定义收敛为 `packages/game-engine` 的 `BUILTIN_GAMES` / `BUILTIN_GAME_LIST` 唯一真源（`ruleDefinition` 由其导出，判定/选项零变化）；`services/games.ts` 新增 adapter 与 `lobbyModules()`，自动合并内置 7 款与已启用且已审批且 origin 在白名单内的第三方应用（`sortOrder ASC, code ASC`）。
- 迁移 `database/migrations/0023_v10_third_party.sql`（幂等，不改 0000–0022）：`third_party_apps`、`third_party_tickets`（只存 `sha256(ticket)`）、`third_party_rounds`（只追加触发器 `third_party_rounds_immutable`，`(app_code, idempotency_key)` / `(app_code, nonce)` 唯一）；种子 flag `v10.third_party`（`enabled=false`、`requires_approval=true`）。`database/src/schema.ts` 同步三张表。
- 用户端 API（受 `v10.third_party` 门禁）：`POST /api/third-party/apps/:code/ticket`、`GET /api/third-party/apps/:code/launch` —— 300s 一次性 opaque 票据（库内只存哈希，不透传 token/initData/telegramId/userId）。
- 回调 API：`POST /api/third-party/apps/:code/callback` —— `x-third-party-secret/timestamp/nonce/signature`，`sha256(secret)` 与 `HMAC_SHA256` 恒定时间校验 + ±300s 时间窗 + nonce 防重放 + strict body 仅 `event:'session_completed'` + 幂等 `(app_code, idempotency_key)`；固定 `+1 HP / +2 XP`（reason `third_party_complete`）受 `daily_hp_cap`（默认 0，硬上限 20/日/用户）约束，超限 200 `status:'capped'`；任何扣分/转账/充值/金额/userId 字段 400。
- 管理端 API：`GET/POST /api/admin/third-party-apps`、`PATCH /api/admin/third-party-apps/:code`、`POST .../:code/approve`、`POST .../:code/rotate-secret`（读全部角色；写仅 `super_admin`，其余先审计 `admin.third_party.write_denied` 再 403；创建/轮换明文 `secret` 仅返回一次，不落库不入日志；审计不含密钥/哈希）。
- 错误码 `THIRD_PARTY_NOT_ALLOWED`（403）、`THIRD_PARTY_SIGNATURE_INVALID`（401），同步 web zh/en 与 admin 文案；admin 审计动作标签与开关名 `name_v10_third_party`；web i18n `games.badge.thirdParty`、`games.thirdParty.rules`。
- 文档：`docs/THIRD_PARTY_GAME_INTEGRATION.md`（外部接入规范 + iframe sandbox 建议 + HMAC 签名算法 + 验收清单 + 红线 + 如何新增内置游戏）；`docs/API_SPEC.md` 新章节（含 Agent 02 交接要点）；`docs/DATABASE.md`、`docs/DECISIONS.md`（D-81）、`docs/TASKS.md`、`docs/PROGRESS.md`、`.env.example`（`THIRD_PARTY_ORIGIN_ALLOWLIST`）。
- 测试：新增 `tests/v10-third-party.test.ts`（13 项）；契约计数同步（迁移 23→24、flag 29→30、pendingApproval 1→2）。

### Security
- `THIRD_PARTY_ORIGIN_ALLOWLIST`（逗号分隔严格 `https://host[:port]`，默认空=拒绝一切第三方 origin，非法条目启动失败）；CSP `frame-src 'self' <allowlist>`；pino redact `x-third-party-secret`；`thirdPartyTicket` 30/min（`ticket` / `launch` 各自按用户）、`thirdPartyCallback` 120/min（按 IP）限流。仅免费娱乐：无资金/扣分/转账/充值/提现接口，不向第三方透传会话 token / `initData` / `telegramId`。

### Notes
- 未部署、未对运行库/`.pglite` 应用迁移 0023、未开启任何线上开关（`v10.third_party` 默认关闭且需审批，需创始人批准 + 供应商安全/合规审核）；前端大厅第三方卡片/iframe 与后台占位页由 Agent 02（M4-F11）后续接入，接入前不要开启 `v10.third_party`。
- 内置游戏实际为 7 款（`GAME_CODES` 7 项；旧文档「8 款」含每日解谜），大厅合并测试按「7 款内置 + 1 个启用第三方 = 8 项」断言。

### Verification
- 定向 `tests/v10-third-party.test.ts` + `tests/features-api.test.ts` + `tests/games-api.test.ts` + `tests/games-engine.test.ts` → 4 文件 **56 passed**；全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **89 文件 858 passed / 0 failed / 0 skipped**；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。
- 覆盖复核补测（2027-01-01）：`tests/v10-third-party.test.ts` 由 13 项增至 18 项（super_admin 写审计、跨用户归属、篡改请求体/未来时间戳、并发日限、总开关关闭后下架与拒绝）；全量 **89 文件 863 passed / 0 failed / 0 skipped**，typecheck 退出 0。
- 开启前修复（2027-01-01）：① 修改应用 `originUrl` 即清除批准（`approved_by/approved_at`）并停用，写审计 `admin.third_party.approval_revoked`，须重新审批才能启用（同一请求改域名并启用返回 403）；② `ticket` / `launch` 限流改在登录校验之后执行，各自按用户 30/min（此前 `ticket` 实际按 IP 计数，`launch` 仅受全局限流）。`tests/v10-third-party.test.ts` 增至 20 项；全量 **89 文件 865 passed / 0 failed / 0 skipped**，typecheck 退出 0。
- 补充（2027-01-02）：修改 `originUrl` 时同时自动轮换密钥（旧密钥立即失效，`PATCH` 响应一次性返回 `secret`，审计 `secret_rotated` 不含明文）。

## [1.1.0] — 2027-01-01 · M5 / V1.1 版本号收尾（V1.1 已上内测站）

V1.1（M5：连签 streak、免费赛季 S1 + 赛季任务、好友/全服榜单与今日精选、收藏、通知偏好）已部署内测站 `https://www.hashtoy.shop`（schema `0022_v11_factory_template.sql`、6 个 `v11.*` 开关开启共 29/29 flag、免费赛季 S1 `active`，详见下方 `[Unreleased] — M5 / V1.1 内测站部署` 与 `docs/PROGRESS.md` 2027-01-01 22:43 条）。本次提交把版本号与阶段口径从 V1.0 校准到 V1.1。

### Changed
- `packages/shared-types/src/index.ts`：`APP_VERSION` `1.0.0` → `1.1.0`，`CURRENT_STAGE` `M4 / V1.0` → `M5 / V1.1`（`GET /api/status`、`GET /api/dsh/status`、前端「我的」页与登录页随之一致）。
- 版本号统一为 `1.1.0`：根 `package.json`、`database/package.json`、`packages/{shared-types,game-engine,point-engine,achievement-engine}/package.json`、`apps/{api,bot,web,admin}/package.json` 共 10 个（此前均为 `1.0.0`）。
- 测试断言同步：`tests/v10-dsh.test.ts`（`/api/dsh/status` 与 `/api/status` 的 version）、`tests/admin-system.test.ts`（`/api/status` version）、`tests/web/web-app.test.tsx`（`STATUS_RESPONSE` fixture 与「我的」页 `v1.1.0` / `M5 / V1.1` 断言）。
- 文档：`docs/TASKS.md` 顶部「当前状态快照」更新为 V1.1 / 0022 / 29 flag / 845 测试口径；`docs/PROGRESS.md` 追加本条记录。

### Deployed
- 内测站 `https://www.hashtoy.shop` 已重新构建部署（2027-01-01 22:54）：按 4000 端口停旧 API（listener 90541）→ 备份 `.pglite`（`.runtime/backups/pglite-pre-v11-ver-20270101-2252.tar.gz`，6.4M）→ `pnpm build`（web 新哈希 `assets/index-DSdK6soJ.js` + `assets/index-BDKuxAJd.css`；admin 未变 `assets/index-DBhOTfCl.js` + `assets/index-Cf5a--I7.js`）→ 起新 API（listener PID 16172，无新迁移）。
- `/api/status`（本地与公网）：`version=1.1.0`、`stage=M5 / V1.1`、`schemaVersion=0022_v11_factory_template.sql`、`featureFlagsEnabled=29`、`tests=845/845`、`telegram=true`、`database=true`；`/api/health` `version=1.1.0`；公网 `/` 200（引用 `index-DSdK6soJ.js`，资产 200）、`/admin/` 200、`/api/seasons/current` 未登录 401；新 API 日志 0 条 error；bot 与 cloudflared 未停；未改 `.env` / 开关，未 push。

### Verification
- `pnpm_config_verify_deps_before_run=false pnpm test` → **88 文件 845 passed / 0 failed / 0 skipped**（110.89s，退出 0）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。

## [Unreleased] — 2027-01-01 · M5 / V1.1 内测站部署（已部署内测）

### Changed
- 内测站 `https://www.hashtoy.shop`（本机 `127.0.0.1:4000` + `.pglite`，原 V1.0 / schema `0020`）按 `docs/V11_ROLLOUT.md` 升级：仅按 4000 端口停旧 API（listener 54192）→ 备份 `.runtime/backups/pglite-pre-v11-20270101-2241.tar.gz`（6.2M / 约 58M，1320 条目校验通过）→ 重建 web/admin 前端 → 起新 API（listener 90541），启动自动应用迁移 `0021_v11_retention.sql` 与 `0022_v11_factory_template.sql`。
- 新 dist 哈希：web `assets/index-Bl2iUvsE.js` + `index-BDKuxAJd.css`；admin `assets/index-DBhOTfCl.js` + `index-Cf5a--I7.css`（新增 `SeasonPage`/`LeaderboardPage`/`CollectionPage`/`SeasonsPage` chunk）。
- 6 个 `v11.*` 功能开关按顺序启用并逐项复核：`v11.streak` → `v11.seasons` → `v11.leaderboard` → `v11.featured` → `v11.collection` → `v11.notify_prefs`；最终 29/29 flag `enabled=true`（原有 23 个未动），`/api/status` `featureFlagsEnabled=29`。
- 种子赛季 `v11_s1_free`（免费赛季 S1）：草稿起止时间由 2027-01-04 00:00 +07 → 2027-01-18 00:00 +07 改为 `2027-01-01T00:00:00+07:00` → `2027-01-15T00:00:00+07:00`（14 天）并发布，状态 `active`（用户端可见进行中赛季，7 条任务）。

### Verification
- `/api/status`：`schemaVersion=0022_v11_factory_template.sql`、`tests 845/845`、`telegram=true`、`database=true`；`/api/health` 200；未登录 `seasons/current`、`streak`、`leaderboard`、`featured/today`、`collection`、`me/notification-prefs` 均 401（路由存在）。
- 公网 `/` 200 且引用新 `index-Bl2iUvsE.js`（资产 200）、`/admin/` 200（新 `index-DBhOTfCl.js` 资产 200）、`/api/status` 200、`/api/seasons/current` 未登录 401；新 API 进程日志 0 error；bot 与 cloudflared 未停；未改 `.env` / `WEBAPP_URL` / bot / 隧道；未写真实用户数据；未 push。

## [Unreleased] — 2027-01-01 · M5-A01..A05 独立验收报告、V1.1 上线申请书与验收证据（未部署）

### Fixed
- `apps/web/src/components/NotificationPrefsSection.tsx`（独立提交 `704da6c`，1 行）：加载骨架态 `data-testid` 由 `notify-prefs` 改为 `notify-prefs-loading`（数据/错误态保持 `notify-prefs`），消除 `tests/web/v11-notify-prefs.test.tsx` 在高 CPU 争用下“先命中加载态再断言 5 个开关”的竞态；用户可见文案/布局/交互/接口不变；未修改任何测试。修复后全量 `pnpm test` 845/845、质量门禁 6/6 PASS。

### Added
- `docs/M5_ACCEPTANCE.md`：M5-A01..A05 逐项独立验收结论（A01–A05 全部 PASS，附 1 项环境性观察 R-27）、隔离/红线、真实命令与数字、证据索引、缺陷/观察项与收尾核对。
- `docs/V11_LAUNCH_APPLICATION.md`：呈创始人的 V1.1 一页上线申请书（做了什么、测试数字、开启方式：6 个 `v11.*` flag + 迁移 `0021`/`0022`、已知风险、待批准事项、回滚方案：关闭全部 `v11.*` 即回 V1.0 行为、迁移只加表不改旧表）。
- `docs/evidence/m5-a01/`～`docs/evidence/m5-a05/`：独立验收证据（双库迁移幂等 JSON、隔离 4010 HTTP 结果、真实 Chrome 390×844 浅/深色与后台 1440 截图、禁词/隐私扫描、DSH v11 复核与各 `verification.md`）。
- `docs/TASKS.md` 新增 Agent 03 × M5-A01..A05 行（状态 PASS + 真实数字与证据）；`docs/RISKS.md` 追加 M5 观察项 R-26/R-27/R-28 与 R-25 的 V1.1 flag 说明。

### Verification
- 全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **88 文件 845 passed / 0 failed / 0 skipped**（171.90s，退出 0）；`pnpm typecheck` 退出 0；web/admin 临时构建到 `/tmp/hash-m5a-{web,admin}-dist` 退出 0。
- 独立验收（均隔离 4010 + 独立 PGlite + `/tmp` 构建；PG17 用 `/tmp` 原生 17.12 实例）：M5-A01 PGlite **18/18** + PG17 **18/18** + HTTP **45/45**；M5-A02 HTTP **83/83** + 浏览器视图 **67/67**；M5-A03 HTTP **47/47** + 浏览器视图 **68/68**；M5-A04 HTTP **68/68** + 浏览器视图 **73/73**；浏览器汇总 **166/166**；M5-B12 DSH **10/10**。
- 质量门禁 `node scripts/quality-gate.mjs`：修复前 3 次实跑 **5/6 PASS**（typecheck/build 线上 dist 哈希未变/banned/migrate/browser 全 PASS；`test` 暴露 `v11-notify-prefs.test.tsx:178` 竞态并偶发 `web-app.test.tsx:455` 1s findBy / `static-hosting` 30s hook 超时）→ 最小修复 `704da6c` 后 **6/6 PASS（138.2s，退出 0；test 88 文件 845 passed / 0 failed / 0 skipped，106.7s）**；修复后全量 `pnpm test` 845 passed（108.44s）、`pnpm typecheck` 退出 0、独立浏览器最终 HEAD 重跑 **166/166 PASS**；剩余极端负载观察 R-27。
- 禁词/隐私扫描：`apps/web/src`、`apps/admin/src` 中文 10 禁词 0 命中；`apps/api/src` 仅 `team-challenges.ts:45` 内部黑名单常量行；M5 响应零 `telegramId/username/serverSeed`。
- 未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关；未部署、未开启任何 `v11.*`、未执行 M5-OPS02、未 push。

## [Unreleased] — 2027-01-01 · M5-B12 DSH 只读指标扩展 + M5-OPS01 质量门禁一键脚本（未部署）

### Added
- `GET /api/dsh/status` 追加 `v11` 只读指标对象（`apps/api/src/lib/dsh.ts` `getV11Metrics` + `apps/api/src/routes/dsh.ts`）：`v11.seasonsActive`（当前生效 active 赛季数 `status='active' AND starts_at <= now < ends_at`，0/1）、`v11.seasonClaims24h`（近 24h `user_season_claims` 数）、`v11.streakActiveUsers24h`（`current_streak>0 AND last_claim_date >= 昨日(Asia/Phnom_Penh)` 的有效连签用户数，与 `GET /api/streak` 活跃判定一致）、`v11.leaderboardOptInCount`（`user_privacy_settings.leaderboard_opt_in=true` 用户数）；全部真实表匿名聚合、无数据为 0、不随 `v11.*` flag 变化、只读不写库；响应零 PII/零密钥；401/403/200/503/429 语义不变。`packages/shared-types` 追加 `DshV11Metrics` 与 `DshStatusResponse.v11`。
- 慢查询日志（M5-B12）：复用现有 Fastify pino `request.log.warn`（无新依赖），阈值 `SLOW_QUERY_LOG_MS`（默认 200，范围 0–60000，0 表示全部记录）；逻辑查询名 `dsh.flag_gate`/`dsh.schema_version`/`dsh.feature_flags`/`dsh.activity24h`/`dsh.v11_metrics`；仅记录 `{ event:'slow_query', query, durationMs, thresholdMs }`（消息 `slow query detected`），不记录 SQL 文本/参数/URL/IP/token/PII。
- 质量门禁一键脚本（M5-OPS01）：`scripts/quality-gate.mjs`（根 `package.json` 增加 `quality-gate` 入口）+ `scripts/quality-gate-migrations.ts`；单命令顺序执行 typecheck → test → `/tmp` 前端构建（校验线上 `apps/*/dist` 整目录 sha256 未变）→ 禁词扫描（`apps/web/src`、`apps/admin/src`、`apps/api/src`）→ 独立 PGlite 迁移幂等（`0000..最新` 首跑全应用、重复执行 0 新增）→ 隔离 4010 + 独立库 + `/tmp` 构建的 390×844 浅/深色真实 Chrome 验收（默认调用既有 `scripts/m5-f03-f04-acceptance-browser.ts`，可用 `QUALITY_GATE_BROWSER_SCRIPT`/`QUALITY_GATE_WEB_OUT`/`QUALITY_GATE_ADMIN_OUT`/`QUALITY_GATE_PGLITE_DIR`/`CHROME_PATH` 覆盖）；逐项 PASS/FAIL + 耗时，日志与 `summary.json` 写 `artifacts/quality-gate/`，任一项失败退出非 0。
- 文档：新增 `docs/M5_OPS01_QUALITY_GATE.md`；`docs/API_SPEC.md` 更新 DSH 响应字段白名单表与慢查询日志说明；`docs/DEPLOYMENT.md` 新增 §3.1；`docs/DECISIONS.md` 追加 D-79 / D-80；`docs/TASKS.md` 增加 M5-B12 / M5-OPS01 行。
- 测试：`tests/m5-dsh-v11.test.ts`（7 项：401/403 语义不变、无数据全 0 与字段类型、真实数据与独立 SQL 对账 + active 窗口外不计、零敏感字段白名单、只读、`timedQuery` 单元 + pino 集成慢查询日志）。

### Changed
- `apps/api/src/config.ts`：新增 `slowQueryLogMs`（环境变量 `SLOW_QUERY_LOG_MS`，默认 200）。
- `apps/api/src/routes/dsh.ts`：只读查询接入 `timedQuery`（逻辑名 + 阈值），响应追加 `v11`；其余鉴权/门禁/限流/降级逻辑不变。
- `package.json`：新增 `quality-gate` 脚本入口。

### Verification
- 定向 `tests/m5-dsh-v11.test.ts` + `tests/v10-dsh.test.ts` → 2 文件 **12 passed**（7 + 5，既有 `v10-dsh` 未改动）；`pnpm --filter @hash-play/api typecheck`、`pnpm --filter @hash-play/shared-types typecheck`、根 `tsc --noEmit -p tsconfig.json` 均退出 0。
- 质量门禁全流程实跑 `node scripts/quality-gate.mjs` → **6/6 PASS，总耗时 244.1s，退出码 0**：typecheck PASS 47.5s；test PASS 174.2s（全量 **88 文件 845 passed / 0 failed / 0 skipped**，含并行 Agent 02 已提交的 `tests/web/*` 与本批 7 项）；build PASS 1.3s（web/admin 仅写 `/tmp/hash-m5f3-{web,admin}-dist`，线上 `apps/*/dist` 哈希未变）；banned PASS 0.0s（0 违规；1 处 `apps/api/src/services/team-challenges.ts:45` 内部敏感词黑名单定义行豁免，沿用 M4_A04/A07 口径）；migrate PASS 3.4s（23 个迁移 `0000_init.sql`..`0022_v11_factory_template.sql` 首跑应用 23 / 同连接重复 0 / 重开目录重复 0）；browser PASS 17.7s（隔离 4010 + `artifacts/tmp-pglite-m5f3` + `/tmp` 构建，`scripts/m5-f03-f04-acceptance-browser.ts` 退出 0，116 项断言 PASS，390×844 浅/深色）。
- 未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关；未新增迁移与 `v11.*` flag；门禁重写的 `docs/evidence/m5-f03-f04/` 3 张截图已还原为 HEAD；未部署、未 push。

## [Unreleased] — 2027-01-01 · M5 / V1.1 第三批前端 + 收尾：收藏页 / 通知分类开关 / ErrorBoundary 与 a11y（M5-F05 / M5-F06 / M5-F08，未部署，flag 默认关闭）

### Added
- 收藏/徽章墙页 `/collection`（`apps/web/src/pages/CollectionPage.tsx`，`React.lazy`，受 `v11.collection`）：flag 关直链「该功能暂未开放」且零业务请求；「我的」入口 `me-link-collection` 按 flag 显隐；flag 开 `GET /api/collection` 渲染成就/装饰/闯关/赛季四组卡片与收集度（`已解锁 unlocked/total`、`已拥有 owned/total`、`已通关 cleared/total`、`已领赛季任务 count`）；成就三态（已解锁含 UTC+7 解锁时间 / 已解锁未记录时间 / 未解锁，`nameKey` 走 i18n）；装饰复用 `CosmeticIcon` 内置 SVG（`owned` 决定已拥有/未拥有，无外链/图片请求）；空目录/空数据显示 0 与空态说明不编造；主内容仅「刷新」1 个按钮，只读无交易/赠送/领取入口；读取失败复用 `InlineError` + 重试。
- 「我的 → 通知设置」分类开关（`apps/web/src/components/NotificationPrefsSection.tsx`，受 `v11.notify_prefs`）：保留既有总开关（`PATCH /api/me/settings { notifyOptIn }`）；flag 关不渲染且零请求；flag 开 `GET /api/me/notification-prefs` 渲染 task/social/season/system 4 类开关；`PATCH /api/me/notification-prefs` 只传变化的 `taskEnabled`/`socialEnabled`/`seasonEnabled`（不传 `systemEnabled`）；乐观更新，成功 toast `notifyPrefs.saved`，失败回滚并 toast `errors.*`；在途锁 + 禁用防连点；系统类固定开启、置灰并显示 `notifyPrefs.systemLocked`；读取失败复用 `InlineError` + 重试。
- 全局 `ErrorBoundary`（`apps/web/src/components/ErrorBoundary.tsx`）：`role="alert"` 兜底界面 + 重试 + 返回首页，不白屏；`main.tsx` 包裹 `<App />`，`AppShell.tsx` `<main>` 内 `RouteErrorBoundary` 按路径 key 自动重置。
- i18n：web zh/en 补齐 `collection.*`、`notifyPrefs.*`，新增 `errorBoundary.*`，key 全量对齐、禁词 0 命中。
- 测试：`tests/web/v11-collection.test.tsx`（8）、`tests/web/v11-notify-prefs.test.tsx`（7）、`tests/web/error-boundary.test.tsx`（3）；浏览器验收脚本 `scripts/m5-f05-f06-f08-acceptance-browser.ts`（隔离 4010 + `artifacts/tmp-pglite-m5f3` + `/tmp/hash-m5f5-{web,admin}-dist`）。

### Changed
- `apps/web/src/components/ui/switch.tsx`：命中区域扩至 48×44（≥44px 触控目标），可见轨道仍为 48×28 胶囊（`::before` 绘制），视觉尺寸不变。

### Verification
- 定向 3 文件 **18 passed**；全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **88 文件 845 passed / 0 failed / 0 skipped**（HEAD 基线 820 + 本批 18 + 同工作区并行未提交 `tests/m5-dsh-v11.test.ts` 7 项）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；web/admin 临时构建到 `/tmp` 成功（web 新增懒加载 chunk `CollectionPage-*`），`apps/*/dist` 未被覆盖；隔离 4010 + 真实 Chrome headless **233/233 断言 PASS**（flag 关零入口零请求/直链未开放；`/collection` 四组计数与 API 逐项一致、只读无交易入口、空数据用户全 0；通知设置 4 类开关、系统类置灰、PATCH 仅传变化字段并持久化、失败回滚 + toast；`/season`、`/leaderboard`、`/collection` 浅/深色 390×844 对比度 ≥4.5、溢出 0、console error 0、标题/aria/焦点/触控 ≥44px；reduced-motion 内容可见；英文界面）；禁词扫描 `apps/web/src`、`apps/admin/src` 0 命中；证据 `docs/evidence/m5-f05-f06/`。
- 未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关；未改 `apps/api`、`database`、`packages/shared-types`；未部署、未 push。

## [Unreleased] — 2027-01-01 · M5 / V1.1 第二批前端：真实榜单页 + 今日精选卡片（M5-F03 / M5-F04，未部署，flag 默认关闭）

### Added
- 真实榜单页 `/leaderboard`（`apps/web/src/pages/LeaderboardPage.tsx`，`React.lazy`，受 `v11.leaderboard`）：flag 关直链显示「该功能暂未开放」且零业务请求；好友/团队滑动分段（`role=tablist/tab`，按 scope 请求 `GET /api/leaderboard?scope=friends|team`）；我的排名固定条（真实 `me.rank`/`me.score`/`total`，50 名外也显示 `#rank`，`tabular-nums`）；Top 列表（前 3 名 gold/warm/cool 渐变名次圆片 + 其余中性、`displayName` 直接展示、分数 `tabular-nums`、本人高亮与「我」徽章）；空列表「暂无排名数据」；未 opt-in（`me.optIn === false`）隐私引导卡 + 开关（`PATCH /api/me/privacy` 严格 `{ leaderboardOptIn: boolean }`，在途锁防双击，成功 toast 后重新拉取当前 scope 榜单，`PRIVACY_UPDATE_INVALID` 等错误码映射且开关不变）；仅自己时好友榜「去邀请好友」引导（`/share`）、团队榜「去团队挑战」引导（`/team`）；周期 `periodStart/periodEnd` 按 UTC+7 展示 + 口径说明「仅统计真实获得的 XP，不含管理员调整，不发放任何奖励」；`LEADERBOARD_SCOPE_INVALID`/`FEATURE_DISABLED` 用 `InlineError` + 重试。`HomePage`（`home-leaderboard-link`）与 `MePage`（`me-link-leaderboard`）入口按 `v11.leaderboard` 显隐。
- 「今日精选」卡片（`apps/web/src/components/FeaturedTodayCard.tsx` + `apps/web/src/lib/gameMeta.ts`，受 `v11.featured`）：大厅游戏列表上方（`GamesPage`，`featured-card`）与首页快捷入口区（`HomePage`，`home-featured-card`）；玩法图标/名称（`games.<code>.name`）+ 固定奖励 `+bonusHp HP · +bonusXp XP`（数值来自响应）+ `completedToday` 已完成勾；`gameCode === null` 或请求失败整卡不渲染（无假入口）；flag 关零请求零入口；整卡 `Link` → `/games/:code`（玩法页逻辑不变）；监听 `POINTS_CHANGED_EVENT` 刷新 `GET /api/featured/today`。`GAME_META` 从 `GamesPage.tsx` 抽到 `lib/gameMeta.ts` 共用（视觉不变）。
- i18n：web zh/en 扩展 `leaderboard.*` 与 `featured.reward`，key 全量对齐、禁词 0 命中。
- 测试：`tests/web/v11-leaderboard.test.tsx`（15）、`tests/web/v11-featured.test.tsx`（9）；浏览器验收脚本 `scripts/m5-f03-f04-acceptance-browser.ts`（隔离 4010 + `artifacts/tmp-pglite-m5f3`）。

### Verification
- 全量 `pnpm_config_verify_deps_before_run=false pnpm test`：**84 文件 820 passed / 0 failed / 0 skipped**（既有 776 基线 + 本批 24 + 并行已提交 M5-B08/B09/B11 的 20 项）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；`pnpm_config_verify_deps_before_run=false pnpm build` 成功（新增懒加载 chunk `LeaderboardPage` / `FeaturedTodayCard`）且 `apps/*/dist` 已从 `artifacts/tmp-dist-backup` 还原（90 文件 sha256 一致）；隔离 4010 + 真实 Chrome headless **116/116 断言 PASS**（浅/深色 390×844 无溢出、console error 0、禁词 0；真实好友/对局 XP；隐私开关 PATCH 回读与未 opt-in 不泄露；团队引导；精选卡片位置/已完成勾/点击进玩法页；英文界面）；禁词扫描 `apps/web/src`、`apps/admin/src` 0 命中；证据 `docs/evidence/m5-f03-f04/`。
- 未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关；未改 `apps/api`、`database`、`packages/shared-types`；未部署、未 push。

## [Unreleased] — 2027-01-01 · M5 / V1.1 可选后端：游戏工厂白名单模板 `range_split_multi`（M5-B11，未部署，默认停用）

### Added
- 迁移 `database/migrations/0022_v11_factory_template.sql`（幂等、只追加）：仅放宽 `game_factory_drafts_template_chk` 枚举，追加 `range_split_multi`；无新表/列/索引/flag/种子。
- 白名单模板 `range_split_multi`（`range_split` 多区间变体，`apps/api/src/services/factory.ts`）：`options`（2–16 唯一令牌）+ `ranges`（2–32 段 `{ start, end, option }`，半开区间 `[start, end)` 须无重叠无空隙精确覆盖 `[0,10000)`，同一 option 可跨多个互不相交区间）；zod `.strict()`（含每段对象）拒绝权重/概率/赔率/押注/脚本/原型污染/多余字段（400 `FACTORY_CONFIG_INVALID`）；1000 样本模拟 + 全量 0–9999 可达性；`factoryOutcomeFor(spec, roll)` 纯函数求值；`SIMULATION_SAMPLES` 导出；草稿/快照 `templateParams.ranges` 按 `start` 升序规范化；既有 4 种模板口径零变化。
- `packages/shared-types`：`FACTORY_TEMPLATE_TYPES` 追加 `range_split_multi`（第 5 位），新增 `FactoryRangeSplitMultiSegment` / `FactoryRangeSplitMultiParams` 并纳入 `FactoryTemplateParams`。
- 后台 `/admin/factory`：模板标签新增「多区间分割」与结构化区间输入（`parseFactoryRanges` 解析 `start-end:option` 文本，无脚本输入框），提交标准 `ranges` 数组。
- 测试：`tests/m5-factory.test.ts`（6 项）。

### Changed
- `tests/features-api.test.ts`：迁移计数 22→23，`0022` 纳入重复执行幂等验证；`tests/m5-seasons.test.ts`：迁移计数 23（同步共享基线，未删除或放宽既有断言）。
- `apps/api/src/services/factory.ts`：抽出纯函数 `factoryOutcomeFor` 供校验模拟与离线复算复用，新增 `range_split_multi` 解析/语义校验/规范化。
- 文档：`docs/API_SPEC.md`（M5 可选后端契约）、`docs/TASKS.md`（M5-B11 行）、`docs/DECISIONS.md`（D-78）、`docs/DATABASE.md`（0022）、`docs/PROGRESS.md`。

### Verification
- 定向 `tests/m5-factory.test.ts` + `tests/v10-factory.test.ts` + `tests/features-api.test.ts` + `tests/m5-seasons.test.ts` → 4 文件 **31 passed**；后台 `tests/admin/v10-factory.test.tsx` + `tests/admin/v10-nav.test.tsx` → 2 文件 **11 passed**。
- 全量 `pnpm_config_verify_deps_before_run=false pnpm test`：**84 文件 820 passed / 0 failed / 0 skipped**（含本批 6 项与并行 Agent 02 未提交的前端测试）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。
- 仅内存 PGlite 验证；未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关；未部署、未 push。

## [Unreleased] — 2027-01-01 · M5 / V1.1 第三批后端：收藏聚合 + 通知分类偏好（M5-B08/B09，未部署，flag 默认关闭）

### Added
- 收藏聚合 API（受 `v11.collection`）：`GET /api/collection`（`apps/api/src/services/collection.ts`、`routes/collection.ts`）。只读聚合本人真实事实：成就 `achievement_definitions(enabled)` ∩ `user_achievements.unlocked_at`（按 `sort_order, code`）；装饰 `cosmetic_items(enabled)`（`avatar/frame/badge`）∩ `user_cosmetics`；闯关 `stage_definitions(enabled)` 数与 `user_stage_progress.cleared_at`；赛季 `user_season_claims` 计数。空数据计数 0 / 空目录 `[]`；无写入口、不写库不发奖励；响应零 `telegramId`/`username`/`userId`；未登录 401、flag 关 403 `FEATURE_DISABLED`、管理员/viewer token 401。
- 通知分类偏好 API（受 `v11.notify_prefs`）：`GET/PATCH /api/me/notification-prefs`（`apps/api/src/services/notification-prefs.ts`、`routes/notification-prefs.ts`）。默认全 `true`；PATCH zod `.strict()` 仅 `taskEnabled/socialEnabled/seasonEnabled` 且至少 1 字段，空 body / 多余字段 / 携带 `systemEnabled` / 非布尔 → 400 `VALIDATION_ERROR`；`systemEnabled` 恒 `true` 不可关（DB `CHECK (system_enabled = true)` 兜底）；同事务写 `user_notification_prefs` 与 `audit_logs`（`notification_prefs_updated`，meta 仅 4 布尔）；`meNotificationPrefs` 限流 30/min（按用户）。
- 站内通知分类过滤：`isNotificationAllowed(db, userId, type)` 接入 `duels.ts`（`duel_invite`→social）、`invite.ts`（`friend_joined`→social）、`achievements.ts`（`achievement_unlocked`→task）、`rewards.ts`（`reward_redeemed`→task）；`system`/`support_reply`/`campaign_notice`/`risk_notice` 归 system 固定放行；`season*`/`featured*` 前缀预留归 season；flag 关时不过滤；既有 `notify_opt_in` 语义与豁免不变；不新增通知 `type` 与 Bot 私信。
- 测试：`tests/m5-collection.test.ts`（5 项）、`tests/m5-notify-prefs.test.ts`（9 项）。

### Changed
- `apps/api/src/app.ts`：注册 `registerCollectionRoutes`、`registerNotificationPrefsRoutes`。
- `apps/api/src/lib/route-rate-limits.ts`：新增 `meNotificationPrefs`（30/min）。
- `apps/api/src/services/{duels,invite,achievements,rewards}.ts`：通知创建前按分类偏好过滤（flag 默认关闭，既有行为不变）。
- 无新增迁移（复用 `0021_v11_retention.sql` 的 `user_notification_prefs`）、无 `packages/shared-types` 改动、无新增错误码。
- 文档：`docs/API_SPEC.md`（M5 第三批接口/口径/Agent 02 交接）、`docs/TASKS.md`（M5-B08/B09 行）、`docs/DECISIONS.md`（D-76/D-77）、`docs/PROGRESS.md`。

### Verification
- 定向 `tests/m5-collection.test.ts` + `tests/m5-notify-prefs.test.ts` → 2 文件 **14 passed**（5 + 9）；相关回归 15 文件 **134 passed**。
- 全量 `pnpm_config_verify_deps_before_run=false pnpm test`：**83 文件 813 passed / 0 failed / 0 skipped**（基线 776 + 本批 14 + 并行 Agent 02 未提交的前端测试 23；本批首次全量 81 文件 790 passed）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 最终退出 0（含 apps/api、packages、apps/web、apps/admin、根 tsconfig）。
- 仅内存 PGlite 验证；未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关（23/23 保持）；未部署、未 push。

## [Unreleased] — 2027-01-01 · M5 / V1.1 第一批前端：免费赛季页 + 后台赛季管理 + 7 日连签日历（M5-F01 / M5-F02，未部署，flag 默认关闭）

### Added
- Mini App 赛季页 `/season`（`apps/web/src/pages/SeasonPage.tsx`，`React.lazy`，受 `v11.seasons`）：flag 关显示「该功能暂未开放」且零业务请求；赛季头（名称/状态徽章/UTC+7 时间范围/`endsAt - serverTime` 倒计时/顶部真实 HP·XP）、进度卡（已完成 `done/total` + 已领合计）、任务列表（进度条 `progress/target` + 奖励胶囊 `+rewardHp HP · +rewardXp XP` + 未达标/已达标/可领取/已领取）、空态「暂无进行中的赛季」+ `GET /api/seasons/me` 历史只读、已结束/未开始只读；领取 `POST /api/seasons/:code/claim` body 严格 `{ taskCode }`（API_SPEC `.strict()`；在途锁防双击、成功用响应 `points` 刷新顶部 HP/XP、回填行与汇总、派发 `POINTS_CHANGED_EVENT`、错误码 `SEASON_*`/`FEATURE_DISABLED` 文案映射并回读）。`apps/web/src/lib/v11.ts`（UTC+7 格式化、倒计时、服务端时钟偏移、日历算法、进度统计）、`HomePage` 入口（`home-season-link`）与 `MePage` 入口（`me-link-season`）按 `v11.seasons` 显隐。
- 7 日连签（`apps/web/src/components/StreakCapsule.tsx`，受 `v11.streak`）：首页成长卡下方连签胶囊（`Flame` 图标 +「已连续签到 N 天」）+ 底部 Sheet 7 日日历（已领/今日可领/未来三态文字 + `data-state`、每格基础奖励来自 `/api/tasks` 的 `daily_signin`、第 7 日额外 +3 HP / +6 XP 标注、断签与新一轮提示）；领取复用 `POST /api/tasks/daily_signin/claim`，`bonusGranted=true` 在既有 toast 后补充额外奖励、断签回 1 提示「连签已重置」、刷新 `GET /api/streak` 与 `POINTS_CHANGED_EVENT`；flag 关不渲染胶囊/日历、不请求、既有签到 UI 不变。
- 后台赛季管理页 `/admin/seasons`（`apps/admin/src/pages/SeasonsPage.tsx` + `apps/admin/src/lib/v11.ts`，`React.lazy`，受 `v11.seasons`；`AdminLayout` 导航按 flag 显隐）：状态筛选/分页列表、真实统计（参与人数/领取次数/已发 HP·XP）、UTC+7 起止时间展示、结构化新建/编辑草稿（UTC+7 `datetime-local` → ISO 8601；本地校验任务 1–10、目标 1–100、HP 1–20、XP 1–40、时长 3–60 天）、发布/结束二次确认、`SEASON_OVERLAP` / `SEASON_INVALID_STATE` / `SEASON_ALREADY_EXISTS` 等文案映射并回读；`super_admin`/`operator` 可写，`viewer` 只读零写。
- 功能开关：`apps/web/src/lib/features.ts` `FEATURE_KEYS` 增加 `v11.seasons`、`v11.streak`、`v11.leaderboard`、`v11.featured`、`v11.collection`、`v11.notify_prefs`（默认关闭）。
- i18n：web zh/en 扩展 `seasons.*` / `streak.*`（倒计时、只读提示、7 条任务名与说明、日历三态、额外奖励、断签/新一轮提示、规则、最长连续等），key 全量对齐、禁词 0 命中。
- 测试：`tests/web/v11-seasons.test.tsx`（16）、`tests/web/v11-streak.test.tsx`（15）、`tests/admin/v11-seasons.test.tsx`（13）、`tests/admin/v11-seasons-nav.test.tsx`（3）；浏览器验收脚本 `scripts/m5-f01-f02-acceptance-browser.ts`（隔离 4010）。

### Verification
- 全量 `pnpm_config_verify_deps_before_run=false pnpm test`：**79 文件 776 passed / 0 failed / 0 skipped**（M5-B01..B04 基线 713 + 本批前端新增 47 + 并行已提交 M5-B05..B07 的 16 项）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；`pnpm_config_verify_deps_before_run=false pnpm build` 成功且 `apps/*/dist` 已从 `artifacts/tmp-dist-backup` 还原（90 文件 sha256 一致）；隔离 4010 + 真实 Chrome headless **120/120 断言 PASS**（浅/深色 390×844 无溢出、console error 0、禁词 0，后台 1440）；禁词扫描 `apps/web/src`、`apps/admin/src` 0 命中；证据 `docs/evidence/m5-f01-f02/`。
- 未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关；未改 `apps/api`、`database`、`packages`；未部署、未 push。

## [Unreleased] — 2027-01-01 · M5 / V1.1 第二批后端：真实榜单 + 隐私设置 + 今日精选（M5-B05..B07，未部署，flag 默认关闭）

### Added
- 榜单聚合 API（受 `v11.leaderboard`）：`GET /api/leaderboard?scope=friends|team`（`apps/api/src/services/leaderboard.ts`、`routes/leaderboard.ts`）。周榜（`Asia/Phnom_Penh` 周一 00:00 切周）；分数 = 本周 `point_ledger` 中 `currency='XP' AND delta>0 AND reason<>'admin_adjust'` 的 `SUM(delta)`；`friends` = `invite_bindings.inviter_id=我` 的好友 + 我，`team` = 同队成员 + 我（未入队仅我）；可见集合 = 范围 ∩ opt-in ∪ 我（未 opt-in 用户不出现在他人结果，本人始终可见自己）；Top50 + `me.rank`（50 名外仍给名次）+ `total`；并列按本周计入分数的最早入账时间（`MIN(created_at)`）、再按 `userId` 升序；展示名 `nickname` → 名+姓 → `玩家`；响应零 `telegramId`/`username`；只读无任何奖励；未知/缺失/多余参数 400 `LEADERBOARD_SCOPE_INVALID`；60s 进程内短缓存（隐私变更整体清空）；`leaderboard` 限流 60/min（按用户）。
- 隐私设置 API（受 `v11.leaderboard`）：`GET/PATCH /api/me/privacy`，`leaderboard_opt_in` 默认 `false`；PATCH body zod `.strict()` 仅 `{ leaderboardOptIn: boolean }`，非法/多余/缺失字段 400 `PRIVACY_UPDATE_INVALID`；同事务写 `user_privacy_settings` 与 `audit_logs`（`privacy_updated`，meta 仅 `{ leaderboardOptIn }`）；未登录 401；`mePrivacy` 限流 30/min（按用户）。
- 今日精选 API（受 `v11.featured`）：`GET /api/featured/today` 返回 `{ date, gameCode, bonusHp: 1, bonusXp: 2, completedToday }`（`apps/api/src/services/featured.ts`、`routes/featured.ts`）。`sha256("featured:<date>")` 首字节对可玩玩法数取模确定性轮换（`GAME_CODES` ∩ `game_modules.enabled` ∩ 玩法 flag，按 `sort_order, code` 排序）；无可用玩法 200 `{ gameCode: null, completedToday: false }`；在 `games.play` 既有结算事务内、`handleGameRoundCompletedTx` 之后调用 `applyFeaturedBonusTx`，当日首次结算精选玩法后置固定 `+1 HP / +2 XP`（幂等键 `featured:<date>:<uid>:HP|XP`，reason `featured_bonus`，refType `featured`，refId date），重复/并发仅 1 次；不改 `game-engine`、`game_complete` 日限与 `play` 响应字段 `{ round, nextCommitment }`。
- 测试：`tests/m5-leaderboard.test.ts`（10 项）、`tests/m5-featured.test.ts`（6 项）。

### Changed
- `apps/api/src/app.ts`：注册 `registerLeaderboardRoutes`、`registerFeaturedRoutes`。
- `apps/api/src/lib/route-rate-limits.ts`：新增 `leaderboard`（60/min）、`mePrivacy`（30/min）。
- `apps/api/src/services/games.ts`：`play` 结算事务内追加 `applyFeaturedBonusTx`（flag 默认关闭，不影响既有行为）。
- 无新增迁移（复用 `0021_v11_retention.sql` 的 `user_privacy_settings` 与 `point_ledger_user_currency_created_idx`）、无 `packages/shared-types` 改动（M5-B02 已提供 DTO / `API_PATHS` / 错误码）。
- 文档：`docs/TASKS.md`（M5-B05..B07 行）、`docs/API_SPEC.md`（M5 第二批接口/口径/Agent 02 交接）、`docs/DECISIONS.md`（D-73..D-75）、`docs/PROGRESS.md`。

### Verification
- 定向 `tests/m5-leaderboard.test.ts` + `tests/m5-featured.test.ts` → 2 文件 **16 passed**（10 + 6）；相关回归 9 文件 **90 passed**。
- 全量 `pnpm_config_verify_deps_before_run=false pnpm test`：**77 文件 759 passed / 0 failed / 0 skipped**（含本批 16 项与另一 chat 并行未提交的前端测试）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。
- 仅内存 PGlite 验证；未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关（23/23 保持）；未部署、未 push。

## [Unreleased] — 2027-01-01 · M5 / V1.1 第一批后端：免费赛季 + 7 日连签共用基础（M5-B01..B04，未部署，flag 默认关闭）

### Added
- 迁移 `database/migrations/0021_v11_retention.sql`（幂等、只追加）：`seasons`、`season_tasks`、`user_season_claims`（只追加触发器 `user_season_claims_immutable`）、`user_streaks`、`user_privacy_settings`、`user_notification_prefs`；索引 `point_ledger_user_currency_created_idx (user_id, currency, created_at)`、`user_season_claims_season_idx`、`seasons_single_active_uq`；种子 6 个 `v11.*` flag（全部 `enabled=false`、`requires_approval=false`）+ 示例免费赛季 `v11_s1_free`（draft，14 天，UTC+7 周一 00:00 对齐）+ 7 条赛季任务（合计 25 HP / 50 XP）。Drizzle 映射/行类型同步 `database/src/schema.ts`。
- `packages/shared-types`：`V11_FEATURE_FLAGS`、`SEASON_STATUSES/EFFECTIVE_STATUSES/METRICS/LIMITS`、`SEASON_CODE_REGEX`/`SEASON_TASK_CODE_REGEX`、`STREAK_CYCLE_DAYS`/`STREAK_BONUS`、`LEADERBOARD_SCOPES`、`FEATURED_BONUS`、`NOTIFICATION_PREF_CATEGORIES`；赛季/连签/隐私/榜单/精选/收藏/通知偏好 DTO；`API_PATHS` 13 条（`/api/seasons/current|me`、`/api/seasons/:code/claim`、`/api/streak`、`/api/admin/seasons*` 及 M5.2/M5.3 预留路径）；`ERROR_CODES` 新增 `SEASON_NOT_FOUND`、`SEASON_ENDED`、`SEASON_OVERLAP`、`SEASON_TASK_NOT_FOUND`、`SEASON_TASK_NOT_COMPLETED`、`SEASON_ALREADY_CLAIMED`、`SEASON_ALREADY_EXISTS`、`SEASON_INVALID_STATE`、`LEADERBOARD_SCOPE_INVALID`、`PRIVACY_UPDATE_INVALID`、`FEATURED_UNAVAILABLE`；`ClaimTaskResponse` 追加可选 `streak`。
- 免费赛季 API（受 `v11.seasons`）：`GET /api/seasons/current`（当前/最近赛季 + 任务 + 只读派生进度 + 已领状态，无可见赛季 `{ season: null, tasks: [] }`）、`GET /api/seasons/me`（参与过的赛季摘要 + 已领合计）、`POST /api/seasons/:code/claim`（事务 + users 行锁 + 只追加 claims + 幂等账本 `season:<code>:<task>:<uid>:HP|XP`；并发仅 1 次成功；重复 409 `SEASON_ALREADY_CLAIMED`；未达标 409 `SEASON_TASK_NOT_COMPLETED`；窗口外/未开始 403 `SEASON_ENDED`；未知 404；`seasonClaim` 限流 60/min）。
- 管理端赛季管理（受 `v11.seasons`，M5-B10 随本批落地）：`GET/POST /api/admin/seasons`、`PATCH /api/admin/seasons/:id`、`POST .../:id/publish`、`POST .../:id/end`；`.strict()` + 上限校验（任务 1–10、target 1–100、reward 1–20 / 1–40、时长 3–60 天）；唯一 active → 409 `SEASON_OVERLAP`；写仅 `super_admin`/`operator`（`viewer` 先写 `admin.season.write_denied` 审计再 403 `ADMIN_FORBIDDEN`）；成功审计 `admin.season.created/updated/published/ended`；真实统计 `participantCount/claimCount/grantedHp/grantedXp`；无修改用户积分/账本/单局结果接口。
- 7 日连签（受 `v11.streak`）：`GET /api/streak` 只读返回 `{ currentStreak, longestStreak, cycleDay, claimedToday, lastClaimDate, nextBonusDay: 7 }`；既有 `POST /api/tasks/daily_signin/claim` 同事务推进 `user_streaks`，第 7/14… 日额外 +3 HP / +6 XP（幂等键 `streak7:<cycle_start_date>:<uid>:HP|XP`，reason `streak_bonus`），响应增量追加 `streak: { currentStreak, cycleDay, bonusGranted, bonusHp, bonusXp }`；关闭 flag 时响应与 V1.0 完全一致且不写 `user_streaks`；断签重置为 1、`longestStreak` 只增不减。
- i18n 底座：web zh/en 新增 11 个错误码文案与 `seasons/streak/leaderboard/featured/collection/notifyPrefs` 命名空间；admin `errors.ts`、`features-i18n.ts`（6 个 v11 开关名）、`labels.ts`（赛季审计动作）同步。
- 测试：`tests/m5-seasons.test.ts`（7 项）、`tests/m5-streak.test.ts`（6 项）。

### Changed
- `tests/features-api.test.ts`：迁移计数 21→22、flag 数 23→29、新增 `v11.*` 开关期望与 0021 重复执行；`tests/v10-duel.test.ts`：flag 列表长度 23→29（同步共享基线，未删除或放宽既有断言）。
- `apps/api/src/errors.ts`：`mapDbError` 映射 `user_season_claims_immutable`、`seasons_single_active_uq`、`seasons_code_uq`。
- `apps/api/src/services/points.ts`：导出 `ensurePointAccountTx`/`getTodayEarned`/`buildPointsMe` 供赛季/连签复用；`claimTask` 在 `v11.streak` 开启时同事务推进连签。
- 文档：`docs/TASKS.md`（M5-B01..B04 行）、`docs/API_SPEC.md`（M5 接口/错误码/Agent 02 交接）、`docs/DATABASE.md`（0021）、`docs/ARCHITECTURE.md`、`docs/DECISIONS.md`（D-67..D-72）、`docs/PROGRESS.md`。

### Verification
- `pnpm_config_verify_deps_before_run=false pnpm test`：**73 文件 713 passed / 0 failed / 0 skipped**（基线 700 + 新 13）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。
- 仅内存 PGlite 验证；未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关（23/23 保持）；未部署、未 push。

## [Unreleased] — 2027-01-01 · Design v2「Aurora」深度 UI 重设计（色彩/版式/动效）并部署内测站

### Added
- 设计令牌 v2（`apps/web/src/index.css`）：品牌渐变 `--grad-brand`（indigo→violet→deep teal）/ `--grad-primary`（主 CTA）/ `--grad-cool|warm|gold|success`（图标块）/ `--grad-bar` / `--grad-text`（深色可读）；语义色 `info` 及明暗两套语义值；浅色 `#f4f5fb/#fff/#eceef6` 与深色 `#070812/#12141f/#1c1f30` 中性表面、`--surface-2`、`--glass-bg`、`--shadow-card/float`；工具类 `bg-grad-*`、`text-grad-brand`、`hero-card`、`glass-bar`、`ambient-bg`、`page-enter`、`stagger-item`、`ring-progress`。
- 组件 `ui/animated-number.tsx`（HP/XP/统计值变化 280ms rAF 滚动计数，首帧真实值，jsdom/reduced-motion 直接终值）与 `ui/progress-ring.tsx`（SVG 渐变进度圆环，仅装饰，语义进度仍由原生 `<progress>` 承担）。
- i18n `games.newBadge` / `games.hotBadge`（新 / New、热门 / Hot，zh/en 对齐）；未删除既有 key。
- `scripts/design-v2-acceptance-browser.ts`：隔离 4011 + 临时 PGlite + 真实 Chrome 390×844 浅色/深色 13 路由验收（溢出/console/对比度/关键元素/设计令牌）。
- `docs/evidence/design-v2/`：`browser-results.json`、`browser-report.txt`、`deploy-verification.txt` 与 6 张截图（`home/games/duel/chest-light-390.png`、`home/me-dark-390.png`）。
- 验收扩展（收尾）：`scripts/design-v2-acceptance-browser.ts` 增至 21 条路由（新增 `/notifications`、`/games/history`、`/achievements`、`/rewards`、`/campaigns`、`/feedback`、`/support`、`/share`），新增截图 `games-dark-390.png`、`points-dark-390.png`、`puzzles-light-390.png`、`tasks-light-390.png`（共 10 张）。

### Changed
- 深度版式：`PageHeader` 30px/700 + 品牌渐变短横线；首页渐变成长卡 + 渐变进度环 + 快捷入口磁贴 + 渐变头像环身份卡；游戏大厅每款游戏独立图标/渐变条/状态与新·热门角标 + 滑动分段控件 + 同构 V1.0 入口行；积分明细/任务/好友/通知/我的-更多功能统一分组行；底部 Tab Dock 毛玻璃 + 滑动选中胶囊；顶部毛玻璃栏 + 渐变 BrandMark + 环境光晕；Button/Card/Badge/Dialog/Toast/Input/Switch/Skeleton/Avatar/EmptyState/QrImage/HomeEntryCard/InviteStatsCards/InviterBanner/FriendRow/NotificationRow 同步升级。
- 动效：页面切场 220ms、stagger 45ms、按压 scale 0.97、进度环 700ms、Sheet/Toast 弹簧近似；仅 transform/opacity，无新增依赖，`prefers-reduced-motion` 全量降级。
- `docs/DESIGN_SYSTEM.md`：升级为 v2「Aurora」规范（色彩系统/排版阶梯/组件规范/动效故事板/自检清单）。
- 内测站（`127.0.0.1:4000` / `https://www.hashtoy.shop`）重新构建并仅重启 4000 API：web `assets/index-BHksyKkP.js`（485.86 kB / gzip 157.41 kB）与 `assets/index-CQ5JQAkf.css`（68.27 kB / gzip 11.96 kB），原 `index-BFuk4Y-E.js` / `index-D6Ut7Q2S.css`；admin 未变；新 API wrapper 73287 / listener 73328。
- 备份至 `.runtime/backups/`：`dist-pre-designv2-20270101-040941.tar.gz`、`pglite-pre-designv2-20270101-040941.tar.gz`、`git-commit-pre-designv2-20270101-040941.txt`；bot / cloudflared / `.env` / `.pglite` / 线上开关未动。
- 收尾：`apps/admin/src/index.css` 令牌同步 Aurora v2（主色 indigo `#4f46e5`/`#818cf8`、背景 `#f4f5fb`/`#070812`、卡片 `#fff`/`#12141f`、语义色 + `info`、`--grad-primary` 渐变、`font-bold` 700）；内测站重新部署，admin 资产更新为 `assets/index-DpKOY4xn.js` / `index-C24IQu5X.css`（web 不变），备份 `*-pre-designv2b-20270101-074223.tar.gz`，新 API wrapper 54125 / listener 54192；公网 `/admin/` 200、`/admin/assets/*` 均 200。

### Verification
- `pnpm test`：**71 文件 700 passed / 0 failed / 0 skipped**；`pnpm typecheck` 退出 0；`pnpm build` 成功。
- 隔离 390×844 真实 Chrome 浅/深色：21 条路由 × 2 主题 **2/2 组、326 断言 PASS**（初版 13 路由 230 断言，收尾扩展 8 条次级路由；横向溢出 0、console error 0、正文/辅助对比度 ≥4.5、成长卡与主 CTA 渐变、Tab 4 项、rhinoxcoin 外链卡片样式一致且位于游戏大厅下方）；禁词 web/admin 0 命中。
- 公网 `https://www.hashtoy.shop/` 引用新资产且 JS/CSS/懒加载 chunk 均 200；公网 `/api/health` 200、`/api/status` 200（version 1.0.0、stage M4 / V1.0、tests 700/700、flags 23、schema 0020、pglite healthy、telegram live）；新 API 进程 0 error / 0 5xx。未 push。

## [1.0.0] — 2027-01-01 · 版本号 0.2.0 → 1.0.0（创始人同意）

### Changed
- `packages/shared-types/src/index.ts`：`APP_VERSION` `0.2.0` → `1.0.0`（`CURRENT_STAGE='M4 / V1.0'` 不变）；`/api/status`、`/api/dsh/status`、Me 页与登录页版本显示同步为 `v1.0.0`。
- 10 个 `package.json`（根、`apps/api`、`apps/bot`、`apps/web`、`apps/admin`、`database`、`packages/shared-types`、`packages/game-engine`、`packages/point-engine`、`packages/achievement-engine`）`version` 升至 `1.0.0`。
- 测试断言与验收脚本预期值同步：`tests/admin-system.test.ts`、`tests/v10-dsh.test.ts`、`tests/web/web-app.test.tsx`、`scripts/ops-f08-acceptance-browser.ts`（未删除/放宽任何测试）。
- 文档同步：`docs/API_SPEC.md` 示例、`docs/PROJECT_MASTER.md`、`docs/ROADMAP.md`、`docs/TASKS.md`、`docs/V1_LAUNCH_APPLICATION.md`、`docs/RISKS.md` R-24、`docs/M4_A07_ACCEPTANCE.md`、`docs/DECISIONS.md` D-66。

### Verification
- `pnpm_config_verify_deps_before_run=false pnpm test`：71 文件 700 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0。
- 仅版本常量/package.json/测试预期/文档变更；无接口、依赖、迁移或数据库改动。

### Deployed（OPS-F09 · 2027-01-01 03:59）
- 受控部署至内测站（`127.0.0.1:4000` / `https://www.hashtoy.shop`）：干净 worktree 从 `5c9cc0c` 构建，仅替换 dist 并重启 API（wrapper 12525 / listener 12564），bot 与 cloudflared 未动、未改 `.env` 与线上 flag；web 新主包 `index-BFuk4Y-E.js`（CSS 与 admin 哈希未变）。
- 验证：本地与公网 `/api/health` 200 `version=1.0.0`；`/api/status` `version=1.0.0` / `stage=M4 / V1.0` / schema `0020` / flags 23 / tests 700/700；公网首页 Chrome 渲染「HASH PLAY · v1.0.0」；运行实例启动后 58 行日志 0 error / 0 5xx；证据 `docs/evidence/ops-f09/deploy-verification.txt`。未 push。

## [Unreleased] — 2027-01-01 · M4-A07 V1.0 完整交付验收（非真机 PASS / 真机 BLOCKED）+ M3 A09 汇总

### Added
- `docs/M4_A07_ACCEPTANCE.md`：逐项验收结论（回归、红线复核、文档完整性、申请书、回滚方案 PASS；Telegram iOS/Android 真机端到端 BLOCKED，无设备通道、真机执行 0 项）。
- `docs/V1_LAUNCH_APPLICATION.md`：呈创始人的 V1.0 上线申请书（做了什么、测试数字、访问方式、已知风险、待批准事项、尚欠事项）。
- `docs/evidence/m4-a07/{regression.txt,banned-words-scan.txt,redline-scan.txt}`。

### Changed
- `docs/M3_ACCEPTANCE.md`：追加「A09 验收汇总」（A07 PASS / A08 BLOCKED / A09 DONE）。
- `docs/TASKS.md`：A09 → DONE；M4-A07 →「部分通过：非真机部分 PASS，真机端到端 BLOCKED（无设备通道）」；M4-A05 保持 TODO 并注明依赖 M4-B20/B21/F11 与需创始人书面批准；A08 保持 BLOCKED；顶部快照同步。
- `docs/ROADMAP.md` 当前快照、`docs/PROJECT_MASTER.md` 当前阶段、`docs/ACCEPTANCE.md` 版本说明同步（仅文档，未改代码/版本号）。
- `docs/RISKS.md`：新增 R-23（真机端到端未验收，高·正式上线阻塞）、R-24（版本号 `0.2.0` 与 `M4 / V1.0` 及部分文档口径不一致，低）、R-25（内测站 23/23 flag 全开与正式默认值未区分，中）。

### Verification
- `pnpm test`：**71 文件 700 passed / 0 failed / 0 skipped**（89.68s）；`pnpm typecheck` 退出 0；web/admin `/tmp` 构建成功（484.33 kB / 348.80 kB，无 >500 kB 警告），线上 `dist` 未变。
- 红线：禁词 web/admin 0、api 仅队名黑名单 1 行；无支付/广告 SDK；后台无单局结果操控接口；HP 不可交易；telegramId 管理端脱敏/好友不含；桌面 dist/日志/文档/git 密钥扫描 0 命中；`.env` 未跟踪（0600）。
- 线上只读：`/api/status` stage `M4 / V1.0`、schema `0020`、featureFlagsEnabled 23、tests 700/700；公网 health/home/admin 200；8 个新端点匿名 401。未触碰线上环境，未 push。

## [Unreleased] — 2027-01-01 · OPS-F08：内测站升级最新 main、开启宝箱池与 4 个 V1.0 开关、390×844 浏览器验收

### Changed
- 内测站（`127.0.0.1:4000` / `https://www.hashtoy.shop`）从 `main` @ `99636b7` 重新构建并仅重启 4000 API：web `assets/index-DKoyJA3m.js` / `assets/index-D6Ut7Q2S.css`（原 `index-7ieqFVRv.js`）、admin `assets/index-BGRfQryP.js` / `assets/index-Bc306ciR.css`；`/api/status` 返回 `stage="M4 / V1.0"`、schema `0020_v10_game_factory.sql`、tests 700/700、`featureFlagsEnabled=23`。
- 通过管理员 API 逐项开启：宝箱池 `explore_basic`、`explore_frame`（开启前确认 `lootTable` 概率合计 100）；功能开关 `v10.support`、`v10.risk`、`v10.factory`、`v10.dsh_status`（`requiresApproval=false`）。复核 23/23 flag `enabled=true`。
- 备份至 `.runtime/backups/`：`dist-pre-opsf08-20270101-032559.tar.gz`、`pglite-pre-opsf08-20270101-032559.tar.gz`、`git-commit-pre-opsf08-20270101-032559.txt`；仅停旧 API 进程链，bot 与 cloudflared 未动，未改 `.env`。

### Added
- `scripts/ops-f08-acceptance-browser.ts`：隔离 4010 + `artifacts/tmp-pglite-opsf08` + `/tmp` 最新 main 构建的真实 Chrome headless 390×844 验收脚本。
- `docs/evidence/ops-f08/`：`browser-results.json`、`browser-report.txt`、4 张 390×844 截图（`home` / `games` / `duel` / `chest`-light-390.png）。
- `docs/TASKS.md`：OPS-F08 状态改为 DONE（含证据）；顶部快照同步。

### Verification
- 匿名访问 `/api/chests`、`/api/chests/commitment`、`/api/teams/me`、`/api/stages`、`/api/duels/me`、`/api/support/faq`、`/api/support/tickets` 及对应管理端接口均 401（非 404）；`/api/dsh/status` 无凭据 401 `DSH_UNAUTHORIZED`。
- 公网 `https://www.hashtoy.shop/api/health` 200、`/` 200、`/admin/` 200，首页引用新资产 `index-DKoyJA3m.js` / `index-D6Ut7Q2S.css` 且均 200；重启后新增 API 日志 0 error / 0 5xx。
- 隔离 390×844 真实 Chrome：11 条路由（`/`、`/games`、`/games/hash-racing`、`/puzzles`、`/duel`、`/team`、`/stages`、`/chest`、`/points`、`/tasks`、`/me`）**1/1 组、88 断言 PASS**；横向溢出 0、console error 0；首页 rhinoxcoin 外链卡片位于游戏大厅下方且 href/target/rel 正确；宝箱公开概率合计显示 100；Me 页显示 `v0.2.0` / `M4 / V1.0`；临时进程与临时数据已清理。
- 未 push。

## [Unreleased] — 2027-01-01 · R-22：校准 CURRENT_STAGE 为 M4 / V1.0

### Fixed
- `packages/shared-types/src/index.ts`：`CURRENT_STAGE` 由 `M2 / V0.2` 校准为 `M4 / V1.0`；`GET /api/status`、`GET /api/dsh/status` 与 Mini App「我的」页版本阶段展示自动同步（`APP_VERSION` 保持 `0.2.0`，未发版 bump）。
- `tests/web/web-app.test.tsx`：状态 mock 与「我的」页阶段断言同步为 `M4 / V1.0`；`docs/API_SPEC.md` 的 DSH 响应示例同步更新。

### Verification
- 定向/全量回归：`pnpm test` 71 文件 700 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0。
- 隔离重跑 `artifacts/m4-a06/dsh-security.ts`：3/3 组 PASS，200 响应摘要 `stage="M4 / V1.0"`（`docs/evidence/m4-a06/dsh-security-results.json` 已更新）。
- 未触碰线上 4000 / `.pglite` / `dist` / `.env` / 线上开关；未部署、未 push。

## [Unreleased] — 2027-01-01 · M4-A04 / M4-A06 独立验收 PASS（文档与证据）

### Added
- 新增 `docs/M4_A04_ACCEPTANCE.md`：V1.0 扩展玩法（赛车/解谜/对战/团队/闯关/宝箱）、客服与风控独立验收（隔离 4010 + `artifacts/tmp-pglite-a04`，独立 Node crypto 复算；真实 Chrome 390×844 浅/深色 7 路由与 XSS 断言；禁词扫描）。
- 新增 `docs/M4_A06_ACCEPTANCE.md`：DSH 只读接口安全核验（401/403/200/503 与 23 字段零敏感扫描）、100 并发 × 30s 压测（PGlite 与 PG17）、独立 PostgreSQL 17.12 迁移/备份/恢复演练。
- 证据：`docs/evidence/m4-a04/`（`http-results.json`、`browser-results.json`、`banned-words-scan.txt`、4 张 390×844 截图）与 `docs/evidence/m4-a06/`（`dsh-security-results.json`、`dsh-fields.json`、`load-pglite.json`、`load-pg17.json`、`postgres-results.json`）。

### Changed
- `docs/TASKS.md`：M4-A04、M4-A06 状态改为 PASS 并记录证据与数字；顶部快照同步。
- `docs/RISKS.md`：新增 R-21（PG17 持续高吞吐下 3 个多查询读接口分接口 P95 约 205–206ms）与 R-22（`/api/dsh/status` `stage` 仍为 `M2 / V0.2`）。
- `docs/PROGRESS.md`：顶部新增本次独立验收记录。

### Verification
- 基线回归：`pnpm test` 71 文件 700 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0。
- M4-A04 HTTP 9/9 组 PASS、浏览器 3/3 检查 41 断言 PASS；M4-A06 DSH 3/3 组 PASS、压测错误率 0% / 整体 P95 163.6ms（PGlite）与 167.2ms（PG17）、PG17 迁移 21 文件幂等 / 备份 121,888 bytes / 恢复 270ms / `/api/health` 200。
- 未改动产品代码/测试/迁移；未触碰线上 4000、`.pglite`、`dist`、`.env`、bot、隧道与线上开关；未 push。

## [Unreleased] — 2027-01-01 · 首页恢复 rhinoxcoin 外部链接卡片（与游戏大厅同卡样式）并部署内测站

### Added
- 首页「快捷入口」分组恢复外部链接卡片 `data-testid="home-rhinoxcoin-link"`（位于游戏大厅卡片正下方）：链接 `https://www.rhinoxcoin.com`，`target="_blank" rel="noopener noreferrer"`；新增 `HomeEntryCard`（`HomeLinkCard` / `HomeExternalCard`），游戏大厅与外链共用同一套 Apple HIG 卡片样式（22px 圆角、发丝边、`p-4`、44px 图标底、17px/600 标题 + Badge、13px 说明、右侧 `ChevronRight`、`apple-press` 按压与 `apple-scroll-reveal` 入组动效），不另起 CSS。
- `apps/web/src/lib/telegram.ts` 新增 `openExternalLink`：Telegram 内用 `WebApp.openLink` 外部打开，浏览器退回 `window.open(url, '_blank', 'noopener,noreferrer')`。
- i18n 新增 `home.entriesTitle` 与 `home.externalSite.{title,badge,description}`（zh/en 对齐）。
- 新增 `tests/web/home-external-link.test.tsx` 5 项（同卡结构与 class 一致、href/target/rel、点击行为、中英文案与 zh/en key 对齐及无禁词、页面区块顺序）。

### Changed
- 首页按 `docs/DESIGN_SYSTEM.md` 重排：根分组留白 `space-y-6`；身份姓名改 `h2`，统计/快捷入口带 `aria-labelledby`；顺序为 成长卡片 / 身份 / 邀请码 / 统计 / 游戏大厅 / 外部链接，不删除既有入口。
- `docs/DESIGN_SYSTEM.md` 组件规范新增「首页入口卡片（`components/HomeEntryCard.tsx`）」。

### Verification
- 提交 `5f13806`；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 71 文件 700 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0。
- 已部署内测站 `www.hashtoy.shop`：web `index-7ieqFVRv.js` / `index-D6Ut7Q2S.css`、`HomePage-B2VvWL5R.js`（含 rhinoxcoin 链接），新 listener 52787 / wrapper 52737；`/api/status` tests 700/700、database healthy；备份 `dist-pre-rhinox-20270101-025149.tar.gz` / `pglite-pre-rhinox-20270101-025149.tar.gz`；`.env`、bot、隧道、线上开关未动。

## [Unreleased] — 2027-01-01 · 前端 Apple HIG 设计语言深度优化、结构重排并部署内测站

### Changed
- 按 `github:Returndate/dsh-apple-design-skill#a1ec46d55d4870877e844eb2e5a7c8846ea80d2f` 重构 web 与 admin 设计令牌：Apple 系统分组表面、单一 system blue 强调色、系统字体栈、400/500/600 字重归一、`prefers-reduced-motion` 降级；新增 `docs/DESIGN_SYSTEM.md` 作为后续版本统一规范。
- 组件层：胶囊按钮（≥44px 命中与 hover/active/focus 反馈）、分组卡片、14px 圆角输入框（16px 字号）、大标题 `PageHeader`、底部 Sheet Dialog、毛玻璃顶栏/Toast/空态。
- 信息架构：底部 Tab Bar 收敛为 4 项（首页/游戏/好友/我的），分享/通知/成就/权益等按既有入口与 flag 访问；首页、游戏大厅、积分/任务页重排为 Apple 分组式布局。
- 动效：分组入场级联、可点击行按压反馈、滚动渐显（渐进增强）与 reduced-motion 降级。

### Verification
- 全量 `pnpm test` 70 文件 695 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0；隔离 4010 真实 Chrome 390×844 浅/深色 32 项检查 PASS（溢出 0、console error 0、命中 ≥44px）。
- 已部署内测站 `www.hashtoy.shop`（web `index-CQfxCvr4.js` / `index-D09mHftJ.css`，admin `index-BGRfQryP.js` / `index-Bc306ciR.css`；新 listener 97564 / wrapper 97558；备份 `dist-pre-design-20270101-012133.tar.gz` / `pglite-pre-design-20270101-012133.tar.gz`）；线上开关未动，新功能仍关闭。

## [Unreleased] — 2026-12-31 · M4 全量前端/治理后端重新部署到内测站（4000 / www.hashtoy.shop）

### Deployment
- 代码基线 `main` @ `3779f85`；从主仓 `pnpm build` 重建 web/admin（web `index-BDlYzUOh.js` / `index-DDrWRwba.css`，admin `index-B1zIavow.js` / `index-BR39Bi2X.css`），停旧 API 进程链后重启（新 listener 84368 / wrapper 84361，`.runtime/api.pid`=84361）。
- 备份：`.runtime/backups/dist-pre-redeploy-20261231-100730.tar.gz`、`pglite-pre-redeploy-20261231-100730.tar.gz`、`git-commit-pre-redeploy-20261231-100730.txt`。
- 迁移：启动自动应用 `0016`–`0020`；`/api/status` 显示 `schemaVersion: 0020_v10_game_factory.sql`、tests 695/695、database healthy、telegram connected live。
- 开关未动：23 flag 中 19 保持开启，`v10.support` / `v10.risk` / `v10.dsh_status` / `v10.factory` 仍关闭；宝箱池 `explore_basic` / `explore_frame` 仍 `enabled=false`；未改 `.env`、bot（PID 33909）与 cloudflared（PID 63838）未动。
- 验证：公网 `/api/health`、`/api/status`、`/`、`/admin/` 与新增前端 chunk 均 200；CSP 生效；新门禁接口按预期 403 `FEATURE_DISABLED` / 401 `DSH_UNAUTHORIZED`；启动后新日志 0 error / 0 个 5xx。

## [Unreleased] — 2026-12-31 · V1.0 M4-B17 客服中心多轮工单后端（未部署）

### Added
- 迁移 `0016_v10_support_tickets.sql`：`feedback_tickets` 追加 `assigned_admin_id/priority/category/rating`，新增 `ticket_messages` 多轮消息表（1–1000 字纯文本），历史反馈/回复幂等回填；种子 `v10.support` 默认关闭、无需批准。
- 用户接口（`v10.support` 门禁）：`GET /api/support/faq`、`GET/POST /api/support/tickets`、`GET /api/support/tickets/:id`、`POST .../messages`、`POST .../rate`（1–5）；跨用户 404 `TICKET_NOT_FOUND`，关闭工单 409 `TICKET_CLOSED`，创建限频 5 条/小时。
- 管理端接口：`GET /api/admin/support/tickets`（筛选/分页，无 telegramId）、`POST .../reply`（写 `support_reply` 通知与审计，不复制正文）、`PATCH ...`（状态/优先级/分类/分派）；viewer 只读并拒绝审计。
- shared-types 新增 `TICKET_NOT_FOUND`/`TICKET_CLOSED`、support 路径与 DTO；web zh/en 与 admin 文案/开关名称同步（含 `support.faq.*` 字典）。

### Verification
- 新增 `tests/v10-support.test.ts` 7 项；相关回归 5 文件 60 passed；全量 `pnpm test` 60 文件 639 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0；证据 `docs/evidence/m4-b17/verification.md`。未改运行库/线上服务/dist，未部署、未 push。

## [Unreleased] — 2026-12-31 · V1.0 M4-B18 风控审计后端（未部署）

### Added
- 迁移 `0017_v10_risk_audit.sql`：`risk_rules`（种子 4 条规则，均 `action='alert_only'`）、`risk_alerts`（`open/confirmed/dismissed`、处理人/时间约束）；种子 `v10.risk` 默认关闭、无需批准。
- 管理端接口（受 `v10.risk` 门禁）：`GET /api/admin/risk/rules`、`PATCH /api/admin/risk/rules/:code`（仅 super_admin，启停 + 审计）、`GET /api/admin/risk/alerts`（筛选/分页 + 惰性扫描）、`PATCH /api/admin/risk/alerts/:id`（确认/误报 + 可选原因，写审计）、`POST /api/admin/risk/scan`（显式扫描 + 审计）；viewer 只读并拒绝审计。
- 检测：真实事实表触发（高频邀请绑定、邀请被拒突发、解谜失败尝试、后台越权写拒绝），时间窗去重，不自动封禁、不存完整 IP。
- shared-types 新增 `RISK_RULE_NOT_FOUND` / `RISK_ALERT_NOT_FOUND`、风控路径与 DTO；web zh/en 与 admin 文案、`v10.risk` 开关名称同步。

### Verification
- 新增 `tests/v10-risk.test.ts` 5 项；全量 `pnpm test` 61 文件 644 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0；证据 `docs/evidence/m4-b18/verification.md`。未改运行库/线上服务/dist，未部署、未 push。

## [Unreleased] — 2026-12-31 · V1.0 M4-F10 客服中心与风控告警前端（未部署）

### Added
- Mini App 客服中心 `/support`（`v10.support` 门禁）：FAQ、我的工单列表/空态、提交新工单、多轮消息、1–5 满意度评价、关闭工单提示、纯文本防 XSS；`FEATURE_KEYS` 增加 `v10.support`，MePage 入口按 flag 显隐；zh/en `support.*` 全 key 对齐。
- 后台客服工作台 `/support`（`v10.support`）：状态/优先级/分类筛选与分页、消息记录、回复、状态/优先级/分类保存（关闭二次确认）、分配给我；viewer 只读。
- 后台风控审计 `/risk`（`v10.risk`）：规则启停（仅 super_admin，二次确认）、告警筛选/分页、证据纯文本展示、显式扫描、确认/误报弹窗 + 可选原因；viewer 只读。
- 后台导航与懒加载路由新增「客服中心」「风控审计」；admin `lib/v10.ts` 标签/路径辅助。

### Verification
- 新增 `tests/web/v10-support.test.tsx`(9)、`tests/admin/v10-support.test.tsx`(5)、`tests/admin/v10-risk.test.tsx`(5)、`tests/admin/v10-nav.test.tsx`(4)；全量 `pnpm test` 65 文件 667 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0；web/admin 构建到 `/tmp` 成功且线上 `dist` 未变；证据 `docs/evidence/m4-f10/verification.md`。未部署、未 push。

## [Unreleased] — 2026-12-31 · V1.0 M4-B19 DSH 只读监控接口（未部署）

### Added
- 迁移 `0018_v10_dsh_status.sql`：仅种子开关 `v10.dsh_status`（默认关闭、无需批准）；配置 `DSH_READONLY_TOKEN`。
- `GET /api/dsh/status`：独立只读 Bearer token（恒定时间比较）+ flag 门禁（`DSH_UNAUTHORIZED` / `DSH_DISABLED`）；豁免全局限流并自带 60 次/分钟限流；返回版本/阶段/`schemaVersion`/数据库健康与连接池/300s 滑窗 P95 与 5xx 计数/flag 有效启用与待批准数/24h 活跃·新增·游戏局数·未决告警/telegram 模式；DB 异常 503 degraded；零 PII/密钥/pending seed、只读不写库。
- `/api/status` 兼容追加 `schemaVersion` 与 `featureFlagsEnabled`；新增进程内请求滑窗 `RequestMetrics`。
- shared-types 新增 `DSH_UNAUTHORIZED` / `DSH_DISABLED` 与 `DshStatusResponse` / `DshDegradedResponse`；web/admin 文案与开关名称同步。

### Verification
- 新增 `tests/v10-dsh.test.ts` 5 项；全量 `pnpm test` 66 文件 672 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0；证据 `docs/evidence/m4-b19/verification.md`。未改运行库/线上服务/dist，未部署、未 push。

## [Unreleased] — 2026-12-31 · V1.0 M4-B22 安全与性能后端加固（未部署）

### Added
- 迁移 `0019_perf_indexes.sql`：仅补 7 个查询索引（游戏历史/游标、通知、审计、活跃用户、会话清理）。
- 游标分页：`/api/games/history`、`/api/admin/games/rounds` 支持 `cursor` 与 `nextCursor`（`(created_at,id)` 稳定键，非法 400）。
- 会话清理：`cleanupSessions` + `pnpm sessions:cleanup` CLI（过期与超保留期已吊销会话，幂等）。
- 路由分级限流（`@fastify/rate-limit` route config）：adminLogin 10/min、auth 30/min、gamesPlay/stagePlay/chestOpen 120/min、puzzleSubmit 30/min、duelCreate 60/min、teamCreate 30/min；已认证路由按用户计数。
- CSP 收口：helmet 启用同源脚本/禁止 object/允许 Telegram frame-ancestor 的 CSP，关闭 `upgrade-insecure-requests`。
- 压测脚本 `scripts/b22-load-check.ts`（`pnpm perf:check`）；新增 `tests/v10-b22.test.ts`（5）与 `tests/v10-verify-tamper.test.ts`（6）补齐 verify/trace 篡改 false 分支。

### Verification
- 定向 2 文件 11 passed；全量 `pnpm test` 68 文件 683 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0；`pnpm audit --prod` 0 high/critical（1 moderate）；100 并发内存压测 `/api/health` P95 14.5ms、`/api/status` P95 168.9ms、错误率 0%；证据 `docs/evidence/m4-b22/verification.md`。未部署、未 push。

## [Unreleased] — 2026-12-31 · V1.0 M4-B16 游戏工厂 + M4-F09 后台配置器页（未部署）

### Added
- 迁移 `0020_v10_game_factory.sql`：`game_factory_drafts` 草稿表 + seed `v10.factory`（默认关闭、无需批准）。
- 游戏工厂 API（`v10.factory` 门禁）：`GET/POST /api/admin/factory/drafts`、`POST .../:id/validate`、`POST .../:id/publish`（仅 super_admin，需先校验；生成 `game_modules(enabled=false)` + 不可变 `game_rule_versions` 快照；目标已存在 409 `FACTORY_MODULE_EXISTS`）；4 种白名单模板（模数分桶/区间分割/扇区转盘/正反翻牌）严格校验 + 1000 样本边界模拟 + 脚本/原型污染/非等分拒绝（400 `FACTORY_CONFIG_INVALID`）；大厅模块列表仅返回引擎白名单模块。
- 后台 `/admin/factory`（`v10.factory` 门禁与导航显隐）：结构化表单（无脚本输入）创建草稿、校验、super_admin 二次确认发布并展示已发布模块；operator 不可发布提示，viewer 只读。
- shared-types 新增 `FACTORY_CONFIG_INVALID` / `FACTORY_MODULE_EXISTS`、工厂路径与 DTO；web/admin 文案与开关名称同步。

### Verification
- 新增 `tests/v10-factory.test.ts`（5）、`tests/admin/v10-factory.test.tsx`（6），扩展 `tests/admin/v10-nav.test.tsx`；全量 `pnpm test` 70 文件 695 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0；证据 `docs/evidence/m4-b16-f09/verification.md`。未部署、未 push。

## [1.0.0-alpha] — 2026-12-30 · V1.0 内测站部署与 v10 / v05 运营开关开启

### Deployment
- 推送 `main` 到 `origin`（`f805d37`，含 V0.5 前端、V1.0 racing/puzzle/duel 后端与前端、F12 路由懒加载）。
- 从干净快照 `f805d37` 构建并更新内测站 dist：web `index-BddB7kGC.js` / `index-BzG1oYJ4.css`（450.22 kB，分块懒加载），admin `index-BwYT8irh.js` / `index-DZpJEvP4.css`（343.40 kB）。备份 `.runtime/backups/dist-pre-v10-20261230-110840.tar.gz`、`pglite-pre-v10-20261230-110840.tar.gz`；迁移检查 `up to date`（`0014`）；4000 API 从快照重启（listener pid 87956）。
- 核验：`/api/health` 200、`/api/status` 551/551 测试通过 + DB healthy + Telegram connected；本地/公网 `/`、`/admin/` 200 且引用新资产；用户数据未变；新 V1.0 路由已注册。
- 开关：开启 `v10.games.racing`、`v10.games.puzzle`、`v10.games.duel` 与 `hash-racing` 游戏模块，并开启 `v05.crm`、`v05.analytics`、`v05.campaigns`、`v05.feedback`；16 个 flag 全部为开启状态，V0.5 管理接口验证 200。好友对战（duel）前端页面尚未包含在本次构建中。


## [Unreleased] — 2026-12-30 · V1.0 M4-F08 团队挑战 / 哈希闯关 / 探索宝箱前端 + 好友对战页收口（未部署）

### Added
- Mini App 团队挑战 `/team`（`v10.team_challenge`）：未入队创建/按码加入、已入队成员/进度/固定 HP·XP 领取/离队，创建·加入·领取·离队二次确认，入第二队 `TEAM_ALREADY_IN_TEAM` 提示并回读，错误码映射与请求锁。
- Mini App 哈希闯关 `/stages`、`/stages/:no`（`v10.hash_stages`）：顺序解锁锁定态与 `STAGE_LOCKED`、每日限次、规则版本/选项来自 API、play 幂等重试、`/verify` 复算、分享、通关领取固定 HP/XP。
- Mini App 探索宝箱 `/chest`（`v10.explore_chest`）：公开概率表来自接口（各档合计 100%）、冷却倒计时每秒刷新、今日剩余次数、免费开启二次确认、结果展示与 `nextCommitment` 更新、冷却/日限/承诺错误码与幂等重试；明确「免费开箱，无付费入口」，无任何购买/付费入口。
- Mini App 好友对战 `/duel`（`v10.games.duel`，收口 M4-F07）：建房/按邀请码或链接加入/等待/揭示（双方 Roll、验证、双 seed 与复算链接）/取消（仅创建者）/过期/我的对战；固定参与奖励双方相同。
- 游戏大厅 4 个入口按 flag 显隐；路由全部 `React.lazy` 懒加载；web zh/en 新增 `team.*` / `teamChallenges.*` / `stages.*` / `chests.*` / `duel.*` / `games.moreTitle`。

### Verification
- 新增 `tests/web/v10-team.test.tsx`(13) / `v10-stages.test.tsx`(13) / `v10-chest.test.tsx`(12) / `v10-duel.test.tsx`(12)，定向 50 passed；全量 `pnpm test` 59 文件 632 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0；禁词扫描 0 命中；web 构建到 `/tmp` 成功且线上 `dist` 未变；证据 `docs/evidence/m4-f08/verification.md`。未改后端逻辑，未部署、未 push。

## [Unreleased] — 2026-12-30 · V1.0 M4-B15 部署到内测站（www.hashtoy.shop，4000）

### Changed
- 停旧 API（listener pid 98245）并备份 `.pglite` 至 `.runtime/backups/pglite-pre-b15-2041`（41M）；`pnpm build` 重建 web/admin（web `index-BAKBlW87.js` / `index-pPjHpEkG.css`、admin `index-BtQotuZC.js` / `index-CBkN_Bz6.css`）；从主仓重启 API（listener pid 28187 / wrapper 28181），启动自动应用迁移 `0015_v10_team_stages_chest.sql`。
- 管理员开启 `v10.team_challenge` / `v10.hash_stages` / `v10.explore_chest`（19/19 flags enabled）；无对应游戏模块需启用；种子宝箱池 `explore_basic` / `explore_frame` 保持默认 `enabled=false`（需管理端另行启用）。
- 未改 `.env`、`WEBAPP_URL`、bot、cloudflared 隧道/域名与菜单按钮；未 push。

### Verification
- 本地 `/api/health` 200、`/api/status` 200（tests 582/582、telegram connected live、database healthy pglite）；启动后 0 error / 0 5xx；新接口未登录全部 401（非 404）；公网 `/api/health` 200、`/` 与 `/admin/` 200 且引用新构建产物。

## [Unreleased] — 2026-12-30 · V1.0 M4-B15 团队挑战 / 哈希闯关 / 探索宝箱后端（未部署）

### Added
- 迁移 `0015_v10_team_stages_chest.sql`（幂等）：`teams` / `team_members`（`team_members_user_uq` 单人单队）/ `team_challenge_definitions|progress|claims`、`stage_definitions` / `user_stage_progress` / `user_stage_plays`（只追加触发器）、`chest_pools` / `chest_commitments` / `user_chest_openings`（只追加触发器）；`chest_pools_loot_guard` 校验概率严格合计 100%；种子 2 项团队挑战、5 关闯关、2 个宝箱池与 3 个默认关闭 flag；无付费开箱/投注/赔率/提现等字段。
- 团队挑战 API（`v10.team_challenge`，默认关闭）：`POST /api/teams`、`GET /api/teams/me`、`POST /api/teams/:code/join`、`POST /api/teams/:id/leave`、`POST /api/teams/:id/challenges/:code/claim`；单人限 1 队（第二队 409 `TEAM_ALREADY_IN_TEAM`）、并发入队仅 1 人成功、进度按真实 `game_rounds`（入队后）聚合、每成员每挑战一次固定 HP/XP 幂等账本、队长离开转让/散队；管理端 `GET /api/admin/team-challenges`、`PATCH /api/admin/team-challenges/:code`。
- 哈希闯关 API（`v10.hash_stages`，默认关闭）：`GET /api/stages`、`POST /api/stages/:no/play`、`POST /api/stages/:no/claim`、`GET /api/stages/plays/:id/verify`；5 关顺序解锁（未通关前关 403 `STAGE_LOCKED`）、承诺-揭示派生 roll 可独立复算、每关每日 3 次限次、幂等重试、通关一次性固定 HP/XP；管理端 `GET /api/admin/stages`、`PATCH /api/admin/stages/:no`。
- 探索宝箱 API（`v10.explore_chest`，默认关闭）：`GET /api/chests`（公开概率表与状态）、`GET /api/chests/commitment`、`POST /api/chests/:code/open`；承诺-揭示轮换、冷却与日限用户行锁强校验（并发仅成功 1 次）、概率表合计严格 100%（服务层 400 + DB 触发器兜底）、抽中写只追加记录并发放固定 HP/XP 或内置装饰；管理端 `GET /api/admin/chests`、`PATCH /api/admin/chests/:code`（写审计，viewer 403 审计）。
- 引擎：`packages/game-engine` 新增 `deriveChestRoll` / `pickChestLoot` 纯函数；共享类型新增 `API_PATHS`、11 个错误码（`TEAM_*` / `STAGE_*` / `CHEST_*`）与三组 DTO，同步 web zh/en 与 admin 字典及 admin 开关页名称。
- 测试：`tests/v10-team.test.ts`（6）、`tests/v10-stages.test.ts`（7）、`tests/v10-chest.test.ts`（10）。

### Verification
- 定向 3 文件 21 passed；全量 `pnpm test` 55 文件 582 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0；4010 + `artifacts/tmp-pglite-v10b15` 独立 HTTP 冒烟 23/23 通过并已停止临时进程；证据 `docs/evidence/m4-b15/`。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot 与隧道，未开启线上开关，未 push。

## [Unreleased] — 2026-12-30 · V1.0 M4-F12 前端性能优化（未部署）

### Changed
- web/admin 路由级懒加载代码分割：除登录与 404 外页面全部改为 `React.lazy`，在 `AppShell` / `AdminLayout` 的 `Outlet` 外增加 `Suspense` 页面占位；生产构建（输出 `/tmp`）主入口 web 581.32 kB → 450,229 bytes、admin 573.64 kB → 343,402 bytes，消除 >500 kB chunk 警告。
- 新增 `scripts/f12-frontend-check.ts` 隔离浏览器检查（43 项 PASS：web 10 路由 × 浅/深色 × 390×844 零横向溢出、admin 5 路由零溢出、console error 0）；截图与日志见 `docs/evidence/m4-f12/`。
- 修复懒加载后的两处测试时序断言；全量 `pnpm test` 52 文件 551 passed / 0 failed，`pnpm typecheck` 退出 0；未改后端逻辑/迁移，未触碰线上服务与 `dist`。


## [Unreleased] — 2026-12-30 · V1.0 M4-F07 哈希赛车与每日哈希解谜前端（未部署）

### Added
- Mini App 哈希赛车：`hash-racing` 5 条赛道选项与 `v10.games.racing` + 模块双开关门禁；结果后展示 `GET /api/games/racing/rounds/:id/trace` 确定性轨迹进度条（冠军/排名/最终分数与服务端一致），低端设备/减少动态效果降级为静态 CSS 进度条；提供复算/验证链接；验证页同步展示轨迹。
- Mini App 每日哈希解谜 `/puzzles`（`v10.games.puzzle` 门禁）：展示题面、公开参数、固定 3 HP/8 XP 与剩余次数（不展示答案）；严格 `{ answer }` 提交、错答/已解开/次数用尽/限流/不存在错误提示、成功刷新积分并防双击；「我的」入口按开关显示。
- i18n zh/en 新增 `games.racing.*` 与 `puzzles.*` 全套键并保持对齐；新增 `tests/web/v10-racing.test.tsx`（6）与 `tests/web/v10-puzzle.test.tsx`（9）。

### Verification
- 定向 2 文件 15 passed；全量 `pnpm test` 52 文件 551 passed / 0 failed（含同工作区另一 chat 未提交的 M4-B14 对战改动）；`pnpm typecheck` 退出 0；禁词扫描 0 命中；web 构建到 `/tmp` 成功且线上 `dist` 未变；证据 `docs/evidence/m4-f07/`。未改后端逻辑/迁移，未部署、未触碰线上服务与 `.pglite`；好友对战页待 M4-B14。

## [Unreleased] — 2026-12-30 · V1.0 M4-B14 好友对战 duel（未部署）

### Added
- 迁移 `0014_v10_duel.sql`（幂等）：`duel_matches` 表、种子/结果/终态不可变触发器、flag `v10.games.duel`（默认关闭）。
- 引擎：`deriveDuelRolls` 纯函数（双 seed 组合 HMAC，高分胜/平分 draw，可独立复算）。
- API：`POST /api/duels`、`GET /api/duels/me`、`GET /api/duels/:id`、`POST /api/duels/:code/join`、`POST /api/duels/:code/reveal`、`POST /api/duels/:code/cancel`；禁自战、并发加入仅 1 成功、揭示前不泄 seed、超时自动失效、取消仅创建者、同对手每日 3 局上限。
- 奖励：双方固定参与 +1 HP / +2 XP（幂等账本 `duel:<id>:<uid>:HP|XP`，与输赢无关，无 HP 扣除或输赢转移）；`duel_invite` 通知尊重 `notify_opt_in`。
- 错误码 `DUEL_NOT_FOUND`/`DUEL_FULL`/`DUEL_INVALID_STATE`/`DUEL_SELF_NOT_ALLOWED`（同步 web/admin 中英文案与 admin 开关名称）；测试 `tests/v10-duel.test.ts`（9 项）。

### Verification
- 定向 2 文件 22 passed；全量 `pnpm test` 见 `docs/evidence/m4-b14/`（本批新增 9 项）；`pnpm typecheck` 退出 0；4010 + `artifacts/tmp-pglite-v10b14` 独立 HTTP 冒烟 22 项通过并已停临时进程；未触碰线上 4000、`.env`、`.pglite`、`dist`、bot 与隧道，未开任何线上开关，未 push。

## [Unreleased] — 2026-12-30 · V1.0 M4-B13 哈希赛车与每日哈希解谜（未部署）

### Added
- 迁移 `0013_v10_social_factory.sql`（幂等）：`hash-racing` 模块/规则快照、`puzzle_definitions`、`user_puzzle_attempts`、flag 种子 `v10.games.racing` / `v10.games.puzzle`（全部默认关闭）。
- 哈希赛车：`deriveRacingTrace` 纯函数（5 赛道 × 12 步、冠军末帧 +1000、稳定排名）、`GET /api/games/racing/rounds/:id/trace` 返回 `RacingTraceResponse`、`verify` 复算赛车结果；复用承诺-揭示/幂等/跨游戏每日 5 次 `game_complete`。
- 每日哈希解谜：`GET /api/puzzles/today`（响应不含答案/answerHash）、`POST /api/puzzles/:id/submit`（5 次/人/题、60 秒 20 次跨题限流、固定 3 HP/8 XP 幂等账本、并发仅 1 次发奖）、管理端 `GET/POST /api/admin/puzzles` 与 `PATCH /api/admin/puzzles/:id`（审计、viewer 403 并审计）。
- 错误码 `PUZZLE_ATTEMPTS_EXHAUSTED`（与既有 `PUZZLE_NOT_FOUND`/`PUZZLE_ALREADY_SOLVED` 同步 web/admin 中英文案）；admin 功能开关名称补 `v10.games.racing`/`v10.games.puzzle`；web 字典补 `games.hash-racing`、赛道选项与 `puzzles.hash_prefix.prompt`。
- 测试：`tests/v10-racing.test.ts`（10 项）与 `tests/v10-puzzle.test.ts`（8 项）。

### Verification
- 定向 2 文件 18 passed；全量 `pnpm test` 49 文件 527 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0；4010 + `artifacts/tmp-pglite-v10b13` 独立 HTTP 冒烟 25 项通过并已停临时进程；证据 `docs/evidence/m4-b13/`。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot 与隧道，未开任何线上开关，未 push。

## [0.4.0-alpha] — 2026-12-30 · M4-F01/F02 复核证据补充

- 无业务代码改动；补 `docs/evidence/m4-f01-f02/`（定向 31 passed、相关回归 90 passed、禁词 0 命中、`/tmp` 构建成功且线上 dist 未变）与 `TASKS.md`/`PROGRESS.md` 复核记录。
- 随后同步 V1.0 未提交改动引出的前端文案与测试断言（web/admin 补 `PUZZLE_*` 错误码文案、admin 补 `hash-racing` 游戏名、`features-api`/`games-api` 计数与模块列表对齐），全量 509/509 通过、`typecheck` 退出 0。

## [0.5.0-alpha] — 2026-12-29 · V0.5 前端内测站部署（4000，本地）

### Deployment
- 用已提交 main `3df3768` 的干净快照构建并上线 web/admin 新产物：web `index-Bwv4voo_.js` / `index-DTTJTIb-.css` / `GamesPage-MfWWI7Sg.js`，admin `index-srBAVjH_.js` / `index-DZpJEvP4.css`；未带入另一 chat 未提交的 V1.0 文件。
- `.pglite` 从 `0011` 迁到 `0012_v05_crm_ops.sql`（幂等复跑 up to date；未迁 0013）；备份 `.runtime/backups/pglite-pre-v05-front-20261229-222047.tar.gz` 与 `dist-pre-v05-front-20261229-222047.tar.gz`。
- 4000 API 从快照重启（listener pid 91347）：`/api/health` 200、`/api/status` DB healthy + Telegram connected、`/` 与 `/admin/` 200 引用新资产、匿名 `/api/features` 401；管理员登录正常，用户/绑定数据与部署前一致（4/4/0/2）；13 个 flag 中既有 9 个开启保持不变，新增 `v05.crm`/`v05.analytics`/`v05.campaigns`/`v05.feedback` 默认关闭；4 个新管理接口均 403 `FEATURE_DISABLED`。
- 公网 quick tunnel 仍不可用（另一 chat 已记录的 Cloudflare quick tunnel 故障，`.env` 的 `WEBAPP_URL` 与 bot 未改）；本地 `http://127.0.0.1:4000` 正常。

## [0.5.0-alpha] — 2026-12-29 · V0.5 前端 F05–F06（未部署）

### Added
- 后台（M4-F05，受 `v05.crm` / `v05.analytics`）：用户标签页（GET/POST/DELETE `/api/admin/tags`，删除二次确认与解除关联数）；用户列表标签/等级筛选与 `level`/`tags` 列；用户详情标签分配 `PUT /api/admin/users/:id/tags` 与备注 `GET/POST /api/admin/users/:id/notes`（隐私提示 + 纯文本渲染）；运营统计页（overview + channels、≤90 天预校验、UTC+7 标注、空库 0/空态）。
- Mini App（M4-F06，受 `v05.campaigns` / `v05.feedback`）：活动卡片/参与页（进行中·未开始·已结束、固定 HP/XP/装饰奖励、参与防双击与错误码、空态）；用户反馈页（纯文本 1–2000 校验、防重复提交、429 文案、历史与回复、XSS 防注入）；「我的」入口按开关显示。
- 后台（M4-F06，受 `v05.campaigns` / `v05.feedback`）：活动管理页（新建/编辑/启停二次确认、UTC+7 时间窗、HP/XP/白名单装饰下拉）；消息派发页（模板创建、受众等级筛选合并与真实受众人数预览确认弹窗、`notify_opt_in` 说明、单批 5000 说明、idempotencyKey 失败复用/成功轮换、409 冲突提示）；反馈处理页（状态筛选/分页/详情/回复 PATCH 触发 support_reply 说明/状态更新）；后台导航与页面按 `v05.*` 开关门禁，viewer 只读零写请求。
- 测试：新增 `tests/web/v05-campaigns.test.tsx`、`tests/web/v05-feedback.test.tsx` 与 `tests/admin/v05-crm.test.tsx`、`tests/admin/v05-analytics.test.tsx`、`tests/admin/v05-campaigns.test.tsx`、`tests/admin/v05-feedback.test.tsx`、`tests/admin/v05-nav.test.tsx`（7 文件 52 项）；i18n zh/en 全 key 对齐与禁词扫描覆盖。
- 共享前端：web `FEATURE_KEYS` 增加 `v05.*` key；admin API 客户端支持 `PUT`；`docs/evidence/m4-f05-f06/verification.md` 记录 4010 独立 HTTP 冒烟 57 项、真实 Chrome 冒烟 29 项与构建验证。

### Fixed
- 无后端逻辑改动；未触碰线上 4000/`.pglite`/`.env`/`dist`/bot/隧道与线上开关。

### Known issues（本次未处理，属另一 chat 未提交改动）
- 全量测试 509 项 504 passed / 5 failed：失败均来自同工作区未提交的 V1.0 迁移/类型/错误码改动（`0013_v10_social_factory.sql`、新增 flag、`hash-racing` GameCode、`PUZZLE_*` 错误码未同步文案）；admin/根 tsc 仅剩 `GamesPage.tsx` 对 `hash-racing` 的 4 条错误。详见 `docs/evidence/m4-f05-f06/verification.md`。

## [0.5.0-alpha] — 2026-12-29 · V0.5 第二批后端 B11–B12（未部署）

- 新增活动 API（受 `v05.campaigns` 门禁）：用户 `GET /api/campaigns`、`POST /api/campaigns/:code/join`（按时间状态过滤、重复 409 `CAMPAIGN_ALREADY_JOINED`、过期/未开始/未启用 403 `CAMPAIGN_INACTIVE`、未知 404 `CAMPAIGN_NOT_FOUND`；参与事务内发固定 HP/XP/内置装饰并写幂等账本 `campaign:<code>:HP|XP`）；管理端 `GET/POST /api/admin/campaigns`、`PATCH /api/admin/campaigns/:code`（strict schema 拒绝现金/赔率等多余字段，校验时间窗/非负奖励/已知装饰键，写 `admin.campaign.created/updated` 审计，viewer 拒绝审计 `admin.campaign.write_denied`）。
- 新增消息自动化 API：`GET/POST /api/admin/notifications/templates` 与 `POST /api/admin/notifications/dispatch`（受 `v05.campaigns`）：模板 `audience_filter` 仅允许等级范围；派发以 `message_dispatches.idempotency_key` 占位，仅向 `notify_opt_in=true` 写 `notifications.type='campaign_notice'`（每批 1000、单批上限 5000），重复 key 409 `IDEMPOTENCY_CONFLICT` 不重复发送，返回真实 `total/enqueuedCount/skippedCount`。
- 新增用户反馈 API（受 `v05.feedback` 门禁）：`POST /api/feedback`（纯文本 1–2000、5 条/小时限频 429）、`GET /api/feedback/me`（仅本人含回复）、管理端 `GET /api/admin/feedback`（状态筛选/分页/`userDisplayName` 不含 `telegramId`）与 `PATCH /api/admin/feedback/:id`（回复写 `feedback_replies`、状态转 `replied`、写 `support_reply` 站内通知，审计不复制正文；viewer 拒绝审计 `admin.feedback.write_denied`）。
- 共享类型/错误码与 admin/web 中英文案同步（`CAMPAIGN_NOT_FOUND`/`CAMPAIGN_INACTIVE`/`CAMPAIGN_ALREADY_JOINED`/`TEMPLATE_NOT_FOUND`/`TEMPLATE_ALREADY_EXISTS`/`FEEDBACK_NOT_FOUND`）；新增 `tests/v05-campaigns.test.ts`（7）与 `tests/v05-feedback.test.ts`（7）；全量 40 文件 457 passed / 0 failed / 0 skipped，`typecheck` 退出 0；未新增迁移/flag，未部署、未 push。

## [0.5.0-alpha] — 2026-12-29 · V0.5 第一批后端 B08–B10（未部署）

- 新增迁移 `0012_v05_crm_ops.sql`（幂等）：`user_tags`、`user_tag_links`、`user_notes`、`campaigns`、`campaign_participations`、`message_templates`、`message_dispatches`、`feedback_tickets`、`feedback_replies`、`daily_metrics_snapshots`；索引覆盖时间/用户筛选；无敏感隐私/支付列。种子 4 个默认关闭开关：`v05.crm`、`v05.analytics`、`v05.campaigns`、`v05.feedback`。
- 新增轻量 CRM 管理 API（受 `v05.crm` 门禁）：`GET/POST /api/admin/tags`、`DELETE /api/admin/tags/:code`、`PUT /api/admin/users/:id/tags`、`GET/POST /api/admin/users/:id/notes`；`GET /api/admin/users` 支持 `?tag=&level=&minLevel=&maxLevel=&status=`，用户详情补充 `tags/notes`（兼容追加 `level/tags/notes`）；全部管理员可读，写仅 `super_admin`/`operator`，`viewer` 403 并持久审计 `admin.crm.write_denied`；标签/备注审计 `admin.tag.created/deleted`、`admin.user.tags_updated`、`admin.user.note_added`。
- 新增渠道分析与运营统计 API（受 `v05.analytics` 门禁）：`GET /api/admin/analytics/channels`（按日系列/渠道漏斗/D1·D7 留存）与 `GET /api/admin/analytics/overview`（DAU/WAU/留存/游戏局数/任务领取/HP 通胀比）；UTC+7 口径、跨度 ≤90 天、空库 0/[]、与原始 SQL 对账误差 0。
- 共享类型新增 API_PATHS、CRM/分析 DTO、错误码 `TAG_NOT_FOUND`/`TAG_ALREADY_EXISTS`；admin/web 中英文案与审计标签同步；CORS 允许 `PUT`。
- 测试：新增 `tests/v05-crm.test.ts`（9 项）与 `tests/v05-analytics.test.ts`（8 项）；更新 `tests/features-api.test.ts` 迁移计数 13/flag 13 与 `tests/admin/admin-app.test.tsx` 夹具。全量 38 文件 443 passed / 0 failed / 0 skipped；`typecheck` 退出 0；4010 + `artifacts/tmp-pglite-v05b` 隔离 HTTP 冒烟通过并停止临时进程。未部署、未 push、未触碰线上 4000/`.pglite`/`.env`/`dist`/bot/隧道；M4-B11/B12 API、M4-F05/F06、M4-A03 未做。

## [0.4.0-alpha] — 2026-12-29 · V0.4 内测环境上线

- 内测环境（`127.0.0.1:4000` + `.pglite` 已迁至 `0011`）重建前端并重启 API：web 新构建 `index-DKewEYMD.js` / `index-Cg5irUJv.css` / `GamesPage-DFOyRo-y.js`（含成就、装饰、兑换页面与三款新游戏），admin 新构建 `index-D2Cqdnoi.js` / `index-C7hKdlf.css`；上线前备份 `.pglite` 至 `.runtime/backups/pglite-pre-v04-1747`。
- 开启：`v04.hash_color`+`hash-color`、`v04.lucky_wheel`+`lucky-wheel`、`v04.hash_flip`+`hash-flip`、`v04.achievements`、`v04.cosmetics`。保持关闭：`v04.rewards`（`requiresApproval=true`，未批准，待创始人单独确认）及 3 个 `v05.*`；原有 `parity`/`high-low`/`lucky-number` 保持启用。
- 验证：`/api/health` 200，`/api/status` tests 426/426、telegram connected；本地 `/` 与 `/admin/` 引用新资产且 200；5 个管理员接口 200，未登录 `/api/achievements`、`/api/cosmetics`、`/api/rewards` 401。
- 隧道恢复（创始人授权，按 V04_ROLLOUT §8）：云隧道 QUIC 多次掉线后改用 HTTP/2（TCP 443）：`deploy/tunnel.sh` 支持可选 `TUNNEL_PROTOCOL`（`--protocol`）并对日志 grep 加 `-a`；以 `TUNNEL_PROTOCOL=http2` 启动新 cloudflared（pid 88081），新域名 `https://harrison-perl-knowledgestorm-bracelet.trycloudflare.com`，日志 `Registered tunnel connection ... protocol=http2` 且无 ERR。同步 `.env` 的 `WEBAPP_URL`，重启 API（pid 88873）与 bot 并重设 Bot 菜单按钮；经 `--resolve` 连续 4 轮复验公网 `/` 200、`/admin/` 200、`/api/status` 200、`/api/features` 401 稳定，`deploy/check-live.mjs` 13 项 0 失败，隧道返回新构建资产，本地 4000 健康；`deploy/tunnel.sh` 默认协议固定为 http2（可用 `TUNNEL_PROTOCOL=quic` 覆盖），诊断结论同步写入 `DEPLOYMENT.md` 与 `V04_ROLLOUT.md` §8；`v04.rewards` 与 `v05.*` 保持关闭，未 push。

## [0.4.0-alpha] — 2026-12-29 · M4-A02 V0.4 页面隔离验收

- 新增 `scripts/v04-acceptance-browser.ts`：在 4010 + 独立 PGlite + `/tmp` 临时构建上执行真实 Chrome 页面验收，78 项检查通过，9 张截图与日志归档 `docs/evidence/m4-a02/`；未触碰线上 dist/开关/服务。
- 覆盖 flag 关闭态隔离、成就领取刷新、装饰白名单与未拥有限制、好友脱敏、非现金声明、二次确认取消零 POST、幂等重试、兑换记录、后台三页确认与 viewer 只读零写、深色 390×844 无横向溢出。
- 独立复跑：全量 `pnpm test` 36 文件 426 passed / 0 failed / 0 skipped，`typecheck` 退出 0，禁词扫描 0 命中；Telegram 真机抽检与生产 PostgreSQL 并发未做。

## [0.4.0-alpha] — 2026-12-29 · M4 前端第二批 F03–F04（未部署）

- Mini App 新增成就页 `/achievements`（`v04.achievements` 门禁与导航入口）：名称 `nameKey` 缺 key 回退 `name`，展示描述、进度/阈值、奖励 HP/XP 与三态；领取带防双击、成功后刷新顶部 HP/XP 与徽章列表，并映射已领取/未解锁/不存在/关闭/需批准错误码；新增 `POINTS_CHANGED_EVENT` 供积分摘要重取。
- 个人中心新增装饰展示与佩戴区（`v04.cosmetics` 门禁）：当前佩戴头像/头像框/徽章与已拥有选项，`PATCH /api/me/cosmetics` 支持佩戴与 `null` 卸下，未拥有不可提交；`CosmeticIcon` 仅渲染白名单内置 SVG，无外部 URL/图片请求；好友列表展示脱敏 `cosmetics` 键。
- 新增内部权益商城 `/rewards` 与兑换记录 `/rewards/history`（`v04.rewards` 门禁）：显式非现金声明、二次确认与防双击、严格 `{ idempotencyKey }` 请求、网络重试复用同一 key 并处理 `replayed`、库存/限购/HP 不足/审批错误文案、记录分页追加。
- 管理后台新增 `/achievements`、`/cosmetics`、`/rewards` 三页与导航：列表不受业务 flag 门禁，`super_admin`/`operator` 可写且写操作二次确认，`viewer` 只读零写请求；装饰资源键仅白名单下拉；权益页含创建/启停与兑换记录筛选分页。
- 中英 i18n 新增 `achievements`/`cosmetics`/`rewards` 对齐，禁词扫描 0 命中；新增 43 项测试（web 9+7+14、admin 13），全量 35 文件 421 passed / 0 failed / 0 skipped，`typecheck` 退出 0。未改后端/共享类型逻辑与迁移，未部署、未 push。

## [0.4.0-alpha] — 2026-12-29 · M4 后端第二批 B05–B07（未部署）

- 新增迁移 `0009_v04_achievements.sql`、`0010_v04_cosmetics.sql`、`0011_v04_rewards.sql` 与 Drizzle schema：成就定义/领取、装饰目录/拥有/佩戴列、内部虚拟权益与只追加兑换记录（`reward_redemptions_immutable` 触发器，`grant_type` CHECK 仅 `cosmetic/title/event_pass`）。
- 新增成就 API：`GET /api/achievements`（只读真实事实聚合）、`POST /api/achievements/:code/claim`（行锁事务、HP/XP 账本幂等、徽章、通知），管理端 `GET/PATCH /api/admin/achievements`；受 `v04.achievements` 控制。
- 新增装饰 API：`GET /api/cosmetics`、`GET /api/profile/cosmetics`（别名）、`PATCH /api/me/cosmetics`，管理端创建/启停/发放；内置白名单键、拒外部 URL、禁用回退默认；`/api/me` 与 `/api/invites` 附带脱敏 `cosmetics`；受 `v04.cosmetics` 控制。
- 新增内部权益 API：`GET /api/rewards`、`POST /api/rewards/:code/redeem`、`GET /api/rewards/history`，管理端 `GET/POST/PATCH /api/admin/rewards` 与 `GET /api/admin/rewards/redemptions`；受 `v04.rewards` 控制且必须批准；扣 HP 不动 XP，幂等/限购/库存防超卖，`title/event_pass` 仅记录在兑换凭据。
- 新增 11 个错误码及中英文/管理端文案；新增 `lib/admin-write.ts` 管理写守卫（viewer 拒绝审计）；明确记录与草案差异（如 `/api/cosmetics` 主路径、`title/event_pass` 只在 redemption）。
- 测试：新增 30 项（achievements 10 + cosmetics 8 + rewards 12）；全量 31 文件 378 passed / 0 failed / 0 skipped，`typecheck` 通过；`tests/features-api.test.ts` 迁移数更新为 12。所有 flag 默认关闭，未部署、未 push、未迁移运行库。

## [0.4.0-alpha] — 2026-12-29 · M4 前端第一批（未部署）

- 新增功能开关能力：`useFeatureFlags()` / `FeatureFlagsProvider` 读取 `GET /api/features`，六个 key 默认关闭；加载中、失败、缺失或未知 key 一律按关闭，失败可重试；登出、切换用户与 401 重新登录会清空并重取。
- 游戏大厅接入哈希猜色（4 色）、幸运转盘（8 扇区）、哈希翻牌（正反）：入口同时受 feature flag 与 `/api/games` 模块 enabled 控制，flag 关闭不渲染入口且不发该游戏业务请求；页面复用承诺 → 挑战 → 结果 → 验证 → 分享与幂等重试。
- 后台新增「功能开关」页：三角色均可读真实列表（含需批准与批准记录）；仅 super_admin 有写控件，启用前二次确认、需批准项先批准后开启（批准不自动启用），失败提示并重取列表；operator/viewer 只读且不发写请求。
- 中英双语文案对齐、禁词扫描通过；新增 31 项前端测试（web 20 + admin 11）；未改后端逻辑，未部署。

## [0.3.0-alpha] — 2026-12-29 · A07 PostgreSQL 验证

- 新增 PostgreSQL 17 独立验收脚本/配置，临时容器自动清理，不回退至 PGlite。
- PostgreSQL 17.11 验收 17/17、153 次用例断言通过；默认回归 199/199、类型通过；无后端改动或构建产物更新。详见 A07_POSTGRES_ACCEPTANCE。

## [0.3.0-alpha] — 2026-12-29 · M3 前端

- 新增积分/等级/账本、任务中心/签到，首页与个人页入口、旧路由跳转、游戏结果任务引导。
- 新增后台概览、过滤账本、积分调整及任务启停二次确认，viewer 只读。
- 中英文案、主题进度、移动端与禁词扫描；新增 20 项，全量 199/199；类型/构建通过。dist 已恢复，未部署。

## [0.3.0-alpha] — 2026-12-29 · M3 第一批后端（未部署）

- 新增 `@hash-play/point-engine` 纯 TS 包：等级阈值表（L1–L10）、账本 delta 校验（HP 非负、XP 只增）、固定非现金积分来源、`Asia/Phnom_Penh` 周期键。
- 新增 `shared-types` 积分/任务 DTO、`LEVEL_THRESHOLDS`、`API_PATHS` 与 8 个错误码；同步补齐 web/admin 错误码字典。
- 新增 `database/migrations/0002_points.sql` 与 Drizzle schema：`point_accounts`、`point_ledger`（只追加触发器）、`task_definitions`（5 条种子）、`user_task_progress`；迁移幂等可重跑。
- 新增用户 API：`/api/points/me`、`/api/points/history`、`/api/tasks`、`/api/tasks/:code/claim`（事务防重领）。
- 挑战完成同事务推进 `newbie_first_game`、`daily_play_3` 并自动发放固定 `game_complete`（+1 HP/+2 XP，日限 5 次，幂等）；绑定邀请与设置昵称推进新手任务。
- 新增管理后台 API：`/api/admin/points/overview`、`/api/admin/points/ledger`（分页+过滤）、`/api/admin/points/adjust`（audit + RBAC）、`/api/admin/tasks`、`PATCH /api/admin/tasks/:code`（audit + RBAC）。
- 测试：新增 14 项（engine 6 + api 8），全量 179/179（14 文件），`typecheck` 通过；4010 独立 PGlite 冒烟通过。未部署、未迁移运行库。

## [0.2.0] — 2026-12-29 · M2 正式上线（v0.2.0）

- 版本号 0.1.0 → 0.2.0（根与 apps/*、database、packages/shared-types 的 package.json），`APP_VERSION='0.2.0'`、`CURRENT_STAGE='M2 / V0.2'`。
- 2026-12-29 04:35（Asia/Phnom_Penh）在创始人批准的免费隧道入口上线：游戏大厅、哈希单双、哈希大小、幸运数字、历史与公开验证、成绩卡片、后台游戏管理。
- 证据：全量测试 165/165 通过（12 文件），typecheck 通过；公网 `/`、`/admin/`、`/api/status` 均 200。
- 正式长期生产（自定义域名、生产 PostgreSQL、安全待办）仍待批准。

## 2026-12-29 · Agent 03 M2 独立验收与拒绝审计修复

独立回归 165/165，12 文件，类型/构建通过；补 viewer 游戏写拒绝审计和承诺过期前端回归。结论有条件通过；分页并发一致性、verify false 集成与真机覆盖边界见 M2_ACCEPTANCE.md。构建产物已恢复，未部署。

## [0.2.0] — 2026-12-29 · M2 前端（代码交付，未部署）

- 新增真实游戏大厅、单双/大小/幸运数字挑战、事前承诺展示与复制、幂等重试、真实历史分页及服务端验证详情。
- 新增真实成绩卡片和 Telegram 文本分享；保留底部四导航，旧 games 占位路由跳转，积分/任务继续占位。
- 后台增加模块累计统计、二次确认启停、viewer 只读和截断用户 ID 的记录分页，无单轮结果编辑。
- 补齐新页中英文案、深色移动布局；修复 Telegram 静默登录漏报 inviteBinding.rejected 提示。
- 164 项全绿；类型/构建通过；4010 隔离浏览器验收通过，旧服务与 dist 已保留。

## 2026-12-29 · Agent 03 验收交付

- 归档真实联调汇总、安全/许可/audit、129 项回归、类型检查、60 次性能抽样、合成 PGlite 备份恢复证据。
- 更新任务状态、部署/回滚边界、已知风险；新增创始人上线申请，正式发布待批准。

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
- 前端 `apps/web`（Telegram Mini App，React + Vite + shadcn/ui + i18next zh/en，dev 端口 7878，`base: '/'`）：登录页（initData 登录 + dev 登录卡片）、首页（USER ID / 邀请码 / 二维码 / 分享）、分享页、好友列表（分页 + 空状态 + 用户名掩码）、站内通知（未读红点 + 已读）、个人中心（通知开关 / 语言 / 昵称 / 绑定邀请码）、M2–M4「即将开放」占位页与 404 页、内联 SVG favicon
- 前端 `apps/admin`（运营管理后台，dev 端口 7879，`base: '/admin/'`）：管理员登录与独立会话、仪表盘指标、用户列表（搜索 / 状态筛选 / 分页）、用户详情与封禁解封（RBAC：`viewer` 只读）、邀请渠道、审计日志（只读 + 筛选）
- 前端测试：`tests/web/unit.test.ts`（i18n 中英 key 对齐、错误码文案映射、通知文案、工具函数、管理后台文案与 RBAC 判断）、`tests/web/web-app.test.tsx`（登录 / dev 探测 / 首页 / 分享 / 好友 / 通知 / 我的 / 占位与 404）、`tests/admin/admin-app.test.tsx`（会话与 401、仪表盘、列表筛选分页、详情与封禁解封 RBAC、渠道、审计只读），根目录 jsdom + `@testing-library/react` 测试环境
- 截图脚本 `scripts/screenshots.mjs`（`pnpm screenshots`）：playwright-core 驱动本机 Chrome，对真实 API 托管的构建产物逐页截图并校验 console 错误
- 部署：`deploy/tunnel.sh`（Cloudflare 免费隧道启停）、`deploy/backup.sh`、`deploy/rollback.sh`、`docker-compose.yml`（postgres:17-alpine + api + bot + caddy）、`Caddyfile`、`.env.example`
- 测试：129 项 / 8 文件（initData、注册/绑定/反作弊、好友列表、通知、个人设置、管理后台与 RBAC、数据库触发器直写、限流/CORS/413/安全头、dev 开关、/api/status、同源静态托管、grammY Bot、前端 i18n/错误码/组件与交互、管理后台组件与 RBAC）
- 文档：PROJECT_MASTER、PRODUCT_PRD、ROADMAP、TASKS、ARCHITECTURE、API_SPEC、DATABASE、PROGRESS、DECISIONS、RISKS、CHANGELOG、ACCEPTANCE、LICENSE_AUDIT、DEPLOYMENT、ROLLBACK + 根 README

### Changed
- 机器人从原计划的 `@ycycc998_BOT` 改为创始人提供的 `@hashtoy_bot`（id 9272022162）；`BOT_USERNAME` 默认值同步修改
- 部署方案按创始人批准改为「Cloudflare 免费隧道 + 单域名同源」，`TRUST_PROXY=1`

### Fixed
- 管理后台 `invitedCount` 子查询外层列限定（`users.id`），此前绑定到子查询别名导致邀请人数恒为 0
- 已绑定用户再次携带他人 ref 登录时，`inviteBinding` 如实返回 `rejected / INVITE_ALREADY_BOUND`（此前返回 `ignored`）
- 好友列表展示好友当前 Telegram 资料（改名后同步）

### Not yet
- 真实 Telegram 联调（`TELEGRAM_LIVE=1`）、正式域名与生产 PostgreSQL

## 2026-12-29 · M2 后端第一批（未部署）

- 新增统一免费哈希游戏引擎与三款首发规则、事前承诺/揭示、用户历史与复算接口。
- 新增游戏模块/规则/承诺/场次/nonce 表；事务幂等、用户隔离、历史不可改。
- 新增管理员模块启停、真实场次统计、分页与不激活的规则快照追加，写操作审计与 RBAC。
- 明确老用户邀请链接的 rejected 提示字段；补齐新错误码中英文/管理端中文文案。
- 新增 19 测试；全量 148/148，类型检查通过。迁移/前端接入/正式部署尚未执行。

## [0.4.0-alpha] — 2026-12-29 · B01–B04 后端（未部署）

- 新增 0003 默认关闭开关及通知 CHECK 扩展；用户/管理读取、super_admin 更新与独立批准、角色/审批拒绝审计。
- 新增纯 TS achievement-engine；扩展 hash-color/lucky-wheel/hash-flip 与 0004 默认关闭种子。新游戏受 flag 和模块双门禁，跨六款积分日限仍为五次。
- 扩展共享 DTO/错误码/通知类型与最小兼容字典；无前端页面改动或新第三方依赖。
- 全量 236/236（+37，18 文件），typecheck 通过；4010 独立库 HTTP 冒烟 11 断言通过，临时进程已关闭。详见 M4_V04_ACCEPTANCE；未触碰运行库及服务。

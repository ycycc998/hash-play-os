# M4-A07 · V1.0 完整交付验收

- 验收角色：Agent 03（测试与交付工程师），独立重跑，不采信开发自报数字。
- 日期：2027-01-01（Asia/Phnom_Penh）
- 基线：`main` @ `4c36ad4`（工作区干净；含 M4-B13–B19/B22/B16、M4-F07–F10/F12、OPS-F08 与 R-22）
- 结论：**部分通过** — 非真机部分 **PASS**（全仓回归、红线复核、文档完整性、上线申请书、回滚方案）；**Telegram iOS/Android 真机端到端 BLOCKED**（本机无可用设备通道 / 独立测试 bot 与测试入口），真机用例执行 **0 项**，未以桌面 Telegram、浏览器或模拟器替代，未伪造任何真机结果。
- 说明：M4-A05（商业化默认关闭审查）依赖 M4-B20/B21/F11，尚未开发且需创始人书面批准，保持 **TODO**（不在本次验收范围内，不阻塞本次结论）。

## 1. 隔离与红线

| 项 | 做法 |
| --- | --- |
| 运行环境 | 仅只读访问线上 `127.0.0.1:4000`（`/api/health`、`/api/status` 与匿名 401 探测）与公网 `https://www.hashtoy.shop`（GET 200 探测）；未启动/停止任何进程，未使用 4010、未写任何库 |
| 构建隔离 | `vite build` 输出 `/tmp/hash-a07-web`、`/tmp/hash-a07-admin`（构建后立即删除）；未触碰线上 `apps/*/dist`（mtime 保持 2027-01-01 03:26） |
| 配置与密钥 | 未读取/打印 `.env` 内容；未改 `.env`、`.pglite`、`dist`、线上 flag（23/23 保持开启）；未动 bot 与隧道 |
| 测试 | 未删除、未放宽任何测试；未修改产品代码、测试、迁移或版本号 |
| 清理 | `/tmp` 构建目录已删除；无临时进程遗留；线上 `4000/api/health` 仍 200 |

## 2. 逐项验收结论

| # | 验收标准 | 结论 | 证据 / 命令与数字 |
| --- | --- | --- | --- |
| 1 | 全仓回归：`pnpm test`、`pnpm typecheck`、构建全绿且与 `main` 一致 | **PASS** | `pnpm_config_verify_deps_before_run=false pnpm test` → **71 文件 700 passed / 0 failed / 0 skipped**（89.68s，退出 0）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` → 退出 **0**（9 个 workspace 项目 Done）；web/admin `vite build` 输出 `/tmp` 均退出 0（web 主包 484.33 kB 无 >500 kB 警告、admin 348.80 kB）；见 `docs/evidence/m4-a07/regression.txt` |
| 2 | 禁词红线：`提现/兑换现金/充值/下注/赔率/奖金/返佣` 在 web/admin/api `src` 0 命中 | **PASS（附注）** | apps/web/src **0 命中**；apps/admin/src **0 命中**；apps/api/src 仅 `services/team-challenges.ts:45` 一行 `SENSITIVE_TEAM_WORDS` 敏感词**黑名单常量**（用于拒绝队名含这些词，非用户可见文案/接口字段）；扩展词仅 `schemas.ts:187` 注释含「赌注」；英文 `withdraw/deposit/betting/odds/payout/...` **0 命中**。见 `docs/evidence/m4-a07/banned-words-scan.txt`、`docs/evidence/m4-a04/banned-words-scan.txt` |
| 3 | 无真实支付 SDK / 扣款密钥 / 外部广告脚本；新功能全部有 flag 且线上无未批准商业化入口 | **PASS** | 全仓依赖与源码无 stripe/paypal/braintree/adyen/alipay/wechat/adsense/gtag/pixel 等（rg 0 命中）；`index.html` 仅同源 `/telegram-web-app.js` 与 `/src/main.tsx`；**23 个 flag** 全部以 `feature_flags` + 守卫实现，新功能 V1.0 端点匿名访问均 **401**；不存在会员/订阅/广告/第三方支付入口（M4-B20/B21/F11 未开发） |
| 4 | 管理后台不得有可操控单次游戏结果的接口 | **PASS** | 逐一核对管理端全部写路由（`adminGame` 仅切换 `enabled`、`adminGameRuleVersion` 仅允许 canonical 规则快照且 `active=false`、`adminPuzzle` 出题/启停、`adminChest/adminStage/adminTeamChallenge` 配置、`adminPointsAdjust` 手动调整写审计、`adminFactory*` 仅白名单模板草稿校验/super_admin 发布且新模块 `enabled=false`、客服/风控/CRM/活动写入）；**无设置 seed/roll/result/outcome、无代打、无修改单局结果或奖励的接口**。开局承诺-揭示 seed 由服务端 `randomBytes` 生成并在揭示后公开用于复算 |
| 5 | HP 非现金不可交易（无转账/提现路由） | **PASS** | 路由清单无 transfer/withdraw/payout/topup/recharge/gift 类接口；`rewards` 响应 `transferable:false`；用户端文案仅为否定声明「HP/XP 仅平台内非现金娱乐积分，不可交易、不可转赠或换取真实货币」；`apps/api/src` 中「提现/充值」字面仅出现在队名黑名单 |
| 6 | 不暴露完整 telegramId | **PASS** | 管理后台用户列表/详情仅返回 `telegramIdMasked`（前 2 后 2，`maskTelegramId`）；好友列表 `InviteFriendItem` 含 `userId/displayName/username/joinedAt/status/channel/cosmetics`，**不含 telegramId**；`/api/me`、`/api/auth/*`、`/api/invite/bind` 仅向**本人**返回自己的 `telegramId`（公开用户对象 `toUserPublic` 只用于本人会话上下文）；`/api/status`、`/api/dsh/status` 不含 telegramId（A06 已逐字段核验）；客服/风控/团队/对战响应不含 telegramId |
| 7 | 密钥不在 dist / 日志 / 文档 / git；`.env` 未被跟踪 | **PASS** | `git ls-files` 仅 `.env.example` 与 `deploy/.env.example`（占位符）；`.gitignore` 忽略 `.env`、`.env.*`；`git log --all -- .env` 0 提交；`.env` 权限 `600`；web/admin `dist` 对 `BOT_TOKEN/ADMIN_PASSWORD/DSH_READONLY_TOKEN` 0 命中；`docs/`、`deploy/`、`README.md` 对 Telegram token 形态正则 0 命中；`.runtime/*.log` 对常见密钥形态正则 0 命中；全仓 `sk_live/AKIA/PRIVATE KEY/ghp_/xox` 等模式 0 命中。见 `docs/evidence/m4-a07/redline-scan.txt` |
| 8 | 线上状态与 main 一致（只读核对） | **PASS** | `127.0.0.1:4000/api/status`：`version=0.2.0`、`stage=M4 / V1.0`、`schemaVersion=0020_v10_game_factory.sql`、`featureFlagsEnabled=23`、`tests 700/700`、`database healthy(pglite)`、`telegram connected live`；公网 `/api/health` 200、`/` 200、`/admin/` 200；匿名请求 `/api/chests`、`/api/teams/me`、`/api/stages`、`/api/duels/me`、`/api/support/faq`、`/api/admin/risk/rules`、`/api/admin/factory/drafts`、`/api/dsh/status` 均 **401** |
| 9 | 文档完整性：15+ 必备文档存在且反映现状 | **PASS（附注：部分历史文档滞后，见 §4）** | 15/15 必备文档齐全：PROJECT_MASTER、PRODUCT_PRD、ROADMAP、TASKS、ARCHITECTURE、API_SPEC、DATABASE、PROGRESS、DECISIONS、RISKS、CHANGELOG、ACCEPTANCE、LICENSE_AUDIT、DEPLOYMENT、ROLLBACK（另含 DESIGN_SYSTEM、M4_*、M3_ACCEPTANCE、A07/A08、LAUNCH_APPLICATION 等共 33 份 Markdown）。本批已同步 ROADMAP 当前快照、PROJECT_MASTER 当前阶段、TASKS 顶部快照与 `ACCEPTANCE.md` 版本说明；详见 §4 |
| 10 | V1.0 上线申请书（供创始人审批） | **PASS** | 新增 `docs/V1_LAUNCH_APPLICATION.md`（一页：做了什么、测试数字、访问方式、已知风险、待批准事项、尚欠事项） |
| 11 | 回滚方案齐备 | **PASS（附注 R-19）** | `docs/ROLLBACK.md` + `deploy/rollback.sh` + `deploy/backup.sh` 存在；M4-A06 已在隔离 PostgreSQL 17.12 完成 `pg_dump`→`psql` 全量恢复演练（恢复后 `/api/health` 200、会话与战绩找回）；OPS-F08 保留了部署前 `dist`/`.pglite`/git 快照；已知限制：`rollback.sh` 固定端口、宽泛 `pkill`、Postgres 非 clean dump 不保证覆盖恢复（R-19），正式环境发布前需按 DEPLOYMENT/ROLLBACK 在目标机演练 |
| 12 | Telegram iOS/Android 真机端到端验收 | **BLOCKED** | 本机无可用真机控制通道（无 `adb`/`xcrun devicectl`/USB 移动设备，见 `docs/A08_TELEGRAM_ACCEPTANCE.md` 预检）；无独立测试 bot 与独立 HTTPS 测试入口；真机用例执行 **0 项**。需创始人/ALMA 提供可控设备与独立测试入口后补验（T01–T24 清单已备） |
| 13 | 汇总《V1.0 交付验收报告》 | **PASS** | 本文件 + `docs/V1_LAUNCH_APPLICATION.md` + A04/A06 报告 + 证据目录 `docs/evidence/m4-a04/`、`m4-a06/`、`m4-a07/`、`ops-f08/` |

> 未通过项：**0 FAIL**；阻塞项：**1 BLOCKED**（第 12 项真机端到端）；未做项：**M4-A05**（依赖未开发的 M4-B20/B21/F11，需创始人书面批准）。

## 3. 实跑命令与数字汇总

| 命令 | 结果 |
| --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm test` | **71 文件 / 700 passed / 0 failed / 0 skipped**，89.68s，退出 0 |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 退出 0；9 个 workspace 项目全部 Done |
| `pnpm --filter web exec vite build --outDir /tmp/hash-a07-web --emptyOutDir` | 退出 0；主入口 `index-DKoyJA3m.js` 484.33 kB（gzip 156.92 kB），无 >500 kB 警告；目录已删除 |
| `pnpm --filter admin exec vite build --outDir /tmp/hash-a07-admin --emptyOutDir` | 退出 0；主入口 `index-BGRfQryP.js` 348.80 kB（gzip 111.70 kB）；目录已删除 |
| 禁词扫描 `rg -n "提现\|兑换现金\|充值\|下注\|赔率\|奖金\|返佣" apps/{web,admin,api}/src` | web 0 / admin 0 / api 1 行（黑名单常量） |
| 线上只读 `curl /api/health`、`/api/status`、公网 `/`、`/admin/`、匿名新端点 | 均符合预期（200 / 401），详见 `docs/evidence/m4-a07/redline-scan.txt` |

## 4. 文档完整性检查结果

**缺失：无**（15 份必备文档全部存在）。

**过时/需注意（本批仅做文档同步，未改代码/版本号）**：

| 文档 | 发现 | 处理 |
| --- | --- | --- |
| `docs/ROADMAP.md` | 顶部快照停留在 `main @ 3779f85`、70 文件 695、19/23 flag、宝箱池关闭、"待部署"；M4-B17–B22/F10 等条目标注"未部署/未合并" | 本批更新当前快照为 `main @ 4c36ad4` / 700 项 / 23/23 flag / 宝箱池启用 / 已部署，并同步 V0.3 A09 与 M4/V1.0 状态 |
| `docs/PROJECT_MASTER.md` | 「当前阶段」仍写 M2 · V0.2 | 本批更新为 M4 / V1.0（版本号仍 0.2.0，未 bump） |
| `docs/TASKS.md` 顶部快照 | 写"新增功能开关保持关闭"，与 OPS-F08 后 23/23 开启不符 | 本批同步 |
| `docs/ACCEPTANCE.md` | 内容为 V0.1 20 项历史验收清单 | 本批在顶部加注「V0.1 历史记录，最新见 M4_A07_ACCEPTANCE 等」，不改正文 |
| `docs/PRODUCT_PRD.md`、`docs/ARCHITECTURE.md`、`docs/API_SPEC.md` | 标题仍写 V0.1，但 API_SPEC 已增量收录至 M4-B16（V1.0）；PRD/ARCHITECTURE 未覆盖 V1.0 全貌 | 仅提出建议：正式发布前由 Agent 01/02 统一升版或补充 V1.0 章节 |
| `docs/LICENSE_AUDIT.md` | 标题 V0.1；依赖清单与当前 `package.json` 实测一致（无新增运行时依赖）；MPL-2.0（lightningcss）义务保留 | 仅建议：正式发布前重新生成 `pnpm licenses list` 快照并整理 NOTICE |
| 版本号 `APP_VERSION = '0.2.0'` | 与 `CURRENT_STAGE = 'M4 / V1.0'` 不一致，`/api/status`、`/api/dsh/status`、Me 页均显示 v0.2.0 | **已处理（2027-01-01 后续批次）**：经创始人同意 bump 为 `1.0.0`，同步 10 个 `package.json`、测试断言、验收脚本与文档（决策 D-66）；本验收批次当时未改；随后按受控流程 OPS-F09 部署上线，线上 `/api/status` 与公网已为 `1.0.0`（`docs/evidence/ops-f09/`） |

## 5. 缺口与风险（已同步 `docs/RISKS.md`）

- **R-23（新增，高·正式上线阻塞）**：Telegram iOS/Android 真机端到端验收 BLOCKED（无设备通道/独立测试 bot/独立 HTTPS 测试入口），真机执行 0 项；前端与 Mini App 流程目前仅有自动化测试、隔离浏览器 390×844 与内测站证据。
- **R-24（低，已部分修复）**：版本号 `0.2.0` 与 `CURRENT_STAGE=M4 / V1.0` 不一致——后续批次经创始人同意已 bump 为 `1.0.0`（见 D-66，待下次部署生效）；PRD/ARCHITECTURE/LICENSE_AUDIT 等文档仍存在 V1.0 口径滞后，建议正式发布前统一。
- **R-25（新增，中）**：内测站 23/23 flag 全开（含 `v10.risk` / `v10.support` / `v10.dsh_status` / `v10.factory` 与宝箱池），与正式环境默认值未区分；正式发布前需创始人逐项确认生产默认值。
- 既有正式上线阻塞项仍有效：R-04 Bot Token 曾暴露需重置；R-13/R-17/R-18 正式域名、进程托管/监控、生产 PostgreSQL 与备份；R-19 rollback.sh 限制；R-21 PG17 三读接口分接口 P95 边际；R-22 已校准。
- 商业化相关（M4-B20/B21/F11/A05）未开发且需书面批准 + 法务/平台政策审核。

## 6. 隔离环境收尾核对

- 未启动任何临时 API/数据库进程；`/tmp/hash-a07-web`、`/tmp/hash-a07-admin` 已删除；线上 4000 `/api/health` 仍 200、公网 200。
- 仓库仅新增验收文档与 `docs/evidence/m4-a07/` 证据，未改产品代码/测试/迁移/版本号/线上环境。
- 证据文件：`docs/evidence/m4-a07/{regression.txt,banned-words-scan.txt,redline-scan.txt}`。

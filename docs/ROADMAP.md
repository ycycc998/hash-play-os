# ROADMAP · V0.1 → V1.0 摘要（真实状态）

> 原则：一个小版本只解决一个核心问题；每个版本都要能独立验收、可回滚。所有涉及付费、公网、正式域名的动作都需创始人批准。
> 最近同步：2027-01-01（Asia/Phnom_Penh，M4-A07 / A09 批次）。设计规范：`docs/DESIGN_SYSTEM.md`（2026-12-31 起全版本沿用）

## 当前快照（2027-01-01 · M4-A07 / A09 后）
- **代码**：`main` @ `5c9cc0c`（`APP_VERSION=1.0.0`；含 PR #7 的 M4-B13–B19/B22/B16 与 M4-F07/F08/F10/F12、`5f13806` 首页 rhinoxcoin 外链卡片、R-22 `CURRENT_STAGE=M4 / V1.0`；本批只新增验收文档与证据）；全量测试 **71 文件 700 passed / 0 failed / 0 skipped**；`pnpm typecheck` 退出 0；迁移至 `0020_v10_game_factory.sql`；23 个 flag。
- **内测站**：`127.0.0.1:4000` / `https://www.hashtoy.shop` 已部署 `main @ 5c9cc0c`（OPS-F09，2027-01-01 03:59；web `index-BFuk4Y-E.js` / `index-D6Ut7Q2S.css`、admin `index-BGRfQryP.js` / `index-Bc306ciR.css`；`/api/status` version **1.0.0** / stage `M4 / V1.0`；迁移 `0020`；**23/23 flag 开启**；宝箱池 `explore_basic` / `explore_frame` 启用；bot 与隧道未动；部署证据 `docs/evidence/ops-f09/`）。
- **待部署**：无（`main @ 5c9cc0c` 已按受控流程 OPS-F09 部署并验证：web `index-BFuk4Y-E.js`、`/api/status` version `1.0.0`；证据 `docs/evidence/ops-f09/`）。
- **验收状态**：M4-A04 PASS、M4-A06 PASS、**M4-A07 部分通过（非真机部分 PASS，Telegram 真机端到端 BLOCKED 无设备通道）**、M4-A05 TODO（依赖 M4-B20/B21/F11，需创始人书面批准）、M3 A07 PASS / A08 BLOCKED / **A09 DONE**；上线申请书见 `docs/V1_LAUNCH_APPLICATION.md`，正式发布/切域名/生产库/商业化/Token 重置待创始人书面批准。
- **详细任务与验收**：已完成证据见 `docs/TASKS.md`、`docs/PROGRESS.md`、`docs/evidence/`；剩余任务见 `docs/M4_TASKS.md` 与 `docs/TASKS.md` 文末「M4 / V1.0 剩余任务」。

## V0.1 · 邀请增长地基（M1）— 已完成，内测已上线
- Telegram 登录（initData 服务端校验）、注册、平台 USER ID
- 专属邀请码、分享链接、二维码
- 首次有效邀请绑定 + 反作弊（自邀/重复/循环/无效 ref）
- 好友列表、站内通知、邀请统计、个人中心
- 基础运营后台（指标/用户/封禁/渠道/审计）
- 中英双语、移动端、基础安全、自动化测试、备份回滚
- **验收**：`ACCEPTANCE.md`、`M2_ACCEPTANCE.md`；M2 独立验收 A05 PASS（165/165，有条件通过）；A06 DONE
- **状态**：已完成并上线内测；`R01`/`R02`/`R05` 已完成；`R03` 正式域名 HTTPS、`R04` 生产 PostgreSQL 与备份演练仍 `TODO`（需创始人批准）

## V0.2 · M2 轻娱乐小游戏 — 已完成，内测已上线
- 三款无资金属性游戏：`parity` / `high-low` / `lucky-number`（承诺-揭示、幂等重试、验证、历史、分享）
- 结果仅娱乐判定 + 固定 `game_complete`（+1 HP / +2 XP，日限 5 次跨游戏共享）
- **状态**：后端、前端、验收完成（`M2_ACCEPTANCE.md`、`docs/evidence/`）

## V0.3 · M3 成长与运营体系 — 开发完成，验收除真机外已闭环
- HP/XP 账本与等级、每日任务/签到、积分明细、固定 `game_complete` 奖励
- **验收**：A07 PostgreSQL 17 独立实例验证 PASS（Agent 03 已复核）；A08 Telegram 真机端到端 **BLOCKED**（无真机通道，真机执行 0 项）；**A09 验收汇总 DONE**（2027-01-01，见 `docs/M3_ACCEPTANCE.md`、`docs/A08_TELEGRAM_ACCEPTANCE.md`、`docs/TASKS.md`）

## V0.4 · M4 更多免费游戏 + 成就 / 装饰 / 内部权益兑换 — 已完成，内测已上线
- 功能开关与审批框架（`GET /api/features`、后台开关页、RBAC 与审计）
- 三款新游戏：`hash-color` / `lucky-wheel` / `hash-flip`
- 成就、头像/头像框/徽章装饰、内部权益兑换（仅为平台内非现金虚拟权益）
- **验收**：M4-A02 隔离验收 PASS（全量 426 passed、浏览器 78 项检查、禁词 0 命中；真机抽检未做）；`v04.rewards` 需经审批流程开启；证据 `M4_V04_ACCEPTANCE.md`、`docs/evidence/m4-a02/`

## V0.5 · M4 轻量 CRM / 运营增长 — 开发完成并上线内测，独立验收未做
- 标签/备注、渠道分析、运营统计看板（UTC+7、区间 ≤90 天、真实聚合）
- 活动配置与参与、消息模板/批量派发（幂等、尊重 `notify_opt_in`）、用户反馈与回复
- 增长归因 G01–G08（`share_link` 渠道、chat_type 归因、漏斗、`start_param` 等）
- **状态**：`M4-B08`–`B12`、`M4-F05`–`F06` 已完成并随内测站部署（G07/G08）；`M4-A03` V0.5 独立验收未做；证据 `docs/evidence/m4-b08-b10/`、`m4-b11-b12/`、`m4-f05-f06/`、`v05-growth/`

## M4 / V1.0 完整版 — 开发与内测部署完成；非真机验收获 PASS，正式发布待创始人批准

### 已完成（已合入 `main`）
- **M4-B13**：哈希赛车 `hash-racing`（含 `/trace` 轨迹复算）+ 每日哈希解谜 `hash-puzzle`；已随 V1.0 部署（2026-12-30 11:30）
- **M4-B14**：好友对战 `duel`（建房/加入/双 seed 揭示/取消/过期/同对手日限；固定参与奖励 +1 HP / +2 XP）；后端已部署
- **M4-B15**：团队挑战 `team-challenge`、哈希闯关 `hash-stages`、探索宝箱 `explore-chest`；已部署内测（2026-12-30 20:42，迁移 0015，三开关已开启）
- **M4-F07**：哈希赛车（低端降级进度条）+ 每日解谜 + 好友对战页 `/duel`；已部署赛车/解谜，已随 OPS-F08 部署（含 `/duel` 页）
- **M4-F08**：团队挑战 `/team`、哈希闯关 `/stages`、探索宝箱 `/chest`、游戏大厅入口；已随 OPS-F08 部署内测
- **M4-F12**：路由级懒加载与首屏体积优化（43 项 Chrome 检查）；已随 V1.0 部署
- **M4-B17**：客服中心多轮工单 API（`v10.support`、迁移 `0016`、`tests/v10-support.test.ts` 7 项）；已随 OPS-F08 部署（`v10.support` 开启）
- **M4-B18**：风控审计 API（`v10.risk`、迁移 `0017`、`tests/v10-risk.test.ts` 5 项）；已随 OPS-F08 部署（`v10.risk` 开启）
- **M4-F10**：Mini App 客服中心 `/support` + 后台客服工作台 `/support` + 风控告警处置页 `/risk`（`tests/web/v10-support.test.tsx` 9、`tests/admin/v10-support.test.tsx` 5、`tests/admin/v10-risk.test.tsx` 5、`tests/admin/v10-nav.test.tsx` 4）；已随 OPS-F08 部署（`v10.support` / `v10.risk` 开启）
- **M4-B19**：DSH 只读监控 `GET /api/dsh/status`（`v10.dsh_status`、`DSH_READONLY_TOKEN`、迁移 `0018`、`tests/v10-dsh.test.ts` 5 项）；已随 OPS-F08 部署（`v10.dsh_status` 开启）
- **M4-B22**：安全与性能加固（迁移 `0019` 索引、游标分页、sessions 清理、路由分级限流、CSP 收口、verify 篡改测试、`tests/v10-b22.test.ts` 5 + `v10-verify-tamper.test.ts` 6）；已随 OPS-F08 部署
- **M4-B16 + M4-F09**：游戏工厂白名单模板草稿/校验/发布 API（迁移 `0020`、`v10.factory`、`tests/v10-factory.test.ts` 5）与后台 `/admin/factory`（`tests/admin/v10-factory.test.tsx` 6）；已随 OPS-F08 部署（`v10.factory` 开启）
- 证据：`docs/evidence/m4-b13/`、`m4-b14/`、`m4-b15/`、`m4-b17/`、`m4-b18/`、`m4-b19/`、`m4-b22/`、`m4-b16-f09/`、`m4-f07/`、`m4-f10/`、`m4-f08/`、`m4-f12/`

### 验收与发布门禁状态（2027-01-01）
- **P0 治理/安全**：全部完成（M4-B17/B18/B19/B22 + M4-F10）
- **P0 验收**：`M4-A04` **PASS**；`M4-A06` **PASS**；`M4-A07` **部分通过**（全仓回归 700 项、红线复核、文档完整性、上线申请书、回滚方案 PASS；**Telegram iOS/Android 真机端到端 BLOCKED**——无设备通道/独立测试 bot，真机执行 0 项）；`M4-A05` **TODO**（依赖 M4-B20/B21/F11，需创始人书面批准 + 法务/平台政策审核）
- **P2 扩展**：M4-B16 游戏工厂 + M4-F09 后台 UI 已完成并随 OPS-F08 部署（内测站开关开启；新发布模块默认停用）
- **P2 商业化预留（需创始人批准 + 法务/平台政策审核，默认关闭）**：`M4-B20` 会员/订阅/广告框架 + `M4-B21` 第三方接入骨架 + `M4-F11` 后台占位与受控开关
- **运维收尾**：OPS-F08 已完成最新 main 构建部署、宝箱池启用与 390×844 浏览器验收（11 路由 88 断言 PASS）
- **更早遗留**：M3 `A08` 真机端到端（BLOCKED）、`A09` 汇总（**DONE**）、`R03` 正式域名 HTTPS（TODO）、`R04` 生产 PostgreSQL 与备份演练（TODO）
- **正式发布待批准**：见 `docs/V1_LAUNCH_APPLICATION.md`（正式发布、切域名、生产 PostgreSQL、商业化书面批准+法务审核、Bot Token 重置）；`APP_VERSION` 已于 2027-01-01 经创始人同意 bump 为 **`1.0.0`** 并已随 OPS-F09 部署上线（`CURRENT_STAGE=M4 / V1.0`）

## 不做清单（全版本）
真实资金投注/充值/提现/可交易奖励；虚假数据；未经批准的付费服务。商业化能力（会员/订阅/广告/第三方）未获书面批准与法务审核前一律保持 `enabled=false`。

## 里程碑时间口径
- V0.1–V0.5 已按切片完成开发；M4 / V1.0 剩余 P0 治理与发布门禁需按 `docs/M4_TASKS.md` 依赖顺序推进（`B17/B18/F10`、`B19`、`B22` → `A04–A07`）。
- 正式发布、切正式域名或生产数据库需创始人书面批准；当前仅内测站可用。

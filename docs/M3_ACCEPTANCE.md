# M3 第一批后端验收 · 2026-12-29

## 硬性红线与环境提醒（务必最先遵守）

- HP 仅用于平台内部非现金娱乐权益；无提现、交易、兑换现金、充值、钱包、支付、转赠、投注筹码或返佣接口/字段；管理端调整表单须提示「HP 不可扣成负，XP 只增不减」。
- 积分来源全部为固定、与游戏输赢/命中率无关的小额激励（`game_complete` 仅 +1 HP / +2 XP，日限 5 次）。
- 所有统计/进度/余额均来自真实数据库查询，无虚假数据。
- 不要动运行中的 4000 API / `.pglite` / `.env` / 既有 `dist` / `@hashtoy_bot` / `cloudflared`（`0002_points.sql` 尚未应用到运行中的 `.pglite`）；自测请用 4010 端口 + 独立 `PGLITE_DIR`，完事停掉临时进程。
- 不引入新依赖，无微服务/K8s/队列/AI；pnpm 如遇依赖预检阻断，加 `--config.manage-package-manager-versions=false --config.verify-deps-before-run=false`。
- 不要回退仓库里原有的未提交改动：`README.md`、`docs/PRODUCT_PRD.md`、`docs/PROJECT_MASTER.md`。

交付范围：Agent 01（HP 娱乐积分、XP 成长经验、统一账本、成长等级、新手任务、每日益智任务、管理后台接口、测试与文档）。前端（Agent 02）尚未接入；运行中的 v0.2.0（4000 端口、`.pglite`、`@hashtoy_bot`、`cloudflared`）未触碰。

## 实际验证命令与数字

| 命令 | 结果 |
| --- | --- |
| `pnpm --config.manage-package-manager-versions=false install --lockfile-only --offline --ignore-scripts` | 退出 0；`resolved 398, downloaded 0`，仅登记 workspace 包 `@hash-play/point-engine` |
| `pnpm --config.manage-package-manager-versions=false --config.verify-deps-before-run=false typecheck` | 退出 0；8 个 workspace 项目 + 根 `tsconfig.json` 全通过 |
| `pnpm --config.manage-package-manager-versions=false --config.verify-deps-before-run=false test` | 退出 0；**14 文件，179 passed / 0 failed / 0 skipped**（16.43s；既有 165 + 新增 14） |
| 独立进程 `127.0.0.1:4010` + `PGLITE_DIR=artifacts/tmp-pglite-m3` 冒烟 | `/api/health` 200；`/api/points/me` 初始 0；`/api/tasks` 5 项（`Asia/Phnom_Penh`）；签到领取 200（+2 HP/+10 XP）；重复领取 409 `TASK_ALREADY_CLAIMED`；账本 2 条；后台 overview 与 5 条任务正常；结束后进程已退出并删除临时目录 |

## 新增测试覆盖

- `tests/points-engine.test.ts`（6 项）：`LEVEL_THRESHOLDS` 与 shared-types 对齐、来源表非负与输赢无关、等级边界与进度百分比、HP 非负 / XP 只增 / delta 非零整数校验、`Asia/Phnom_Penh` 日界周期键、`canClaimTask` 判断。
- `tests/points-api.test.ts`（8 项）：`0002_points.sql` 重复执行幂等、401/token 隔离/跨用户隔离/红线 404 检查、初始 0 与任务列表进度、未达标 400 / 未知 404 / 签到领取 / 重复领取 409、邀请与昵称任务联动、挑战完成进度推进 + `game_complete` 日限 5 次 + 幂等重试防重发、账本分页与只追加触发器（直写 UPDATE/DELETE 抛错）、后台 overview/ledger 过滤/adjust 校验与审计/viewer 403 留审计/task 启停审计。

## 关键设计与边界

- 周期时区固定 `Asia/Phnom_Penh`（UTC+7），每日任务 `period_key = YYYY-MM-DD`，新手/成就为 `lifetime`。
- 每日签到并入任务 `daily_signin`，不单设 `/api/signin`。
- `play` 成功同事务推进 `newbie_first_game` / `daily_play_3`（手动领取）并自动发放固定 `game_complete`（+1 HP/+2 XP，日限 5 次，按 `roundId` 幂等）。
- 已有 M1/M2 真实用户数据（`invited_by`、`nickname`、`game_rounds`）在查看/领取任务时自动对齐真实事实进度，无 GET 写库。
- `0002_points.sql` 仅在测试内存库与 4010 临时库执行，**尚未应用到运行中的 `.pglite`**；正式切换前需按发布流程备份并重启 API 触发自动迁移。

## 未完成 / 后续事项

- 前端 Agent 02 已完成接入，见下方前端交付章节。
- A07 的 PostgreSQL 17 独立实例执行验证已通过，待 Agent 03 复核；未执行部署/迁移运行库、未 bump 版本号至 0.3.0（正式发布时统一处理）、未 push。

## 给 Agent 02 前端的交接要点

1. 从 `@hash-play/shared-types` 导入 `LEVEL_THRESHOLDS`、`API_PATHS`、`ERROR_CODES`、`PointsMeResponse`、`PointLedgerItem`、`TasksResponse`、`ClaimTaskResponse`、`AdminPointsOverviewResponse`、`AdminPointLedgerItem`、`AdminAdjustPointsRequest`、`AdminTaskDefinition` 等。
2. 新错误码 `INSUFFICIENT_POINTS`、`INVALID_POINT_DELTA`、`XP_DECREASE_NOT_ALLOWED`、`TASK_NOT_FOUND`、`TASK_DISABLED`、`TASK_NOT_COMPLETED`、`TASK_ALREADY_CLAIMED`、`TASK_DAILY_LIMIT_REACHED` 已补齐 `apps/web` 中英文与 `apps/admin` 中文映射。
3. 任务文案请按 `task.nameKey` / `task.descriptionKey` 在 i18next 中补齐 5 条任务（`newbie_bind_invite`、`newbie_first_game`、`newbie_set_nickname`、`daily_signin`、`daily_play_3`）的 zh/en 文案。
4. 领取任务后直接使用 `ClaimTaskResponse.points` 刷新顶部 HP/XP/等级，使用 `ClaimTaskResponse.task` 更新该任务状态；按钮根据 `task.claimable` 控制，禁用状态按 `task.enabled` 展示。
5. 后台调整积分表单仅对 `super_admin` / `operator` 开放，`viewer` 只读；表单须显式提示「HP 仅限平台内非现金娱乐权益，不可扣成负；XP 只增不减」。
6. 界面文案严禁出现提现、兑换现金、充值、钱包、投注或返佣相关入口与虚假数值。

## Agent 02 前端交付 · 2026-12-29

- F20–F27 完成；16 文件 199 passed / 0 failed / 0 skipped；typecheck/build 退出 0。无新依赖/后端改动。
- 新增 tests/web/points.test.tsx 11 项、tests/admin/points.test.tsx 9 项。原 179 项保留，两个旧 M3 占位断言更新为真实路由/真实 0。
- 4010 + artifacts/tmp-pglite-m3-front-final：浏览器签到 +2 HP/+10 XP、账本两条；后台 +3 HP 后真实 5 HP/10 XP；任务停用成功。截图 artifacts/m3-front；390×844 无横向溢出。
- 浏览器连接宿主不可用，使用已有 Playwright + 本机独立无头 Chrome。沿用已有主题，无另造概念图；检查文案/四导航、紫色主题/进度、卡片间距、字号层级、移动端布局。原生绿色进度已修正为紫色。
- 两端 dist 从 artifacts/tmp-dist-backup 原样恢复；自己的临时 API 已停止；未动 4000/bot/隧道/.env/线上 .pglite；未部署、未 push、未改版本号。

### 给 Agent 03

1. 使用独立 4010 + 独立 PGLITE_DIR；4000 仍是 M2，不能用它验收 M3；不要迁移线上库。
2. 复核首页/我的、/points、/tasks、旧路由、四导航、真实初始 0、满级、账本正负号/分页。
3. 签到每日一次；新手/每日分组；挑战 2/3 → 3/3；领取刷新及四类错误。play 结果仅任务引导，无推算奖励。
4. viewer 无写表单/开关；operator 调整和任务启停必须确认；核查 HP 非负、XP 只增及后台审计。
5. 复核中英、暗色、390×844、Telegram 真机及生产 PostgreSQL。两项在前端交付时未做，PostgreSQL 的后续 A07 结果见下文。构建保留 >500 kB 提醒，非失败；正式发布需统一构建/迁移/版本号，现有 dist 保留 M2。

补充视觉证据：home/points/tasks 各以 390×844 检查浅色和深色，共 6 状态，横向溢出 0、pageerror 0。Telegram SDK 在独立浏览器默认浅色，深色截图显式切换已有 `.dark` class，仅验证样式，非 Telegram 真机主题联动验收。查看截图后确认四导航、文字层级、圆角间距、紫色进度及明暗对比延续现有主题；没有额外视觉方案或遗留布局偏差。

## 下一轮计划（A07 已执行；A08/A09 待办）

执行顺序与责任见 TASKS 的 A07–A09，作为 M3 发布前独立验收。

- **A07 PostgreSQL**：Agent 03 主验，Agent 01 协助；仅使用独立测试实例和合成数据，核验迁移幂等、并发领取与账本一致性、约束/回滚、UTC+7 日界与日限、权限审计和分页统计。报告保留数据库版本、脱敏命令/日志及真实断言结果。
- **A08 Telegram 真机**：A07 通过后，由 Agent 03 主验、Agent 02 协助；独立测试 bot + M3 HTTPS 测试入口，iOS/Android 实机覆盖登录、积分/任务/签到/挑战联动、主题切换、中英、四导航、安全区及滚动。保留设备版本、截图/录屏和接口前后值；不具备设备或入口时明确 BLOCKED。
- **A09 汇总**：更新独立验收结论、未通过项及复验记录，重跑全量回归和类型检查；未达到条件不标记 PASS。此计划不启动测试服务、不迁移线上库、不改现有 bot/隧道，也不授权正式部署。

## A07 执行结果 · 2026-12-29

按用户指令由 Agent 02 执行，PostgreSQL 17.11 / pg.Pool 独立测试库验收 **17/17、153 次用例断言通过**；默认回归 **199/199**、typecheck 通过。并发领取/调整/挑战、事务回滚、UTC+7 日界、账本约束与最终对账均通过，无后端改动。

可复跑入口：`bash scripts/verify-a07-postgres.sh`，自动创建并删除自己的临时容器；4010 API 已关闭。未操作生产环境或构建产物。完整范围、命令、证据与边界见 [A07_POSTGRES_ACCEPTANCE.md](A07_POSTGRES_ACCEPTANCE.md)。A07 标记执行 PASS、待 Agent 03 复核；A08 真机及 A09 汇总仍待办。

## A08 启动预检 · 2026-12-29

状态 **BLOCKED，真机执行 0 项**。本机缺少可用 adb/devicectl 通道，USB 清单未识别移动设备；未发现本轮独立测试 bot / M3 HTTPS 配置。没有以桌面 Telegram、浏览器模拟或手工主题 class 作为真机通过证据。

已准备 [A08_TELEGRAM_ACCEPTANCE.md](A08_TELEGRAM_ACCEPTANCE.md) 的双端 T01–T12 验收表与脱敏记录模板。待明确真机执行方式和独立测试入口后继续；本轮未启动服务、改 bot/隧道或部署。A09 仍待真机结果及 Agent 03 复核。

## A09 验收汇总 · 2027-01-01（Agent 03 独立复核）

| 项 | 状态 | 结论与依据 |
| --- | --- | --- |
| A07 · PostgreSQL 17 独立实例验证 | **PASS** | Agent 02 执行、Agent 03 复核确认：PostgreSQL 17.11 独立实例；`bash scripts/verify-a07-postgres.sh` 17/17 项、153 次断言通过（并发签到/调整/挑战、事务回滚、UTC+7 日界与日限、账本只追加与最终对账、权限审计）；无后端改动；临时容器/4010 已清理。期间全量回归 199/199、typecheck 退出 0。详见 [A07_POSTGRES_ACCEPTANCE.md](A07_POSTGRES_ACCEPTANCE.md)。此外 M4-A06（2027-01-01）在独立 PostgreSQL 17.12 再次完成迁移幂等（21 文件）、`pg_dump`/`psql` 全量恢复、恢复后 `/api/health` 200 与数据找回（`docs/M4_A06_ACCEPTANCE.md`）。 |
| A08 · Telegram 真机端到端验收 | **BLOCKED** | 本机无可用 adb/devicectl 通道，USB 清单未识别移动设备；未提供独立测试 bot / 独立 HTTPS 测试入口；真机用例 T01–T12（及 V0.4 增补 T13–T24）执行 **0 项**。未以桌面 Telegram、浏览器模拟或手工主题 class 代替真机证据。清单与记录模板见 [A08_TELEGRAM_ACCEPTANCE.md](A08_TELEGRAM_ACCEPTANCE.md)；待提供设备执行方式与测试入口后补验。 |
| A09 · 汇总 M3 验收结论与发布建议 | **DONE（本批完成）** | 本汇总 + 全量回归/类型检查重跑（2027-01-01 M4-A07 批次：`pnpm test` **71 文件 700 passed / 0 failed / 0 skipped**、`pnpm typecheck` 退出 0；基线已从 M3 的 14 文件 199 项增长到 V1.0 的 71 文件 700 项，M3 相关用例全部保留）。M3 功能（HP/XP 账本、等级、任务/签到、积分明细、后台调整与任务启停）已在主线与内测站运行；**发布建议**：M3 后端与前端验收为 PASS，PostgreSQL 可移植性已独立验证；唯一未闭环项为 Telegram 真机（A08，BLOCKED），不将其记为通过；正式发布仍须创始人书面批准并先补齐真机验收、Token 重置、正式域名与生产 PostgreSQL（见 `docs/V1_LAUNCH_APPLICATION.md`）。本批未改代码/测试/版本号，未部署、未 push。 |

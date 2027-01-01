# M4-A03 · V0.5 切片独立验收报告

- 验收角色：Agent 03（测试与交付工程师），独立重跑与复核，不采信开发自报数字。
- 日期：2027-01-01（Asia/Phnom_Penh，UTC+7）
- 基线：`main` @ `cb5f00f`（V1.1 版本号收尾部署完成；已含 V0.5 M4-B08..B12、M4-F05/F06 及 `v05.growth` G01–G08）；**补充回归轮 2027-01-01 23:35（UTC+7）在干净 HEAD `ff8eb04`（M4-B21 第三方接入已合并，工作树干净）上完成全量 `typecheck` 与 `pnpm test`**
- 结论：**PASS**（V0.5 全部核心验收项通过；无阻塞级缺陷，未修改任何产品代码；第 8 项全量回归已在干净 HEAD `ff8eb04` 实测：`typecheck` 0 错、`pnpm test` 89 文件 858 通过 / 0 失败 / 0 跳过）

## 1. 隔离与红线

| 项 | 做法 |
| --- | --- |
| 运行环境 | 独立进程监听 `127.0.0.1:4010`；独立 PGlite 目录 `artifacts/tmp-pglite-m4a03`；临时构建目录 `/tmp/hash-m4a03-web`、`/tmp/hash-m4a03-admin` |
| 配置来源 | 验收脚本使用显式合成 env + `loadConfig(env)` 启动 `createApp`，**不读取项目 `.env`**；管理员口令/Bot Token/用户资料均为隔离合成值 |
| 线上保护 | 未触碰线上 `127.0.0.1:4000`（`https://www.hashtoy.shop`）、`.pglite`、`apps/*/dist`、`.env`、`@hashtoy_bot`、`cloudflared`；未对线上库跑迁移；未改动线上开关 |
| 清理与复核 | 验收结束后关闭临时 4010 服务、删除 `artifacts/tmp-pglite-m4a03`、`/tmp/hash-m4a03-web`、`/tmp/hash-m4a03-admin`；复核 `4010` 无监听、线上 `4000 /api/health` 返回 200（`status:"ok", version:"1.1.0", database:"ok"`） |
| 证据脱敏 | 复制 `browser-results.json` 至 `docs/evidence/m4-a03/` 前已移除隔离会话 `token`；复核全部文本证据无密钥/密码/token |

## 2. 逐项验收结论

| # | 验收标准 | 结论 | 证据 / 命令与数字 |
| --- | --- | --- | --- |
| 1 | 标签 / 备注 RBAC 与纯文本存储（`GET/POST/DELETE /api/admin/tags`、`PUT /api/admin/users/:id/tags`、`GET/POST /api/admin/users/:id/notes`） | **PASS** | `artifacts/m4-a03/http-checks.ts` 的 `A03-CRM-RBAC`、`A03-CRM-TAGS`：viewer 4 类写均 `403 ADMIN_FORBIDDEN` 且持久化 `admin.crm.write_denied` 审计、不落库；operator 可写、重名 `409`、中文名回退 `tag_<hex>`、删除清理关联并返回 `removedLinks`；未登录/用户 token `401`；备注纯文本、审计仅记 `noteId/length` 不复制正文。原始结果：`docs/evidence/m4-a03/http-results.json` |
| 2 | 运营统计 / 渠道分析 SQL 对账（`/api/admin/analytics/channels`、`overview`、`funnel`） | **PASS** | `A03-ANALYTICS-EMPTY`、`A03-ANALYTICS-RECONCILE`、`A03-GROWTH-G06`：空库全 0 / 空数组；区间 `2026-12-29..2027-01-02`（5 天）共 **27 项字段**与库内原始 SQL 聚合逐字段比对 **diffs: []（误差 0）**；UTC+7 跨日边界正确；跨度 >90 天 / 日期倒置 / 格式非法均 `400`；viewer 只读（无写路由 404/405） |
| 3 | 活动与消息自动化（固定奖励、过期拒领、并发幂等、免打扰、单批上限、RBAC） | **PASS** | `A03-CAMPAIGNS-RBAC`、`A03-CAMPAIGNS-CONFIG`、`A03-CAMPAIGNS-JOIN`、`A03-MESSAGES-TEMPLATES`、`A03-MESSAGES-DISPATCH`、`A03-MESSAGES-CAP`：仅固定 HP/XP/内置装饰、`strict` 拒多余字段、`upcoming`/`ended`/`disabled` 拒领；参与 8 并发仅 1 次成功、重复 `409`、零奖励 `claimedAt=null`；派发尊重 `notify_opt_in`、等级筛选合并/矛盾 `400`、6 并发同幂等 key 仅 `[200,409×5]`；单批上限 `5005 → enqueued=5000, skipped=5`（177ms）；viewer 写 `403` 并写审计 |
| 4 | 用户反馈（`POST /api/feedback`、`GET /api/feedback/me`、`GET/PATCH /api/admin/feedback`、越权、XSS、限流、通知、边界） | **PASS（附观察项）** | `A03-FEEDBACK-USER`、`A03-FEEDBACK-ADMIN`：XSS 载荷纯文本原样保存；仅本人可读、跨用户隔离；限流 **5 条/小时**与滑窗恢复；后台列表无 `telegramId`、分页与状态筛选正常；回复写入 `support_reply`（豁免 `notify_opt_in`），审计不复制正文；viewer 写 `403` 并审计。**观察项**：V0.5 `PATCH /api/admin/feedback/:id` 允许回复 `closed` 工单并转为 `replied`（详见 §6） |
| 5 | `v05.growth` G01–G08（`startapp` 解析、归因、`chat_type` 优先、埋点、激活发奖、待审、冲正、漏斗） | **PASS** | `A03-FLAGS-OFF`、`A03-GROWTH-G01`、`A03-GROWTH-G02-G08`、`A03-GROWTH-G03`、`A03-GROWTH-G04`、`A03-GROWTH-G06`：7 个 `v05.*` 开关默认关闭、关闭态全 `403 FEATURE_DISABLED`；`--渠道`/旧链接/未知渠道落 `other`/`chat_type` 优先与退回/`inviterPreview` 无 ID；前端白名单埋点 `202`、拒 PII/服务端事件、60/min 限流；首局固定 `+5 HP / +10 XP`、1h≥6 进 `pending_review`、日上限 10、封禁冲正、只追加 |
| 6 | 前端 / 后台真实 Chrome headless 检查（隔离 4010 + `/tmp` 构建） | **PASS** | `artifacts/m4-a03/browser-check.ts`：**5/5 检查组、142 断言、0 FAIL**；Mini App（390×844 浅/深色）`/me`、`/campaigns`、`/feedback` 与后台（1440×900 / 390×844）6 页横向溢出全部 **0**；console error **0**、意外失败请求 **0**；XSS 未执行（`__a03fbweb=null`、`__a03adminreply=null`、`injectedImg=0`）；viewer 会话 **15 次 API 请求、nonGet=0**。证据：`docs/evidence/m4-a03/browser-results.json`、`browser-report.txt` 及 3 张截图 |
| 7 | V0.5 定向自动化测试 | **PASS** | `pnpm_config_verify_deps_before_run=false pnpm exec vitest run`（18 个 V0.5 测试文件）→ **18 文件 177 passed / 0 failed / 0 skipped**（21.31s） |
| 8 | 全量回归 / Typecheck | **PASS** | 干净 HEAD `ff8eb04`（工作树干净，含 M4-B21 合并）实测：`pnpm_config_verify_deps_before_run=false pnpm typecheck` → 9 个 workspace 包 + 根 `tsc --noEmit -p tsconfig.json` **exit 0（0 错）**；`pnpm_config_verify_deps_before_run=false pnpm test` → **89 文件 858 passed / 0 failed / 0 skipped**（122.15s，exit 0）。原始输出：`docs/evidence/m4-a03/typecheck.txt`、`docs/evidence/m4-a03/full-regression.txt`（详见 §5.2） |
| 9 | 禁词扫描（10 个中文禁词 + 12 个英文禁词） | **PASS（附注）** | `docs/evidence/m4-a03/banned-words-scan.txt`：`apps/web/src` 与 `apps/admin/src` 中文/英文均 **0 命中**；其余 `src` 目录英文 **0 命中**，中文 4 处字面命中均为敏感词黑名单常量或合规注释（见 §5） |

> 未通过项：**0 FAIL**（V0.5 范围内）。

## 3. 隔离 HTTP 独立验收明细（18/18 PASS）

来源：`artifacts/m4-a03/http-checks.ts`（结果存档 [http-results.json](evidence/m4-a03/http-results.json)、日志 [http-run.log](evidence/m4-a03/http-run.log)）。

- **开关与默认隔离（`A03-FLAGS-OFF`）**：7 个 V0.5 开关默认均为 `false`（`v05.analytics`、`v05.campaigns`、`v05.crm`、`v05.feedback`、`v05.growth_attribution`、`v05.growth_funnel`、`v05.growth_rewards`）；关闭态全部 V0.5 端点返回 `403 FEATURE_DISABLED`；未登录与跨身份 token 均返回 `401`。
- **空库零伪造（`A03-ANALYTICS-EMPTY`）**：`channels` / `overview` / `funnel` 在空库下均返回 `0` / 空数组。
- **增长 G01–G08**：
  - `A03-GROWTH-G01`：`parseStartParam` / `buildStartParam` 纯函数覆盖合法渠道、旧链接、非法码、非法渠道落 `other`、反向拼装一致。
  - `A03-GROWTH-G02-G08`：`--渠道`、旧链接、非法渠道、`start_param` 签名链路、`chat_type` 优先与退回、开关关闭不生效、`inviterPreview` 无 ID。
  - `A03-GROWTH-G03`：白名单事件 `202` 落库、`strict` 拒绝 PII 与服务端事件名、60/分钟/用户限流。
  - `A03-GROWTH-G04`：未激活不发奖、首局固定 `+5 HP / +10 XP`、同被邀请人幂等、并发仅 1 份、1 小时内 ≥6 进 `pending_review`、日上限 10、封禁冲正、只追加。
  - `A03-GROWTH-G06`：漏斗窗口（`landing_view=1, auth_success=42, invite_bound=23, activation_first=19, share_click=1`）、细分渠道与激励四态（`granted=17, pendingReview=1, reversed=1, denied=2`）与 SQL 对账一致；>90 天 / 倒置 / 格式非法均 `400`；viewer 可读；匿名/用户 `401`。
- **CRM 标签与备注（`A03-CRM-RBAC` / `A03-CRM-TAGS`）**：viewer 可读，POST/DELETE 标签、PUT 用户标签、POST 备注 4 类写操作均 `403` 并写 `admin.crm.write_denied` 且不落库；operator 创建/重名 `409`/中文名回退 `tag_<hex>`/冲突后缀/删除清理关联及 `removedLinks`/用户分配与筛选全部通过；未登录/用户 token `401`。
- **活动与消息自动化（`A03-CAMPAIGNS-*` / `A03-MESSAGES-*`）**：
  - viewer 写活动/模板/派发均 `403` 并写 `admin.campaign.write_denied` / `admin.notification.write_denied`。
  - 活动状态机：`active` / `upcoming` / `ended` 精确计算，`disabled` 对用户隐藏，非进行中拒领。
  - 参与并发：8 并发仅 1 次成功、重复 `409`、固定 HP/XP/装饰入账、账本幂等、零奖励活动 `claimedAt=null`。
  - 消息模板与派发：纯文本保存、`strict` 受众筛选校验、重复 `409`、审计；首批派发 `total=4, enqueued=3, skipped=1`；合并等级筛选 `total=2, enqueuedCount=1, skippedCount=1`；6 并发同 `idempotencyKey` 返回 `[200, 409, 409, 409, 409, 409]`；审计不复制正文；0 误发 `banned` 或 `notify_opt_in=false` 用户。
  - 单批上限：5005 个匹配活跃 opt-in 用户 → `total=5005, enqueuedCount=5000, skippedCount=5, notificationRows=5000`（耗时 `177ms`）。
- **用户反馈（`A03-FEEDBACK-USER` / `A03-FEEDBACK-ADMIN`）**：
  - XSS 载荷纯文本原样存储；`strict`/控制字符校验；仅本人可见、跨用户隔离；5 条/小时限流与滑窗恢复。
  - 后台列表无 `telegramId`、状态筛选与分页正常；回复写入 `support_reply` 站内通知（豁免 `notify_opt_in`），审计不复制正文；viewer 写 `403` 并写 `admin.feedback.write_denied`。
- **运营统计对账（`A03-ANALYTICS-RECONCILE`）**：
  - 范围 `2026-12-29..2027-01-02`（5 天，UTC+7）：**27 项字段**与库内原始 SQL 聚合误差为 **0**（`diffs: []`）。
  - 汇总核对：`newUsers=64, bindings=36, activations=21, conversionRate=58.33%`；`activeUsers=64, dauAverage=13.2, wau=64, gameRounds=24, gamePlayers=22`；HP `grantedTotal=114, grantedInRange=114, spentInRange=5, netInRange=109, circulatingBalance=109, inflationRatio=1.78, balancePerActive=1.7`；留存 `day1=1/64 (1.56%), day7=0/64 (0%)`；UTC+7 跨日边界 `boundaryD1` 为 `newUsers=1, bindings=1, activations=1, retentionDay1=100%`。
  - 终态隔离库规模：`users=5069, bindings=36, rounds=24, ledger=85, events=190, tags=3, notes=104, campaigns=5, notifications=5032, feedback=15`。

## 4. 真实 Chrome headless 浏览器验收（5/5 检查、142 断言、0 FAIL）

- 构建命令（输出至 `/tmp`，不触碰线上 `apps/*/dist`）：
  - `pnpm_config_verify_deps_before_run=false pnpm --filter web exec vite build --outDir /tmp/hash-m4a03-web --emptyOutDir` → 成功（`index-Du2kRuGo.js` 502.62 kB / gzip 162.63 kB，附注 >500 kB chunk 提醒）
  - `pnpm_config_verify_deps_before_run=false pnpm --filter admin exec vite build --outDir /tmp/hash-m4a03-admin --emptyOutDir` → 成功（主包 352.21 kB / gzip 112.76 kB，无 >500 kB 提醒）
- 运行脚本：`artifacts/m4-a03/browser-check.ts`（复跑时补齐开启隔离库 `v05.growth_attribution`，以使 `--group` / `--dm` 归因生效并产生真实绑定数据 `bindings=2`）。
- 实测结果（[browser-results.json](evidence/m4-a03/browser-results.json)、[browser-report.txt](evidence/m4-a03/browser-report.txt)）：
  - Mini App **light / dark 390×844**：`/me`、`/campaigns`、`/feedback` 横向溢出全部 **0**；console error **0**、意外失败请求 **0**；XSS 未执行（`__a03fbweb=null, __a03adminreply=null, injectedImg=0`）；活动参与与反馈提交均真实落库。
  - 后台 **operator 1440×900**：`/admin/tags`（2 行）、`/admin/analytics`（`newUsers=5, bindings=2, activeUsers=5, dauAverage=0.71, wau=5, gameRounds=2, conversionRate=100%, HP inflationRatio=1` 与 API 基准逐项完全一致）、`/admin/campaigns`、`/admin/messages`（含受众人数确认弹窗）、`/admin/feedback`（4 条真实记录、XSS 纯文本渲染）、`/admin/users/:id`（标签/备注纯文本）全部通过；溢出 `{analytics:0, feedback:0, user:0}`；console error **0**。
  - 后台 **operator 390×844**：6 个 V0.5 后台页横向溢出全部 **0**：`{tags:0, analytics:0, campaigns:0, messages:0, feedback:0, userDetail:0}`。
  - 后台 **viewer 只读**：遍历 V0.5 全部可读页面，无写入口、**15 次 API 请求中 `nonGet=0`（全部 GET）**、无 403 写拒绝、console error **0**。
- 截图证据（已肉眼核验，存 `docs/evidence/m4-a03/`）：
  - [web-feedback-xss-390.png](evidence/m4-a03/web-feedback-xss-390.png)：390×844 浅色反馈页，XSS 载荷与回复均以纯文本转义显示，无溢出。
  - [admin-analytics-1440.png](evidence/m4-a03/admin-analytics-1440.png)：1440×900 运营统计页，UTC+7 口径、真实指标与渠道漏斗分布清晰。
  - [admin-feedback-xss-1440.png](evidence/m4-a03/admin-feedback-xss-1440.png)：1440×900 反馈处理页，XSS 载荷与回复纯文本渲染、无 `telegramId`。

## 5. 定向测试、Typecheck 与禁词扫描

### 5.1 V0.5 定向 Vitest（全绿）
命令：`pnpm_config_verify_deps_before_run=false pnpm exec vitest run` 指定以下 18 个文件：
`tests/v05-crm.test.ts`、`v05-analytics.test.ts`、`v05-campaigns.test.ts`、`v05-feedback.test.ts`、`growth-startparam.test.ts`、`growth-attribution.test.ts`、`growth-events.test.ts`、`growth-rewards.test.ts`、`growth-funnel.test.ts`、`tests/web/growth.test.tsx`、`v05-campaigns.test.tsx`、`v05-feedback.test.tsx`、`tests/admin/growth.test.tsx`、`v05-analytics.test.tsx`、`v05-campaigns.test.tsx`、`v05-crm.test.tsx`、`v05-feedback.test.tsx`、`v05-nav.test.tsx`

结果：**18 passed (18)，177 passed (177)，0 failed，0 skipped，耗时 21.31s**。

### 5.2 全量回归 / Typecheck（干净 HEAD `ff8eb04` 实测，PASS）
- 首轮验收时另一并行窗口正在开发 M4-B21 第三方游戏接入（`packages/shared-types`、`packages/game-engine`、`apps/api`、`database`、`apps/admin/src/pages/GamesPage.tsx` 及 `0023_v10_third_party.sql`、`tests/v10-third-party.test.ts` 等未提交改动），按验收要求当时未对脏工作区跑全量回归，只做了 V0.5 定向测试。
- 补充回归轮：M4-B21 已由并行窗口提交进 `main`，工作树干净（`git status -s` 为空），HEAD `ff8eb04`（`ff8eb047492ee862bf190fec836e1cba0f3f8b95`），在其上实跑：
  - `pnpm_config_verify_deps_before_run=false pnpm typecheck` → `database`、`point-engine`、`achievement-engine`、`game-engine`、`shared-types`、`apps/api`、`apps/bot`、`apps/web`、`apps/admin` 全部 `Done`，根 `tsc --noEmit -p tsconfig.json` 通过，**exit 0，0 错误**（15.3s）。原始输出：`docs/evidence/m4-a03/typecheck.txt`。
  - `pnpm_config_verify_deps_before_run=false pnpm test` → **Test Files 89 passed (89)，Tests 858 passed (858)，0 failed，0 skipped**（122.15s，exit 0；比 V1.1 的 845 多 13 项，来自 M4-B21 新增测试）。`[test-summary] PASS — 858 passed, 0 failed, 0 skipped in 89 files`。原始输出：`docs/evidence/m4-a03/full-regression.txt`。
- 首轮在脏工作区看到的 `apps/admin/src/pages/GamesPage.tsx`、`tests/v10-third-party.test.ts` typecheck 错误在 `ff8eb04` 已全部消失。
- 说明：全量回归只读运行，未触碰线上 4000 / `.pglite` / `dist` / `.env`；本轮除 `docs/M4_A03_ACCEPTANCE.md` 与 `docs/evidence/m4-a03/` 两个路径外未改动/新增任何入库文件（测试生成的 `artifacts/vitest-results.json`、`artifacts/test-summary.md` 为既有 gitignored 产物）。

### 5.3 禁词扫描与危险 DOM 汇点扫描
原始输出见 [banned-words-scan.txt](evidence/m4-a03/banned-words-scan.txt)。

- 中文 10 词（`提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注`）：
  - `apps/web/src`：**0 命中**
  - `apps/admin/src`：**0 命中**
  - `apps/api/src`、`packages/game-engine/src`、`packages/point-engine/src`：共 4 处字面命中，分别为拒绝词黑名单定义（`apps/api/src/services/team-challenges.ts:45`）与合规说明注释（`apps/api/src/services/third-party.ts:219`、`packages/game-engine/src/index.ts:6`、`packages/point-engine/src/index.ts:6`），无任何用户可见文案或接口字段违规。
- 英文 12 词（`withdraw|deposit|betting|odds|payout|wager|jackpot|commission|rebate|recharge|topup|cashout`）：全部目录 **0 命中**。
- 危险 DOM 汇点（`dangerouslySetInnerHTML|innerHTML|outerHTML|eval(`）：`apps/web/src`、`apps/admin/src` 仅命中 3 条注释说明「不使用 dangerouslySetInnerHTML」，**0 实际调用**。

## 6. 缺陷与观察项（未改代码）

- **阻塞级缺陷**：**无**。
- **观察项 1（边界行为，非缺陷）**：V0.5 `PATCH /api/admin/feedback/:id`（`apps/api/src/services/feedback.ts`）对已处于 `closed` 状态的工单仍允许管理员回复，并将状态流转回 `replied`（同步写 `support_reply` 通知与审计）；这与 `docs/API_SPEC.md`「V0.5 用户反馈」一致（未规定关闭后拒绝回复）。V1.0 演进的客服多轮工单（`support_tickets`）已强制返回 `409 TICKET_CLOSED`（见 M4-A04）。如产品要求 V0.5 旧入口也禁止对 `closed` 工单回复，可单独排期补拦截。
- **观察项 2（构建体积提醒）**：本次隔离构建 `apps/web` 时 Vite 提示 `index-Du2kRuGo.js` 为 `502.62 kB`（略超 500 kB 阈值，gzip `162.63 kB`），系 V1.1 累计功能体积所致，非 V0.5 功能缺陷。
- **观察项 3（验收脚本自校）**：初版 `artifacts/m4-a03/browser-check.ts` 仅开启了 4 个 CRM/统计/活动/反馈开关而未开启 `v05.growth_attribution`，导致 `--group` / `--dm` 邀请参数按关闭态隔离规则被静默忽略（`bindings=0`）；在隔离库补开 `v05.growth_attribution` 后复跑即 `5/5 checks, 142 assertions, 0 FAIL`。
- **观察项 4（并行窗口，已消除）**：首轮 `apps/admin/src/pages/GamesPage.tsx` 与 `tests/v10-third-party.test.ts` 的 typecheck 错误属于当时在途的 M4-B21 改动；M4-B21 合并为 `ff8eb04` 后已在干净 HEAD 复跑，`typecheck` 0 错、全量 `pnpm test` 858/858 通过（见 §5.2）。

## 7. 交付与边界

- 首次提交（`329233a`）仅新增 `docs/M4_A03_ACCEPTANCE.md` 与 `docs/evidence/m4-a03/`（8 个文件）；补充回归轮新增 `docs/evidence/m4-a03/full-regression.txt`、`docs/evidence/m4-a03/typecheck.txt` 并更新本报告第 8 项与 §5.2，仍只涉及这两个路径。未修改任何产品代码、测试、迁移、版本文件或 `docs/TASKS.md` / `docs/PROGRESS.md` / `docs/CHANGELOG.md`；状态行由主对话补登记。
- 临时验收脚本保存在 gitignored `artifacts/m4-a03/`，临时库与 `/tmp` 构建产物已清理；复核线上 `127.0.0.1:4000 /api/health` 正常（200）。
- 仅本地 commit，不 push。

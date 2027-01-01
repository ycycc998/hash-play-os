# M5 / V1.1 · 免费赛季 · 真实榜单 · 连签留存 独立交付验收报告

- 验收角色：Agent 03（测试与交付工程师），独立重跑，不采信开发自报数字。
- 日期：2027-01-01（Asia/Phnom_Penh）
- 基线：`main` @ `58381cf`（M5-B01..B12、M5-F01..F08、M5-OPS01 已合并；**未部署**，线上内测站仍为 schema 0020 / V1.0）；验收中发现 1 处可复现的测试稳定性缺陷并做最小修复（独立提交 `704da6c`，1 行 testid，无用户可见行为变化），`main` 现为 `704da6c`
- 验收范围：**M5-A01、M5-A02、M5-A03、M5-A04、M5-A05**
- 结论：**A01 PASS / A02 PASS / A03 PASS / A04 PASS / A05 PASS**；未发现阻塞级功能缺陷；除 1 处最小修复（`704da6c`）外未修改任何产品代码、未修改任何测试或迁移。已知观察项写入 `docs/RISKS.md`（R-26 / R-27 / R-28）。

## 1. 隔离与红线

| 项 | 做法 |
| --- | --- |
| 运行环境 | 隔离 API `127.0.0.1:4010`（真实 HTTP / Chrome headless）；独立 PGlite 目录 `artifacts/tmp-pglite-m5a01*`、`artifacts/tmp-pglite-m5a02`、`artifacts/tmp-pglite-m5a03`、`artifacts/tmp-pglite-m5a04`、`artifacts/tmp-pglite-m5a05-dsh`、`artifacts/tmp-pglite-m5a-browser`（全部用后删除）；临时前端构建 `/tmp/hash-m5a-web-dist`、`/tmp/hash-m5a-admin-dist` |
| 配置来源 | 验收脚本使用显式合成 env + `loadConfig(env)` / `createTestApp`，不调用 `loadLocalEnv()`，不读取项目 `.env`；bot token / 管理员密码 / 用户资料均为隔离合成值 |
| PostgreSQL 17 | 本机 Docker Desktop 处于手动暂停状态（未改动）。按 M4-A06 做法在 `/tmp/hash-m5-pg` 用 micromamba（conda-forge）安装独立 **PostgreSQL 17.12**，仅绑定 `127.0.0.1:55438`，临时数据目录；验收后停止进程并删除整个 `/tmp/hash-m5-pg` |
| 线上保护 | 未连接/重启/触碰线上 `127.0.0.1:4000`、`.pglite`、`apps/*/dist`、`.env`、bot、隧道；未对 `.pglite` 跑迁移；未改动任何线上开关；未部署、未 push |
| 清理 | 临时 API / Chrome / PG17 / 临时 PGlite 目录均已停止或删除；结束时确认 4010 无监听、线上 4000 `/api/health` 仍 200、`apps/*/dist` 未被覆盖（质量门禁哈希校验通过） |

## 2. 逐项验收结论（M5-A01..A05）

| 任务 | 验收标准（照抄 `docs/M5_TASKS.md`） | 结论 | 证据路径 / 命令与真实数字 |
| --- | --- | --- | --- |
| **M5-A01** | M5.0 共用基础独立测试：PGlite + PostgreSQL 17 双验证迁移幂等、触发器、错误码 403 隔离、隐私默认值（opt-in=false、通知偏好默认开、system 不可关） | **PASS** | 证据 `docs/evidence/m5-a01/`（`verification.md`、`pglite-db.json`、`pg17-db.json`、`http-flags-defaults.json`）。PGlite **18/18 PASS**；PostgreSQL 17.12 **18/18 PASS**（同脚本 `artifacts/m5-a/a01-db.ts`）：迁移 `0000..0022` 共 **23 文件**（含 `0021_v11_retention.sql`）首次全部应用、同连接重复 0、重开重复 0、`_migrations` 23 行；6 个 `v11.*` flag 全默认 `enabled=false` / `requires_approval=false`；`feature_flags` 29；种子赛季 draft + 7 任务 25 HP/50 XP；迁移零用户数据；0021 SQL 重复执行两次幂等；索引/CHECK/唯一 active/只追加触发器（UPDATE/DELETE 被 `user_season_claims_immutable` 拒绝）；隐私默认 opt-in=false；通知偏好默认全开且 `system_enabled=false` 被 CHECK 拒绝。隔离 4010 真实 HTTP **45/45 PASS**：11 个 M5 用户端接口 + 管理端 `/api/admin/seasons` 未登录 401 / flag 关 403 `FEATURE_DISABLED`；启用对应 flag 后隐私默认 false（GET 不写库）、`PRIVACY_UPDATE_INVALID` 400、`privacy_updated`/`notification_prefs_updated` 审计无敏感 PII、`systemEnabled` 携带即 400 |
| **M5-A02** | M5.1 独立验收：并发幂等、跨日/跨窗口、flag 关闭隔离、奖励总量上限核对（≤25 HP / 50 XP 赛季、≤3 HP / 6 XP 连签额外）、禁词/隐私扫描、真实 Chrome 390×844 浅/深色 | **PASS** | 证据 `docs/evidence/m5-a02/`（`verification.md`、`http-results.json`、`browser-results.json`、`banned-scan.txt`、5 张截图）。真实 HTTP **83/83 PASS**：8 并发赛季领取 → **1×200 / 7×409 `SEASON_ALREADY_CLAIMED`**、重复 409、未达标 409、未知任务/赛季 404、多余字段 400；全 7 任务领取合计 **25 HP / 50 XP**（≤ 上限）、账本 14 行、`/api/seasons/me` totals 7/25/50、API=账户=SUM(账本)；窗口前旧局不计入（窗口边界独立 SQL 对账误差 0）、draft/ended/upcoming 领取 403、已有 active 发布 409；6 并发同日签到 → 1×200/5×409 仅 +2/+10、跨日 2→3、断签重置 1 且 longest 保持 8、第 7 日 6 并发 → 1×200/5×409 发 **+3 HP / +6 XP 仅一次**（幂等键 `streak7:<cycle_start>:<uid>:HP\|XP`）、第 8 天 `cycleDay=1` 无额外、第 14 天再发、14 日额外合计 **6 HP / 12 XP**（≤6/12）；flag 关既有 `daily_signin` 响应无 `streak` 键且不写 `user_streaks`。真实 Chrome headless 390×844（浅色中文 + 深色英文，`html.dark` 生效）：`/season` 头部/倒计时/7 任务/5/5、双击领取仅 +3/+6 一次、连签 Sheet 7 格与第 7 日额外 +3 HP/+6 XP、双击签到 +2/+10 一次且 `currentStreak=1`；`/season` 与连签 Sheet 溢出 0、console error 0、中英文禁词 0、对比度 ≥4.5、i18n 对齐；本项浏览器视图 67/67 PASS。禁词：web/admin 0 命中，api 仅队名黑名单常量 1 行 |
| **M5-A03** | M5.2 独立验收：榜单对账、隐私扫描（他人看不到未 opt-in 用户）、并列规则、精选轮换确定性、额外奖励并发、flag 隔离、浏览器验收 | **PASS** | 证据 `docs/evidence/m5-a03/`（`verification.md`、`http-results.json`、`browser-results.json`、6 张截图）。真实 HTTP **47/47 PASS**：榜单与独立 SQL 对账**误差 0**（排名/分数/userId/总分人数一致）；`admin_adjust +500` 不计入、负 XP 被 DB CHECK 拒绝、周外 XP/HP 不计入；未 opt-in carol 不出现在 alice 结果、非好友/非队友不出现；并列按最早入账再 userId 升序；展示名 nickname→名+姓→`玩家`（不回退 username）；响应递归零 `telegramId/username/serverSeed` 等键；未知/缺失/多余 scope → 400 `LEADERBOARD_SCOPE_INVALID`；隐私开关即时生效（PATCH 清空 60s 缓存，队友榜单前后 1↔2 行）；榜单零写库零奖励；55 好友 Top50 → items=50/total=56/me.rank=56；精选 `sha256("featured:<date>") % 3` 与独立计算一致（2027-01-01 → `parity`）、14 日期纯函数一致、跨日验证（2027-01-03 → `lucky-number`）；非精选仅 +1/+2、精选首次本局 +2 HP/+4 XP、同日再次不发、账本 2 条幂等键 `featured:<date>:<uid>:HP\|XP`；6 并发加奖仅 **1 次 granted**；无可用玩法 `gameCode:null`；`play` 响应字段不变且既有局 `verify valid=true`。真实 Chrome 390×844 浅/深色：`/leaderboard` 隐私引导 → 开关 PATCH → 队友即时可见（2 行 `Bob 6 XP #1 / Alice 38 XP #2 我`）、周期与口径说明、无用户名；`/games` 精选卡位于列表上方 + 已完成勾 + 点击进入玩法页；首页精选卡；深色英文 i18n；本项浏览器视图 68/68 PASS |
| **M5-A04** | M5.3 独立验收：RBAC/审计/越权、通知过滤、收藏只读、后台校验上限、XSS/纯文本、禁词、全路由浏览器（浅/深色 390×844 + 后台 1440） | **PASS** | 证据 `docs/evidence/m5-a04/`（`verification.md`、`http-results.json`、`browser-results.json`、`banned-scan.txt`、6 张截图）。真实 HTTP **68/68 PASS**：viewer 读写（季节/工厂）4+ 次写全部 403 并持久化 `admin.season.write_denied`/`admin.factory.write_denied` 审计、零数据；operator 创建/编辑/发布/结束 200 + 4 类审计（meta 无 PII）、重复/状态冲突 409、唯一 active 409 `SEASON_OVERLAP`（DB active=1）；上限/`.strict()` **17/17** 400 `VALIDATION_ERROR`（任务 1–10、target 1–100、HP 1–20、XP 1–40、时长 3–60 天、ends>starts、非法 metric、ISO 缺时区、多余字段、重复 code、试图改积分/账本）；后台全程 `point_ledger` 行数不变；`range_split_multi` 非法参数 **16/16** 400 `FACTORY_CONFIG_INVALID`（权重/概率/赔率/押注/payout/script/重叠/空隙/越界/不可达/未声明/脚本标签），operator 发布 403（仅 super_admin），发布模块 `enabled=false` 且不进大厅；收藏计数与独立 SQL 误差 0、空数据全 0 不编造、POST/PATCH/DELETE 404、GET 不写库、无交易/赠送字段；通知过滤：flag 关不过滤、social 关 0 条/开 1 条、总开关关仍拦截、task 关 0 条/开 1 条、system 全关+总开关关仍创建 `support_reply`、`systemEnabled=false` 400；XSS 载荷原样纯文本存储/返回（赛季名、昵称、榜单 displayName）。真实 Chrome 390×844 浅/深色：`/collection` 四组计数与 API 一致、只读无交易入口；`/me` 4 类开关、系统类置灰「无法关闭」、点击 task 持久化；`/admin/seasons`、`/admin/factory` 1440 宽溢出 delta=0、禁词 0、console error 0；后台赛季名 XSS 与榜单昵称 XSS 浏览器断言纯文本无 `img[src=x]`/无脚本执行/无 alert；本项浏览器视图 73/73 PASS |
| **M5-A05** | 全量回归 + 独立验收 + 交付文档：全量 `pnpm test` / `pnpm typecheck` / `pnpm build`、PG17 迁移幂等、隔离 4010 HTTP 断言、禁词/隐私扫描、更新《M5 / V1.1 交付验收报告》与《V1.1 上线申请书》+ 回滚方案（关闭全部 `v11.*` 即回到 V1.0 行为） | **PASS** | 见 §3 全量回归与质量门禁 + §4 证据索引；产出 `docs/M5_ACCEPTANCE.md`（本文件）、`docs/V11_LAUNCH_APPLICATION.md`、`docs/evidence/m5-a05/`（含 DSH 复核 `dsh-v11.json`、`verification.md`、`regression.txt`）；DSH 独立复核 **10/10 PASS**（401/403/200、v11 四键与独立 SQL 一致、零 PII、慢查询日志 5 条仅逻辑名+耗时）；PG17 已由 A01 双库验证 18/18；全量回归与质量门禁（含最小修复后 **6/6 PASS**）见 §3.1/§3.2 |

> 未通过项：**无（0 FAIL）**。测试稳定性缺陷：质量门禁初次实跑发现 `NotificationPrefsSection` 加载骨架复用 `data-testid="notify-prefs"` 导致 `tests/web/v11-notify-prefs.test.tsx` 在高 CPU 争用下偶发竞态（只渲染 1 个总开关）；已做 1 行最小修复（独立提交 `704da6c`，加载态改用 `notify-prefs-loading`，用户可见行为不变），修复后全量 **88 文件 845 passed**、质量门禁 **6/6 PASS**。其余既有前端限时查询在极端 CPU 争用下的偶发超时观察见 R-27。

## 3. 全量回归与质量门禁

### 3.1 全量回归（本批独立实跑）

| 命令 | 真实结果 |
| --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm test`（修复前基线） | **88 文件 845 passed / 0 failed / 0 skipped**（Duration 171.90s，退出 0；`artifacts/m5-a-regression/test.log`、`artifacts/test-summary.md`）；含 `tests/m5-*.test.ts` **8 文件 56 项**、`tests/web/v11-*.test.tsx` **6 文件 70 项**、`tests/admin/v11-*.test.tsx` **2 文件 16 项**（M5 自动化测试合计 16 文件 142 项） |
| `pnpm_config_verify_deps_before_run=false pnpm test`（最小修复 `704da6c` 后复跑） | **88 文件 845 passed / 0 failed / 0 skipped**（Duration 108.44s，退出 0；`artifacts/m5-a-regression/test-after-fix.log`） |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 退出 **0**（修复前与修复后各一次；database / achievement-engine / game-engine / point-engine / shared-types / api / bot / web / admin + 根 `tsc --noEmit`） |
| `pnpm --filter web exec vite build --outDir /tmp/hash-m5a-web-dist --emptyOutDir` | 退出 **0**（`✓ built in 544ms`；仅写 `/tmp`） |
| `pnpm --filter admin exec vite build --outDir /tmp/hash-m5a-admin-dist --emptyOutDir` | 退出 **0**（`✓ built in 805ms`；仅写 `/tmp`） |

### 3.2 M5-OPS01 质量门禁实跑（`node scripts/quality-gate.mjs`）

- 门禁脚本只写 `/tmp/hash-m5f3-{web,admin}-dist` 并前后校验线上 `apps/*/dist` 整目录 sha256 未变；不读取/改写 `.env`，不访问 4000 / `.pglite` / 线上开关。
- **修复前 3 次实跑**（`quality-gate-run1/2/3.log`）：均 **5/6 PASS**（typecheck / build / banned / migrate 23 迁移 / browser 116 断言全部 PASS）；`test` 步骤在本机高 CPU 争用（外部工作区并行 vitest，load average 18–86）下暴露既有前端测试的时序问题：run1 `tests/web/web-app.test.tsx:455` `findByAltText` 默认 1s 等待超时；run2 `tests/static-hosting.test.ts` `beforeAll` 30s hook 超时 + `tests/web/v11-notify-prefs.test.tsx:178` 竞态；run3 再次 `tests/web/v11-notify-prefs.test.tsx:178` 竞态（`expected 5 switches got 1`）。
- **根因与最小修复**：`apps/web/src/components/NotificationPrefsSection.tsx` 在加载骨架态与数据态复用同一 `data-testid="notify-prefs"`，测试 `await findByTestId('notify-prefs')` 在数据返回前即命中加载态，随后同步断言 5 个开关 → 偶发只得到总开关 1 个。最小修复（独立提交 **`704da6c`**，1 行）：加载态改用 `data-testid="notify-prefs-loading"`，数据/错误态保持 `notify-prefs`；**用户可见文案、布局、交互、接口均不变**；未修改任何测试。
- **修复后复跑**（`quality-gate-run4.log`、`artifacts/quality-gate/summary.json`）：**6/6 PASS，总耗时 138.2s，退出码 0**：
  - `typecheck` PASS（11.2s，exit 0）
  - `test` PASS（106.7s，**88 文件 845 passed / 0 failed / 0 skipped**）
  - `build` PASS（1.2s，web/admin 构建到 `/tmp`，线上 `apps/*/dist` 哈希未变）
  - `banned` PASS（0 违规；1 处内部敏感词黑名单定义行豁免）
  - `migrate` PASS（23 迁移 `0000..0022` 首跑应用 23 / 同连接重复 0 / 重开目录重复 0）
  - `browser` PASS（`scripts/m5-f03-f04-acceptance-browser.ts` 退出 0，**116 项断言 PASS**，隔离 4010 + 独立库 + `/tmp` 构建）
- 修复后最终 HEAD：全量 `pnpm test` 845 passed（108.44s）、`pnpm typecheck` 退出 0、web/admin `/tmp` 重构成功、独立浏览器验收重跑 **166/166 PASS**（`artifacts/m5-a/m5a-browser-after-fix.log`）。
- 仍在极端 CPU 争用下可能偶发的既有测试（非 M5 代码缺陷，未改测试，见 R-27）：`tests/web/web-app.test.tsx` 的 `findByAltText`（默认 1s 超时）与 `tests/static-hosting.test.ts` 30s hook；独占/正常负载下 845/845 通过。

## 4. M5-B12 / M5-OPS01 独立复核与证据索引

- **M5-B12 DSH 只读指标扩展**（`artifacts/m5-a/a05-dsh.ts` → `docs/evidence/m5-a05/dsh-v11.json`）：**10/10 PASS**。无/错/用户/管理员 token 401 `DSH_UNAUTHORIZED`；正确 token + `v10.dsh_status=false` 403 `DSH_DISABLED`；开启后 200，`v11` 恰好 4 键 `{seasonsActive:1, seasonClaims24h:2, streakActiveUsers24h:2, leaderboardOptInCount:1}` 与独立 SQL 期望一致；递归键名零 PII/密钥，响应不含测试用户名/telegram id/token；`SLOW_QUERY_LOG_MS=0` 捕获 5 条慢查询日志（`dsh.flag_gate/schema_version/feature_flags/activity24h/v11_metrics`），仅含 `{event,query,durationMs,thresholdMs}`（另带 pino 请求 `reqId`），无 SQL/参数/URL/IP/token/PII；只读不写库。
- **证据索引**：
  - `docs/evidence/m5-a01/`：`verification.md`、`pglite-db.json`、`pg17-db.json`、`http-flags-defaults.json`
  - `docs/evidence/m5-a02/`：`verification.md`、`http-results.json`、`browser-results.json`、`browser-all.json`、`banned-scan.txt`、`web-season-390-{light,dark}.png`、`web-season-claimed-390-light.png`、`web-streak-sheet-390-{light,dark}.png`
  - `docs/evidence/m5-a03/`：`verification.md`、`http-results.json`、`browser-results.json`、`web-leaderboard-{privacy-390-light,390-light,390-dark}.png`、`web-home-featured-390-{light,dark}.png`、`web-games-featured-390-light.png`
  - `docs/evidence/m5-a04/`：`verification.md`、`http-results.json`、`browser-results.json`、`banned-scan.txt`、`web-collection-390-{light,dark}.png`、`web-me-notify-390-{light,dark}.png`、`admin-seasons-1440-light.png`、`admin-factory-1440-light.png`
  - `docs/evidence/m5-a05/`：`dsh-v11.json`、`banned-scan.txt`、`regression.txt`、`quality-gate-run4-summary.json`、`verification.md`
- 独立验收脚本位于 gitignored `artifacts/m5-a/`（`a01-db.ts`、`a01-http.ts`、`a02-http.ts`、`a03-http.ts`、`a04-http.ts`、`a05-dsh.ts`、`m5a-browser.ts`），可按相同隔离前置复跑。

## 5. 禁词 / 隐私扫描

原始输出：`docs/evidence/m5-a02/banned-scan.txt`（同 `m5-a04/`、`m5-a05/`）。

| 范围 | 中文 10 禁词（提现/兑换现金/充值/下注/押注/赔率/奖金/返现/返佣/投注） | 英文可见文案 |
| --- | --- | --- |
| `apps/web/src` | **0 命中** | 渲染值 0 命中（内部 i18n key `streak.bonus` / testid `streak-bonus-note` 含内部词，见 R-26） |
| `apps/admin/src` | **0 命中** | 0 命中 |
| `apps/api/src` | 仅 `services/team-challenges.ts:45` 内部敏感词黑名单常量行（沿用 M4_A04/A07 口径，非用户可见文案） | 0 命中 |
| M5 接口响应 | 全部验收响应扫描 **0 禁词**；零 `telegramId` / 完整 `username` / `serverSeed`（榜单仅内部 UUID userId + 脱敏 displayName） | — |

## 6. 缺陷与观察项

- 阻塞/功能缺陷：**无**。
- 已最小修复（独立提交 **`704da6c`**，`fix(web)`）：`NotificationPrefsSection` 加载骨架复用 `data-testid="notify-prefs"` 导致 `tests/web/v11-notify-prefs.test.tsx` 在高 CPU 争用下竞态（全量测试 3 次门禁中 2 次失败）；修复为加载态 `notify-prefs-loading`（1 行，无用户可见行为变化）；修复后全量 845/845 通过、质量门禁 6/6 PASS、独立浏览器验收 166/166 PASS。未修改任何测试或迁移。
- 观察项（已写入 `docs/RISKS.md`）：
  - **R-26**（低）：英文源码词边界扫描命中内部标识符 `streak.bonus` / `streak-bonus-note`；用户可见文案为「第 7 日额外…」/「Day 7 extra…」，渲染文本 0 命中；如需严格源码 0 命中可仅重命名 key/testid（未实施）。
  - **R-27**（低）：`v11-notify-prefs` 竞态已由 `704da6c` 修复；剩余既有前端限时查询 `tests/web/web-app.test.tsx:455`（`findByAltText` 默认 1s）与 `tests/static-hosting.test.ts` 30s hook 在极端 CPU 争用下仍可能偶发超时（正常/独占负载 845/845 通过）；建议显式调高这些查询/hook 的超时或在独占机器运行验收（本次未改测试）。
  - **R-28**（低）：榜单 60s 进程内缓存下昵称变更最多延迟 60s 反映；隐私开关 PATCH 清空缓存即时生效（已实测）；可在昵称更新后调用 `clearLeaderboardCache()` 优化（未实施）。
- 补充观察（非缺陷）：`apps/admin` 当前为浅色主题（无深色切换）；深色 context 渲染与浅色一致，后台按 1440 宽度校验溢出 0/禁词 0/console error 0（截图保留 1440 浅色）。
- 验收脚本自校记录（非产品缺陷）：A02/A03 脚本在编写时按规格修正过 3 处测试假设（carol 未 opt-in 时的好友范围、非精选局已得 +1/+2 的累计期望、负 XP 由 DB CHECK 直接拒绝）；A04 脚本修正 1 处审计 meta 键顺序比较（改为解析后比较）；浏览器脚本补充 2 处页面切换等待（`/games/:code` 承诺区、隐私引导消失）。修正后全部 PASS。

## 7. 隔离环境收尾核对

- 4010 / 55438：验收结束时无监听；`artifacts/tmp-pglite-m5a*` 已删除；`/tmp/hash-m5-pg` 已删除；`/tmp/hash-m5a-{web,admin}-dist` 为 `/tmp` 临时产物。
- 线上 `127.0.0.1:4000` `/api/health` 仍 200；线上 schema/flag/bot/隧道均未改动；仓库仅新增验收文档与 `docs/evidence/m5-a0*/` 证据（`docs/evidence/m5-f03-f04/` 由门禁默认脚本重写的 3 张截图已还原为 HEAD）。
- 仓库改动：验收文档/证据（本次提交）+ 1 行最小修复 `704da6c`（`apps/web/src/components/NotificationPrefsSection.tsx`）；未修改任何测试或迁移。
- 未部署到内测站、未开启任何 `v11.*` 开关、未执行 M5-OPS02（需创始人书面批准）。

# V0.5 增长 · G07 独立验收记录

日期：2026-12-29（Asia/Phnom_Penh）。范围：`docs/GROWTH_V05_SPEC.md` 的 G01–G06 全部交付物（迁移 0005–0008、后端归因/埋点/激励/漏斗、Web 端分享与落地横幅、后台增长漏斗页）。
**本文档是开发自测验收，不是 Agent 03 独立复核，也不代表已部署。** 所有执行均使用独立 PGlite 目录与独立端口（4090 / 4091），未触碰线上 4000 API、`.pglite`、`.env`、Bot、隧道。

## 1. 实测结果

| 命令 | 真实结果 | 证据 |
| --- | --- | --- |
| `pnpm test` | 35 文件、424 passed、0 failed、0 skipped（本次增长相关 84 项） | [test.txt](evidence/v05-growth/test.txt) |
| `pnpm typecheck` | 全部 workspace 与根 tsc 退出 0，0 条 `error TS` | [typecheck.txt](evidence/v05-growth/typecheck.txt) |
| `pnpm exec tsx scripts/v05-growth-smoke.ts` | 独立端口 4090 + `artifacts/tmp-pglite-v05-growth`，真实 HTTP 走全部路由，70 项断言通过 | [smoke.txt](evidence/v05-growth/smoke.txt) |
| `pnpm exec tsx scripts/v05-growth-browser.ts` | 独立端口 4091 + 真实 Chrome headless，14 项断言通过，3 张截图 | [browser.txt](evidence/v05-growth/browser.txt) |
| `pnpm --filter admin exec vite build --outDir /tmp/v05-admin-dist` | 构建成功（461 kB / gzip 143 kB），输出到 /tmp，未覆盖 apps/admin/dist | 见 browser 运行记录 |

> 注：下表是 G07 验收当时的基线；2026-12-30 补 G08 后全量为 52 文件 561 项，见 §5.3。

增长相关测试分布（84 项）：`growth-startparam` 16、`growth-attribution` 18、`growth-events` 10、`growth-rewards` 10、`growth-funnel` 8、`web/growth` 13、`admin/growth` 9。其余 340 项属其他切片（V0.1–V0.4），本次未改动其断言语义。

## 2. 验收清单逐项核对（`GROWTH_V05_SPEC.md` §8）

| # | 验收项 | 结论 | 证据 |
| --- | --- | --- | --- |
| 1 | `startapp=<邀请码>--group` 打开 → 绑定成功 | ✅ | smoke：`--group` 绑定成功；`invite_bindings.share_channel='group'`，粗渠道 `channel` 仍为 `telegram`（**与清单原文的 `channel='group'` 不同，见 §4 说明**） |
| 2 | 非法渠道码 `--xx` → 落 `other`，绑定照常成功 | ✅ | smoke：`--wechat` 绑定成功，`share_channel='other'`；单测 `parseStartParam('garbage--xx')` → `other` |
| 3 | 无 `--` 的旧链接行为与 V0.1 一致 | ✅ | smoke：旧链接绑定成功且 `share_channel` 为 `NULL`；开关关闭时带 `--group` 的 ref 仍按旧逻辑静默忽略（`ignored`） |
| 4 | 分享入口上报 `share_open` / `share_click`，链接带渠道 | ✅ | smoke：`share_open` / `share_click` 各 202 落库，`share_click` 带 `channel='dm'`、`shareType=result`、`gameId=parity`；`web/growth` 单测覆盖链接拼装与上报 |
| 5 | 后台漏斗数字 = 原始 SQL 聚合（抽查一致） | ✅ | smoke：5 个窗口逐一与 `select name,count(*) from events group by name` 比对；渠道绑定数与 `invite_bindings` 分组比对；browser 页面显示「首次激活 2」「群聊 100%」「已发放 2」与接口一致 |
| 6 | 未激活不发奖；激活后一条 `reward_granted` | ✅ | smoke：激活前 `growth_rewards` 0 行；首个被邀请人首局后邀请人 +5 HP/+10 XP、写 1 行；同一被邀请人第二局不再发；`reward_granted` 埋点 1 条 |
| 7 | 1 小时内绑定 6 个 → 第 6 个 `pending_review`，好友关系仍成立 | ✅ | smoke：前 5 个 `granted`、第 6 个 `pending_review`（reason `HOURLY_BINDING_REVIEW`），`invite_bindings` 6 条，邀请人只有 25 HP/50 XP（待审那份未入账） |
| 8 | 新增测试全绿 | ✅ | 见 §1：35 文件 424 项全过；对既有测试只做了两处必要同步（`features-api` 的开关数/迁移数硬编码、`web-app`/`games` 两条分享断言改为带 `--dm`），其余断言未改 |

补充核对（不在 8 条内但属规格要求）：

- 开关关闭态隔离：三个 `v05.growth_*` 默认 `false`；关闭时绑定按旧逻辑、`/api/events` 与 `/api/admin/analytics/funnel` 均 403 `FEATURE_DISABLED`、首局不发奖（smoke 第 1 段）。
- 封禁冲正：封禁被邀请人后邀请人 HP 扣回该份激励（5 HP），XP 不变，账本写负数流水，且重复封禁不会二次冲正（smoke + `growth-rewards` 单测）。
- 只追加：直接 `UPDATE`/`DELETE growth_rewards` 被触发器拒绝（`growth-rewards` 单测，错误文本含 `immutable`）。
- 落地页横幅：有 `inviterPreview` 才渲染；只含昵称首字 + 邀请码，不含 `telegram_id` / 内部 user id（smoke + `web/growth` 单测）。
- 后台只读：`/api/admin/analytics/funnel` 对 viewer 可读、无写方法；页面上只有查询/重置/刷新（`admin/growth` 单测）。
- 无伪造数据：空库全 0；开关关闭时页面显示「增长漏斗未开启」而非 0 值卡片（browser 截图 `growth-page-disabled.png`）。
- 移动端：390×844 无横向溢出（browser 断言 + `growth-page-390.png`）。

## 3. 截图证据

- `evidence/v05-growth/growth-page-enabled.png`（1440×900）：开关开启，真实数据——窗口 1/4/3/2/1，群聊 100%、私聊 100%，激励已发放 2。
- `evidence/v05-growth/growth-page-disabled.png`：`v05.growth_funnel` 关闭后的 403 态（只显示未开启说明）。
- `evidence/v05-growth/growth-page-390.png`（390×844）：窄屏，卡片单列/两列自适应，表格横向滚动不撑破页面。

浏览器控制台：仅两类噪声，均已单独断言并记录——后台 `index.html` 未内联 favicon 产生的 `/favicon.ico` 404（V0.4 前端遗留，与本次无关），以及关闭态故意触发的 403。

## 4. 与规格的差异与口径说明

1. **清单第 1 条的 `channel='group'` 未按字面执行**：为不破坏已验收的 V0.1 统计与后台「邀请渠道」页，粗渠道 `invite_bindings.channel` 保持枚举 `telegram|share_link|direct|unknown`，细分渠道写入新增列 `invite_bindings.share_channel`。本文件 §2 第 1 条按实际实现记录，规格 §1 已预先声明该列。
2. **`pending_review` 的阈值口径**：按「同一邀请人 1 小时内**绑定**数 ≥ 6」判定（规格 §5 写的「绑定 ≥ 6 个新号」），因此同一邀请人在该小时内第 6 个及之后的激活都进待审，而不是只判第 6 个。
3. **冲正只扣 HP、不扣 XP**：XP 只增不减是红线；冲正金额取「原奖励 HP」与「邀请人当前 HP 余额」的较小值，不会把余额扣成负数。
4. **落地页横幅放在首页顶部**（登录后首屏），不是未登录的 `LoginPage`：`inviterPreview` 只在首次绑定成功的认证响应里返回，登录页阶段拿不到邀请人信息。首屏含义 = 进 App 的第一屏。
5. **`landing_view` 仅在有邀请参数（start_param 或 `?ref=`）时上报**，普通打开不记，避免把自然流量算进裂变曝光。

6. **Telegram `startapp` 载荷的文档核对（2026-12-29 查）**：
   - [Mini Apps 文档](https://core.telegram.org/bots/webapps) 写明「非空的 `startapp` 参数会原样传给 Mini App 的 `start_param` 字段与 `tgWebAppStartParam` GET 参数」，未对取值字符集加额外约束，也没有做二次编码的说明。
   - [Bot 功能文档](https://core.telegram.org/bots/features) 的深链一节写明参数可用字符为 `A-Z a-z 0-9 _ -`、最长 64 个字符（并建议二进制内容用 base64url）——`--` 在允许字符集内，我们生成的 `K7M2QX9A--group` 共 16 字符，未超限；`packages/shared-types/src/growth.ts` 的 `START_PARAM_MAX_LENGTH = 64` 与文档一致。
   - 结论：文档层面没有发现会截断或改写 `--` 的规则；但这只是文档证据，不是真机证据（见 §5）。
7. **后端签名 `start_param` 链路已补测试**：新增 3 项走 `POST /api/auth/telegram` 的用例，`initData` 由测试密钥签名并携带 `start_param`、**不传 `ref` 字段** —— 这正是 Telegram 客户端的真实路径（`auth.ts` 里 `ref ?? validated.startParam`）。覆盖 `--group` 绑定并记渠道、纯邀请码旧式 `start_param` 行为不变、未知渠道落 `other`。此前 `loginTelegram` 测试辅助函数走的是显式 `ref`，这条链路没被测到。

## 5. 未完成与边界（须如实交接）

- **未做独立 PostgreSQL 17 验证**：本次只有 PGlite（内存/独立目录）。迁移 0005–0008 的幂等已在 `features-api` 的重复执行用例里覆盖，但并发锁行为（`growth_rewards` 唯一索引下的并发激活、`pending_review` 判定）只在 PGlite 下验证过。
- **未做 Telegram 真机验收**：`startapp` 是否把 `--渠道` 原样送到 `start_param` 没有真机实测。已按官方文档核对并补齐后端签名链路测试（见 §4.6）：文档层面没有发现会破坏 `--` 的限制，但仍需真机点一次才算闭环——**这仍是本切片唯一没在真实客户端上验证过的假设**。
- **迁移未应用到线上**：0005–0008 尚未在运行中的 4000 API / `.pglite` 上执行；下次 API 启动会自动迁移，三个开关默认关闭。
- **线上前端未更新**：`apps/web/dist` 与 `apps/admin/dist` 验收后已还原为构建前的产物，G05/G06 的前端改动尚未进入运行中的站点。
- **G05 只覆盖 `--dm`**：分享入口目前统一打 `dm`；群聊 / 频道 / Story / Inline 卡片的真实来源要等 Telegram 侧入口（`switchInlineQuery`、Story 分享）实现后才能拿到。
- **未做 Bot 侧改动**：inline 卡片与 `/start <payload>` 入口仍属 M2 后续，本次未动 `apps/bot`。
- 未 push；未改 `.env`、未重启 4000 API / Bot / 隧道。

## 5.1 上线前演练（2026-12-29 15:20，对线上 `.pglite` 的副本）

发现 `docs/V04_ROLLOUT.md`（由另一个窗口编写）覆盖了本次切换流程后，按其中的前置检查做了一次**只读副本演练**：把正在使用的 `.pglite` 复制到 `artifacts/tmp-rehearsal/pglite`，在副本上跑迁移并启动 API，**没有停止或修改 4000 API / 真实 `.pglite` / 隧道 / bot**。

| 项 | 结果 |
| --- | --- |
| 副本上的已应用迁移（迁移前） | `0000_init.sql`、`0001_games.sql`、`0002_points.sql`（3 个） |
| 迁移实际应用 | `0003`–`0011` 共 9 个：`feature_flags`、V0.4 新游戏、`0005`–`0008` 增长、`0009`–`0011` 成就/装饰/兑换 |
| 既有数据行数 | `users` 4、`invite_bindings` 2、`game_rounds` 0、`point_ledger` 0 —— 迁移前后**完全一致** |
| 新列与新表 | `invite_bindings.share_channel` 存在；`growth_rewards`、`user_achievements`、`cosmetic_items`、`reward_items` 已建 |
| 开关默认值 | 9 个 flag 全为 `false`（含 `v05.growth_attribution` / `v05.growth_rewards` / `v05.growth_funnel`） |
| 重复执行 | 再次 `migrateHandle` 返回 `[]`，幂等 |
| 副本上启动 API（4092） | `/api/health` 200、`/api/status` 200 且 `database.healthy=true`、`/api/features` 与漏斗接口匿名 401 |

证据：[rehearsal.txt](evidence/v05-growth/rehearsal.txt)，脚本 `scripts/rehearse-growth-migration.ts`。

**演练同时发现两件事（属于切换决策，需创始人定）**：

1. 线上重启 API 时，`database/migrations/` 里已提交的 `0009`–`0011`（V0.4 成就/装饰/兑换）会被一起迁入。这些表都在默认关闭的 `v04.*` 开关后面，对现有用户不可见，但迁移本身是不可逆的写操作（回滚只能还原备份）。
2. 重建 `apps/web/dist` 会把别的窗口刚提交的 V0.4 前端（成就/装饰/兑换页、`F03/F04`）一起带上线，那批代码**尚未经过 Agent 03 独立验收**（`M4_V04_ACCEPTANCE.md` 只写了开发自测）。增长前端（G05/G06）和 V0.4 前端在同一个构建里，无法只发一半。

因此本次**没有执行线上切换**，留给创始人决定窗口与范围（见下）。

## 5.2 迁移上限与 0002–0008 副本演练（2026-12-29 16:00）

- 迁移器新增显式上限：`migrate()` / `migrateHandle()` 支持 `maxVersion`，并默认读取环境变量 `MIGRATIONS_MAX`（4 位版本号，如 `0008`）；未设置时保持原有行为（应用全部迁移）。非法取值在任何建表/迁移写操作前直接抛错。API 启动自动迁移与 `db:migrate` CLI 都会自动遵循该环境变量，`apps/api` 代码未改。
- 副本演练命令：`pnpm_config_verify_deps_before_run=false pnpm exec tsx scripts/rehearse-growth-migration.ts artifacts/tmp-pglite-v04b 0008`（先从真实 `.pglite` 只读复制到 `artifacts/tmp-pglite-v04b`，未停止/修改 4000 API、真实 `.pglite`、隧道或 bot）。
- 真实结果（[rehearsal-0002-0008.txt](evidence/v05-growth/rehearsal-0002-0008.txt)）：
  - 副本迁移前已应用 `0000`、`0001`、`0002`（3 个）；本次只应用 `0003`–`0008` 6 个，`_migrations` 记录 9 个；
  - `0009`–`0011` 列为 deferred 且 `deferredApplied: []`，未建 V0.4 表（`achievement_definitions` / `user_achievements` / `cosmetic_items` / `reward_items` / `reward_redemptions` 均不存在）、`users` 未新增 V0.4 佩戴列；
  - `invite_bindings.share_channel` 存在，仅新增 `growth_rewards` 表；9 个 flag 仍全部为 `false`；
  - 既有数据 `users 4`、`invite_bindings 2`、`game_rounds 0`、`point_ledger 0` 迁移前后一致；
  - 同一上限重复执行返回 `idempotentRerun: []`。
- 单测：新增 `tests/migrations-limit.test.ts` 2 项，覆盖 `maxVersion=0008` 只到 0008、之后去掉限制补齐 `0009`–`0011`、环境变量生效、非法值 fail fast；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 36 文件 426 passed / 0 failed / 0 skipped，`typecheck` 退出 0。
- 使用提醒：限制生效期间每次启动 API/执行迁移都需带同一 `MIGRATIONS_MAX=0008`，否则会立即补迁 `0009`–`0011`；目前尚未对线上执行任何迁移。

## 5.3 线上 growth 迁移执行记录（2026-12-29 16:42）

经创始人明确授权后执行（`MIGRATIONS_MAX=0008`，跳过 `0009`–`0011`）：

1. 停 4000 API（PID 37946）→ 备份 `.pglite` 到 `.runtime/backups/pglite-pre-growth-20261229-164220.tar.gz`（4.7M）。
2. 执行迁移：`PGLITE_DIR="$PWD/.pglite" MIGRATIONS_MAX=0008 pnpm_config_verify_deps_before_run=false pnpm --filter @hash-play/database exec tsx src/cli.ts` → `applied: 0003_feature_flags.sql, 0004_v04_games.sql, 0005_v05_growth.sql, 0006_v05_growth_events.sql, 0007_v05_growth_rewards.sql, 0008_v05_growth_funnel.sql (driver=pglite, max=0008)`；再次执行 `up to date (driver=pglite, max=0008)`。
3. 线上库验证：`_migrations` 共 9 条（`0000`–`0008`）；`0009`–`0011` 未应用、未建 V0.4 表/列；仅新增 `growth_rewards` 与 `invite_bindings.share_channel`；既有数据 `users 4`、`invite_bindings 2`、`game_rounds 0`、`point_ledger 0` 不变；9 个 flag 全 `false`。
4. 带 `MIGRATIONS_MAX=0008` 重启 API（确认进程环境含 `MIGRATIONS_MAX=0008`）：`/api/health` 200、`/api/status` `telegram.connected=true`/`database.healthy=true`；`/api/features` 401、`/` 200、`/admin` 200；后台 9 个开关全 `false`（`v04.rewards` 需批准）、6 款游戏（老三款启用，新三款关闭）；隧道与 bot 未重启。
5. 证据：[live-migration-0002-0008.txt](evidence/v05-growth/live-migration-0002-0008.txt)。**当时**后续重启 API 需带 `MIGRATIONS_MAX=0008`，直到 `0009`–`0011` 上线；该限制已于 §5.6 解除。

## 5.4 `0009`–`0011` 副本预演（2026-12-29 16:46，未上线）

只迁库不重建前端。从当前线上 `.pglite`（已应用 `0000`–`0008`）只读复制到 `artifacts/tmp-pglite-v04b`，未停/改 4000 API、真实 `.pglite` 与 dist：

- 命令：`pnpm_config_verify_deps_before_run=false pnpm exec tsx scripts/rehearse-growth-migration.ts artifacts/tmp-pglite-v04b`
- 结果（[rehearsal-0009-0011.txt](evidence/v05-growth/rehearsal-0009-0011.txt)）：
  - 只应用 `0009`、`0010`、`0011`，`_migrations` 由 9 条变为 12 条；同库再次执行返回 `idempotentRerun: []`；
  - 新表：`achievement_definitions`、`user_achievements`、`cosmetic_items`、`reward_items`、`reward_redemptions`（`growth_rewards` 原有）；`users` 新增 `avatar_cosmetic`/`frame_cosmetic`/`badge_cosmetic`；
  - 种子数：`achievement_definitions` 7、`cosmetic_items` 14、`reward_items` 4；用户成就/装饰/兑换记录初始均为 0；
  - 触发器存在：`growth_rewards_immutable`、`reward_redemptions_immutable`；
  - 既有数据行数不变：`users` 4、`invite_bindings` 2、`game_rounds` 0、`point_ledger` 0；9 个 flag 仍全部为 `false`。
- 预演时尚未执行线上 `0009`–`0011` 迁移；后续执行见 §5.6。

## 5.5 `0009`–`0011` 回滚演练（2026-12-29 16:50，副本）

只对 `artifacts/tmp-pglite-v04b` 副本操作，线上 API 与真实 `.pglite` 未动：

1. 复制当前线上 `.pglite`（`0000`–`0008`）并打包备份 `artifacts/tmp-pglite-v04b-backup.tar.gz`（4.8M，tar 可读）。
2. 副本上施加 `0009`–`0011`：`_migrations` 9 → 12，种子 7/14/4，触发器齐全，既有数据行数不变。
3. 删除迁移后的副本并从备份 tar 还原：`_migrations` 回到 9 条、仅 `0000`–`0008`；`0009`–`0011` 列为 deferred；V0.4 表与 `users` 装饰列不存在；`growth_rewards_immutable` 保留；9 个 flag 全 `false`；`idempotentRerun: []`。
4. 实测确认：当前 main 代码在还原后的 pre-0010 库上执行 `db.select().from(users)` 会因缺 `avatar_cosmetic / frame_cosmetic / badge_cosmetic` 列失败。因此**完整回滚数据库备份时必须同时把代码回滚到 `0b95f62`**（V0.4 B05–B07 之前，迁移仅 `0000`–`0008`，schema 无装饰列）；不可只还原数据库而保留 main 代码。证据：[rollback-rehearsal-0009-0011.txt](evidence/v05-growth/rollback-rehearsal-0009-0011.txt)。
5. 另：当时线上是 main 代码 + `0000`–`0008` 库，已登录用户请求会命中同一缺列问题；已通过 §5.6 迁移 `0009`–`0011` 恢复 schema 兼容（或可回滚代码到 `0b95f62`）。

## 5.6 线上 `0009`–`0011` 迁移执行记录（2026-12-29 16:53，只迁库）

经授权“只迁库不重建前端”，在回滚演练通过后执行：

1. 停 4000 API（PID 48826）→ 新备份 `.runtime/backups/pglite-pre-v04b-20261229-165139.tar.gz`（4.8M，tar 校验通过）。
2. 执行：`PGLITE_DIR="$PWD/.pglite" MIGRATIONS_MAX=0011 pnpm_config_verify_deps_before_run=false pnpm --filter @hash-play/database exec tsx src/cli.ts` → `applied: 0009_v04_achievements.sql, 0010_v04_cosmetics.sql, 0011_v04_rewards.sql (driver=pglite, max=0011)`；再次执行 `up to date (driver=pglite, max=0011)`。
3. 线上库核验：`_migrations` 12 条（`0000`–`0011`）；既有数据 `users 4` / `invite_bindings 2` / `game_rounds 0` / `point_ledger 0` 不变；种子 7/14/4；`growth_rewards_immutable`、`reward_redemptions_immutable` 触发器存在；`users` 已含三个装饰列；9 个 flag 仍全为 `false`。
4. 不带 `MIGRATIONS_MAX` 重启 API（进程确认无该环境变量，监听 PID 50742）：`/api/health` 200、`/api/status` 数据库健康且 Telegram connected；`/api/features` 401、`/` 200、`/admin` 200；后台 9 个开关全关闭（`v04.rewards` 需批准）、6 款游戏状态正常；bot 与 cloudflared 未重启。
5. 前端未重建：`apps/web/dist/index.html` 仍为 12:24:31、`apps/admin/dist/index.html` 仍为 12:38:17；V0.4 页面尚未进入运行前端。
6. 证据：[live-migration-0009-0011.txt](evidence/v05-growth/live-migration-0009-0011.txt)。回滚基线备份为 `pglite-pre-v04b-20261229-165139.tar.gz`；若恢复该备份必须同时把代码回滚到 `0b95f62`（见 §5.5）。

## 5.2 内测环境开启（2026-12-29 20:50）

线上 4000 API 与 `apps/web/dist` 已由其他窗口部署到含 V0.5 增长代码的版本（匿名访问 `/api/events`、`/api/admin/analytics/funnel` 返回 401 而非 404；线上 bundle 里已有「增长漏斗」与 `inviterBanner`、`startapp=…--<渠道>` 拼接逻辑）。但三个 `v05.growth_*` 开关仍为 `false`。

**为什么必须开**：线上前端已经会生成 `startapp=<邀请码>--dm` 的分享链接；`v05.growth_attribution` 关闭时，服务端把整串当邀请码校验（`normalizeInviteCode('ABCD2345--dm')` 为 null），绑定被静默忽略 —— 也就是**线上邀请绑定当时是坏的**。开启 attribution 同时修复了这个回归。

操作（走管理 API，不直接写库，脚本 `scripts/v05-growth-toggle.ts`，只从 `.env` 读管理员账号、不打印凭证）：

| 步骤 | 结果 |
| --- | --- |
| `PATCH /api/admin/features/v05.growth_attribution {enabled:true}` | 200 |
| `PATCH /api/admin/features/v05.growth_rewards {enabled:true}` | 200 |
| `PATCH /api/admin/features/v05.growth_funnel {enabled:true}` | 200 |
| `GET /api/admin/features` 复核 | 三个均为 `enabled=true` |
| `GET /api/admin/analytics/funnel`（管理员 token，默认最近 7 天） | 200，区间 2026-12-23 ~ 2026-12-29，五个窗口均为 0（开关关闭期间无埋点，是真实值） |

证据：[live-enable.txt](evidence/v05-growth/live-enable.txt)。可回退：`pnpm exec tsx scripts/v05-growth-toggle.ts disable`。

**当时没有做的事（都是有意为之）**：

- 没重启 4000 API：工作区里有另一个窗口尚未提交的 V1.0 代码和 `0013_v10_social_factory.sql`，此刻重启会把他们半成品代码带上线，并把 `0013` 迁进线上库（不可逆）。
- 没改 `.env`、没重启 bot。
- 公网隧道当时是坏的，见下。

### 公网隧道故障（截至 2026-12-29 21:05 未恢复）

- 原域名 `harrison-perl-knowledgestorm-bracelet.trycloudflare.com` 在 Cloudflare 侧已失效：cloudflared 日志 `Unauthorized: Tunnel not found`，`dig @1.1.1.1` 返回 NXDOMAIN。
- 按 `V04_ROLLOUT.md` §8 重启 3 次，每次都拿到新域名（`improvement-similar-neon-important` / `authorization-pearl-routers-interesting` / `fixes-essentially-erik-livestock`），cloudflared 日志均显示 `Registered tunnel connection` 且 precheck `Environment is healthy`，但新域名在 1.1.1.1 与 8.8.8.8 上**都是 NXDOMAIN**、边缘一律 `530`。
- 期间本机网络出现过两次解析超时（`lookup region1.v2.argotunnel.com: i/o timeout`），但 `dig @1.1.1.1 example.com`、`api.cloudflare.com` 均正常。
- 结论：quick tunnel（trycloudflare）当前在本机不可用，不是 API 或前端问题；公网入口恢复前 `.env` 的 `WEBAPP_URL` 保持旧域名未改（新域名同样不可达，改了反而让 bot 指向另一个不可达地址）。bot 的菜单按钮与 BotFather 的 Main Mini App 地址也仍指向旧域名 —— **恢复后需一并更新**。
- 建议：换自带域名的命名隧道（`cloudflared tunnel create` + 自有域名），不再依赖随时会变的 trycloudflare；这需要 Cloudflare 账号与域名，属于创始人决策项（见 RISKS R-01 / R-03）。

### 5.3 G08 · `chat_type` 归因（2026-12-30）

线上首次部署后确认了一个真实缺口：G05 的所有分享按钮都把渠道写死成 `--dm`，用户把消息转发到群里被点开时，`byChannel` 仍记成私聊，group / channel 行永远是 0。

已改为优先使用 Telegram 直链打开时下发的 `chat_type`（文档：`sender`/`private`/`group`/`supergroup`/`channel`，仅直链返回）判定渠道，取不到时才退回链接后缀。改动：`telegram-auth.ts` 返回 `chatType`；`routes/auth.ts` 传入；`users.ts` 透传；`invite.ts` 新增 `shareChannelFromChatType` 并在 `resolveInviteRef` 里优先使用。

测试：`tests/growth-attribution.test.ts` 15 → 28 项（含五类 `chat_type` 映射、旧链接无后缀也能归因、未知 chat_type 退回后缀、无 chat_type 行为不变、开关关闭不生效）。全量 `pnpm test` 52 文件 561 passed，`pnpm typecheck` 退出 0。

**已部署（2026-12-30 13:10）**：按与 V0.5 前端相同的方式，用 `git archive 70e9376` 生成干净快照 `.runtime/deploy-g08-70e9376`（只含已提交 main；`node_modules` 软链主仓 store、`apps/*/node_modules/@hash-play/*` 指向快照自身源码、`.env` 软链主仓、`dist` 复制自上一快照 = 线上同一份构建），由快照目录重启 4000 API（新 listener pid 73533；旧 58951 已停）。

- 备份：`.runtime/backups/pglite-pre-g08-20261230-130919.tar.gz`（5.5M）。
- 无新迁移（`database/migrations` 与之前一致，启动日志无 migrate 输出；库内仍是 0014）。
- 验证：`/api/health` 200、`/api/status` `database.healthy=true`、`telegram.connected=true`（@hashtoy_bot，bot 进程未动）；三个 `v05.growth_*` 仍为 `true`；管理员调漏斗 200（区间 2026-12-24~12-30，窗口全 0，真实值）；公网 `deploy/check-live.mjs` 连跑 3 次均 13 项 0 失败；公网 `/` 200、`/admin/` 200。
- 重启瞬间公网曾 502/530 约 20–40 秒：cloudflared 日志显示 `connection with edge closed` 后自动重连（本机到 Cloudflare 边缘的链路抖动，与 12-29 记录一致），重连后恢复。

### 5.4 公网隧道已恢复（2026-12-30 12:45 复核）

- 隧道 pid 70862，域名 `gardening-nail-fighters-specification.trycloudflare.com`（`.env` 的 `WEBAPP_URL` 与 bot 启动日志一致）。
- `dig @1.1.1.1` 返回 104.16.231.132 / 104.16.230.132；`--resolve` 与直连 `/api/health` 均 200；`deploy/check-live.mjs` 全部检查通过。
- 用管理员会话在真实 Chrome 里打开公网 `/admin/growth`：页面正常渲染，统计区间 2026-12-24 ~ 2026-12-30，五个窗口均为 0（线上 4 个用户最后一次登录在 12-29 19:03 UTC+7，早于 20:50 开开关，故 0 是真实值），无页面错误。截图 `evidence/v05-growth/live-admin-growth.png`。
- 线上库已应用到 `0014_v10_duel.sql`，16 个开关全部 `enabled=true`（含 3 个 `v05.growth_*`）。

## 6. 复跑方式

```bash
pnpm test
pnpm typecheck
pnpm exec tsx scripts/v05-growth-smoke.ts      # 4090 端口，需先确认空闲
pnpm --filter admin exec vite build --outDir /tmp/v05-admin-dist --emptyOutDir
pnpm exec tsx scripts/v05-growth-browser.ts    # 4091 端口，需要本机 Chrome
```

两个脚本都会自行清理临时库目录与进程；`scripts/v05-growth-browser.ts` 的截图输出到 `docs/evidence/v05-growth/`。

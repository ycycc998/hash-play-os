# M4 / V0.4 第一批后端验收记录

日期：2026-12-29（Asia/Phnom_Penh）。范围：Agent 01 的 M4-B01–B04；**开发自测通过，未部署，不代表 V0.4 全切片或 Agent 03 独立验收通过**。M3 A08/A09 前置状态保持原样，本次按创始人明确指令先开发。

## 实测结果

| 命令 | 真实结果 | 证据 |
| --- | --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm test` | 18 文件、236 passed、0 failed、0 skipped；原 199 + 新 37 | [完整输出](evidence/m4-b01-b04/test.txt) |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace 与根 tsc 成功退出 0 | [完整输出](evidence/m4-b01-b04/typecheck.txt) |
| `pnpm_config_verify_deps_before_run=false pnpm exec tsx artifacts/v04-smoke.ts` | 实际监听 127.0.0.1:4010；独立 PGlite；11 断言通过，finally 关闭 API/库 | [冒烟输出](evidence/m4-b01-b04/smoke.txt) |
| `git diff --check` | 通过 | 提交前执行 |

pnpm 11 默认在新增 workspace 后自动尝试安装，非交互模式首次触发 NO_TTY；显式离线 lockfile-only 尝试仍触发 registry 元数据请求（ENOTFOUND），已中止该临时命令。无依赖新增，lockfile 仅补空 workspace importer。最终命令通过进程级 `pnpm_config_verify_deps_before_run=false` 禁止自动重装，保留现有依赖；不改 `.env`。tsx 沙箱 IPC 首次 EPERM，获得自动审批后运行隔离冒烟成功。

## 覆盖

- `tests/features-api.test.ts` 13 项：六种子默认关闭、鉴权/隐私、三款 flag 关闭拒绝且模块不能绕过、缺失 flag/缺批准守卫、批准与开关独立、super_admin before/after、operator/viewer 更新/批准拒绝审计、严格参数/未知 key、三款承诺复算/验证/幂等、跨游戏五次积分、八种通知读写/已读/隔离、0003/0004 原 SQL 各重复执行两次并保留配置。
- `tests/achievement-engine.test.ts` 12 项：八种真实指标阈值、空输入、关闭定义、解锁过滤、纯函数不改输入、固定奖励/徽章与稳定 key、非法输入/重复 code。
- `tests/games-engine.test.ts` 新增 12 项：9 个 roll 边界、三款各 40 组独立 Node crypto 派生与 outcome，原三款判定用例保留。旧游戏列表断言保留旧三项并追加新三项默认关闭验证。
- 4010 冒烟：health、匿名 features 401、真实测试签名登录、六 flags 关闭/最小字段、新游戏 403、后台登录、敏感开关缺批准 403 和拒绝审计真实查询。仅测试账号/固定测试凭证，非线上用户。

## Agent 02 交接

1. 使用 `FeaturesResponse.items`（非草案 flags 对象），未知/未返回 key 当关闭；需登录，切换会话后重取。flag 关闭时隐藏入口且不请求该业务。
2. 新游戏对应 `v04.hash_color/lucky_wheel/hash_flip`；游戏列表 enabled 仍为模块配置，必须与 flags 同时判断。options/outcome、承诺复用、幂等及关闭后重试行为详见 [API_SPEC](API_SPEC.md)。
3. 管理列表返回 `requiresApproval/approvedBy/approvedAt`；operator/viewer 只读，super_admin 先批准后开关，approve 不自动启用。更新/批准响应均 `{ feature }`。
4. 三种新错误码已补字典；GameCode 类型扩展仅补后台名称字典以维持全仓类型检查，前端页面/交互/i18n 游戏规则由 Agent 02 完成。
5. 成就仅有包，无 GET/claim API；cosmetics/rewards 仅种子开关。勿提前发这些业务请求。后续 B05–B07 必须新增迁移序号，不编辑已交付 0004。

## 未完成与边界

- 本批无阻塞；B05–B07、前端、独立 PostgreSQL 17/并发锁专项与 Agent 03 验收、Telegram 真机、发布均未做。
- 内存 PGlite 自测与 HTTP 冒烟不能替代 PostgreSQL 并发锁验收。成就跨请求幂等/持久化由后续 B05 事务负责。
- 未启动 Bot，未读取或修改 `.env`、运行中 `.pglite`、dist；未停止/重启 4000/Bot/cloudflared。临时实例仅 4010，已正常退出；未推送。

---

# M4 / V0.4 第二批后端验收记录（B05–B07）

日期：2026-12-29（Asia/Phnom_Penh）。范围：成就（M4-B05）、装饰（M4-B06）、内部权益兑换（M4-B07）。**开发自测通过，未部署，不代表 V0.4 全切片或 Agent 03 独立验收通过。**

## 实测结果

| 命令 | 真实结果 | 证据 |
| --- | --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm test` | 31 文件、378 passed、0 failed、0 skipped（本批新增 30 项：成就 10、装饰 8、权益 12） | [完整输出](evidence/m4-b05-b07/test.txt) |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace 成功退出 0 | [完整输出](evidence/m4-b05-b07/typecheck.txt) |
| `git diff --check` | 通过 | 提交前执行 |

未新增第三方依赖，未改 lockfile、`.env`、`.pglite`、dist，未触碰 4000 API / Bot / 隧道；未做 4010 HTTP 冒烟（本批以 vitest + 内存 PGlite 实测覆盖）。

## 覆盖

- `tests/achievements-api.test.ts` 10 项：0009 幂等与不重复种子；flag 默认关闭 403 与用户/管理员鉴权隔离；GET 进度对齐真实事实且只读不写库；领取校验（未解锁 400 / 未找到 404 / 参数非法 400 / 跨用户隔离）；领取写账本/徽章/`achievement_unlocked` 通知、重复领 409 不重复发奖；并发重复领取仅一次成功；升级成就同步等级；`notify_opt_in=false` 不写通知；管理端真实 `claimCount` 与 viewer 403+审计 / operator、super_admin 成功+审计；关闭开关恢复 403。
- `tests/cosmetics-api.test.ts` 8 项：0010 幂等；flag 默认关闭 403 且 `/api/me`、`/api/invites` 装饰键全 `null`、不泄露 `telegramId`；目录/拥有/佩戴；PATCH 拒绝未拥有/不存在/外部 URL/未知字段/空 body；管理端 RBAC、白名单校验、创建、启停、发放与审计；类型错配拒绝与好友列表装饰展示；关闭 flag 展示回退 `null` 但保留已选；禁用物品回退默认且不可新佩戴、可清空槽位。
- `tests/rewards-api.test.ts` 12 项：0011 幂等；flag 默认关闭、未批准开启/使用 `FEATURE_APPROVAL_REQUIRED`、批准后开启与鉴权隔离；目录带 `nonCash: true` / `transferable: false`；HP 不足 400 `INSUFFICIENT_POINTS` 不扣款；兑换 cosmetic 扣 HP 不动 XP 并写账本/记录/装饰/通知，幂等重试与 key 冲突；`per_user_limit` 拦截与同 key 并发仅扣一次；event_pass 记录权益、不写通知、历史分页严格校验；并发兑换限量权益不超卖、库存归零拒绝；管理端 RBAC、严格校验、启停与审计、兑换记录筛选分页；`point_ledger` 与 `reward_redemptions` 只追加触发器抛错、DB CHECK 锁定 `grant_type`；重复迁移保留自定义配置/库存与兑换记录；关闭 flag 恢复 403 且无现金/提现类接口。
- `tests/features-api.test.ts` 更新：首轮迁移 `applied` 9→12，重复执行列表补 0009/0010/0011；flags 仍为 9 条断言。

## Agent 02 交接

1. 三个开关 `v04.achievements / v04.cosmetics / v04.rewards` 默认关闭；`v04.rewards` 未批准时用户端返回 `FEATURE_APPROVAL_REQUIRED`，前端只在 `GET /api/features` 返回 `enabled: true` 时展示入口。
2. 成就：`GET /api/achievements` → `{ items }`，字段含 `progress/threshold/unlocked/claimed/rewardHp/rewardXp/badgeKey`；领取响应 `{ achievement, points, granted: { hp, xp, badgeKey } }`，可直接用 `points` 刷新积分页。
3. 装饰：读取用 `GET /api/cosmetics`（`/api/profile/cosmetics` 为别名）；佩戴用 `PATCH /api/me/cosmetics`，字段 `avatar/frame/badge`（传 `null` 清空）；`/api/me` 与 `/api/invites` 好友项已带 `cosmetics` 键，flag 关闭全 `null`。
4. 权益：`GET /api/rewards` 每项含 `nonCash: true`、`transferable: false`、`redeemedByMe`、`stock`、`perUserLimit`；兑换 `POST /api/rewards/:code/redeem { idempotencyKey }`，重试需复用同一 key，`replayed: true` 表示幂等回放；页面文案须写明「平台内非现金虚拟权益，不可交易、不可退换现金」。
5. 11 个新错误码已补 web 中英与管理端中文文案；管理端新增页面（成就/装饰/权益管理）尚未实现，接口已就绪。
6. 后台新建装饰的 `assetKey` 只能取白名单内且未被占用的键（`(type, asset_key)` 唯一，重复 409 `COSMETIC_ALREADY_EXISTS`）；`reward_items` 中 `cosmetic` 类型的 `grantRef` 必须是已存在且白名单内的装饰 code，后台新建时不满足返回 400 `VALIDATION_ERROR`；兑换时发放目标不可用返回 409 `REWARD_DISABLED`。

## 未完成与边界

- 本批无阻塞；前端成就页/兑换商城页/后台管理页、Agent 03 独立验收、PostgreSQL 17 并发锁专项与 Telegram 真机仍未做。
- 内存 PGlite 自测不能替代 PostgreSQL 并发锁验收；迁移 0009–0011 未应用到运行库。
- 未启动 Bot，未读取或修改 `.env`、运行中 `.pglite`、dist；未停止/重启 4000/Bot/cloudflared；未 push。

---

# M4 / V0.4 第二批后端验收记录（B05–B07）

日期：2026-12-29（Asia/Phnom_Penh）。范围：Agent 01 的 M4-B05（成就）、M4-B06（装饰）、M4-B07（内部权益兑换）；**开发自测通过，未部署，不代表 V0.4 全切片或 Agent 03 独立验收通过**。M4-F03/F04 前端与 M4-A02 独立验收未做；M3 A08/A09 前置状态保持原样。

## 实测结果

| 命令 | 真实结果 | 证据 |
| --- | --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/achievements-api.test.ts tests/cosmetics-api.test.ts tests/rewards-api.test.ts` | 3 文件、30 passed、0 failed（achievements 10 / cosmetics 8 / rewards 12） | 见下方全量输出；定向单独复跑 3 文件 30 passed（4.13s） |
| `pnpm_config_verify_deps_before_run=false pnpm test` | 31 文件、378 passed、0 failed、0 skipped；原 348 + 新 30 | [完整输出](evidence/m4-b05-b07/test.txt) |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace 与根 tsc 成功退出 0 | [完整输出](evidence/m4-b05-b07/typecheck.txt) |
| `git diff --check` | 通过 | 提交前执行 |

## 覆盖

- `tests/achievements-api.test.ts`（10）：0009 幂等重复执行不重复种子（7 条）；flag 默认关闭 403 `FEATURE_DISABLED`、用户/管理员鉴权隔离、管理端只读可看；GET 进度对齐真实事实且只读不写库（含 `user_achievements` 保持 0 行）；领取校验（未解锁 400 / 不存在 404 / 非法参数 400 / 跨用户隔离）；领取首次挑战写账本/徽章/通知/已领状态，重复领 409 且不重复发奖；并发重复领取仅一次成功；L2 升级成就对齐等级并更新等级/发徽章；关闭 `notify_opt_in` 不写通知但奖励照发；管理端真实统计、viewer 写 403+审计、operator/super_admin 成功+审计；关闭开关恢复 403。
- `tests/cosmetics-api.test.ts`（8）：0010 幂等（14 条：avatar 4 / frame 4 / badge 6）；flag 关闭 403、`/api/me` 与 `/api/invites` 返全 null 且不泄露 telegramId；GET `/api/cosmetics` 返回白名单目录/拥有/佩戴；PATCH 拒绝未拥有（403）、不存在（404）、外部 URL/未知字段/空 body（400）；管理端 RBAC/白名单/创建/启停/发放与审计；佩戴、类型错配拒绝、好友列表展示不含 telegramId；flag 关闭展示回退 null 但保留已选并恢复；禁用物品展示回退且不可新佩戴、重新启用恢复、可清空槽位。
- `tests/rewards-api.test.ts`（12）：0011 幂等（4 条种子、`grant_type` 仅三值、`cost_hp>0`）；flag 默认关闭 403、未批准开启 `FEATURE_APPROVAL_REQUIRED`、批准后开启、鉴权隔离；GET `/api/rewards` 目录与非现金标注；HP 不足 400 `INSUFFICIENT_POINTS` 不扣款、不存在/参数非法；兑换 cosmetic 扣 HP 不动 XP、写账本/记录/装饰/通知、幂等重试与 key 冲突；`per_user_limit` 拦截与同 key 并发仅扣一次；event_pass 记录权益、`notify_opt_in=false` 不写通知、历史分页严格校验；并发限量权益不超卖、归零后拒绝；管理端 RBAC/严格校验/启停/审计/兑换记录筛选分页；`point_ledger` 与 `reward_redemptions` 触发器只追加、DB CHECK 锁定 `grant_type`；迁移重跑保留自定义库存/停止配置与兑换记录；关闭 flag 恢复 403，提现/转账/现金类路径全部 404。
- `tests/features-api.test.ts`（13）同步更新：全量迁移数 9 → 12，重复执行列表加入 `0009_v04_achievements.sql`、`0010_v04_cosmetics.sql`、`0011_v04_rewards.sql`。

## 与原始规格差异（已在 API_SPEC / DATABASE / DECISIONS 记录）

- 开关 key 沿用 `v04.rewards`（草案 `v04.rewards_redeem` 作废）。
- 装饰目录主路径 `GET /api/cosmetics`，`GET /api/profile/cosmetics` 为兼容别名；`PATCH /api/me/cosmetics` 接受 `avatar/frame/badge` 与旧 `avatarCode/frameCode/badgeCode`。
- `users` 佩戴列名为 `avatar_cosmetic/frame_cosmetic/badge_cosmetic`；`cosmetic_items` 无 `rarity/obtain_type/source` 列。
- 成就表列名为 `metric_key/threshold/badge_key`；`puzzleSolvedCount` 在 V0.4 恒为 0。
- `reward_items` 用单列 `stock`；`title/event_pass` 只记录在只追加 `reward_redemptions`（`grant_type + grant_ref`），不另建持有表。
- 管理端额外提供 `GET /api/admin/rewards/redemptions`、`POST /api/admin/cosmetics`、`POST /api/admin/users/:id/cosmetics`；管理端读取列表不受业务 flag 门禁。

## 未完成与边界

- 本批无阻塞；B05–B07 开发自测通过。M4-F03/F04 前端、M4-A02 独立验收、正式部署与运行库迁移均未做。
- 本地只使用测试内存 PGlite / 隔离目录，未触碰线上 4000 API、`.pglite`、@hashtoy_bot、cloudflared、`.env` 与 `dist`；未安装依赖、未改 lockfile、未改迁移 0000–0008；未 push。
- 红线复核：新增代码与迁移仅含平台内非现金 HP/XP、内置白名单装饰与虚拟权益记录，无提现/兑换现金/充值/下注/赔率/返佣字段或接口；测试断言响应不含相关词与 `telegramId`。

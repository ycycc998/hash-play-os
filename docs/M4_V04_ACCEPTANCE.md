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

## Agent 02 交接

1. 三个开关 `v04.achievements / v04.cosmetics / v04.rewards` 默认关闭；`v04.rewards` 未批准时用户端返回 `FEATURE_APPROVAL_REQUIRED`，前端只在 `GET /api/features` 返回 `enabled: true` 时展示入口。
2. 成就：`GET /api/achievements` → `{ items }`，字段含 `progress/threshold/unlocked/claimed/rewardHp/rewardXp/badgeKey`；领取响应 `{ achievement, points, granted: { hp, xp, badgeKey } }`，可直接用 `points` 刷新积分页。
3. 装饰：读取用 `GET /api/cosmetics`（`/api/profile/cosmetics` 为别名）；佩戴用 `PATCH /api/me/cosmetics`，字段 `avatar/frame/badge`（传 `null` 清空）；`/api/me` 与 `/api/invites` 好友项已带 `cosmetics` 键，flag 关闭全 `null`。
4. 权益：`GET /api/rewards` 每项含 `nonCash: true`、`transferable: false`、`redeemedByMe`、`stock`、`perUserLimit`；兑换 `POST /api/rewards/:code/redeem { idempotencyKey }`，重试需复用同一 key，`replayed: true` 表示幂等回放；页面文案须写明「平台内非现金虚拟权益，不可交易、不可退换现金」。
5. 11 个新错误码已补 web 中英与管理端中文文案；管理端新增页面（成就/装饰/权益管理）尚未实现，接口已就绪。
6. 后台新建装饰的 `assetKey` 只能取白名单内且未被占用的键（`(type, asset_key)` 唯一，重复 409 `COSMETIC_ALREADY_EXISTS`）；`reward_items` 中 `cosmetic` 类型的 `grantRef` 必须是已存在且白名单内的装饰 code，后台新建时不满足返回 400 `VALIDATION_ERROR`；兑换时发放目标不可用返回 409 `REWARD_DISABLED`。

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

---

# M4 / V0.4 第三批前端验收记录（M4-F03–F04）

日期：2026-12-29（Asia/Phnom_Penh）。范围：Agent 02 的 M4-F03/F04；**开发自测通过，未部署、未 push，不代表 V0.4 全切片或 M4-A02 独立验收通过**。

## 实测结果

| 命令 | 真实结果 | 证据 |
| --- | --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/web/achievements.test.tsx tests/web/cosmetics.test.tsx tests/web/rewards.test.tsx tests/admin/v04.test.tsx` | 4 文件、43 passed、0 failed（achievements 9 / cosmetics 7 / rewards 14 / admin v04 13） | [定向输出](evidence/m4-f03-f04/targeted.txt) |
| `pnpm_config_verify_deps_before_run=false pnpm test` | 35 文件、421 passed、0 failed、0 skipped（基线 378 + 新 43） | [完整输出](evidence/m4-f03-f04/test.txt) |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace 与根 tsc 退出 0 | [类型检查输出](evidence/m4-f03-f04/typecheck.txt) |
| 禁词扫描 `grep -rnE "提现\|兑换现金\|充值\|下注\|赔率\|返佣" apps/web/src apps/admin/src` | 0 命中（输出 `NO BANNED WORDS`） | 见测试内断言与命令输出 |

## 覆盖

- `tests/web/achievements.test.tsx`（9）：flag 关闭无导航入口且仅发 `/api/features`、零业务请求；flag 开启列表、`nameKey` 缺 key 回退 `name`、描述/进度/奖励/三态、顶部 HP/XP；领取成功防双击、用响应 `points` 刷新顶部、重取列表刷新徽章；`ACHIEVEMENT_ALREADY_CLAIMED`/`ACHIEVEMENT_NOT_UNLOCKED`/`ACHIEVEMENT_NOT_FOUND`/`FEATURE_DISABLED`/`FEATURE_APPROVAL_REQUIRED` 文案；中英 key 对齐与禁词扫描。
- `tests/web/cosmetics.test.tsx`（7）：`v04.cosmetics` 关闭不渲染装饰区且零业务请求；开启展示当前佩戴、仅渲染 `COSMETIC_ASSET_KEYS` 白名单内联 SVG、外部 URL 不渲染且无 `img`；未拥有按钮禁用不可提交；佩戴 `{ avatar }` 与卸下 `{ badge: null }` 严格字段、成功后更新展示；防双击；`COSMETIC_NOT_OWNED` 文案；好友列表展示脱敏装饰键、缺失/全空不显示且不含 `telegramId`；英文界面可用。
- `tests/web/rewards.test.tsx`（14）：flag 关闭导航无入口、`/rewards` 与 `/rewards/history` 均零业务请求；非现金声明中英原文；二次确认取消零 POST、确认后请求体严格仅含 `idempotencyKey` 并刷新 HP/次数；防双击；网络失败重试复用同一 `idempotencyKey` 且 `replayed: true` 不重复累计；库存不足/限购/HP 不足/停用/未批准/不存在错误文案；未批准首屏提示；记录分页首屏 `page=1&pageSize=20` 与加载更多追加；切换记录 tab 与空态。
- `tests/admin/v04.test.tsx`（13）：成就/装饰/权益三页列表均为真实管理端接口且不请求业务 flags；`viewer` 只读不渲染写控件、零写请求；`operator` 与 `super_admin` 可写；创建/启停/发放均经 `ConfirmDialog`（取消不请求）；装饰 `assetKey` 下拉仅白名单且随类型联动；权益创建严格 body 与前端预校验；兑换记录筛选与分页、非法 UUID 前端拦截；错误码 `ADMIN_FORBIDDEN`/`COSMETIC_ALREADY_EXISTS`/`REWARD_ALREADY_EXISTS` 映射并重取列表；兑换记录数据不含 `telegramId`/`telegram_id`。

## 与规格 / 现有实现的差异说明

- 非现金声明采用任务指定原文「平台内非现金虚拟权益，不可交易/不可退换现金」（斜杠）；API_SPEC 交接段落使用顿号版本，英文同步为 `In-platform non-cash virtual benefits; not tradable and cannot be exchanged for cash`。
- Mini App 当前无全局顶栏积分展示：成就页/权益页顶部复用 `PointsBalance` 展示 `GET /api/points/me` 与领取/兑换响应中的 `points`；同时新增 `POINTS_CHANGED_EVENT` 广播，首页/积分页 `PointsSummary` 监听后重取，未改动 `/api/me` 或全局头部结构。
- 兑换重试键按权益 code 缓存在前端内存：网络错误/5xx 保留复用，成功或确定性 4xx 清除；`replayed: true` 不重复累计本地 `redeemedByMe`。刷新页面后不跨会话保留。
- 装饰展示区与账号绑定为单槽位 PATCH（每次只发 `avatar` / `frame` / `badge` 之一，`null` 卸下）；好友列表只展示 `/api/invites` 现有 `cosmetics` 字段，flag 关闭时由后端返回全 `null`，前端未额外请求装饰目录。
- 后台三页为中文界面（与用户管理/游戏管理/积分等后台页一致），未新增后台语言切换；错误码沿用管理端既有中文 `errorText` 映射。管理端创建权益的 `grantRef` 为文本输入，由后端校验 cosmetic 引用与白名单。
- 成就/装饰/权益路由与导航按对应 flag 显示；管理端列表按规格不受业务 flag 门禁。未修改 `apps/api`、`database`、`packages/shared-types` 既有逻辑或迁移 0000–0011。

## 未完成与边界

- 本批无阻塞；M4-A02 独立验收、正式发布/部署、运行库迁移、构建产物更新与真机/浏览器抽检均未做。
- 仅运行测试与类型检查；未启动 4010/临时 API、未做 HTTP 冒烟；未触碰线上 4000 API、`.pglite`、`@hashtoy_bot`、cloudflared、`.env`、`dist`；未安装依赖、未改 lockfile；未 push。

---

# M4 / V0.4 页面独立验收记录（M4-A02，隔离环境）

日期：2026-12-29（Asia/Phnom_Penh）。范围：本轮在 **4010 端口 + `artifacts/tmp-pglite-v04b` 独立 PGlite + `/tmp/v04-web-dist` / `/tmp/v04-admin-dist` 临时构建** 上完成 V0.4 页面隔离验收；**未触碰线上 4000 API、真实 `.pglite`、线上 `dist`，未开启任何线上功能开关**。**Telegram 真机抽检与生产 PostgreSQL 并发锁未在本轮完成**。

## 实测结果

| 命令 | 真实结果 | 证据 |
| --- | --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm --filter web exec vite build --outDir /tmp/v04-web-dist --emptyOutDir` | 成功，built in 212ms（输出到 /tmp，未改 dist） | 见下方 browser/test 记录 |
| `pnpm_config_verify_deps_before_run=false pnpm --filter admin exec vite build --outDir /tmp/v04-admin-dist --emptyOutDir` | 成功，built in 128ms（输出到 /tmp，未改 dist） | 见下方记录 |
| `pnpm_config_verify_deps_before_run=false pnpm exec tsx scripts/v04-acceptance-browser.ts` | **78 项检查 PASS**；4010 隔离端口；独立 PGlite；9 张截图 | [browser.txt](evidence/m4-a02/browser.txt) + `docs/evidence/m4-a02/*.png` |
| `pnpm_config_verify_deps_before_run=false pnpm test` | 36 文件、426 passed、0 failed、0 skipped | [test.txt](evidence/m4-a02/test.txt) |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace 与根 tsc 退出 0 | [typecheck.txt](evidence/m4-a02/typecheck.txt) |
| `grep -rnE "提现\|兑换现金\|充值\|下注\|赔率\|返佣" apps/web/src apps/admin/src` | 0 命中 | [banned-scan.txt](evidence/m4-a02/banned-scan.txt)（0 行） |

## 覆盖（真实浏览器 + HTTP）

- **Flag 关闭态安全隔离**：用户端 `/api/achievements`、`/api/cosmetics`、`/api/rewards`、`/api/rewards/history` 均 403 `FEATURE_DISABLED`；`/api/me` cosmetics 全 `null`；管理端列表仍可读（成就 7 / 装饰 14 / 权益 4），兑换记录不含 `telegramId`；viewer 写成就 403 `ADMIN_FORBIDDEN`；`v04.rewards` 未批准启用 403 `FEATURE_APPROVAL_REQUIRED`。
- **浏览器关闭态**：导航仅「首页 / 分享 / 好友 / 我的」；直达 `/achievements`、`/rewards` 显示未开放且全程零 `/api/achievements`、`/api/cosmetics`、`/api/rewards` 业务请求；`/me` 不渲染装饰区。
- **成就页（开关仅隔离库开启）**：导航出现「成就 / 权益」；显示 `首次挑战`、`+5 HP · +10 XP`、真实进度 `1/1`；点「领取」后状态变「已领取」、顶部 HP +5、API `claimed=true`。
- **装饰与好友**：`/me` 装饰区无 `<img>`、无 `http(s)://` 外部 URL；未拥有 `avatar_pixel` 按钮禁用；佩戴默认头像/青铜框/初次挑战徽章后 `/api/cosmetics` equipped 正确；外部 URL 佩戴 400 `VALIDATION_ERROR`、未拥有 `avatar_nova` 403 `COSMETIC_NOT_OWNED`；好友页显示脱敏装饰键 `avatar_nova`，`/api/invites` 与页面文本均不含 `telegramId`/`telegram_id`。
- **内部权益商城与记录**：非现金声明原文「平台内非现金虚拟权益，不可交易/不可退换现金」；点击「兑换」弹二次确认，取消不发 POST；确认后兑换成功、扣 20 HP、`已兑 1 次`、拥有 `avatar_nova`；同 `idempotencyKey` 重试返回 `replayed: true`、不重复扣 HP、返回同一记录；兑换记录页展示真实记录；商城/记录页无禁词。
- **后台三页**：`/admin/achievements` 停用/启用二次确认（取消不改变状态）；`/admin/cosmetics` 的 `assetKey` 下拉仅 `COSMETIC_ASSET_KEYS.avatar` 白名单；`/admin/rewards` 展示兑换记录且不含 `telegramId`；viewer 登录三页均显示只读提示、无写控件、全程零非 GET 请求；浏览器控制台无页面错误。
- **深色窄屏 390×844**：`dark` class 生效；成就/我的装饰/权益页 `scrollWidth - clientWidth <= 1` 无横向溢出；深色权益页仍显示非现金声明。

## 与规格 / 差异与未完成

- 本轮是隔离环境页面验收；**Telegram 真机抽检未做**（无真机通道，沿用 A08 阻塞状态）；正式发布、线上前端重建、线上开关开启均未做，线上 `dist` 时间戳保持 `12:24:31` / `12:38:17`，9 个线上 flag 仍全 `false`。
- 生产 PostgreSQL 并发锁未在本轮独立复验（本轮为 PGlite 隔离库；并发幂等由已有 API 测试覆盖，全量 426 项通过）。
- 验收脚本 `scripts/v04-acceptance-browser.ts` 仅操作 4010 + `artifacts/tmp-pglite-v04b` + `/tmp` 构建产物，不触碰线上服务。

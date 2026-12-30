# GROWTH_V05_SPEC · 增长归因与裂变闭环（V0.5 子切片）

> 上游：`docs/GROWTH_ACQUISITION.md`（策略与指标口径不变）；`docs/M4_SPEC.md` §2（V0.5 切片）；`docs/M4_TASKS.md` §2（M4-B08..B12 / M4-F05..F06 / M4-A03）。
> 本文只做一件事：把增长方案对齐到 **2026-12-29 09:30 的实际代码**，给出可直接派工的增量任务（`G01..G07`）。
> 新能力一律走 `feature_flags`（默认关），不改已验收的 V0.1–V0.3 行为；向后兼容旧链接与旧客户端。
> **进度（2026-12-29）**：G01 已完成（`packages/shared-types/src/growth.ts` + `tests/growth-startparam.test.ts`，16 项）；G02 已完成（`0005_v05_growth.sql` 加 `invite_bindings.share_channel` + 开关 `v05.growth_attribution`，`attemptBindInvite`/`bindInviteByCode` 已接 `parseStartParam`，`tests/growth-attribution.test.ts` 18 项）；G03 已完成（`apps/api/src/services/events.ts` + `POST /api/events` + `0006_v05_growth_events.sql` 索引；服务端已埋 `auth_success` / `invite_bound` / `activation_first`，`tests/growth-events.test.ts` 10 项）；G04 已完成（`0007_v05_growth_rewards.sql` 建 `growth_rewards` 只追加表 + 开关 `v05.growth_rewards`，`services/growth.ts` 在首局事务内发奖、每日 10 / 每月 50 / 1 小时绑 6 个进待审、封禁冲正只扣 HP，`tests/growth-rewards.test.ts` 10 项）；G06 后端已完成（`0008_v05_growth_funnel.sql` 开关 + `services/growth-funnel.ts` + `GET /api/admin/analytics/funnel`，返回漏斗窗口 / 按细分渠道 / 激励四态，`tests/growth-funnel.test.ts` 8 项）；G06 后台页面已完成（`apps/admin/src/pages/GrowthPage.tsx` + 路由 `/admin/growth` + 侧栏入口「增长漏斗」；日期范围查询、前端 90 天/先后校验、403 开关关闭说明、空库显示 0、viewer 只读；`tests/admin/growth.test.tsx` 9 项）。G05 已完成（`apps/web/src/lib/growth.ts`、`apps/web/src/components/InviterBanner.tsx`；SharePage/HomePage/成绩卡分享带 `--dm` 并上报 `share_open`/`share_click`；AuthContext 在带 start_param 进入时上报 `landing_view`，并在首次绑定后展示邀请人首屏横幅；后端 `POST /api/auth/telegram` 新返回可选 `inviterPreview`（昵称首字 + 邀请码，不含 telegram_id）；`tests/web/growth.test.tsx` 13 项 + `tests/growth-attribution.test.ts` 新增 3 项）。G07 已完成（开发自测验收，非 Agent 03 独立复核）：见 [V05_GROWTH_ACCEPTANCE.md](V05_GROWTH_ACCEPTANCE.md)——`pnpm test` 424/424（增长相关 84 项）、`typecheck` 0 错、`scripts/v05-growth-smoke.ts` 70 项断言、`scripts/v05-growth-browser.ts` 14 项断言 + 3 张截图。未做：独立 PostgreSQL 17 验证、Telegram 真机（startapp 是否原样保留 `--` 待真机确认）、迁移应用到线上。

---

## 0. 现状对齐（只写代码里能看到的）

| 增长设计项 | 现状 | 位置 | 结论 |
| --- | --- | --- | --- |
| S1 邀请卡（链接/二维码/复制） | 已有 | `apps/web/src/pages/SharePage.tsx`、`apps/api/src/services/invite.ts` `buildInviteLink()` | ✅ 已上线 |
| S2 本局结果卡 | **只有分享文案**，链接永远是通用邀请链接 | `apps/web/src/pages/GamesPage.tsx:64` 调 `buildTelegramShareUrl(invite?.link, t('games.shareText'))` | ⚠️ 缺渠道参数与分享类型 |
| 渠道归因 | `channel` 只来自**前端请求体** `body.channel`，取值限于 `INVITE_CHANNELS = ['telegram','share_link','direct','unknown']` | `apps/api/src/routes/auth.ts:45`、`packages/shared-types/src/index.ts:16` | ⚠️ 无 `code--channel` 解析，也无法区分群/私聊/Story |
| 落地页首屏（谁邀请你 / 礼包 / 立刻开局） | 未做 | `apps/web/src/pages/LoginPage.tsx` | ❌ 缺 |
| + 埋点 | **`events` 表零写入**（只在 schema 里） | `database/src/schema.ts:162`；api 无 `insert(events)` | ❌ 缺，漏斗无法建 |
| 激励（激活后发奖） | 未做；M3 已有 `point_ledger`、`point-engine` 可复用 | `apps/api/src/services/points.ts`、`packages/point-engine` | ❌ 缺 |
| 活动/渠道看板 | M3 后台只有邀请渠道计数（`invite_bindings` 按 channel 分组） | `apps/api/src/services/admin.ts:410`、`apps/admin/src/pages/ChannelsPage.tsx` | ⚠️ 计划在 M4-B10 |
| 签到卡 S4 / 成长任务 | M3 已上线（可作分享物来源） | `apps/web/src/pages/PointsPage.tsx` | ✅ 可用 |
| 功能开关 | `feature_flags` 表 + `services/features.ts` 已有，种子 6 个 `v04.*` | `database/migrations/0003_feature_flags.sql` | ✅ 可直接加 `v05.growth_*` |

**四个缺口**：① `startapp` 不支持 `code--channel`；② `events` 没埋点；③ 没有「激活后才发奖」的规则与流水；④ 没有漏斗看板与落地页首屏。

---

## 1. 切片定位与开关

| Flag key | 说明 | requires_approval | 依赖 |
| --- | --- | --- | --- |
| `v05.growth_attribution` | `code--channel` 解析、分享渠道参数、埋点写入 | false | — |
| `v05.growth_rewards` | 激活后发奖、上限、待审队列 | false | `v05.growth_attribution` |
| `v05.growth_funnel` | 后台增长漏斗页与管理端聚合 API | false | `v05.growth_attribution` |

- 关闭时的行为 = 现在的行为（`attemptBindInvite` 走原路径、分享链接无 `--channel`、`events` 无写入）。
- 迁移：`0005_v05_growth.sql`（幂等），随 M4-B08 的 `0005_v05_crm_ops.sql` 同批或顺延为 `0006_*`，编号以当时最大号为准。
- 不动 `INVITE_CHANNELS` 现有四个值：`invite_bindings.channel` 继续用它们（已验收统计与后台页面依赖）；**新增**一列 `share_channel`（text NULL）存细分渠道（`dm|group|channel|story|qr|inl|other`），老数据为 NULL 不影响任何现有 SQL。

---

## 2. G01 · `startapp` payload 解析（共享纯函数）

`packages/shared-types/src/growth.ts`（新文件，零依赖，可单测）：

```ts
export const SHARE_CHANNELS = ['dm', 'group', 'channel', 'story', 'qr', 'inl', 'other'] as const;
export type ShareChannel = (typeof SHARE_CHANNELS)[number];

/** 'K7M2QX9A--group' → { code: 'K7M2QX9A', shareChannel: 'group' }
 *  'K7M2QX9A'        → { code: 'K7M2QX9A', shareChannel: null }   旧链接行为不变
 *  'garbage--xx'     → { code: null, shareChannel: 'other' }        邀请码非法时静默忽略 */
export function parseStartParam(raw: unknown): { code: string | null; shareChannel: ShareChannel | null };

/** 反向：拼 startapp 值。shareChannel 非法时省略后缀 */
export function buildStartParam(code: string, shareChannel?: ShareChannel | null): string;
```

规则：按第一个 `--` 切分；邀请码一律经 `normalizeInviteCode()` 归一（大写 + 正则）；渠道先小写再查白名单，命不中落 `'other'`；总长度 ≤ 64（Telegram `startapp` 限制 512 字节，留足余量）。

**接线点（只改一处）**：`apps/api/src/services/invite.ts` `attemptBindInvite()` —— 在 `normalizeInviteCode(rawRef)` 之前先过 `parseStartParam`；渠道优先级 `payload 里的 shareChannel` > `body.channel` > 默认。`bindInviteByCode()` 同理（`POST /api/invite/bind` 传 `code--channel` 也要能解析）。

---

## 3. G02 · 分享物带上渠道与类型

- `buildInviteLink(code, env, shareChannel?)`：`https://t.me/<bot>?startapp=<code>--<channel>`；`shareChannel` 省略则与现在完全一致（`SharePage` 的链接、二维码、接口返回不变，避免破坏已验收测试）。
- 前端只在**点具体分享动作**时拼带渠道的链接：
  - `SharePage` → `code--dm`（默认）/ `code--qr`（二维码海报）
  - `GamesPage` 结算卡「分享这局」 → `code--dm`，并在 `buildTelegramShareUrl` 之外记录 `shareType: 'result'`
  - 首页/邀请卡 → `code--dm`
  - 后续 `inl`（inline 卡片）/ `story` 由 M2 计划承担，本切片只留参数位
- **不新增 AI 生成图**：结果卡沿用现在纯文本文案，避免引入图片服务与成本。
- i18n：新增 key 必须 `zh`/`en` 同步（现有 `i18n 对齐` 测试会卡）。

---

## 4. G03 · 埋点（`events` 表）

`apps/api/src/services/events.ts`（新）：`track(db, name, userId | null, payload)`。

- 写入走**服务端**（`auth_telegram`、绑定成功、首局完成、邀请奖励发放）；`share_open` / `share_click` 这种纯前端动作走 `POST /api/events`（登录态，限流 60/分钟/用户，payload 白名单校验，拒收自由文本）。
- 事件名与 payload 严格按 `GROWTH_ACQUISITION.md` §5 的 9 个名字；`payload` 里**禁止**出现 `telegramId`、`username`、`initData`、`token`（测试断言）。
- 索引：`events(name, created_at)`（迁移里加）。
- 仅在 `v05.growth_attribution` 开时写；`POST /api/events` 在 flag 关闭时返回 `403 FEATURE_DISABLED`。

---

## 5. G04 · 激活判定与发奖（`v05.growth_rewards`）

| 规则 | 值 |
| --- | --- |
| 激活定义 | 新用户完成**首局**（`game_rounds` 出现该 user 的第一条记录） |
| 触发时机 | 首局结算成功的事务内（同一 `roundId` 幂等） |
| 邀请人奖励 | 固定 `+HP / +XP`（具体数值走 `point-engine` 现有常量表，不在代码里散落） |
| 被邀请人奖励 | 首局已有 `game_complete` 的 `+1 HP / +2 XP`，**不额外叠加** |
| 每人每日/每月上限 | 10 / 50（常量，先不做配置化） |
| 超限 | 好友关系照常成立；不发奖；写 `reward_denied` 事件（含 reason） |
| 速度异常 | 同一邀请人 1 小时内绑定 ≥ 6 个新号 → 后续奖励记 `pending_review`，不阻塞绑定 |
| 撤销 | 被邀请人封禁 → 发**冲正流水**（只追加，不 UPDATE/DELETE，与 `point_ledger` 风格一致） |

新表 `growth_rewards`（只追加）：

```
id uuid PK, inviter_id uuid NOT NULL, invitee_id uuid NOT NULL,
kind text NOT NULL CHECK (kind IN ('invite_activation')),
amount integer NOT NULL, status text NOT NULL CHECK (status IN ('granted','pending_review','reversed')),
reason text NULL, round_id uuid NULL, created_at timestamptz NOT NULL DEFAULT now(),
UNIQUE (inviter_id, invitee_id, kind)
```

- 发奖走现有 `point_ledger`（幂等 key `gr:<inviteeId>`），与 HP/XP 变动同事务。
- 关联：`invite_bindings` 已有 `invitee_id` 唯一，可直接 join 找邀请人，无需新列。

---

## 6. G05 · 落地页首屏（被邀请人打开 3 秒内）

`apps/web/src/pages/LoginPage.tsx`（带 `startapp` 时）：

1. 一行「受邀来自 X」（`users.firstName` + 邀请码，不暴露 `telegram_id`；查不到邀请码就整行不显示）
2. 一句礼包说明（只写注册后真实可得的东西，不写未上线的）
3. 一个主按钮「领取并开一局」
4. 无 `startapp` 时首页行为不变

数据来源：`POST /api/auth/telegram` 返回值里加可选 `inviterPreview: { nameInitial, code } | null`（**新增字段，旧字段不动**）。

---

## 7. G06 · 后台增长漏斗（`v05.growth_funnel`）

**只做已有数据的聚合，不造指标**：

- `GET /api/admin/analytics/funnel?from=&to=`（`viewer` 可读）→
  `{ windows: [{ name: 'landing_view' | 'auth_success' | 'activation_first' | 'share_click', count }], byChannel: [{ shareChannel, opens, signups, activations, rate }], rewards: { granted, pendingReview, denied, reversed } }`
- 口径固定 UTC+7，时间跨度强制 ≤ 90 天（与 M4-B10 一致）；空库返回 `0` / `[]`。
- 查询全部 `count(*)` / 索引覆盖；**必须与原始 SQL 对账**（验收项 G07-5）。
- 页面：`apps/admin/src/pages/GrowthPage.tsx`，挂在现有 Channels 页旁边；无数据时显示 0，不显示占位图或示例数字。
- 与 M4-B10 的关系：M4-B10 的 `analytics/channels` 算的是 `invite_bindings.channel`（粗渠道）；本页算 `share_channel`（细分渠道）+ 事件漏斗。**两个不要合并成一张表**，沿用各自的字段。

---

## 8. G07 · 增量任务表（可直接迁入 `M4_TASKS.md`）

| ID | 任务 | 负责 | 依赖 | 验收标准 |
| --- | --- | --- | --- | --- |
| G01 | `shared-types/src/growth.ts`：`parseStartParam` / `buildStartParam` + 单测 | Agent 01 | — | `K7M2QX9A--group` 解析正确；无后缀返回 `null`；非法码 `code=null`；渠道非法落 `other`；`build` 反向一致 |
| G02 | `attemptBindInvite` / `bindInviteByCode` 接 `parseStartParam`；`invite_bindings.share_channel` 新列；flag `v05.growth_attribution` | Agent 01 | G01 | 旧链接行为零变化；`--group` 写 `share_channel='group'`；`channel` 仍取 `INVITE_CHANNELS`（现有测试全绿） |
| G03 | `services/events.ts` + `POST /api/events`（白名单 + 限流）+ 服务端埋点 4 个 + `events(name, created_at)` 索引 | Agent 01 | G02 | payload 不含 PII（测试断言）；flag 关 → `403`；限流 `429` |
| G04 | `growth_rewards` 表 + 首局激活发奖 + 上限 + `pending_review` + 封禁冲正 | Agent 01 | G03 | 未激活不发奖；同 `roundId` 幂等只发一次；超限写 `reward_denied`；并发两笔首局只成功一笔 |
| G05 | 前端：`buildInviteLink` 带渠道、`SharePage`/`GamesPage` 渠道参数、`share_open`/`share_click` 上报、落地页首屏、i18n 中英同步 | Agent 02 | G02, G03 | 390×844 无横向溢出；无 `startapp` 时首页不变；`zh`/`en` key 对齐测试通过；禁词扫描 0 |
| G06 | 后台 `GrowthPage` + `/api/admin/analytics/funnel`（`viewer` 可读，≤90 天） | Agent 01 + 02 | G03, G04 | 空库 `0`/`[]`；数字与 SQL 对账一致；`viewer` 无写入口 |
| G07 | 独立验收：`pnpm test` / `typecheck` / `build`、PGlite + 独立 PG 双跑、范围仅限新增用例 | Agent 03 | G01–G06 | 旧 199 项零改动通过；新增用例 ≥ 20；`v05.growth_*` 全关时与验收版行为一致 |
| G08 | **`chat_type` 归因**：用 Telegram 直链打开时随 initData 下发的 `chat_type`（sender/private/group/supergroup/channel）判定真实会话渠道，优先于链接里的 `--渠道` 后缀 | Agent 01 | G02 | `chat_type=group/supergroup → group`、`channel → channel`、`private/sender → dm`；无 `chat_type` 时退回后缀、行为不变；无后缀的旧链接也能归因；开关关闭时不生效 |

---

## 8.1 G08 设计说明（2026-12-30 补）

**问题**：G05 里所有分享按钮都把渠道写死成 `--dm`。用户把消息转发到群里、群里的人点开时，链接后缀仍是 `dm` —— 群聊裂变会被记成私聊，`byChannel` 里的 group / channel 永远是 0。

**解法**：Telegram 对「直链打开 Mini App」会在 initData 里下发 `chat_type`（官方文档：`sender` / `private` / `group` / `supergroup` / `channel`，仅直链返回）—— 它描述的是**链接被点开时所在的会话**，比后缀更接近真实获客场景。

- 优先级：`chat_type` 能映射出渠道 → 用它；否则退回 `start_param` 的 `--渠道` 后缀；都没有 → `NULL`。
- 链路：`validateInitData` 返回 `chatType` → `routes/auth.ts` 传给 `loginWithTelegram` → `attemptBindInvite(..., chatType)` → `resolveInviteRef` 调 `shareChannelFromChatType`。
- 不改数据库、不加字段：仍然写 `invite_bindings.share_channel`。
- 开关关闭时整段逻辑不生效（与 G02 共用 `v05.growth_attribution`）。

## 9. 明确不做（本子切片）

- 不做返佣、抽成、按输赢/下级行为计酬；不引入任何资金或可兑现物（沿用红线）。
- 不做自动私信、群发、买量、强制转发解锁。
- 不做海报生成图片（成本与外部依赖），二维码仍走现有 `/api/invite/qr`。
- 不改 `INVITE_CHANNELS` 现有四个值，不改已验收的邀请统计 SQL。
- 不做 inline 卡片 / Story（要 BotFather 配置与客户端版本探测，留到真机联调与 V1.0）。

# M4-B20 / M4-F11（会员与订阅部分）与 M4-B21 S1–S3 · Agent 03 独立验收

- 日期：2027-01-02（Asia/Phnom_Penh）
- 对象：`f323018`（线上部署代码 `07ee529`，其后仅文档提交）
- 方式：全量回归 + 4010 隔离实例（独立库 `artifacts/tmp-pglite-b20acc`，迁移 0000–0025）黑盒探针 + Chrome 1440 走查 + 线上只读核对。未改业务代码。
- **结论：M4-B20 有条件通过**（两个开关保持关闭即可维持现状；开启 `v10.subscription` 前必须修复 D1）。**M4-F11 会员/订阅部分通过**。**S1–S3 复验通过**（S3 仅 PGlite）。

> **后续（2027-01-02）**：D1 已在验收之后修复（见第五节），全量 94 文件 911 passed、`pnpm typecheck` 退出 0。修复者即验收者，**该修复未经独立复核**；尚未部署到运行中的进程。上面的结论与下表记录的是 `f323018`。

## 一、回归

| 项 | 结果 |
| --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm test` | PASS：94 文件 910 passed / 0 failed / 0 skipped |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | PASS：退出 0 |
| web / admin 构建到临时目录 | PASS：退出 0 |

## 二、M4-B20

证据均在 `docs/evidence/m4-b20-acceptance/`。

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 两个开关默认 `enabled=false`、`requires_approval=true`、未审批 | PASS | `phaseA-output.txt` |
| 关闭时：会员接口 403 `FEATURE_DISABLED`，订阅接口与回调 403 `SUBSCRIPTION_DISABLED`；未登录 401 | PASS | 同上 |
| 未审批直接启用 403 `FEATURE_APPROVAL_REQUIRED`；operator/viewer 不能审批 | PASS | 同上 |
| RBAC：operator 与 viewer 只读，写仅 `super_admin`（含会员专属标记） | PASS | 同上 |
| 权益白名单拒绝赢率/倍率/抽成键与价格字段 | PASS | 同上 |
| 授予、重复授予 409、并发授予 201+409、取消、历史保留、审计 | PASS | 同上 |
| 专属装饰：非会员不可见不可戴；会员可戴；取消/关开关回退；续期或开开关恢复；不计入收藏 | PASS | `phaseA-output.txt`、`phaseA2-output.txt` |
| 客服优先：会员新工单 `high`，其余 `normal` | PASS | `phaseA-output.txt` |
| `adFree` / `extraCosmeticSlots` 不生效（无对应功能） | PASS（记录）：授予后 `/api/me`、`/api/cosmetics` 仅 `lastSeenAt` 变化。`phaseA-output.txt` 中唯一 FAIL 是探针未排除该时间戳，`phaseA2-output.txt` 复测通过 | `phaseA2-output.txt` |
| 权益不影响 `deriveRoll` / `evaluate` | PASS：`game-engine`、`point-engine`、`services/games.ts`、`services/invite.ts` 中检索 membership/subscription/perk 无命中（invite 仅经装饰函数做展示）；权益读取方只有装饰与工单 | 代码检索 |
| 回调：未配置密钥一律 401（含空密钥 HMAC） | PASS | `phaseA-output.txt` |
| 回调：错密钥/过期/超前/篡改/坏格式 401；多余金额字段 400 | PASS | `phaseB-output.txt` |
| 状态机、重放 `duplicate`、同幂等键 409、终态、退款先到阻止开通 | PASS | 同上 |
| 订单处于 `pending` 时收到退款，应阻止之后开通 | **FAIL（D1）** | 同上 |
| 无支付 SDK、扣款密钥、银行卡/钱包字段 | PASS：关键字检索 0 命中 | `regression-and-scan.txt` |
| 后台 1440：超管/只读/关闭占位，无横向溢出、无页面错误 | PASS | 三张截图、`browser-output.txt` |
| 后台：写操作二次确认，取消不写入；重复授予显示中文错误 | PASS | `browser-output.txt` |

## 三、S1–S3 复验（M4-B21）

| 项 | 结果 |
| --- | --- |
| S1 封禁前签发的票据回调 → 403 `USER_BANNED` | PASS：查库，该用户仅有解封后那一次发放（HP 1、XP 2），封禁时的回调零写入；票据未被消费（`db-output.txt`） |
| S2 未认证请求分辨应用状态 | PASS：不存在 / 可用 / 停用 / 未批准四种返回一致（伪造签名与无请求头 401；空请求体同为 400） |
| S3 同 `idempotencyKey` / nonce 重复或并发 | PASS：幂等键并发 10 组均 200+409；nonce 并发 5 组均 200+401；顺序复用 409；无 500 |

S3 局限：PGlite 单连接，并发请求实际串行，上述并发探针走的是事务内预检查。唯一约束 → 409 的映射由 `tests/v10-third-party.test.ts` 的触发器用例覆盖（含在全量中）。**独立 PostgreSQL 17 未验证**（本机 Docker Desktop 处于手动暂停，未解除）。

M4_B21_ACCEPTANCE「接入第一个第三方域名前的条件」第 1 条（修复 S1 并复验）已满足；第 2、3 条未做。

线上只读（`live-output.txt`）：不存在应用与 `probe` 的未认证回调同为 401；会员/订阅接口未登录 401；订阅回调 403 `SUBSCRIPTION_DISABLED`。

## 四、红线与线上状态

| 项 | 结果 |
| --- | --- |
| 禁词（提现/兑换现金/充值/下注/押注/赔率/奖金/返现/返佣/投注） | PASS（按语义）：用户端与后台构建产物 0 命中；`apps/packages/database` 有 9 处命中，全部为「无…/不可…」声明、接口注释或内容过滤词表，**并非字面 0 命中**（清单见 `regression-and-scan.txt`） |
| 支付 / 广告 SDK、外链脚本 | PASS：无；唯一脚本为自托管 `/telegram-web-app.js` |
| 用户端响应无 telegramId / 密钥 / 哈希 / 银行卡字段 | PASS（本次探针覆盖的会员、订阅、装饰、工单、第三方接口） |
| 线上开关（管理员接口，`live-flags-output.txt`） | PASS：32 个中 30 个开启；`v10.membership`、`v10.subscription` 关闭且未审批；无广告类开关；`v10.third_party` 已批准开启，应用数 0 |
| 线上数据 | `schemaVersion=0025_v10_member_cosmetics.sql`；会员专属装饰 0 / 14 |

## 五、缺陷与观察

### D1（中；仅订阅开启且配置密钥后可达）`pending` 订单的退款被拒，迟到的开通仍授予会员

- 复现：同一 `providerRef` 依次发 `pending` → `refunded`（409 `SUBSCRIPTION_INVALID_STATE`）→ `activated`（200，授予会员）。
- 原因：`apps/api/src/services/membership.ts` 的 `TRANSITIONS.pending` 不含 `refunded`。与 D-83「退款先到时落单以拒绝后续开通」不一致。
- 最小修复建议：`pending: ['active', 'cancelled', 'refunded', 'expired']`，并在 `tests/v10-membership.test.ts` 补该序列。验收提交中未改代码。
- **修复（单独提交）**：按上述建议修改并补测试「pending 订单收到退款：受理并阻止之后的开通」，该测试修复前失败、修复后通过。

### 观察项（不阻塞）

| 编号 | 依据 | 内容 | 建议 |
| --- | --- | --- | --- |
| O1 | 实测 | `v10.membership` 关闭/未审批时仍可把装饰标为会员专属，该装饰随即对所有未单独拥有者隐藏 | 标记入口随会员开关门禁，或在确认框中提示 |
| O2 | 实测 | 后台套餐列表不显示权益内容，启用或授予前无法核对 | 列表展示 `perks` |
| O3 | 代码阅读 | `expired` 为终态，到期后的退款回调 409，订单无法记为已退款 | 随法务口径决定 |
| O4 | 代码阅读 | 手动授予与订阅可叠加；退款只终止订单关联的记录 | 随法务口径决定 |
| O5 | 代码阅读 | operator 可用既有「发放装饰」给出会员专属装饰（永久） | 由创始人决定是否限超管 |

## 六、未覆盖

- Telegram 真机；用户端会员专属装饰的浏览器走查（仅接口验证与既有组件测试）。
- 独立 PostgreSQL（会员/订阅与 S3 均未验证）。
- 支付渠道联调、法务评审、平台政策审核、第三方供应商安全审核：未做，本文不能替代。
- 广告管理（M4_SPEC 6.10）未开发，无可验收对象。

## 七、本次对线上环境的影响

- 未重启 4000，未改 `.env` / `.pglite` / `dist` / 开关。
- 为读取开关做过一次线上管理员登录（会新增一条后台会话记录），之后只发 GET。
- 全量测试按惯例重写了 `artifacts/vitest-results.json`，线上 `/api/status` 读取该文件，现显示 910/910。

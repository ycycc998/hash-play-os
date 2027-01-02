# API_SPEC · V0.1 接口契约（Agent 02 前端必读）

- Base URL：同源 `/`（隧道或正式域名）；本地 dev 时为 `http://127.0.0.1:4000`（Vite 用 proxy 或 CORS 白名单）。
- 所有请求/响应均为 JSON（二维码接口除外）。字段名以 `packages/shared-types/src/index.ts` 为准，**不要自造字段**。
- 时间一律 ISO-8601 字符串（UTC）。
- 鉴权：`Authorization: Bearer <token>`（用户 token 与管理员 token 是两套独立会话，不能混用）。
- 限流：全局默认 300 次/分钟/IP（`/api/status`、`/api/health` 豁免）；超限返回 429 + `Retry-After`。
- 请求体上限 64 KB，超限 413。

## 统一错误结构（所有 4xx / 5xx）
```json
{ "code": "INVITE_ALREADY_BOUND", "message": "Invite cannot be bound", "requestId": "a1b2c3d4-..." }
```
`message` 是英文调试文案，**前端不要直接展示**；按 `code` 查 i18next 文案。`requestId` 可用于报障。

### 错误码表（`ERROR_CODES`）
| code | 典型 HTTP | 含义 / 前端处理 |
| --- | --- | --- |
| VALIDATION_ERROR | 400 | 参数不合法（缺参、类型错、超长） |
| BAD_REQUEST | 400 | 通用错误请求（如非法 JSON） |
| UNAUTHORIZED | 401 | 未登录 / token 失效 → 回登录页重新 initData 登录 |
| FORBIDDEN | 403 | 无权限 |
| NOT_FOUND | 404 | 路由不存在 |
| RATE_LIMITED | 429 | 限流，稍后再试 |
| PAYLOAD_TOO_LARGE | 413 | 请求体过大 |
| INTERNAL_ERROR | 500 | 服务内部错误（不暴露细节） |
| TELEGRAM_NOT_CONFIGURED | 503 | 服务端未配置 BOT_TOKEN |
| USER_BANNED | 403 | 账号已被封禁，展示封禁提示页 |
| USER_NOT_FOUND | 404 | 管理后台查不到用户 |
| INVALID_INIT_DATA | 401 | initData 签名无效（请在 Telegram 内打开） |
| INIT_DATA_EXPIRED | 401 | initData 过期（>1h），重开小程序 |
| INVALID_DEV_AUTH | 401 | dev 登录签名错/过期 |
| DEV_AUTH_DISABLED | — | 预留（默认开关关闭时 dev 路由直接 404） |
| INVITE_NOT_FOUND | 404 | 显式绑定接口：邀请码不存在/格式错 |
| INVITE_SELF_NOT_ALLOWED | 409 | 不能邀请自己 |
| INVITE_ALREADY_BOUND | 409 | 已绑定过邀请关系，不可更改 |
| INVITE_CYCLE_DETECTED | 409 | 循环邀请 |
| INVITE_FORBIDDEN | 403 | 预留（邀请能力被禁用） |
| ADMIN_INVALID_CREDENTIALS | 401 | 管理员账号或密码错 |
| ADMIN_FORBIDDEN | 403 | 管理员角色权限不足（viewer 执行写操作） |
| ADMIN_ACCOUNT_DISABLED | 403 | 管理员账号已停用 |
| ADMIN_NOT_CONFIGURED | 503 | 预留（未配置管理员） |

---

## 公共对象

### UserPublic
```json
{
  "id": "uuid",
  "telegramId": 200001,
  "username": "alice",
  "firstName": "Alice",
  "lastName": null,
  "nickname": "Boss",
  "displayName": "Boss",
  "languageCode": "zh",
  "status": "active",
  "inviteCode": "ABCDEFGH",
  "invitedBy": "uuid|null",
  "inviteBoundAt": "2026-12-29T01:00:00.000Z|null",
  "notifyOptIn": true,
  "createdAt": "2026-12-29T01:00:00.000Z",
  "lastSeenAt": "2026-12-29T01:00:00.000Z"
}
```
- `displayName` 由后端算好：昵称 > 名+姓 > username > `Player-xxxx`。
- `languageCode` 只会是 `zh` 或 `en`（未知一律归为 `zh`）。
- `invitedBy` 是邀请人的平台 `id`（UUID）；未绑定为 `null`。
- `inviteCode` 为 8 位 `[A-Z0-9]`，大小写不敏感。

### InviteOverview
```json
{
  "code": "ABCDEFGH",
  "link": "https://t.me/hashtoy_bot?startapp=ABCDEFGH",
  "qrUrl": "/api/invite/qr.svg",
  "stats": { "total": 3, "active": 2, "banned": 1, "last7Days": 2 }
}
```
- `qrUrl` 是二维码接口路径，访问时需要带 `Authorization` 头。`<img src>` 无法带请求头（会 401），前端请用 `fetch(qrUrl, { headers: { Authorization } })` 拿到 blob 后 `URL.createObjectURL` 展示。

### InviteBindingResult
```json
{ "status": "bound", "inviterUserId": "uuid" }
{ "status": "rejected", "reason": "INVITE_ALREADY_BOUND" }
{ "status": "ignored", "reason": "INVITE_NOT_FOUND" }
```
- `ignored`：ref 无效/不存在或没带 ref —— 不报错，正常注册。
- `rejected`：ref 有效但被反作弊拒绝（`INVITE_SELF_NOT_ALLOWED` / `INVITE_ALREADY_BOUND` / `INVITE_CYCLE_DETECTED`）。

---

## 状态与登录

### GET /api/status —— 公开，只读监控（DSH 接入用）
无鉴权。响应 `StatusResponse`：
```json
{
  "version": "1.0.0",
  "stage": "M4 / V1.0",
  "tasks": { "total": 40, "done": 35, "inProgress": 0, "failed": 0, "blocked": 1, "todo": 4 },
  "tests": { "available": true, "total": 67, "passed": 67, "failed": 0, "generatedAt": "2026-12-28T19:20:00.000Z" },
  "uptimeSeconds": 120,
  "telegram": { "connected": false, "botUsername": "hashtoy_bot", "mode": "standby" },
  "database": { "healthy": true, "engine": "pglite" },
  "lastRelease": { "tag": null, "publishedAt": null },
  "generatedAt": "2026-12-29T02:00:00.000Z"
}
```
- `telegram.mode`：`live`（TELEGRAM_LIVE=1 且有 token）/ `standby`（有 token 未实连）/ `disabled`（无 token）/ `missing-token`（TELEGRAM_LIVE=1 但无 token）。
- `lastRelease` 未发布时为 `null`，前端显示「尚未发布」，不要伪造。
- 数字随环境变化，结构固定。

### GET /api/health —— 公开
`200 { "status": "ok", "service": "hash-play-api", "version": "1.0.0", "database": "ok", "timestamp": "..." }`；数据库不可用时 `503 status: "degraded", database: "error"`。

### POST /api/auth/telegram
请求（`AuthTelegramRequest`）：
```json
{ "initData": "<Telegram.WebApp.initData 原始字符串>", "ref": "ABCDEFGH", "channel": "telegram" }
```
- `initData` 必填（≤8192 字符）；`ref` 可选（不传时后端会读 initData 里的 `start_param`，支持 `ref_<CODE>` 或 `<CODE>`）；`channel` 可选，枚举 `telegram | share_link | direct | unknown`。
- 未知字段会 400（zod strict）。

响应 `200 AuthTelegramResponse`：
```json
{
  "token": "opaque-token-...",
  "expiresAt": "2027-01-28T01:00:00.000Z",
  "isNewUser": true,
  "user": { "...UserPublic" },
  "inviteBinding": { "status": "bound", "inviterUserId": "uuid" }
}
```
- 首次登录建号并返回专属邀请码；带有效 ref 则自动绑定并返回 `status: "bound"`。
- 已绑定用户再次带别人的 ref 登录：登录成功（200），`inviteBinding.status = "rejected"`，`reason = "INVITE_ALREADY_BOUND"`，邀请关系不变。
- 错误：`400 VALIDATION_ERROR`、`401 INVALID_INIT_DATA / INIT_DATA_EXPIRED`、`403 USER_BANNED`、`503 TELEGRAM_NOT_CONFIGURED`、`429 RATE_LIMITED`。

### POST /api/auth/dev （仅本地测试；默认不存在）
仅当 `HASH_PLAY_DEV_AUTH=1` 且 `NODE_ENV!=production` 时注册，否则 `404 NOT_FOUND`。
```json
{ "telegramId": 400001, "username": "dev", "firstName": "Dev", "ref": "ABCDEFGH",
  "timestamp": 1798480000000, "signature": "<hex hmac>" }
```
- `signature = hex(HMAC_SHA256(DEV_AUTH_SECRET, "hash-play-dev-auth:" + telegramId + ":" + timestamp))`；`timestamp` 为毫秒，±5 分钟有效。
- 响应同 `AuthTelegramResponse`；签名错/过期 `401 INVALID_DEV_AUTH`；缺参 `400 VALIDATION_ERROR`。

### POST /api/auth/logout —— 需要用户 token
`204` 无响应体。当前会话立即失效；之后用旧 token 得 `401 UNAUTHORIZED`。

---

## 个人中心

### GET /api/me —— 需要用户 token
`200 MeResponse`：
```json
{
  "user": { "...UserPublic" },
  "invite": { "...InviteOverview" },
  "cosmetics": { "avatar": null, "frame": null, "badge": null }
}
```
- `cosmetics` 为本人当前有效佩戴的装饰键（M4-B06）；`v04.cosmetics` 关闭、未佩戴或物品被禁用时对应槽位为 `null`，不返回 `telegramId` 等额外字段。结构见下文 `EquippedCosmetics`。
- 错误：`401 UNAUTHORIZED`、`429`。

### PATCH /api/me/settings —— 需要用户 token
请求（`UpdateSettingsRequest`，至少一个字段，未知字段 400）：
```json
{ "notifyOptIn": false, "languageCode": "en", "nickname": "Boss" }
```
- `nickname`：字符串 1–32 字符（禁止控制字符），或 `null` 清除昵称；不传则不改。
- `languageCode`：`zh | en`。
- 传 `languageCode` 即记为手动选择，之后 Telegram 登录不再用 `language_code` 覆盖（D-89）。
- 响应 `200 { "user": UserPublic }`。
- 错误：`400 VALIDATION_ERROR`（空 body、空昵称、超长、非法语言、未知字段）、`401`。

---

## 邀请 / 好友 / 通知

### GET /api/invite/me —— 需要用户 token
`200 InviteOverview`（同上）。错误：`401`。

### GET /api/invite/qr.svg 与 GET /api/invite/qr.png —— 需要用户 token
- 返回自己邀请链接的二维码：`image/svg+xml; charset=utf-8` 或 `image/png`，`Cache-Control: private, max-age=300`。
- 用 `fetch` 带 `Authorization` 头获取；`<img src>` 无法带请求头，会得到 401。
- 错误：`401 UNAUTHORIZED`。

### POST /api/invite/bind —— 需要用户 token（显式绑定，个人中心「输入邀请码」用）
```json
{ "code": "ABCDEFGH", "channel": "share_link" }
```
`200 InviteBindResponse`：
```json
{ "binding": { "status": "bound", "inviterUserId": "uuid" }, "user": { "...UserPublic" } }
```
- 错误：`400 VALIDATION_ERROR`；`404 INVITE_NOT_FOUND`（不存在/格式错）；`409 INVITE_ALREADY_BOUND / INVITE_SELF_NOT_ALLOWED / INVITE_CYCLE_DETECTED`；`403 USER_BANNED`；`401`。

### GET /api/invites —— 需要用户 token
查询：`page`（≥1，默认 1）、`pageSize`（1–50，默认 20）。
`200 Paginated<InviteFriendItem>`：
```json
{
  "items": [
    { "userId": "uuid", "displayName": "Bob New", "username": "bob_new",
      "joinedAt": "2026-12-29T01:10:00.000Z", "status": "active", "channel": "telegram",
      "cosmetics": { "avatar": null, "frame": null, "badge": null } }
  ],
  "page": 1, "pageSize": 20, "total": 1
}
```
- 只返回授权展示字段：**不含对方 telegramId**；`status` 反映对方当前状态（被封禁显示 `banned`）。
- `cosmetics`（M4-B06）：好友当前有效佩戴的脱敏装饰键；`v04.cosmetics` 关闭、物品禁用或类型不符时对应槽位为 `null`。
- 错误：`400 VALIDATION_ERROR`（page=0、pageSize=999 等）、`401`。

### GET /api/notifications —— 需要用户 token
查询：`unreadOnly`（`true|false|1|0`，默认 false）、`page`（默认 1）、`pageSize`（1–100，默认 20）。
`200 NotificationsResponse`：
```json
{
  "items": [
    { "id": "uuid", "type": "friend_joined",
      "data": { "friendUserId": "uuid", "friendName": "Bob", "friendUsername": "bob", "channel": "telegram" },
      "readAt": null, "createdAt": "2026-12-29T01:10:00.000Z" }
  ],
  "unreadCount": 1
}
```
- `type`：兼容 `friend_joined`（新好友）和 `system`（系统消息，如 `data.event = "account_unbanned"`）；M4 新增六类见本文末尾通知枚举。
- 文案由前端按 `type` + `data` 渲染（i18next）。
- 错误：`400 VALIDATION_ERROR`、`401`。

### POST /api/notifications/read —— 需要用户 token
```json
{ "ids": ["uuid1", "uuid2"] }
```
- `ids` 省略或空数组 = 标记当前用户全部未读；最多 100 个 UUID；只能标记自己的通知。
- `200 MarkNotificationsReadResponse`：`{ "updated": 1, "unreadCount": 0 }`。
- 错误：`400 VALIDATION_ERROR`（非 UUID）、`401`。

---

## 管理后台（`Authorization: Bearer <admin token>`）

管理接口失败：`401 UNAUTHORIZED`（无/伪造/过期 token，或用用户 token 调管理接口）；`403 ADMIN_FORBIDDEN`（角色不足）。

### POST /api/admin/login
```json
{ "username": "admin", "password": "********" }
```
`200 AdminLoginResponse`：
```json
{ "token": "...", "expiresAt": "2026-12-29T10:00:00.000Z", "admin": { "id": "uuid", "username": "admin", "role": "super_admin" } }
```
- 角色：`super_admin` / `operator`（可写）/ `viewer`（只读）。
- 错误：`401 ADMIN_INVALID_CREDENTIALS`、`403 ADMIN_ACCOUNT_DISABLED`、`400 VALIDATION_ERROR`、`429`。

### POST /api/admin/logout —— 需要管理员 token → `204`

### GET /api/admin/dashboard
```json
{
  "totalUsers": 2, "activeUsers": 2, "bannedUsers": 0,
  "boundInvites": 1, "todayNewUsers": 2, "todayBindings": 1,
  "inviteConversionRate": 50,
  "channels": [{ "channel": "telegram", "bindings": 1 }],
  "generatedAt": "2026-12-29T02:00:00.000Z"
}
```
- `inviteConversionRate`：绑定数 / 总用户数 × 100，保留两位小数（百分比数值，不是 0–1）。
- 数据全部来自真实数据库；没有数据时就是 0。

### GET /api/admin/users
查询：`page`（默认 1）、`pageSize`（1–100，默认 20）、`search`（≤64 字符：昵称/名/姓/username/邀请码，纯数字时匹配完整 telegram_id）、`status`（`active | banned`）。
`200 Paginated<AdminUserListItem>`：
```json
{
  "items": [
    { "id": "uuid", "displayName": "Bob", "username": "bob", "telegramIdMasked": "30****02",
      "status": "active", "inviteCode": "H7K2M9Q4", "invitedBy": "uuid|null", "invitedCount": 0,
      "createdAt": "...", "lastSeenAt": "..." }
  ],
  "page": 1, "pageSize": 20, "total": 2
}
```
- **只返回掩码 telegram_id**（如 `30****02`），绝不返回完整 telegramId。
- 错误：`400 VALIDATION_ERROR`、`401`。

### GET /api/admin/users/:id
`200 AdminUserDetailResponse`：`{ "user": AdminUserDetail }`，在列表项基础上增加：
```json
{
  "languageCode": "zh", "nickname": null, "notifyOptIn": true,
  "inviteBoundAt": "2026-12-29T01:05:00.000Z|null",
  "invitedByDisplayName": "Alice|null", "channel": "telegram|null"
}
```
错误：`400 VALIDATION_ERROR`（非 UUID）、`404 USER_NOT_FOUND`、`401`。

### PATCH /api/admin/users/:id/status （`super_admin` / `operator`）
```json
{ "status": "banned", "reason": "spam" }
```
- `status`：`active | banned`；`reason` ≤200 字符可选（写入审计 meta）。
- 封禁效果：立即吊销该用户全部会话；用户再登录返回 `403 USER_BANNED`；解封时给用户写一条 `system` 站内通知。
- `200 AdminUserResponse`：`{ "user": AdminUserListItem }`。
- 错误：`400 VALIDATION_ERROR`、`401`、`403 ADMIN_FORBIDDEN`（viewer）、`404 USER_NOT_FOUND`。

### GET /api/admin/invite-channels
```json
{ "items": [ { "channel": "telegram", "bindings": 1, "last7Days": 1, "share": 100 } ], "total": 1 }
```
- 固定列出四种渠道（`telegram`/`share_link`/`direct`/`unknown`），按绑定数降序；`share` 为百分比（两位小数）。
- 错误：`401`。

### GET /api/admin/audit-logs
查询：`page`（默认 1）、`pageSize`（1–100，默认 20）、`action`（精确，如 `invite.bound`）、`actorType`（`user | admin | system`）。
`200 Paginated<AdminAuditLogItem>`：
```json
{
  "items": [
    { "id": "uuid", "actorType": "admin", "actorId": "uuid", "actorLabel": "admin",
      "action": "admin.user.status_changed", "targetType": "user", "targetId": "uuid",
      "meta": { "from": "active", "to": "banned", "reason": "spam" }, "ip": "127.0.0.1",
      "createdAt": "..." }
  ],
  "page": 1, "pageSize": 20, "total": 1
}
```
- 已记录的 action：`admin.seeded`、`admin.login`、`admin.login_failed`、`admin.user.status_changed`、`invite.bound`。
- 错误：`400 VALIDATION_ERROR`、`401`。

---

## 同源静态托管（前端构建后的行为）
| 路径 | 返回 |
| --- | --- |
| `GET /`、`/invite/*` 等 Mini App 路由（Accept 含 text/html） | `apps/web/dist/index.html`（`Cache-Control: no-cache`） |
| `GET /admin`、`/admin/*`（非静态资源） | `apps/admin/dist/index.html`（`no-cache`） |
| `GET /assets/*`、`/admin/assets/*` | 构建静态文件（`public, max-age=31536000, immutable`） |
| `GET/POST /api/*` 未匹配 | JSON `404 NOT_FOUND`（绝不回退 HTML） |

前端构建要求：`apps/web` 的 Vite `base: '/'`，输出 `apps/web/dist`；`apps/admin` 的 Vite `base: '/admin/'`，输出 `apps/admin/dist`。前端调用 API 用相对路径 `/api/...`（同源，无需跨域）；dev 阶段在 Vite 配 proxy `'/api' → 'http://127.0.0.1:4000'`。

## Agent 02 交接要点
1. 所有类型从 `packages/shared-types` 导入（`API_PATHS`、`ERROR_CODES`、`UserPublic`、`InviteOverview`、`NotificationsResponse`、`AdminDashboardResponse` 等），不要重复定义。
2. `token` 存 `sessionStorage`；每个请求带 `Authorization: Bearer`。收到 `401` → 清 token，用 `Telegram.WebApp.initData` 重新 POST `/api/auth/telegram`（initData 可能过期）。
3. `403 USER_BANNED` → 显示封禁提示页；`429` → 提示稍后再试。
4. 管理后台请求走 `/api/admin/*`，登录后存独立的 admin token（与用户 token 分两个 key）。
5. 二维码用 `fetch('/api/invite/qr.svg', { headers: { Authorization } })` → `URL.createObjectURL`。
6. 所有「即将开放」模块（M2/M3/M4）只展示占位，不发任何请求、不显示虚假数据。
7. 分享链接直接用后端返回的 `invite.link`（`https://t.me/hashtoy_bot?startapp=<CODE>`）。

## M2 / V0.2 免费哈希挑战（Agent 02 交接）

全部为免费娱乐，结果只有 `hit` / 未命中。下面用户接口均需要用户 token，管理接口需要独立管理员 token；沿用全局限流和统一错误结构。DTO 与路径见 shared-types 的 `Game*`、`PlayGame*`、`AdminGame*` 及 `API_PATHS.games* / adminGame*`。

### 用户端流程与接口

1. `GET /api/games` → `GamesResponse = { items: GameModule[] }`，顺序为 parity / high-low / lucky-number。每项含 `code, name`（中文）、`nameKey`（`games.<code>.name`，由前端补 zh/en）、`enabled, rulesVersion, sortOrder, rules`。rules 含 `derivation, options, summaryKey`（`games.<code>.rules`）。禁用模块仍显示在列表，按钮应禁用。
2. **先调用** `GET /api/games/commitment` → `{ serverSeedHash, createdAt, previousRound: GameRound|null }`。当前 seed 不返回；hash 在用户选择/提交前保存并展示。重复读取不会轮换；响应 `Cache-Control: no-store`。当前承诺由该用户三款游戏共用，一轮只消费一次。
3. `POST /api/games/:code/play`，请求 `PlayGameRequest`：
   ```json
   { "option": "even", "clientSeed": "my-seed", "idempotencyKey": "request-uuid", "commitmentHash": "大厅保存的64位小写hex哈希" }
   ```
   `option` 必填字符串；parity：`even / odd`，high-low：`low / high`，lucky-number：`"0"` 至 `"9"`（不是数字类型）。`clientSeed` 可选，1–128 字符；首次默认用户 UUID，同一游戏后续默认沿用最近使用值。`idempotencyKey` 可选，1–128 字符，建议每次新挑战生成 UUID，网络重试沿用同一 key 和请求体。`commitmentHash` 可选但前端应传，用来拒绝过期承诺。

   响应 `200 PlayGameResponse = { round: GameRound, nextCommitment: { serverSeedHash, createdAt } }`：
   ```json
   { "round": {
     "id": "uuid", "gameCode": "parity", "rulesVersion": 1, "option": "even", "outcome": "odd",
     "roll": 4999, "hit": false, "clientSeed": "my-seed", "serverSeed": "64位hex字符串",
     "serverSeedHash": "64位hex字符串", "nonce": 0, "status": "revealed", "createdAt": "ISO时间", "revealedAt": "ISO时间"
   }, "nextCommitment": { "serverSeedHash": "下一轮承诺", "createdAt": "ISO时间" } }
   ```
   上面是字段结构示意，不是测试或历史数据。返回后用 `nextCommitment` 更新大厅承诺。幂等 key 按用户唯一、跨游戏共享；重试返回原 `round`，不消费 nonce/承诺；`nextCommitment` 是重试时的当前承诺，可能已更新。key 复用但游戏/option/显式 clientSeed 不同 → `409 IDEMPOTENCY_CONFLICT`。
4. `GET /api/games/history?page=1&pageSize=20&game=parity` → `Paginated<GameRound>`（`items, page, pageSize, total`）。page≥1 且≤1000000，pageSize 1–100；game 可省略。时间倒序，ID 倒序作为并列次序。仅自己的已揭示轮次，含完整复算字段。
5. `GET /api/games/rounds/:id/verify` → `GameVerificationResponse`：`{ round, rules, computedRoll, hashMatches, rollMatches, resultMatches, valid }`。rules 来自该轮规则版本快照。别人的/不存在的 UUID 返回 `404 NOT_FOUND`，非法 UUID 返回 400。验证算法公开，但记录访问仍隔离；用户可自行导出字段给第三方离线复算，无公开跨用户查询。

错误：`400 VALIDATION_ERROR`（未知 gameCode、非法 option、未知 body 字段、非法分页等）；`403 GAME_DISABLED`；`409 COMMITMENT_REQUIRED`（先获取承诺）；`409 COMMITMENT_MISMATCH`（其他标签页已消费，重新取承诺再由用户发起挑战）；`409 IDEMPOTENCY_CONFLICT`；通用 `401 / 429`。错误不会消费 nonce 或承诺。禁用后幂等重试已有结果仍返回 200。

### 公开复算 v1（不得用浮点截取代替）

- 服务端生成 32 随机字节，编码为 64 位小写 hex **字符串** `serverSeed`；SHA-256 和 HMAC 都对该字符串按 UTF-8 编码，**不要解码成原始 32 字节**。
- `SHA256(serverSeed)` 的 hex 必须等于事前保存的 `serverSeedHash`。
- `digest = HMAC_SHA256(key=serverSeed, message=clientSeed + ":" + nonce十进制字符串)`；`roll = parseInt(digest前8个hex, 16) % 10000`，范围 0–9999。
- parity：偶数 → even、奇数 → odd；high-low：0–4999 → low、5000–9999 → high；lucky-number：`String(roll % 10)`。`option === outcome` 即 `hit`。
- 派生版本固定 `hmac-sha256-first8-mod10000-v1`；不要加入 gameCode 或规则版本作为 HMAC 消息字段。nonce 每用户每游戏从 0 开始，成功后 +1。
- 前端验证页可依 Web Crypto 或用户端算法实现离线复算；服务端 `/verify` 只作为便利校验。

### 管理端

| 方法与路径 | 请求 / 响应 | 权限 |
| --- | --- | --- |
| GET `/api/admin/games` | `{ items: AdminGameModule[] }`，模块字段加 `rounds, hits`，均为真实累计数 | 全部管理员 |
| PATCH `/api/admin/games/:code` | 严格只接收 `{ enabled: boolean }` → `200 { game: GameModule }`，写审计 | super_admin / operator |
| GET `/api/admin/games/rounds` | 与用户历史相同分页/过滤 → `Paginated<AdminGameRound>`，多 `userId`，只包含已揭示轮次 | 全部管理员 |
| POST `/api/admin/games/:code/rule-version` | `{ version: 2, rules: GameRules }` → `201 { gameCode, version, rules, active: false }`，写审计 | super_admin / operator |

规则追加仅接受引擎已实现的 canonical rules（与列表 rules 完全相同，options 顺序也一致）；version 为 2–2147483647 整数。重复版本 409 BAD_REQUEST；自定义算法/选项 400 VALIDATION_ERROR。不会修改当前 `rulesVersion=1`，没有激活或单轮结果控制接口。viewer 写操作返回 `403 ADMIN_FORBIDDEN`。未揭示的 pending seed 不出现在任何管理接口。

### 老用户邀请链接提示（本批确认）

`POST /api/auth/telegram` **已有** `inviteBinding` 字段，不叫 inviteResult。已绑定老用户从别人的 `?startapp=CODE` 进入，签名 initData 的 `start_param` 会被读取；响应仍为 200，`inviteBinding = { status: "rejected", reason: "INVITE_ALREADY_BOUND" }`。Agent 02 应在登录成功后显示 toast/说明「你已绑定邀请关系，不能更换邀请人」，不能仅判断 HTTP 200 后静默跳页。`ignored` / `bound` / 其他 rejected reason 也按现有字段处理。本批增加真实 start_param 回归测试，无响应结构变更。

---

## M3 / V0.3 娱乐积分（HP）、成长经验（XP）与任务系统（Agent 02 交接）

> **红线说明**：HP 仅为平台内部非现金娱乐权益积分，不可提现、交易、兑换真实货币或作为投注筹码。系统不存在任何充值、钱包、支付、提现、转赠或返佣接口。XP 只增不减，用于计算成长等级。

### 新增错误码（已加入 `ERROR_CODES` 与中英文/管理端字典）

| code | 典型 HTTP | 含义 / 前端处理 |
| --- | --- | --- |
| INSUFFICIENT_POINTS | 400 | HP 余额不足（扣减后将为负） |
| INVALID_POINT_DELTA | 400 | 积分变动数值非法（非整数或为 0） |
| XP_DECREASE_NOT_ALLOWED | 400 | XP 只增不减，禁止负数调整 |
| TASK_NOT_FOUND | 404 | 任务不存在 |
| TASK_DISABLED | 403 | 任务已下线 / 暂未开放 |
| TASK_NOT_COMPLETED | 400 | 尚未达到任务领取条件 |
| TASK_ALREADY_CLAIMED | 409 | 本周期已领取过该任务奖励（幂等） |
| TASK_DAILY_LIMIT_REACHED | 409 | 已达到今日领取上限 |

### 等级阈值表（`LEVEL_THRESHOLDS`）

从 `@hash-play/shared-types` 导入 `LEVEL_THRESHOLDS`（前后端唯一事实来源）：
`L1: 0–99` · `L2: 100–299` · `L3: 300–599` · `L4: 600–999` · `L5: 1000–1499` · `L6: 1500–2199` · `L7: 2200–2999` · `L8: 3000–3999` · `L9: 4000–5499` · `L10: 5500+`（满级 `nextLevelXp = null, progressPercent = 100`）。

### 周期口径与任务联动规则

- 时区固定 **`Asia/Phnom_Penh`（UTC+7）**：每日任务 `periodKey` 为 `YYYY-MM-DD`，新手/成就任务为 `lifetime`。
- `todayEarned` 与后台今日发放按 `Asia/Phnom_Penh` 当日 `00:00:00+07:00` 起统计。
- **每日签到**：并入任务列表 `daily_signin`，无需单独接口；每日直接 `POST /api/tasks/daily_signin/claim` 即可领取（`+2 HP, +10 XP`）。
- **挑战完成事件（`POST /api/games/:code/play` 成功）**：同一数据库事务内自动：
  1. 推进 `newbie_first_game`（达标 1）与 `daily_play_3`（+1，封顶 3）进度，由用户到任务页手动领取；
  2. 自动发放固定、与输赢/命中率无关的 `game_complete` 奖励（`+1 HP, +2 XP`），每人每日最多 5 次，按 `roundId` 幂等，重试不重复发放。
- **绑定邀请 / 设置昵称**：自动推进 `newbie_bind_invite` / `newbie_set_nickname` 进度；老用户已有真实记录在查看/领取时也会自动对齐，不伪造数据。

### 用户端接口（需要用户 token）

| 方法与路径 | 说明 / 响应类型 |
| --- | --- |
| `GET /api/points/me` | `PointsMeResponse = { hp, xp, level, nextLevelXp, progressPercent, todayEarned: { hp, xp } }` |
| `GET /api/points/history?page=1&pageSize=20` | `Paginated<PointLedgerItem>`（`id, currency, delta, reason, refType, refId, idempotencyKey, createdAt`）；strict query，传 `userId` 等未知字段 400；pageSize 1–100 |
| `GET /api/tasks` | `TasksResponse = { items: TaskItem[], periodKey, timezone }`；含 `progress, target, claimable, claimed, claimedAt, claimedCountToday, nameKey, descriptionKey` |
| `POST /api/tasks/:code/claim` | 事务内写账本 + 更新账户/等级 + 标记已领 → `200 ClaimTaskResponse = { task, points, granted: { hp, xp } }`；重复领 409 `TASK_ALREADY_CLAIMED`，未达标 400 `TASK_NOT_COMPLETED`，禁用 403 `TASK_DISABLED`，不存在 404 `TASK_NOT_FOUND` |

种子任务列表：
- `newbie_bind_invite`（新手 · 绑定邀请人）：`+10 HP, +20 XP`
- `newbie_first_game`（新手 · 完成首次挑战）：`+5 HP, +15 XP`
- `newbie_set_nickname`（新手 · 设置昵称）：`+3 HP, +10 XP`
- `daily_signin`（每日 · 每日签到）：`+2 HP, +10 XP`（日限 1）
- `daily_play_3`（每日 · 完成 3 次免费挑战）：`+3 HP, +15 XP`（日限 1）

### 管理端接口（需要独立管理员 token）

| 方法与路径 | 请求 / 响应 | 权限 |
| --- | --- | --- |
| `GET /api/admin/points/overview` | `AdminPointsOverviewResponse = { accountCount, totalHpGranted, totalXpGranted, totalHpBalance, totalXp, todayHpGranted, todayXpGranted, generatedAt }` | 全部管理员 |
| `GET /api/admin/points/ledger?page&pageSize&userId&currency` | `Paginated<AdminPointLedgerItem>`（含 `userId`）；`currency` 为 `HP \| XP` | 全部管理员 |
| `POST /api/admin/points/adjust` | `{ userId, currency, delta, reason, idempotencyKey? }` → `200 { entry, account }`；写审计 `admin.points.adjusted`；禁止把 HP 扣成负、禁止 XP 负数 | super_admin / operator（viewer 403 留审计 `admin.points.write_denied`） |
| `GET /api/admin/tasks` | `{ items: AdminTaskDefinition[] }`（含真实 `claimCount`、`todayClaimCount`） | 全部管理员 |
| `PATCH /api/admin/tasks/:code` | `{ enabled: boolean }` → `200 { task: AdminTaskDefinition }`；写审计 `admin.task.enabled_changed` | super_admin / operator（viewer 403 留审计） |

## M4 / V0.4 第一批后端（B01–B04，未部署）

本节以本次任务的确定契约替代 M4_SPEC 开关草案。用户和管理员 token 仍严格隔离；两个 GET 均 `Cache-Control: no-store`。

| 方法与路径 | 请求 / 响应 | 权限 |
| --- | --- | --- |
| GET `/api/features` | `FeaturesResponse = { items: [{ key, enabled }] }`；仅有效启用状态，不返回内部备注/审批信息 | 已登录用户 |
| GET `/api/admin/features` | `AdminFeaturesResponse = { items: AdminFeatureItem[] }`，按 key 排序 | 全部管理员 |
| PATCH `/api/admin/features/:key` | 严格 `{ enabled: boolean }` → `{ feature: AdminFeatureItem }` | 仅 super_admin |
| POST `/api/admin/features/:key/approve` | 空 body 或 `{}` → `{ feature: AdminFeatureItem }`；记录当前管理员 ID 与时间，**不自动开启** | 仅 super_admin |

`AdminFeatureItem`：`key, description, enabled, requiresApproval, approvedBy, approvedAt, updatedAt`；时间为 ISO，审批字段可为 null。只有独立 approve 动作能写批准信息；PATCH 不接受审批/描述/灰度字段。批准前应由运营核验该项的上线条件，端点提供批准记录而非替代审核。

| code | HTTP | 含义 |
| --- | --- | --- |
| FEATURE_DISABLED | 403 | 开关不存在或未启用；隐藏入口并停止该功能请求 |
| FEATURE_APPROVAL_REQUIRED | 403 | 敏感开关缺少批准记录；不能开启或使用 |
| FEATURE_FLAG_NOT_FOUND | 404 | 管理端写入的开关不存在 |
| ADMIN_FORBIDDEN | 403 | operator/viewer 尝试写入或批准开关 |

六个种子全部关闭：`v04.hash_color`、`v04.lucky_wheel`、`v04.hash_flip`、`v04.achievements`、`v04.cosmetics`、`v04.rewards`。仅 rewards 要求批准（启用前确认仅内部虚拟权益）。不提供旧草案别名；B01–B04 本批没有成就/装饰/兑换业务接口（B05–B07 见下一节）。

审计复用 `audit_logs`：成功更新 `admin.feature.updated`、批准 `admin.feature.approved` 均含 before/after；角色拒绝、无批准开启记 `admin.feature.write_denied`（含角色或原因）。拒绝审计先提交再返回错误，避免随业务异常回滚。

### 三款游戏扩展

`GameCode` 扩为六款；`GET /api/games` 在旧三款后追加以下模块，`enabled=false`、`rulesVersion=1`。列表的 enabled 表示模块配置；前端还必须查询 features 并同时判断对应 flag。管理端模块开关仍按既有 RBAC，不能绕过仅 super_admin 可写的 feature flag。

| code | flag | options（字符串） | v1 outcome |
| --- | --- | --- | --- |
| hash-color | v04.hash_color | red / blue / green / yellow | 按上述顺序取 `roll % 4` |
| lucky-wheel | v04.lucky_wheel | s0 / s1 / s2 / s3 / s4 / s5 / s6 / s7 | `s${roll % 8}` |
| hash-flip | v04.hash_flip | heads / tails | `<5000` 为 heads，否则 tails |

复用 commitment/play/history/verify 接口与派生 v1，nonce 仍分游戏，承诺跨六款共享；前端先取承诺，再提交原请求体与幂等 key。新游戏 play 在鉴权之后先检查 flag，且事务内复查并锁定；关闭返回 `FEATURE_DISABLED`（优先于 `GAME_DISABLED`），模块单独关闭返回 `GAME_DISABLED`。**新游戏 flag 关闭时连已有轮次的 play 幂等重试也返回 403**；历史与验证仍可读，不影响原三款禁用后重试旧轮的既有行为。

六款成功 play 统一调用原积分事件：每日跨游戏共享 5 次 `game_complete`（固定 +1 HP/+2 XP，与结果无关），超过后仍可免费挑战，不再增发；任务进度及 Asia/Phnom_Penh 日界不变。

### 站内通知枚举

`NotificationType` / 数据库 CHECK 同步支持 `friend_joined | system | achievement_unlocked | reward_redeemed | campaign_notice | duel_invite | support_reply | risk_notice`。列表原样透传合法 type，历史两类兼容；data 保持原结构，前端需支持未知业务类型的通用站内展示。本批无新通知自动派发器，也不发 Bot 私信。

## M4 / V0.4 第二批后端（B05–B07，未部署）

本节描述成就（B05）、装饰（B06）、内部权益兑换（B07）的真实接口。全部路径/错误码/DTO 以 `packages/shared-types/src/index.ts` 为准；用户 token 与管理员 token 仍严格隔离。红线：所有奖励只有平台内非现金 HP/XP、内置装饰与虚拟权益记录，无提现、兑换现金、充值、下注、赔率、返佣或可交易字段。

### 新增错误码（已加入 `ERROR_CODES` 与中英文/管理端字典）

| code | 典型 HTTP | 含义 / 前端处理 |
| --- | --- | --- |
| ACHIEVEMENT_NOT_FOUND | 404 | 成就不存在或已停用 |
| ACHIEVEMENT_NOT_UNLOCKED | 400 | 尚未达到成就领取条件 |
| ACHIEVEMENT_ALREADY_CLAIMED | 409 | 该成就奖励已领取（幂等） |
| COSMETIC_NOT_FOUND | 404 | 装饰物品不存在 |
| COSMETIC_NOT_OWNED | 403 | 尚未拥有该装饰，不能佩戴 |
| COSMETIC_ALREADY_EXISTS | 409 | 管理端创建时装饰 code 已存在 |
| REWARD_NOT_FOUND | 404 | 内部权益不存在 |
| REWARD_DISABLED | 403 | 内部权益已停用 / 发放目标不可用 |
| REWARD_OUT_OF_STOCK | 409 | 库存为 0 或并发扣减失败 |
| REWARD_LIMIT_REACHED | 409 | 达到该权益个人兑换上限 |
| REWARD_ALREADY_EXISTS | 409 | 管理端创建时权益 code 已存在 |

`reward_redemptions_immutable` 触发器错误（直写 UPDATE/DELETE）在 `mapDbError` 映射为 `409 BAD_REQUEST`。

### 公共对象

```ts
export const COSMETIC_TYPES = ['avatar', 'frame', 'badge'] as const;
export const COSMETIC_ASSET_KEYS = {
  avatar: ['avatar_default', 'avatar_nova', 'avatar_pixel', 'avatar_leaf'],
  frame: ['frame_bronze', 'frame_silver', 'frame_gold', 'frame_neon'],
  badge: ['badge_first_challenge', 'badge_veteran', 'badge_inviter', 'badge_level2', 'badge_hp100', 'badge_collector'],
};
interface EquippedCosmetics { avatar: string | null; frame: string | null; badge: string | null }
```

### B05 成就（用户端受 `v04.achievements` 控制；默认关闭返回 `403 FEATURE_DISABLED`）

| 方法与路径 | 请求 / 响应 | 权限 |
| --- | --- | --- |
| GET `/api/achievements` | `AchievementsResponse = { items: AchievementItem[] }`；字段 `code, name, nameKey, descriptionKey, metricKey, threshold, progress, unlocked, unlockedAt, claimed, claimedAt, rewardHp, rewardXp, badgeKey, enabled, sortOrder, version`；仅 `enabled=true`，按 `sortOrder, code` 排序 | 已登录用户 + flag |
| POST `/api/achievements/:code/claim` | `ClaimAchievementResponse = { achievement, points: PointsMeResponse, granted: { hp, xp, badgeKey } }`；幂等重试 409 `ACHIEVEMENT_ALREADY_CLAIMED`，未解锁 400 `ACHIEVEMENT_NOT_UNLOCKED`，不存在/停用 404 `ACHIEVEMENT_NOT_FOUND` | 已登录用户 + flag |
| GET `/api/admin/achievements` | `{ items: AdminAchievementDefinition[] }`（在定义字段外加 `claimCount, unlockedCount, updatedAt`） | 全部管理员（不受业务 flag 门禁） |
| PATCH `/api/admin/achievements/:code` | 严格 `{ enabled: boolean }` → `{ achievement: AdminAchievementDefinition }`；写审计 `admin.achievement.updated` | super_admin / operator（viewer 403 并审计 `admin.achievement.write_denied`） |

- `code` 参数必须匹配 `^[a-z0-9_]{1,64}$`，否则 400 `VALIDATION_ERROR`。
- `GET /api/achievements` 纯读取、不写库；进度按真实事实表聚合：`roundsCount`（`game_rounds` 行数）、`inviteCount`（`users.invited_by` 指向本人）、`level`/`xp`（`point_accounts`）、`hp`（`point_ledger` 正向 HP 累计）、`streakDays`（`Asia/Phnom_Penh` 连续有挑战的天数，今日无记录为 0）、`distinctGamesPlayed`；`puzzleSolvedCount` 在 V0.4 恒为 0（无解谜表，不虚构）。
- 领取在事务内持 flag 共享锁并锁 `users` 行：写入/更新 `user_achievements`（`unlocked_at`、`claimed_at`、`period_key='lifetime'`）；按定义写 `point_ledger`（`reason='achievement_reward'`、`ref_type='achievement'`、幂等键 `ach:<code>:HP` / `ach:<code>:XP`，仅在奖励 >0 时）；若 `badgeKey` 命中 `cosmetic_items` 中同 code 的 `badge` 物品则幂等发到 `user_cosmetics`；尊重 `notify_opt_in` 写 `achievement_unlocked` 站内通知。
- 种子 7 条：`first_round`(roundsCount 1 / +5 HP +10 XP / badge_first_challenge)、`rounds_10`(10 / +10 +20 / badge_veteran)、`rounds_50`(50 / +20 +50 / badge_veteran)、`invite_1`(inviteCount 1 / +10 +20 / badge_inviter)、`level_2`(level 2 / +10 +20 / badge_level2)、`hp_100`(hp 100 / 0 +0 / badge_hp100)、`explorer_3`(distinctGamesPlayed 3 / +15 +30 / badge_collector)。

### B06 装饰（用户端受 `v04.cosmetics` 控制；默认关闭返回 `403 FEATURE_DISABLED`）

| 方法与路径 | 请求 / 响应 | 权限 |
| --- | --- | --- |
| GET `/api/cosmetics` | `CosmeticsResponse = { catalog: CosmeticCatalogItem[], owned: OwnedCosmeticItem[], equipped: EquippedCosmetics }`；`catalog` 仅启用物品并带 `owned: boolean`，`owned` 为已拥有记录（含 `acquiredAt`），`equipped` 为有效佩戴键 | 已登录用户 + flag |
| GET `/api/profile/cosmetics` | 兼容别名，响应与 `GET /api/cosmetics` 完全相同 | 已登录用户 + flag |
| PATCH `/api/me/cosmetics` | 至少一个槽位；严格对象，字段 `avatar?, frame?, badge?`（`string | null`），兼容旧草案字段名 `avatarCode?, frameCode?, badgeCode?`（同一槽位不可混用）；`null` 卸下 → `UpdateCosmeticsResponse = { equipped }` | 已登录用户 + flag |
| GET `/api/admin/cosmetics` | `{ items: AdminCosmeticItem[] }`（装饰字段 + `ownedCount`） | 全部管理员（不受业务 flag 门禁） |
| POST `/api/admin/cosmetics` | `CreateCosmeticRequest = { code, type, name, nameKey, assetKey, enabled?, sortOrder? }` → `201 { item }`；`assetKey` 必须在 `COSMETIC_ASSET_KEYS[type]` 白名单内；重复 code 409 `COSMETIC_ALREADY_EXISTS`；审计 `admin.cosmetic.created` | super_admin / operator（viewer 403 审计 `admin.cosmetic.write_denied`） |
| PATCH `/api/admin/cosmetics/:code` | 严格 `{ enabled: boolean }` → `{ item }`；404 `COSMETIC_NOT_FOUND`；审计 `admin.cosmetic.updated` | super_admin / operator（viewer 403 审计） |
| POST `/api/admin/users/:id/cosmetics` | `{ cosmeticCode }` → `{ userId, cosmeticCode, granted }`（已拥有时 `granted=false`，幂等）；404 `USER_NOT_FOUND` / `COSMETIC_NOT_FOUND`；审计 `admin.user.cosmetic_granted` | super_admin / operator（viewer 403 审计） |

- 佩戴校验：code 正则 `^[a-z0-9_]{1,64}$`；不存在 404 `COSMETIC_NOT_FOUND`；类型与槽位不符、`assetKey` 不在内置白名单、物品已停用均 400 `VALIDATION_ERROR`；未拥有 403 `COSMETIC_NOT_OWNED`；空 body / 未知字段 400。外部 URL 字符串在格式校验即被拒绝，不存任何外部资源地址。
- 佩戴键保存在 `users.avatar_cosmetic / frame_cosmetic / badge_cosmetic`；展示时若物品被停用、不存在或类型不符，回退为 `null` 但不清除用户已选键，重新启用后恢复；`v04.cosmetics` 关闭时 `/api/me`、`/api/invites` 与用户端接口的装饰一律 `null`（接口本身 403）。
- 种子 14 条：avatar 4（`avatar_default`、`avatar_nova`、`avatar_pixel`、`avatar_leaf`）、frame 4（`frame_bronze`、`frame_silver`、`frame_gold`、`frame_neon`）、badge 6（`badge_first_challenge`、`badge_veteran`、`badge_inviter`、`badge_level2`、`badge_hp100`、`badge_collector`）。

### B07 内部权益兑换（用户端受 `v04.rewards` 控制，且必须已批准：关闭 403 `FEATURE_DISABLED`，未批准即使 enabled=true 也 403 `FEATURE_APPROVAL_REQUIRED`）

| 方法与路径 | 请求 / 响应 | 权限 |
| --- | --- | --- |
| GET `/api/rewards` | `RewardsResponse = { items: RewardItem[] }`；仅启用项，字段 `code, name, nameKey, descriptionKey, costHp, grantType, grantRef, stock`（`null` 不限库存，否则剩余库存）, `perUserLimit, enabled, sortOrder, redeemedByMe, nonCash: true, transferable: false` | 已登录用户 + flag 已批准 |
| POST `/api/rewards/:code/redeem` | 严格 `{ idempotencyKey }`（1–128 字符）→ `RedeemRewardResponse = { redemption, points, granted: { grantType, grantRef, cosmeticCode }, replayed }` | 已登录用户 + flag 已批准 |
| GET `/api/rewards/history?page&pageSize` | 严格 query（`page` 1–1000000 默认 1；`pageSize` 1–100 默认 20）→ `Paginated<RewardRedemptionItem>`（`id, rewardCode, costHp, grantType, grantRef, status:'completed', idempotencyKey, createdAt`），按 `createdAt DESC, id DESC` | 已登录用户 + flag 已批准 |
| GET `/api/admin/rewards` | `{ items: AdminRewardItem[] }`（加 `redemptionCount, updatedAt`） | 全部管理员（不受业务 flag 门禁） |
| POST `/api/admin/rewards` | 严格 `CreateRewardRequest = { code, name, nameKey, descriptionKey, costHp(1–1000000), grantType, grantRef, stock?(≥0|null), perUserLimit?(≥1|null), enabled?, sortOrder? }` → `201 { reward }`；重复 code 409 `REWARD_ALREADY_EXISTS`；审计 `admin.reward.created` | super_admin / operator（viewer 403 审计 `admin.reward.write_denied`） |
| PATCH `/api/admin/rewards/:code` | 严格 `{ enabled: boolean }` → `{ reward }`；404 `REWARD_NOT_FOUND`；审计 `admin.reward.updated` | super_admin / operator（viewer 403 审计） |
| GET `/api/admin/rewards/redemptions?page&pageSize&rewardCode&userId` | 严格 query（`userId` 必须 UUID）→ `Paginated<AdminRewardRedemptionItem>`，在兑换记录字段外加 `userId, userDisplayName`，**不含 telegramId** | 全部管理员 |

- `grantType ∈ ('cosmetic', 'title', 'event_pass')`；管理端创建时 `grantRef` 需匹配 `^[a-z0-9_.:-]{1,64}$`，`cosmetic` 必须引用已存在且 `assetKey` 在 14 条白名单内的装饰 code，否则 400 `VALIDATION_ERROR`；`cash`/`voucher`/`crypto` 等被 zod 拒绝，数据库 CHECK 同样锁定三值。
- 兑换事务：持 flag 共享锁（复查批准）→ 锁 `users` 行 → 幂等预检 `(user_id, idempotency_key)`（同 key 同权益返回原记录 `replayed:true` 且不重复扣；同 key 不同权益 409 `IDEMPOTENCY_CONFLICT`）→ 锁 `reward_items` 行 → 停用 403 `REWARD_DISABLED`、个人上限 409 `REWARD_LIMIT_REACHED`、条件扣减库存（`stock > 0`）失败 409 `REWARD_OUT_OF_STOCK` → 写负向 HP 账本（`delta=-costHp`、`reason='reward_redeem'`、`ref_type='reward_redemption'`、`ref_id=兑换 id`、幂等键 `reward_redeem:<idempotencyKey>:HP`；HP 不足 400 `INSUFFICIENT_POINTS` 且不扣款）→ 插入 `reward_redemptions`（触发器只追加）→ 发放：`cosmetic` 幂等写 `user_cosmetics`（若目标装饰不可用 409 `REWARD_DISABLED`），**`title` / `event_pass` 只记录在本次 `reward_redemptions` 的 `grant_type + grant_ref` 作为权益凭据，不另建表或用户字段，也不在 `/api/me` 返回** → 尊重 `notify_opt_in` 写 `reward_redeemed` 站内通知（`data` 含 `redemptionId, rewardCode, nameKey, costHp, grantType, grantRef`）。XP 全程不变。
- 种子 4 条：`reward_avatar_nova`（20 HP，cosmetic `avatar_nova`，个人限 1）、`reward_frame_bronze`（30 HP，cosmetic `frame_bronze`，个人限 1）、`reward_title_veteran`（50 HP，title `title_veteran`，个人限 1）、`reward_event_pass_weekly`（40 HP，event_pass `weekly_event_pass`，库存 100，个人限 1）。
- 无任何提现、兑换现金、充值、转账、返佣类路由（相关路径 404）。

### 与 M4_SPEC / M4_TASKS 草案的差异（如实记录）

- 开关 key 沿用 D-37：使用 `v04.rewards`（草案写作 `v04.rewards_redeem`）。
- 装饰目录主路径为 `GET /api/cosmetics`；草案 `GET /api/profile/cosmetics` 作为兼容别名保留；`PATCH /api/me/cosmetics` 同时接受 `avatar/frame/badge` 与旧草案 `avatarCode/frameCode/badgeCode`。
- `users` 佩戴列名为 `avatar_cosmetic / frame_cosmetic / badge_cosmetic`（草案为 `avatar_code / frame_code / badge_code`）；`cosmetic_items` 无 `rarity/obtain_type/source` 列，白名单由 `COSMETIC_ASSET_KEYS` 与管理端校验强制。
- 成就表列名为 `metric_key / threshold / badge_key`（草案为 `metric / target / reward_badge_code`）；`puzzleSolvedCount` 指标保留但 V0.4 恒为 0。
- `reward_items` 使用单一 `stock` 列（草案拆 `total_stock / remaining_stock`）；`title` / `event_pass` 只在 `reward_redemptions` 留凭据，无独立持有表；管理端额外提供 `GET /api/admin/rewards/redemptions`、`POST /api/admin/cosmetics` 与 `POST /api/admin/users/:id/cosmetics`。
- 管理端列表不受业务 flag 门禁（关闭态也可配置/查看）。

## V0.5 轻量 CRM（M4-B09，受 `v05.crm` 门禁）

> 本批管理端 CRM 业务接口**受 `v05.crm` 门禁**：flag 关闭时新接口返回 `403 FEATURE_DISABLED`。全部管理员可读；写（POST/PUT/DELETE）仅 `super_admin`/`operator`，`viewer` 先持久化审计 `admin.crm.write_denied` 再返回 `403 ADMIN_FORBIDDEN`。未登录/用户 token → `401 UNAUTHORIZED`。审计与业务写同事务。

| 接口 | 请求 / 响应 | 权限与审计 |
| --- | --- | --- |
| `GET /api/admin/tags` | `AdminTagsResponse = { items: AdminTagItem[] }`，按 `code` 升序；`AdminTagItem = { code, name, color, userCount, createdAt }`（`userCount` 为真实关联数） | 全部管理员 + flag |
| `POST /api/admin/tags` | 严格 `{ name }`（trim 后 1–32 字符、禁控制字符）；`code` 由名称派生（小写 ASCII 转 `_`，非 ASCII 名称回退 `tag_<8位hex>`），冲突自动追加随机后缀；重名 `409 TAG_ALREADY_EXISTS`；`201 { tag }` | super_admin/operator；审计 `admin.tag.created` |
| `DELETE /api/admin/tags/:code` | `:code` 须匹配 `^[a-z0-9_]{1,64}$`（否则 400）；不存在 `404 TAG_NOT_FOUND`；`200 { deleted: true, code, removedLinks }`，同时清理 `user_tag_links` | super_admin/operator；审计 `admin.tag.deleted`（含 `removedLinks`） |
| `PUT /api/admin/users/:id/tags` | 严格 `{ tags: string[] }`（≤50，去重排序；元素须合法 code）；覆盖式设置该用户全部标签；用户不存在 `404 USER_NOT_FOUND`；含未知标签 `404 TAG_NOT_FOUND`；`200 { userId, tags }` | super_admin/operator；审计 `admin.user.tags_updated`（`before/after`） |
| `GET /api/admin/users/:id/notes` | `{ items: AdminUserNoteItem[] }`，按 `createdAt DESC, id DESC`，最多 100 条；用户不存在 `404 USER_NOT_FOUND` | 全部管理员 + flag |
| `POST /api/admin/users/:id/notes` | 严格 `{ body }`（纯文本，trim 后 1–2000 字符；仅允许换行/制表符，拒绝其余控制字符）；只存 `user_notes.body`，不存任何隐私列；`201 { note }` | super_admin/operator；审计 `admin.user.note_added`（仅记 `noteId/length`，不复制正文） |

`AdminUserNoteItem = { id, userId, authorAdminId, authorLabel, body, createdAt }`。备注为纯文本，前端渲染必须转义，表单需提示禁填手机号/证件等敏感信息。

**用户列表/详情向后兼容增强**

- `GET /api/admin/users` 新增查询参数（`v05.crm` 关闭时携带任一新增参数返回 `403 FEATURE_DISABLED`；不带这些参数的既有请求行为不变）：`tag`（标签 code）、`level`（精确等级）、`minLevel`、`maxLevel`（`point_accounts.level`，无账户按 1 级）、仍可与 `status/search/page/pageSize` 组合。
- `AdminUserListItem` 追加 `level: number`、`tags: string[]`；`AdminUserDetail` 追加 `notes: AdminUserNoteItem[]`。`v05.crm` 关闭时 `tags`/`notes` 恒为 `[]`。响应仍只含 `telegramIdMasked`，不含完整 `telegramId`。
- 错误码新增 `TAG_NOT_FOUND`、`TAG_ALREADY_EXISTS`（前端中英文案已同步）。

## V0.5 渠道分析与运营统计（M4-B10，受 `v05.analytics` 门禁）

> 只读聚合，全部数字来自真实表；`viewer` 可读；flag 关闭 `403 FEATURE_DISABLED`；未登录/用户 token `401`。`from/to` 为 `YYYY-MM-DD`（`Asia/Phnom_Penh` 自然日，UTC+7，两端包含），不传默认最近 7 天；跨度强制 ≤90 天、格式非法或倒置返回 `400 VALIDATION_ERROR`。响应固定含 `timezone: "Asia/Phnom_Penh"`、`utcOffsetMinutes: 420`。空库返回 0 / 零值数组。

| 接口 | 查询 | 响应与口径 |
| --- | --- | --- |
| `GET /api/admin/analytics/channels` | `from?`, `to?`, `granularity?`（仅 `day`，默认 `day`，其他值 400） | `AdminAnalyticsChannelsResponse`：`series[{ date, newUsers, bindings, activations, conversionRate, channels[{ channel, ... }] }]`、`funnel[{ channel, newUsers, bindings, activations, conversionRate }]`、`retention{ day1, day7 }`、`totals{ newUsers, bindings, activations, conversionRate }`。渠道维度为**粗渠道** `invite_bindings.channel`（`telegram/share_link/direct/unknown`）+ `unattributed`；`newUsers` 按注册用户的绑定渠道归类（无绑定 → `unattributed`），`bindings` 为区间内创建的绑定，`activations` 为区间内绑定且存在任意 `game_rounds` 记录的绑定数，`conversionRate = activations / bindings × 100`（两位小数，分母 0 时为 0） |
| `GET /api/admin/analytics/overview` | `from?`, `to?` | `AdminAnalyticsOverviewResponse`：`newUsers`、`bindings`、`activeUsers`、`dauAverage`、`wau`、`dauSeries[{ date, activeUsers }]`、`retention`、`gameRounds`、`gamePlayers`、`gamesByCode[{ gameCode, rounds }]`、`hp{ grantedTotal, grantedInRange, spentInRange, netInRange, circulatingBalance, activeUsers, inflationRatio, balancePerActive }`、`taskClaimsInRange`、`generatedAt` |

- **DAU**：当日 `events(user_id 非空)` ∪ `game_rounds` ∪ `users.last_seen_at` 去重用户数（按 UTC+7 自然日）；`dauAverage` 为区间内每日 DAU 的算术平均（两位小数）。
- **WAU**：截至 `to` 日（含）最近 7 个 UTC+7 自然日的去重活跃用户数（活跃定义同上）。
- **留存**：cohort = 区间内注册用户；活跃 = `events ∪ game_rounds`（按自然日）；D+1 / D+7 = 在 `cohort_day + 1 / + 7` 当天有活跃记录的 cohort 用户数与占比（两位小数，cohort 为 0 时 0）。`channels` 与 `overview` 共用同一实现。
- **HP 通胀比**：`grantedTotal` 为全时段正向 HP 账本累计；`grantedInRange/spentInRange/netInRange` 为区间内正向/负向绝对值和/净额；`circulatingBalance = Σ point_accounts.hp_balance`；`inflationRatio = grantedTotal / activeUsers`（两位小数，`activeUsers=0` 时为 0）；`balancePerActive = circulatingBalance / activeUsers`。
- 与 G06 `GET /api/admin/analytics/funnel` 的关系：`funnel` 看 `invite_bindings.share_channel` 细分渠道与事件漏斗；本批 `channels` 看 `invite_bindings.channel` 粗渠道，二者不合并。

### 与 M4_SPEC / M4_TASKS 草案的差异（如实记录）

- 迁移编号按实际最大号顺延为 `0012_v05_crm_ops.sql`（草案 `0005` 已被增长 G02 占用）；B08 一次建齐标签/备注/活动/消息模板/反馈表与 flag，B09/B10 只消费 CRM 与只读聚合，活动/消息/反馈 API 留给 B11/B12。
- B09 管理端接口受 `v05.crm` 门禁（与 V0.4 管理列表「不受业务 flag 门禁」不同，按本批任务约定）；新增 `tag/level/minLevel/maxLevel` 筛选与详情 `tags/notes` 均在 flag 关闭时保持既有请求兼容。
- B10 渠道分析使用粗渠道 `invite_bindings.channel`（非 `share_channel`）；响应 `retention` 提供 `day1`/`day7` 两项，`overview` 的 `hp` 为对象字段（非扁平）。

## V0.5 活动配置与消息自动化（M4-B11，受 `v05.campaigns` 门禁）

> 活动与消息自动化接口统一受 `v05.campaigns` 门禁（关闭返回 `403 FEATURE_DISABLED`）；用户端需用户 token，管理端需管理员 token，未登录/跨身份 `401`。管理端全部管理员可读，写仅 `super_admin`/`operator`；`viewer` 写先持久化审计 `admin.campaign.write_denied` / `admin.notification.write_denied` 再 `403 ADMIN_FORBIDDEN`。活动奖励仅固定 HP/XP 与已存在内置装饰键；请求 schema 均为 strict，多余字段（如现金/赔率）直接 `400 VALIDATION_ERROR`。

| 接口 | 请求 / 响应 | 权限与审计 |
| --- | --- | --- |
| `GET /api/campaigns` | 用户可见活动（仅 `enabled=true`），`{ items: CampaignItem[] }`；`CampaignItem = { code, name, nameKey, descriptionKey, startsAt, endsAt, rewardHp, rewardXp, rewardCosmeticCode, status: upcoming|active|ended, joined, joinedAt, claimedAt }`；`status` 由服务端按当前时间计算 | 用户 token + flag |
| `POST /api/campaigns/:code/join` | 校验存在 (`404 CAMPAIGN_NOT_FOUND`)、已启用且 `starts_at <= now <= ends_at`（否则 `403 CAMPAIGN_INACTIVE`，过期自动拒领）；重复参与 `409 CAMPAIGN_ALREADY_JOINED`；事务内写参与记录（有奖励时记 `claimed_at`）与幂等账本 `campaign:<code>:HP` / `:XP`（reason `campaign_reward`）、发放内置装饰（`onConflictDoNothing`）；`200 { campaign, points, granted: { hp, xp, cosmeticCode } }` | 用户 token + flag；`users` 行锁 |
| `GET /api/admin/campaigns` | 全部活动含 `enabled`、`participantCount`、`claimedCount`、`createdAt`（真实 count） | 全部管理员 + flag |
| `POST /api/admin/campaigns` | 严格 `{ code, name, nameKey?, descriptionKey?, startsAt, endsAt, rewardHp?, rewardXp?, rewardCosmeticCode?, enabled? }`；`endsAt > startsAt`、奖励非负整数、装饰键须存在；重复 code `409`；默认 `enabled=false`；`201 { campaign }` | super_admin/operator；审计 `admin.campaign.created` |
| `PATCH /api/admin/campaigns/:code` | 严格部分更新（至少一字段）；不存在 `404 CAMPAIGN_NOT_FOUND`；重校验时间窗/奖励/装饰键；`200 { campaign }` | super_admin/operator；审计 `admin.campaign.updated`（before/after） |
| `GET /api/admin/notifications/templates` | `{ items: MessageTemplateItem[] }`；`MessageTemplateItem = { code, titleKey, body, audienceFilter: { levelMin?, levelMax? }, createdAt }` | 全部管理员 + flag |
| `POST /api/admin/notifications/templates` | 严格 `{ code, titleKey, body, audienceFilter? }`；`body` 纯文本 1–2000；`audienceFilter` 仅允许 `levelMin/levelMax` 且 `levelMin <= levelMax`；重复 `409 TEMPLATE_ALREADY_EXISTS`；`201 { template }` | super_admin/operator；审计 `admin.notification_template.created` |
| `POST /api/admin/notifications/dispatch` | 严格 `{ templateCode, idempotencyKey, targetFilter? }`；模板不存在 `404 TEMPLATE_NOT_FOUND`；同一 `idempotencyKey` 重复 `409 IDEMPOTENCY_CONFLICT`（唯一索引占位，不重复写通知）；有效筛选 = 模板 `audienceFilter` 与 `targetFilter` 合并（矛盾 400）；目标为 `status='active'` 且匹配等级（`coalesce(point_accounts.level,1)`）的用户，仅向 `notify_opt_in=true` 写入 `notifications`（`type='campaign_notice'`, `data={ templateCode, titleKey, body }`），单批上限 5000，`total` 为匹配活跃用户总数、`enqueuedCount` 为实际写入数、`skippedCount = total - enqueuedCount`（含未订阅与超上限）；`200 { dispatch }` | super_admin/operator；审计 `admin.notification.dispatched` |

## V0.5 用户反馈（M4-B12，受 `v05.feedback` 门禁）

> 用户与后台接口统一受 `v05.feedback` 门禁（关闭 `403 FEATURE_DISABLED`）；用户端需用户 token，管理端需管理员 token。反馈与回复正文仅存纯文本（trim 后 1–2000 字符，拒绝除换行/制表符外的控制字符），前端渲染必须转义防 XSS；用户仅能读取本人反馈；回复写 `support_reply` 站内通知（支持类通知可豁免营销开关）。

| 接口 | 请求 / 响应 | 权限与审计 |
| --- | --- | --- |
| `POST /api/feedback` | 严格 `{ body }`，纯文本 1–2000；刷新窗口 1 小时内该用户已达 5 条 → `429 RATE_LIMITED`；`201 { ticket }`（`status='open'`，`replies=[]`） | 用户 token + flag |
| `GET /api/feedback/me` | `{ items: FeedbackTicketItem[] }`，仅本人，按 `createdAt DESC, id DESC` 最多 100 条；每条含 `replies: FeedbackReplyItem[]`（按时间升序） | 用户 token + flag |
| `GET /api/admin/feedback` | 查询 `status?`（`open|replied|closed`）、`page`、`pageSize≤100`；返回 `{ items: AdminFeedbackTicketItem[], page, pageSize, total }`；列表项追加 `userId`、`userDisplayName`，**不返回 `telegramId`** | 全部管理员 + flag |
| `PATCH /api/admin/feedback/:id` | 严格 `{ status?, reply? }`（至少一项）；`:id` 非 uuid `400`；工单不存在 `404 FEEDBACK_NOT_FOUND`；有 `reply` 时写 `feedback_replies`、状态默认转 `replied` 并向工单所有者写 `support_reply` 通知（`data={ ticketId, replyId, status }`）；仅改状态写 `updatedAt`；`200 { ticket }` | super_admin/operator；审计 `admin.feedback.replied` / `admin.feedback.updated`（只记状态与 replyId，不复制正文）；`viewer` 写审计 `admin.feedback.write_denied` |

- 新增错误码：`CAMPAIGN_NOT_FOUND`、`CAMPAIGN_INACTIVE`、`CAMPAIGN_ALREADY_JOINED`、`TEMPLATE_NOT_FOUND`、`TEMPLATE_ALREADY_EXISTS`、`FEEDBACK_NOT_FOUND`（admin/web 中英文案已同步）。
- 与草案差异：消息自动化复用 `v05.campaigns` 开关（0012 仅种 4 个 `v05.*` flag，不新增迁移）；模板筛选按迁移实际列 `audience_filter`（仅等级范围），通知类型固定为 `campaign_notice`；反馈工单表按迁移实际列为 `body/status`（无草案 `category/reply` 列，回复存 `feedback_replies`），状态枚举 `open|replied|closed`。

## V1.0 第一批后端（M4-B13，哈希赛车与每日哈希解谜，未部署）

> 全部默认关闭：`0013_v10_social_factory.sql` 种子 `v10.games.racing`、`v10.games.puzzle` 均 `enabled=false` 且 `requires_approval=false`；`hash-racing` 模块默认 `enabled=false`。新能力一律受「flag + 模块（赛车）」双层门禁；用户接口需用户 token，管理端需独立管理员 token，未登录/跨身份 `401`。仅免费娱乐：无投注/赔率/奖池/充值/提现/可交易奖励字段；赛车仅沿用固定 `game_complete` HP/XP（每日跨游戏 5 次），解谜仅固定 HP/XP 每日一次。

### 哈希赛车（`hash-racing`，受 `v10.games.racing` 门禁）

- 复用既有流程：`GET /api/games/commitment` → `POST /api/games/:code/play`（`code=hash-racing`，`option ∈ track_1..track_5`，支持 `clientSeed? / idempotencyKey? / commitmentHash?`），响应结构与现有 3+3 款一致为 `PlayGameResponse = { round, nextCommitment }`。`outcome = RACING_TRACKS[roll % 5]`，`hit = option === outcome`；`verify` 与 `history` 兼容，`verify` 对赛车额外复算轨迹冠军与 `outcome/hit` 一致。
- **公开复算算法（纯函数 `deriveRacingTrace(serverSeed, clientSeed, nonce)`，`packages/game-engine`）**：
  1. `roll = parseInt(HMAC_SHA256(key=serverSeed, msg=clientSeed + ":" + nonce) 前 8 位 hex, 16) % 10000`（同既有 `hmac-sha256-first8-mod10000-v1`）。
  2. 冠军赛道下标 `roll % 5`，即 `track_{roll%5+1}`。
  3. 5 条赛道 `trackIndex=0..4`、每赛道 12 步（`RACING_STEPS=12`）：第 `step=0..11` 步增益 = `HMAC_SHA256(key=serverSeed, msg=clientSeed + ":" + nonce + ":racing:" + step + ":" + trackIndex)` 首字节 % 10，每步累计写入 `frames[step]`。
  4. 冠军赛道在末帧额外 `+1000`（`RACING_WINNER_BONUS`），保证冠军分数严格第一（其余赛道最高 `12×9=108`）。
  5. 名次按 `score` 降序、同分按 `trackIndex` 升序稳定排序；`tracks[].score = 末帧分数`，`rank` 从 1 开始。
- `GET /api/games/racing/rounds/:id/trace`：需用户 token + `v10.games.racing`；仅本人 `hash-racing` 轮次（他人/非赛车/不存在 `404 NOT_FOUND`，非法 UUID `400`）。响应 `RacingTraceResponse = { round: GameRound, trace: { trackCount: 5, steps: 12, winner, ranking[5], tracks[{ track, rank, score, frames[12] }] }, valid }`；`valid = hashMatches && rollMatches && outcomeMatches`，篡改轮次返回 `false`。`/play` 在 flag 关 `403 FEATURE_DISABLED`、flag 开+模块关 `403 GAME_DISABLED`；历史与轨迹在模块关闭后仍可读。

### 每日哈希解谜（`hash-puzzle`，受 `v10.games.puzzle` 门禁）

- 每日一题：`periodKey = Asia/Phnom_Penh`（UTC+7 固定偏移）自然日 `YYYY-MM-DD`。当天无定义时由 `buildDailyPuzzle(periodKey)` 确定性生成并入库（最小 `n∈[0,9999]` 使 `sha256(periodKey + ":" + n)` 以 `params.prefix` 开头；初始前缀取 `sha256("hash-puzzle:" + periodKey)` 前 3 位 hex，无解则前缀 +1 取模重试）。入库仅存 `params_json` 与 `answer_hash = sha256(periodKey + ":" + answer)`，**不存答案明文**；答案尝试记录 `user_puzzle_attempts.submitted_answer` 也仅存该 SHA-256 哈希（1–64 hex）。
- 尝试上限：`PUZZLE_MAX_ATTEMPTS = 5` 次/人/题（题即日）；另同一用户 60 秒内跨题最多 20 次提交（`429 RATE_LIMITED`）。用户行锁串行化提交，DB 唯一索引兜底 `(user_id, puzzle_id, attempt_no)` 与每人每题仅 1 条 `solved=true`。

| 接口 | 请求 / 响应 | 权限与审计 |
| --- | --- | --- |
| `GET /api/puzzles/today` | `200 PuzzleTodayResponse = { puzzle: PuzzleItem, timezone: "Asia/Phnom_Penh" }`；`PuzzleItem = { id, periodKey, difficulty, promptKey, params{algorithm:"sha256-prefix-v1", salt, prefix, rangeMin, rangeMax}, rewardHp, rewardXp, solved, solvedAt, attemptsUsed, attemptsRemaining, attemptsExhausted, timezone }`；**绝不返回答案明文或 `answer_hash`/`answerHash`**；响应 `Cache-Control: no-store`；今日题目不存在/被禁用 `404 PUZZLE_NOT_FOUND` | 用户 token + flag |
| `POST /api/puzzles/:id/submit` | 严格 `{ answer: string }`（trim 后 1–32，归一为 0–9999 整数，非法 `400 VALIDATION_ERROR`，不计次）；题目不存在/禁用 `404 PUZZLE_NOT_FOUND`；已解出 `409 PUZZLE_ALREADY_SOLVED`；已用尽 `409 PUZZLE_ATTEMPTS_EXHAUSTED`；否则记录 1 次尝试并 `200 SubmitPuzzleResponse = { correct, solved, attemptsUsed, attemptsRemaining, puzzle, points, granted? }`（错误答：`correct=false`，剩余为 0 时 `attemptsExhausted=true` 但仍 200；正确答：`correct=solved=true`、`granted={ hp, xp }` 固定 3 HP / 8 XP，写幂等账本 `puzzle:<puzzleId>:HP` / `:XP`（reason `puzzle_solve`, refType `puzzle`）并返回最新 `points`）；响应不含答案/哈希 | 用户 token + flag；`users` 行锁；`RATE_LIMITED` 429 |
| `GET /api/admin/puzzles` | `{ items: AdminPuzzleItem[] }`，含 `id, periodKey, difficulty, promptKey, params, rewardHp, rewardXp, enabled, createdAt, attemptCount, solvedCount`；不返回 `answer`/`answerHash` | 全部管理员 + flag |
| `POST /api/admin/puzzles` | 严格 `{ periodKey(YYYY-MM-DD), difficulty?(easy|normal|hard), promptKey(1–128), params?(algorithm 固定 sha256-prefix-v1、salt=periodKey、prefix 3 位 hex、rangeMin≤rangeMax≤999999), answer(1–32), rewardHp?(0–100), rewardXp?(0–100), enabled? }`；服务端归一答案并只存 `answer_hash`，缺省 `params` 按答案哈希前 3 位派生前缀，缺省奖励 3 HP / 8 XP、`enabled=true`；重复 `periodKey` `409`；`201 { puzzle }` | super_admin/operator；审计 `admin.puzzle.created`（不记答案） |
| `PATCH /api/admin/puzzles/:id` | 严格 `{ enabled: boolean }`；未知 `404 PUZZLE_NOT_FOUND`；`200 { puzzle }` | super_admin/operator；审计 `admin.puzzle.enabled_changed`（before/after）；`viewer` 拒绝并写 `admin.puzzle.write_denied` |

- 新增错误码：`PUZZLE_NOT_FOUND`、`PUZZLE_ALREADY_SOLVED`、`PUZZLE_ATTEMPTS_EXHAUSTED`（已同步 `ERROR_CODES` 与 web/admin 中英文案；admin 功能开关页补充 `v10.games.racing` / `v10.games.puzzle` 名称）。
- 与草案差异：解谜独立表按 0013 实现；`PUZZLE_MAX_ATTEMPTS=5`（草案示例为 3）；`PUZZLE_ALREADY_SOLVED` HTTP 409，次数用尽为新增 `PUZZLE_ATTEMPTS_EXHAUSTED`(409)；答案尝试记录存 64 位答案哈希而非明文。

## V1.0 第二批后端（M4-B14，好友对战 duel，未部署）

> 受 `v10.games.duel` 门禁（`0014_v10_duel.sql` 种子默认 `enabled=false`、`requires_approval=false`）；关闭时全部接口 `403 FEATURE_DISABLED`；用户接口需用户 token，未登录/管理员 token 跨身份 `401`。仅免费娱乐：无任何 HP 扣除、无输赢 HP/奖励转移、无投注/赔率/奖池字段；双方固定参与奖励均为 +1 HP / +2 XP（与输赢/平局无关）。仅参与者可查看房间（非参与者 `404 DUEL_NOT_FOUND`）。

### 公开复算算法（纯函数 `deriveDuelRolls(serverSeed, creatorSeed, opponentSeed, nonce=0)`，`packages/game-engine`）

1. `nonce` 固定 `0`；`creatorRoll = parseInt(HMAC_SHA256(key=serverSeed, msg=creatorSeed + ":" + opponentSeed + ":0") 前 8 位 hex, 16) % 10000`。
2. `opponentRoll = parseInt(HMAC_SHA256(key=serverSeed, msg=opponentSeed + ":" + creatorSeed + ":0") 前 8 位 hex, 16) % 10000`。
3. 高分胜：`creatorRoll > opponentRoll → outcome="creator"`，反之 `"opponent"`，相等 `"draw"`（`winnerId=null`）。`creatorRoll/opponentRoll ∈ [0,9999]`。
4. 揭示后返回 `serverSeed`、`creatorSeed`、`opponentSeed`、双方 `roll`、`winnerId/outcome` 与 `verification{ computedCreatorRoll, computedOpponentRoll, hashMatches, rollsMatch, winnerMatches, valid }`，任何一方可离线复算；`SHA256(serverSeed) === serverSeedHash`。

### 状态机与时序

- `waiting`（创建，24 小时 TTL）→ `ready`（好友凭 `code` 加入，设 `opponent_id/opponent_seed`）→ `revealed`（任意一方揭示，计算双方 roll/winner 并结算固定奖励）。
- `waiting`/`ready` → `cancelled`（仅创建者取消）；`waiting`/`ready` 超过 `expires_at` 自动失效为 `expired`（读接口按当前时间返回 `expired`，写操作遇过期会持久化 `expired` 后返回 `409 DUEL_INVALID_STATE`）。终态（`revealed`/`expired`/`cancelled`）不可再迁移，DB 触发器固化种子、结果与终态。
- 揭示前任何响应都不返回 `serverSeed`/`creatorSeed`/`opponentSeed`；`serverSeedHash` 创建即公开作承诺。
- 同对手（无序 pair）每个 `Asia/Phnom_Penh` 自然日最多 3 局有效战绩（`DUEL_PAIR_DAILY_LIMIT=3`）：加入时已达上限返回 `409 DUEL_INVALID_STATE`；并发揭示越过上限时不发奖（`rewarded=false, granted=null`）。

| 接口 | 请求 / 响应 | 说明 |
| --- | --- | --- |
| `POST /api/duels` | 严格 `{ seed?: string(1–128) }`（可空 body）；`201 { duel: DuelItem }`：`status="waiting"`、`code` 8 位大写字母数字、`serverSeedHash`、`expiresAt=now+24h`，不含 `serverSeed`/双方 seed | 用户 token + flag；默认自动生成 `creatorSeed` |
| `GET /api/duels/me` | `{ items: DuelItem[] }`，本人作为创建者或对手的对局，按 `createdAt DESC, id DESC` 最多 50 条 | 用户 token + flag |
| `GET /api/duels/:id` | `{ duel: DuelItem }`；非参与者/不存在 `404 DUEL_NOT_FOUND`；非法 uuid `400 VALIDATION_ERROR`；`revealed` 后含 `serverSeed/creatorSeed/opponentSeed` | 用户 token + flag |
| `POST /api/duels/:code/join` | 严格 `{ seed?: string(1–128) }`；`code` 不区分大小写；`200 { duel }`（`status="ready"`）；自己建房 `400 DUEL_SELF_NOT_ALLOWED`；未知 `404 DUEL_NOT_FOUND`；已被他人加入 `409 DUEL_FULL`；并发加入仅 1 人成功（行锁 `FOR UPDATE`）；同一对手重试幂等返回；取消/过期 `409 DUEL_INVALID_STATE`；同 pair 当日达上限 `409 DUEL_INVALID_STATE`；成功加入向创建者写 `duel_invite` 通知（尊重 `notify_opt_in`） | 用户 token + flag |
| `POST /api/duels/:code/reveal` | 仅参与者（否则 `404`）；`waiting`/`cancelled`/`expired` → `409 DUEL_INVALID_STATE`；`ready` → `revealed`，`200 { duel, verification, rewarded, granted }`：`granted={ hp:1, xp:2 }`（`rewarded` 为真时），双方各写幂等账本 `duel:<duelId>:<userId>:HP` / `:XP`（reason `duel_participation`, refType `duel`），并写 `duel_invite` 揭示通知；已 `revealed` 重复调用幂等返回同一结果（`rewarded` 以账本是否存在为准） | 用户 token + flag；锁对局行 → 按 id 排序锁双方用户行 |
| `POST /api/duels/:code/cancel` | 仅创建者（否则 `403 FORBIDDEN`）；仅 `waiting`/`ready` 可取消（否则 `409 DUEL_INVALID_STATE`）；`200 { duel }`（`status="cancelled"`） | 用户 token + flag |

- 新增错误码：`DUEL_NOT_FOUND`(404)、`DUEL_FULL`(409)、`DUEL_INVALID_STATE`(409)、`DUEL_SELF_NOT_ALLOWED`(400)（已同步 `ERROR_CODES` 与 web/admin 中英文案；admin 功能开关页补充 `v10.games.duel` 名称）。
- 与草案差异：迁移编号顺延为 `0014_v10_duel.sql`；额外提供显式 `POST /api/duels/:code/reveal`（双 seed 揭示）；不再有独立 `ready` 后的自动揭示；`duel_matches` 追加 `created_at`；同对手日限取 3 局；固定参与奖励取 +1 HP / +2 XP。

## V1.0 第三批后端（M4-B15，团队挑战 / 哈希闯关 / 探索宝箱，未部署）

> 三个能力分别受 `v10.team_challenge`、`v10.hash_stages`、`v10.explore_chest` 门禁（`0015_v10_team_stages_chest.sql` 种子默认 `enabled=false`、`requires_approval=false`）。与 M4-B13/B14 一致：**flag 关闭时用户端与管理端全部接口均返回 `403 FEATURE_DISABLED`**（测试显式断言）；用户接口需用户 token，管理端需独立管理员 token，未登录/跨身份 `401`。仅免费娱乐：无投注/赔率/奖池/充值/提现/可交易字段与文案；奖励仅固定平台内 HP/XP 或已存在内置装饰键；后台只能启停/调整固定配置，不能指定单次结果。DTO、路径、错误码以 `packages/shared-types/src/index.ts` 为准；全部响应 `Cache-Control: no-store` 仅用于用户宝箱状态/承诺接口。

### 新增错误码（已同步 `ERROR_CODES` 与 web zh/en、admin 中英文案；admin 功能开关页补充 3 个新 flag 名称）

| code | 典型 HTTP | 含义 / 前端处理 |
| --- | --- | --- |
| TEAM_NOT_FOUND | 404 | 队伍不存在/已解散/非本队成员操作 |
| TEAM_FULL | 409 | 队伍人数已满 |
| TEAM_ALREADY_JOINED | 409 | 已加入该队伍（重复加入） |
| TEAM_ALREADY_IN_TEAM | 409 | 已加入其他队伍（单人限 1 队防套利） |
| STAGE_NOT_FOUND | 404 | 关卡不存在或已停用 |
| STAGE_LOCKED | 403 | 前置关卡未通关，关卡按顺序解锁 |
| STAGE_DAILY_LIMIT_REACHED | 409 | 该关卡今日挑战次数已用尽（默认 3 次/关/日） |
| CHEST_NOT_FOUND | 404 | 宝箱不存在 |
| CHEST_DISABLED | 403 | 宝箱未启用或奖励目标不可用 |
| CHEST_COOLDOWN | 409 | 宝箱冷却中（按 `nextAvailableAt` 展示倒计时） |
| CHEST_DAILY_LIMIT_REACHED | 409 | 该宝箱今日开箱次数已用尽 |

复用既有错误码：`FEATURE_DISABLED` / `TASK_NOT_FOUND` / `TASK_DISABLED` / `TASK_NOT_COMPLETED` / `TASK_ALREADY_CLAIMED` / `IDEMPOTENCY_CONFLICT` / `COMMITMENT_REQUIRED` / `COMMITMENT_MISMATCH` / `VALIDATION_ERROR` / `NOT_FOUND`。

### 1. 团队挑战（`team-challenge`，受 `v10.team_challenge` 门禁）

- 单人限 1 队：`team_members` 对 `user_id` 唯一（`team_members_user_uq`）+ 事务内用户行锁；已在其他队伍时加入/建队返回 `409 TEAM_ALREADY_IN_TEAM`，同队重复加入 `409 TEAM_ALREADY_JOINED`。
- 建队：`name` trim 后 1–32 字符、禁控制字符与敏感词（含赌博/返佣/现金等，400 `VALIDATION_ERROR`）；`maxMembers` 2–10（默认 5）。队伍码 8 位 `[A-Z0-9]`。
- 进度按真实事实聚合：`progress` = 当前队员各自入队（`joined_at`）之后完成的 `game_rounds` 总数（入队前历史轮次不计，防换队套利）；周期键固定 `lifetime`（`TEAM_CHALLENGE_PERIOD_KEY`）。
- 领取：每成员每项挑战仅 1 次（`team_challenge_claims` 主键 + 团队行/用户行锁），发固定 HP/XP 并经 `recordLedgerEntryTx` 写幂等账本（reason `team_challenge_reward`，refType `team_challenge`，幂等键 `team:<teamId>:<code>:<userId>:HP|XP`）；未达标 `400 TASK_NOT_COMPLETED`，重复领取 `409 TASK_ALREADY_CLAIMED`，挑战停用 `403 TASK_DISABLED`，未知挑战 `404 TASK_NOT_FOUND`。
- 离开：队员离开直接移除；队长离开时若有其他成员则队长转让给最早加入者（返回 `newOwnerId`），无成员则队伍 `status='disbanded'`（返回 `disbanded:true`，此后加入 404 `TEAM_NOT_FOUND`）。

| 方法与路径 | 请求 / 响应 | 权限 |
| --- | --- | --- |
| `POST /api/teams` | 严格 `{ name, maxMembers? }` → `201 TeamResponse = { team: TeamItem }` | 用户 token + flag |
| `GET /api/teams/me` | `TeamsMeResponse = { team: TeamItem \| null }`（队员视角，含 `members[].displayName`，**不含 telegramId**） | 用户 token + flag |
| `POST /api/teams/:code/join` | 空 body；`code` 不区分大小写 → `200 TeamResponse`；并发加入仅 1 人成功（队伍行 `FOR UPDATE`） | 用户 token + flag |
| `POST /api/teams/:id/leave` | `:id` 为 uuid → `200 LeaveTeamResponse = { left:true, teamId, disbanded, newOwnerId }` | 用户 token + flag |
| `POST /api/teams/:id/challenges/:code/claim` | `:id` uuid，`:code` `^[a-z0-9_]{1,64}$` → `200 TeamChallengeClaimResponse = { team, points, granted:{ hp, xp } }` | 用户 token + flag |
| `GET /api/admin/team-challenges` | `AdminTeamChallengesResponse = { items: AdminTeamChallengeItem[] }`（含真实 `claimedCount`） | 全部管理员 + flag |
| `PATCH /api/admin/team-challenges/:code` | 严格 `{ enabled: boolean }` → `{ challenge }`；写审计 `admin.team_challenge.updated`（before/after） | super_admin/operator（viewer 403 审计 `admin.team_challenge.write_denied`） |

`TeamItem = { id, code, name, ownerId, maxMembers, memberCount, status:'active'|'disbanded', members[{ userId, displayName, role:'owner'|'member', joinedAt }], challenges[{ code, nameKey, descriptionKey, periodKey, progress, target, completed, completedAt, rewardHp, rewardXp, claimed, claimedAt }], createdAt }`。
种子挑战（`team_challenge_definitions`）：`team_rounds_10`（目标 10 次挑战，+5 HP / +10 XP，nameKey `teamChallenges.team_rounds_10.name` / `.description`）、`team_rounds_30`（目标 30 次，+10 HP / +20 XP）。

### 2. 哈希闯关（`hash-stages`，受 `v10.hash_stages` 门禁）

- 种子 5 关顺序解锁（`stage_definitions`，均 `enabled=true`，`rulesVersion=1`）：

| stageNo | code | 判定规则（`rule.evaluation` / `target`） | 奖励 | 每关每日次数 |
| --- | --- | --- | --- | --- |
| 1 | `stage_01_parity_even` | `parity` / `even` | +2 HP / +5 XP | 3 |
| 2 | `stage_02_high_low_high` | `high-low` / `high` | +3 HP / +6 XP | 3 |
| 3 | `stage_03_lucky_seven` | `lucky-number` / `7` | +4 HP / +8 XP | 3 |
| 4 | `stage_04_color_red` | `hash-color` / `red` | +5 HP / +10 XP | 3 |
| 5 | `stage_05_flip_heads` | `hash-flip` / `heads` | +6 HP / +12 XP | 3 |

- **公开复算算法**（与 M2 派生 v1 完全兼容）：服务端每次挑战生成 32 随机字节 64 位小写 hex `serverSeed` 并立即揭示；`serverSeedHash = SHA256(serverSeed)`；`roll = parseInt(HMAC_SHA256(key=serverSeed, msg=clientSeed + ":" + nonce) 前 8 位 hex, 16) % 10000`；`nonce` = 该用户该关历史挑战总数（从 0 递增）；`clientSeed` 默认用户 UUID（可在 body 传 1–128 字符）。`outcome` 按 `rule.evaluation` 用既有 `evaluate` 规则计算（如 parity 偶数 `roll%2=0 → even`、high-low `roll<5000 → low`、lucky-number `roll%10`、hash-color `roll%4` 取 red/blue/green/yellow、hash-flip `<5000 → heads`）；`hit = outcome === rule.target`。命中即通关（`cleared_at`），后续关卡解锁；已通关可继续挑战但不重复解锁/重复发奖。
- 顺序解锁：当前启用关卡按 `stageNo` 升序，存在更小启用关卡未通关时 `POST /api/stages/:no/play` 返回 `403 STAGE_LOCKED`（在校验幂等之后、次数之前）。
- 每关每日挑战上限取 `rule_json.dailyPlayLimit`（默认 3），按 `Asia/Phnom_Penh` 自然日统计；超出 `409 STAGE_DAILY_LIMIT_REACHED`。`idempotencyKey` 可选（1–128）：同 key 同关同 `clientSeed` 重放返回原 `play`（`replayed:true`，不新增尝试/不占次数/不校验锁定与限次）；同 key 不同关或不同 `clientSeed` → `409 IDEMPOTENCY_CONFLICT`。
- 通关奖励每关一次性领取：`POST /api/stages/:no/claim` 写固定 HP/XP 幂等账本（reason `stage_reward`，refType `stage`，refId=关卡号，幂等键 `stage:<stageNo>:<userId>:HP|XP`）；未通关 `400 TASK_NOT_COMPLETED`，已领取 `409 TASK_ALREADY_CLAIMED`。
- 复算校验：`GET /api/stages/plays/:id/verify` 仅本人记录（他人/不存在 `404 NOT_FOUND`，非法 uuid `400`），返回 `StageVerificationResponse = { play, computedRoll, hashMatches, rollMatches, outcomeMatches, hitMatches, valid }`，字段与 M2 `/api/games/rounds/:id/verify` 语义一致。挑战记录只追加（`user_stage_plays_immutable` 触发器禁止 UPDATE/DELETE）。

| 方法与路径 | 请求 / 响应 | 权限 |
| --- | --- | --- |
| `GET /api/stages` | `StagesResponse = { items: StageItem[] }`（仅 `enabled=true` 关卡，按 stageNo 升序；含 `rule, unlocked, cleared, claimed, playsToday, dailyPlayLimit, playsRemainingToday, bestRoll`） | 用户 token + flag |
| `POST /api/stages/:no/play` | 严格 `{ clientSeed?, idempotencyKey? }`（可空 body）→ `StagePlayResponse = { play: StagePlayItem, stage: StageItem, replayed }` | 用户 token + flag |
| `POST /api/stages/:no/claim` | 空 body → `StageClaimResponse = { stage, points, granted:{ hp, xp } }` | 用户 token + flag |
| `GET /api/stages/plays/:id/verify` | `StageVerificationResponse` | 用户 token + flag |
| `GET /api/admin/stages` | `AdminStagesResponse = { items: AdminStageItem[] }`（含真实 `playCount, clearedCount, claimedCount`） | 全部管理员 + flag |
| `PATCH /api/admin/stages/:no` | 严格 `{ enabled: boolean }` → `{ stage }`；写审计 `admin.stage.updated` | super_admin/operator（viewer 403 审计 `admin.stage.write_denied`） |

`StagePlayItem = { id, stageNo, rulesVersion, evaluation, target, outcome, clientSeed, serverSeed, serverSeedHash, nonce, roll, hit, createdAt }`；`StageItem.rule = { derivation:'hmac-sha256-first8-mod10000-v1', evaluation, options, target, dailyPlayLimit, summaryKey }`。

### 3. 探索宝箱（`explore-chest`，受 `v10.explore_chest` 门禁；严禁付费开箱）

- 概率表契约（`chest_pools.loot_table_json` 数组，1–20 档）：每档 `{ code, nameKey, kind:'hp'|'xp'|'cosmetic', amount, cosmeticCode, probability }`；`probability` 为 1–100 整数且**所有档位合计必须严格等于 100**。`hp`/`xp` 档必须提供正整数 `amount` 且 `cosmeticCode=null`；`cosmetic` 档 `amount=0` 且 `cosmeticCode` 必须为已存在的内置装饰（`cosmetic_items.code`）。服务层校验失败返回 `400 VALIDATION_ERROR`；数据库触发器 `chest_pools_loot_guard`（函数 `chest_loot_table_valid`）同样兜底拒绝非法概率表（异常文本 `chest_loot_table_invalid` → `mapDbError` 映射 400 `VALIDATION_ERROR`）。**无任何价格/购买/付费开箱/钥匙/现金字段**，请求 schema 严格拒绝多余字段。
- **承诺-揭示流程**：先 `GET /api/chests`（返回公开概率表、冷却/日限状态与当前承诺 `commitment.serverSeedHash`；若用户无承诺则生成且重复读取不轮换）或 `GET /api/chests/commitment`；再 `POST /api/chests/:code/open`（建议带 `commitmentHash`）。开箱成功消耗当前 `serverSeed` 并轮换下一轮承诺（`nextCommitment`）；未成功（被冷却/日限/承诺不匹配拒绝）不消耗承诺。响应公开 `serverSeed`，离线复算：`SHA256(serverSeed) === serverSeedHash`；`roll = HMAC_SHA256(serverSeed, clientSeed + ":" + 0) 前 8 位 hex mod 10000`（`CHEST_NONCE=0`，`clientSeed` 默认用户 UUID 或 body 传入 1–128 字符）；按概率表顺序累计 `probability*100`，取第一个 `roll < 累计值` 的档位（纯函数 `deriveChestRoll` / `pickChestLoot`，`packages/game-engine`）。
- 事务与并发（用户行锁 `FOR UPDATE` 强校验）：校验顺序为 宝箱存在/启用 → 幂等重放 → 冷却（同用户同宝箱最近一次开箱 + `cooldownSeconds`，`409 CHEST_COOLDOWN`）→ 日限（同用户同宝箱 `Asia/Phnom_Penh` 当日次数 ≥ `dailyLimit`，`409 CHEST_DAILY_LIMIT_REACHED`）→ 承诺（无承诺 `409 COMMITMENT_REQUIRED`，`commitmentHash` 不匹配 `409 COMMITMENT_MISMATCH`）→ 抽奖写库。同一用户并发的多次开箱请求仅 1 次成功。
- 奖励与记录：抽中 `hp`/`xp` 档经 `recordLedgerEntryTx` 写幂等账本（reason `chest_open`，refType `chest_opening`，refId=开箱记录 id，幂等键 `chest:<openingId>:HP|XP`）；抽中 `cosmetic` 档幂等写 `user_cosmetics`（`onConflictDoNothing`）。抽中结果写入只追加表 `user_chest_openings`（触发器 `user_chest_openings_immutable` 禁止 UPDATE/DELETE）；`(user_id, idempotency_key)` 唯一。同 key 重试（同宝箱同 `clientSeed`）返回原 `opening`（`replayed:true`，不重复发奖、不消耗新承诺、不检查冷却/日限）；同 key 不同宝箱或不同 `clientSeed` → `409 IDEMPOTENCY_CONFLICT`。宝箱停用 `403 CHEST_DISABLED`，未知 `404 CHEST_NOT_FOUND`。

| 方法与路径 | 请求 / 响应 | 权限 |
| --- | --- | --- |
| `GET /api/chests` | `ChestsResponse = { items: ChestPoolItem[], commitment: { serverSeedHash, createdAt } }`；仅 `enabled=true` 宝箱，含公开 `lootTable` 各档概率、`cooldownSeconds, dailyLimit, openedToday, remainingToday, lastOpenedAt, nextAvailableAt`；`Cache-Control: no-store` | 用户 token + flag |
| `GET /api/chests/commitment` | `{ serverSeedHash, createdAt }`（`Cache-Control: no-store`；无承诺时生成，不轮换） | 用户 token + flag |
| `POST /api/chests/:code/open` | 严格 `{ idempotencyKey, commitmentHash?, clientSeed? }` → `ChestOpenResponse = { opening: ChestOpeningItem, chest: ChestPoolItem, points, nextCommitment, replayed }` | 用户 token + flag |
| `GET /api/admin/chests` | `AdminChestsResponse = { items: AdminChestPoolItem[] }`（含停用池、公开概率表、`openingCount, updatedAt`） | 全部管理员 + flag |
| `PATCH /api/admin/chests/:code` | 严格 `{ enabled?, cooldownSeconds?(0–604800), dailyLimit?(1–100), lootTable? }`（至少一项；`lootTable` 全量替换并校验合计 100%）→ `{ chest }`；写审计 `admin.chest.updated`（before/after 含概率表） | super_admin/operator（viewer 403 审计 `admin.chest.write_denied`） |

`ChestOpeningItem = { id, poolCode, lootCode, reward:{ lootCode, kind, amount, cosmeticCode, granted }, serverSeed, serverSeedHash, clientSeed, nonce, roll, idempotencyKey, createdAt }`。
种子宝箱（`chest_pools`，默认 `enabled=false`）：`explore_basic`（冷却 3600s、日限 3；hp 2 55% / xp 5 30% / `badge_first_challenge` 10% / `frame_bronze` 5%，nameKey `chests.explore_basic.name`/`.description`，档位 nameKey `chests.loot.*`）、`explore_frame`（冷却 86400s、日限 1；hp 3 50% / xp 8 30% / `frame_silver` 20%）。

### 4. Agent 02 交接要点（M4-F08）

- 三个功能均先读 `GET /api/features`：`v10.team_challenge` / `v10.hash_stages` / `v10.explore_chest` 为 `false` 时不渲染入口且不发业务请求；开启后仍可能全部 403 `FEATURE_DISABLED`，按错误码统一提示。
- 团队页：`GET /api/teams/me` 先展示「未组队」或队伍/成员/挑战进度；建队/加入/离开/领取后刷新本页数据；队名前端同样做 1–32 字提示与敏感词错误映射；不展示队员 `telegramId`（接口也不返回）。
- 闯关页：`GET /api/stages` 展示 5 关进度、`unlocked`/`cleared`/`claimed` 与 `playsRemainingToday`；挑战直接 `POST /api/stages/:no/play`（无需先取承诺，可带 `idempotencyKey` 重试复用）；结果页可用 `play` 中 `serverSeed/serverSeedHash/clientSeed/nonce/roll/outcome/hit` 离线复算并调用 `/verify` 展示；前关未通关的 `403 STAGE_LOCKED` 要在 UI 置灰并提示。
- 宝箱页：**必须完整展示公开概率表**（`lootTable[].probability` 合计 100%）与「免费开箱、无付费入口、不可交易/兑现」说明；先 `GET /api/chests` 取 `commitment.serverSeedHash` 与各宝箱状态；开箱成功后用 `nextCommitment` 更新承诺并展示 `opening.reward`、冷却倒计时（`nextAvailableAt`）和 `remainingToday`；`409 CHEST_COOLDOWN` / `CHEST_DAILY_LIMIT_REACHED` / `COMMITMENT_MISMATCH`（重新 GET 后再开）分别提示；请求体与 `idempotencyKey` 在不确定响应时原样重试。无任何购买/付费开箱按钮或字段。
- 新增错误码文案已写入 web `zh/en` 与 admin 字典；新增内容 i18n key 需 Agent 02 补充：`teamChallenges.team_rounds_10.*`、`teamChallenges.team_rounds_30.*`、`stages.stage_01_parity_even.*` … `stages.stage_05_flip_heads.*`（`.name` / `.description` / `.rule`）、`chests.explore_basic.*`、`chests.explore_frame.*`、`chests.loot.*`；后台功能开关页已补 3 个新 flag 名称。
- 与 M4_SPEC 草案差异（如实记录）：迁移编号顺延 `0015_v10_team_stages_chest.sql`；flag 采用任务约定的 `v10.team_challenge` / `v10.hash_stages` / `v10.explore_chest`（草案写作 `v10.games.team` 等）；管理端同样受 flag 门禁；团队周期固定 `lifetime`（按成员入队后累计 `game_rounds`）；闯关新增 `GET /api/stages/plays/:id/verify`，`stage_definitions` 追加 `rules_version/name_key/description_key/enabled/created_at`，`user_stage_plays` 只追加；宝箱新增 `chest_commitments` 表与 `GET /api/chests/commitment`，概率表用 1–100 整数百分比（合计严格 100%），未新增 `game_modules/game_rule_versions` 种子（B15 不走通用游戏 play 流程）。

## V1.0 第四批后端（M4-B17，客服中心多轮工单，未部署）

> 受 `v10.support` 门禁（`0016_v10_support_tickets.sql` 种子默认 `enabled=false`、`requires_approval=false`）。与 B13–B15 一致：**flag 关闭时用户端与管理端全部客服接口均返回 `403 FEATURE_DISABLED`**；用户接口需用户 token，管理端需独立管理员 token，未登录/跨身份 `401`。仅免费站内客服与满意度评价：无支付/充值/提现/可交易字段或文案，不要求上传证件/银行卡。DTO、路径、错误码以 `packages/shared-types/src/index.ts` 为准。

### 新增错误码

| code | 典型 HTTP | 含义 / 前端处理 |
| --- | --- | --- |
| TICKET_NOT_FOUND | 404 | 客服工单不存在或非本人（不泄露他人是否存在） |
| TICKET_CLOSED | 409 | 工单已关闭，用户/客服均不可继续追加消息 |

复用既有错误码：`FEATURE_DISABLED` / `VALIDATION_ERROR` / `RATE_LIMITED` / `ADMIN_FORBIDDEN` / `FORBIDDEN` / `UNAUTHORIZED`。

### 数据与状态

- 演进自 V0.5 `feedback_tickets`：新增 `assigned_admin_id`（FK `admins`，可空）、`priority`（`low | normal | high`，默认 `normal`）、`category`（`general | account | invite | points | game | other`，默认 `general`）、`rating`（1–5 整数，可空）；`status` 沿用 `open | replied | closed`。
- 新增 `ticket_messages`（`id, ticket_id FK feedback_tickets, sender_type ∈ user|admin|system, sender_id uuid, body` 纯文本 1–1000 字，`created_at`）；索引 `(ticket_id, created_at ASC, id ASC)`。迁移对历史 `feedback_tickets.body` 与 `feedback_replies` 做幂等回填。
- 工单创建时同步写入首条 `ticket_messages`（`sender_type='user'`）；用户追问会把 `replied` 状态重开为 `open`；`closed` 工单追加消息一律 `409 TICKET_CLOSED`。
- 工单创建限频：同一用户近 1 小时最多 5 条（超限 `429 RATE_LIMITED`）。正文按纯文本存储与返回，不解析 HTML（前端须纯文本渲染）。

### 接口

| 方法与路径 | 请求 / 响应 | 权限 |
| --- | --- | --- |
| `GET /api/support/faq` | `SupportFaqResponse = { items: SupportFaqItem[] }`（静态 4 条：`code, questionKey, answerKey`，key 前缀 `support.faq.*`） | 用户 token + flag |
| `GET /api/support/tickets` | `SupportTicketsResponse = { items: SupportTicketItem[] }`（仅本人，按 `createdAt DESC, id DESC` 最多 100 条；草案未列，本批补充以便列表页） | 用户 token + flag |
| `POST /api/support/tickets` | 严格 `{ body: string(1–1000), category?: 枚举 }` → `201 { ticket: SupportTicketItem }`（`status='open'`、`priority='normal'`、`rating=null`、含首条消息） | 用户 token + flag |
| `GET /api/support/tickets/:id` | `{ ticket: SupportTicketItem }`；非本人/不存在 `404 TICKET_NOT_FOUND`；非法 uuid `400 VALIDATION_ERROR` | 用户 token + flag |
| `POST /api/support/tickets/:id/messages` | 严格 `{ body: string(1–1000) }` → `201 { ticket, message: SupportTicketMessageItem }`；非本人 `404`；已关闭 `409 TICKET_CLOSED` | 用户 token + flag |
| `POST /api/support/tickets/:id/rate` | 严格 `{ rating: integer 1–5 }` → `200 { ticket }`；非本人 `404`；可更新已有评分，任何状态均可评价 | 用户 token + flag |
| `GET /api/admin/support/tickets` | 查询 `status? / priority? / category? / assignedAdminId?(uuid) / page(默认1) / pageSize(1–100,默认20)` → `AdminSupportTicketsResponse = { items: AdminSupportTicketItem[], page, pageSize, total }`；含 `userId, userDisplayName`，**不含 telegramId** | 全部管理员 + flag |
| `POST /api/admin/support/tickets/:id/reply` | 严格 `{ body: string(1–1000) }` → `200 { ticket }`；写入 `sender_type='admin'` 消息、工单置 `replied`、写 `support_reply` 站内通知（支持类，豁免 `notify_opt_in`）、审计 `admin.support.replied`（不复制正文）；未知 `404 TICKET_NOT_FOUND`；已关闭 `409 TICKET_CLOSED` | super_admin/operator + flag（viewer 先审计 `admin.support.write_denied` 再 `403 ADMIN_FORBIDDEN`） |
| `PATCH /api/admin/support/tickets/:id` | 严格 `{ status?, priority?, category?, assignedAdminId?(uuid|null) }`（至少一项）→ `200 { ticket }`；`assignedAdminId` 非空须为已有管理员（否则 `400 VALIDATION_ERROR`）；审计 `admin.support.updated`（before/after，不含正文）；未知 `404 TICKET_NOT_FOUND` | super_admin/operator + flag（viewer 同上拒绝审计） |

`SupportTicketItem = { id, body, status, category, priority, assignedAdminId, rating, createdAt, updatedAt, messages[] }`；`SupportTicketMessageItem = { id, ticketId, senderType, senderId, body, createdAt }`；`AdminSupportTicketItem = SupportTicketItem & { userId, userDisplayName }`。

### Agent 02 交接要点（M4-F10 待做）

- 需用户/后台页面：Mini App 客服多轮工单 + FAQ（`GET /api/support/faq`、`/api/support/tickets*`），后台客服工作台（列表筛选/详情/多轮回复/状态优先级分类分派）与风控告警页（M4-B18 待做）。
- 所有正文按纯文本渲染（防 XSS），不解析 HTML；`viewer` 只读；中英 `support.faq.*` 已写入 web 字典，新页面 key 需按 `zh/en` 对齐补齐。
- 与草案差异（如实记录）：迁移编号顺延 `0016_v10_support_tickets.sql`（草案 `0007_v10_governance_monetization.sql`）；新增 `GET /api/support/tickets` 本人列表与 `category` 列；FAQ 需用户 token + flag；评价不限工单状态且可更新。

## V1.0 第五批后端（M4-B18，风控审计，未部署）

> 受 `v10.risk` 门禁（`0017_v10_risk_audit.sql` 种子默认 `enabled=false`、`requires_approval=false`）。flag 关闭时全部风控管理接口返回 `403 FEATURE_DISABLED`；需管理员 token（用户 token/未登录 `401`）。**默认仅告警不自动封禁**：种子规则 `action` 均为 `alert_only`，检测与处置不会修改用户 `status`。无支付/充值/可交易字段；evidence 不存完整 IP 等多余指纹。

### 新增错误码

| code | 典型 HTTP | 含义 |
| --- | --- | --- |
| RISK_RULE_NOT_FOUND | 404 | 风控规则不存在 |
| RISK_ALERT_NOT_FOUND | 404 | 风控告警不存在 |

### 规则、告警与检测

- `risk_rules`（`code PK`、`threshold_json`、`severity ∈ low|medium|high`、`action ∈ alert_only|flag_review`、`enabled`、`updated_at`）种子 4 条均 `enabled=true`、`action='alert_only'`：`high_frequency_invite`（`{maxEvents:10, windowMinutes:60}`，high）、`invite_rejected_burst`（`{maxEvents:5, windowMinutes:10}`，medium）、`puzzle_abuse`（`{maxFailedAttempts:10, windowMinutes:60}`，medium）、`admin_write_denied_burst`（`{maxDenied:5, windowMinutes:10}`，low）。种子 `enabled=true` 仅在 `v10.risk` 开启后生效。
- `risk_alerts`（`id`、`user_id` 可空 FK users、`rule_code` FK risk_rules、`severity`、`evidence_json`、`status ∈ open|confirmed|dismissed`、`handled_by` 可空 FK admins、`handled_at` 可空、`created_at`）；CHECK 保证 `open` 时 `handled_by/handled_at` 为空，处置后必填。
- 检测（`scanRiskAlerts`，惰性触发：`GET /api/admin/risk/alerts` 读取前自动扫描一次；`POST /api/admin/risk/scan` 显式扫描）只读真实事实表：`invite_events`（`invite_bound` 按 `inviter_id` 计数、`bind_rejected` 按 `user_id` 计数）、`user_puzzle_attempts`（`solved=false` 按 `user_id` 计数）、`audit_logs`（`actor_type='admin'` 且 `action LIKE '%write_denied'` 按 `actor_id` 计数）；达到阈值且时间窗内同规则同对象尚无告警时插入一条 `open` 告警（幂等去重，不重复插入）；不写任何用户数据。
- 告警 discovery 在 `GET` 列表中发生会写入新告警行（仅风控告警，不触碰业务数据）；测试与运维也可调用 `POST /api/admin/risk/scan`。

### 接口

| 方法与路径 | 请求 / 响应 | 权限 |
| --- | --- | --- |
| `GET /api/admin/risk/rules` | `AdminRiskRulesResponse = { items: RiskRuleItem[] }`（按 `code` 升序；`RiskRuleItem = { code, threshold, severity, action, enabled, updatedAt }`） | 全部管理员 + flag |
| `PATCH /api/admin/risk/rules/:code` | 严格 `{ enabled: boolean }` → `{ rule: RiskRuleItem }`；未知 `404 RISK_RULE_NOT_FOUND`；审计 `admin.risk.rule_updated`（before/after） | 仅 `super_admin` + flag（operator/viewer 先写 `admin.risk.write_denied` 审计再 `403 ADMIN_FORBIDDEN`） |
| `GET /api/admin/risk/alerts` | 查询 `status? / severity? / page(默认1) / pageSize(1–100,默认20)` → `AdminRiskAlertsResponse = { items: RiskAlertItem[], page, pageSize, total }`；`RiskAlertItem = { id, userId, ruleCode, severity, evidence, status, handledBy, handledAt, createdAt }`；读取前惰性扫描 | 全部管理员 + flag |
| `PATCH /api/admin/risk/alerts/:id` | 严格 `{ status: 'confirmed' \| 'dismissed', note?: string(≤200) }` → `{ alert: RiskAlertItem }`（写 `handled_by/handled_at`）；审计 `admin.risk.alert_updated`（before/after + ruleCode/severity/note，不复制 evidence）；非法 uuid `400 VALIDATION_ERROR`；未知 `404 RISK_ALERT_NOT_FOUND` | super_admin/operator + flag（viewer 先写 `admin.risk.write_denied` 审计再 `403 ADMIN_FORBIDDEN`） |
| `POST /api/admin/risk/scan` | 空 body → `AdminRiskScanResponse = { scannedRules, createdAlerts }`；写审计 `admin.risk.scanned` | super_admin/operator + flag（viewer 拒绝并审计） |

### Agent 02 交接要点（M4-F10 后台风控告警页待做）

- 后台风控告警页：规则列表（启停仅 super_admin，未启用/已停用清晰标识）、告警列表筛选（status/severity）+分页、处置弹窗填写可选原因并二次确认（确认/误报），纯文本展示 evidence，`viewer` 只读；中英 key 对齐。
- 与草案差异（如实记录）：迁移编号顺延 `0017_v10_risk_audit.sql`（草案 `0007`）；PATCH 规则只接受 `{ enabled }`；新增 `POST /api/admin/risk/scan` 显式扫描；`GET alerts` 惰性扫描；PATCH 告警支持可选 `note` 写入审计。

## V1.0 第六批后端（M4-B19，DSH 只读监控，未部署）

> 受 `v10.dsh_status` 门禁（`0018_v10_dsh_status.sql` 仅种子 flag：默认 `enabled=false`、`requires_approval=false`；无需新表）。需配置环境变量 `DSH_READONLY_TOKEN`（留空则任何请求均 401）。**零 PII / 零密钥 / 零 pending seed / 零写操作**；`GET /api/status` 保持向后兼容并新增两个可选聚合字段。

### 新增错误码

| code | 典型 HTTP | 含义 |
| --- | --- | --- |
| DSH_UNAUTHORIZED | 401 | 未携带 `Authorization: Bearer <DSH_READONLY_TOKEN>`、token 错误或服务端未配置 `DSH_READONLY_TOKEN`（恒定时间比较） |
| DSH_DISABLED | 403 | 凭据正确但 `v10.dsh_status` 未启用（或需批准未批准） |

### `GET /api/dsh/status`

- 鉴权顺序：先校验独立只读 token（**不是**用户/管理员会话 token；二者均 401 `DSH_UNAUTHORIZED`），再检查 `v10.dsh_status` 开关（关闭/未生效 `403 DSH_DISABLED`）。
- 豁免全局 300/min 限流，自带进程内专属限流 **60 次/分钟**（超过 `429 RATE_LIMITED`）；响应带 `Cache-Control: no-store`。
- 数据库健康检查失败或统计查询异常：`503 { status: 'degraded', database: 'error', generatedAt }`。
- 正常 `200 DshStatusResponse`：
```json
{
  "status": "ok",
  "version": "1.0.0",
  "stage": "M4 / V1.0",
  "schemaVersion": "0020_v10_game_factory.sql",
  "uptimeSeconds": 120,
  "database": { "healthy": true, "engine": "pglite", "pool": null },
  "metrics": { "windowSeconds": 300, "requestCount": 42, "p95LatencyMs": 12, "error5xxCount": 0 },
  "featureFlags": { "total": 23, "enabled": 0, "pendingApproval": 1 },
  "activity24h": { "activeUsers": 0, "newUsers": 0, "gameRounds": 0, "openRiskAlerts": 0 },
  "v11": { "seasonsActive": 0, "seasonClaims24h": 0, "streakActiveUsers24h": 0, "leaderboardOptInCount": 0 },
  "telegram": { "mode": "standby", "connected": false, "botUsername": "hashtoy_bot" },
  "generatedAt": "2026-12-31T00:00:00.000Z"
}
```
  - `schemaVersion`：`_migrations` 中最新已应用迁移文件名（无记录 `null`）。
  - `database.pool`：PostgreSQL 驱动返回 `{ totalCount, idleCount, waitingCount }`（真实 `pg.Pool` 计数）；PGlite 为 `null`。
  - `metrics`：进程内最近 300 秒真实请求滑窗（仅匿名耗时/状态码，不存 URL/IP/用户）；`p95LatencyMs` 为最近邻秩 P95（整数毫秒），`error5xxCount` 为窗口内 5xx 数。
  - `featureFlags`：`total` 为全部 flag；`enabled` 按有效启用（含审批门禁）计数；`pendingApproval` 为 `requiresApproval=true` 且无批准记录（`approvedBy/approvedAt`）的数量。
  - `activity24h`：`activeUsers` = `users.last_seen_at` 在近 24h 内的用户数；`newUsers` = 近 24h 新建用户数；`gameRounds` = 近 24h 游戏局数；`openRiskAlerts` = 当前 `risk_alerts.status='open'` 数（真实查询，无数据为 0）。
  - `v11`（V1.1 M5-B12 追加；全部为真实表匿名聚合计数，无数据返回 0，不随 `v11.*` 开关变化、只读不写库）：
    - `v11.seasonsActive`：当前生效中的 active 赛季数（`seasons.status='active'` 且 `starts_at <= now < ends_at`；唯一 active 约束下为 0/1；种子 draft 赛季不计）。
    - `v11.seasonClaims24h`：近 24h `user_season_claims.claimed_at` 记录数。
    - `v11.streakActiveUsers24h`：仍处于有效连签的用户数（Asia/Phnom_Penh 自然日：`user_streaks.last_claim_date` 为今日或昨日且 `current_streak > 0`，与 `GET /api/streak` 活跃判定一致；断签不计）。
    - `v11.leaderboardOptInCount`：已开启榜单展示的用户数（`user_privacy_settings.leaderboard_opt_in = true`）。
  - 响应不含任何 token/环境变量密钥/`telegramId`/用户 ID/`serverSeed`/pending seed/密码哈希。

#### 响应字段白名单（DSH 监控台仅可依赖以下字段）

| 路径 | 类型 | 说明 |
| --- | --- | --- |
| `status` | `'ok'` | 正常；降级为 `503` 的 `{ status:'degraded', database:'error', generatedAt }` |
| `version` / `stage` | string | 应用版本 / 当前阶段常量（来自 shared-types） |
| `schemaVersion` | string \| null | `_migrations` 最新已应用迁移文件名 |
| `uptimeSeconds` | number | 进程运行秒数 |
| `database` | `{ healthy, engine, pool }` | 引擎（pglite/postgres/unknown）与 pg.Pool 计数（PGlite 为 null） |
| `metrics` | `{ windowSeconds, requestCount, p95LatencyMs, error5xxCount }` | 近 300s 进程内匿名采样 |
| `featureFlags` | `{ total, enabled, pendingApproval }` | 开关聚合（不返回 key 列表以外的敏感内容） |
| `activity24h` | `{ activeUsers, newUsers, gameRounds, openRiskAlerts }` | 24h 真实计数 |
| `v11` | `{ seasonsActive, seasonClaims24h, streakActiveUsers24h, leaderboardOptInCount }` | V1.1 真实聚合计数（恰好 4 键，均为非负整数） |
| `telegram` | `{ mode, connected, botUsername }` | 模式与公开 bot 用户名（不含 token） |
| `generatedAt` | string | ISO 8601 生成时间 |

  白名单之外不得新增用户级字段（`userId`/`telegramId`/`username`/`nickname`/名字等一律禁止）；`v11` 节点字段名固定为上述 4 个，新增指标须同步更新本节与测试。

#### 慢查询日志（M5-B12）

- 复用现有 Fastify pino 日志（`request.log`），无新依赖；阈值由环境变量 `SLOW_QUERY_LOG_MS` 控制（默认 `200`，范围 `0–60000`，`0` 表示记录全部查询）。
- 涉及逻辑查询名：`dsh.flag_gate`、`dsh.schema_version`、`dsh.feature_flags`、`dsh.activity24h`、`dsh.v11_metrics`。
- 超过阈值写 `warn` 级结构化日志：`{ event: 'slow_query', query, durationMs, thresholdMs }`，消息 `slow query detected`；仅记录逻辑名与耗时，不记录 SQL 文本、参数、URL、IP、token 或用户标识。
- `GET /api/status` 兼容补充（不删改旧字段）：`schemaVersion`（同上，可空）、`featureFlagsEnabled`（有效启用 flag 数）。注意 M4_SPEC 3.5 草案写作 `featureFlagsEnabledCount`，实现采用 6.13 的 `featureFlagsEnabled`。

### 交接要点

- 无前端/后台页面任务；DSH 监控台按上述响应解析。部署前须设置 `DSH_READONLY_TOKEN` 并仅在需要时开启 `v10.dsh_status`（不会自动开启）。错误码与 admin 开关名称已同步（web zh/en、admin 字典、`name_v10_dsh_status`）。
- 与草案差异（如实记录）：迁移编号 `0018_v10_dsh_status.sql`（仅 flag 种子，无新表）；服务端未配置 `DSH_READONLY_TOKEN` 时按 401 处理（不存在可用凭据）；先 token 后 flag 校验。
- V1.1 M5-B12 扩展（如实记录）：新增 `v11` 嵌套对象承载 `v11.seasonsActive` / `v11.seasonClaims24h` / `v11.streakActiveUsers24h` / `v11.leaderboardOptInCount`（JSON 字段为 `v11.<name>`），既有字段与 `401/403/200/503/429` 语义不变；无新增迁移、无新 flag；`DshStatusResponse` 在 `packages/shared-types` 追加 `v11: DshV11Metrics`。

## V1.0 第七批后端（M4-B22，安全与性能加固，未部署）

> 无新业务表/无新 flag（迁移 `0019_perf_indexes.sql` 仅补索引）。本批只加固既有接口，不改既有成功响应必填字段。

### 游标分页（可选方案）

- `GET /api/games/history` 与 `GET /api/admin/games/rounds` 新增可选查询参数 `cursor`（不透明字符串，≤512；按 `(created_at, id)` 排序键）：传入时按 `(created_at, id)` 严格小于游标继续向后翻页，忽略 `page` 偏移；`seq` 不稳定场景下不重复/不漂移。
- 响应在既有 `Paginated<T>` 基础上增加 `nextCursor: string | null`：`cursor` 模式最后一页为 `null`；offset 模式若 `page * pageSize < total` 也返回由本页末行编码的游标，便于从任意页切换为游标模式。
- 非法/篡改游标返回 `400 VALIDATION_ERROR`；既有 `page/pageSize/game` 参数与字段保持兼容。

### 路由分级限流（在 `RATE_LIMIT_ENABLED=true` 时生效）

| 路由 | 限制 | 计数键 |
| --- | --- | --- |
| `POST /api/admin/login` | 10 次/分钟 | IP |
| `POST /api/auth/telegram`、`POST /api/auth/dev` | 30 次/分钟 | IP |
| `POST /api/games/:code/play` | 120 次/分钟 | 已认证用户（`req.auth` 用户 ID），否则 IP |
| `POST /api/puzzles/:id/submit` | 30 次/分钟 | 已认证用户，否则 IP |
| `POST /api/stages/:no/play` | 120 次/分钟 | 已认证用户，否则 IP |
| `POST /api/chests/:code/open` | 120 次/分钟 | 已认证用户，否则 IP |
| `POST /api/duels` | 60 次/分钟 | 已认证用户，否则 IP |
| `POST /api/teams` | 30 次/分钟 | 已认证用户，否则 IP |
| `POST /api/ads/events` | 60 次/分钟 | 已认证用户，否则 IP |

按用户限流的路由（本表及后续章节中「按已认证用户」的全部路由）在鉴权与开关门禁之后计数；这些请求同时计入全局 300 次/分钟/IP，未登录或 token 无效的请求也受此限制。

全局 300 次/分钟/IP 保持；`/api/status`、`/api/health` 继续豁免；`/api/dsh/status` 豁免全局并自带 60 次/分钟。超限返回 `429 RATE_LIMITED` + `Retry-After`（Fastify 限流响应）。

### CSP（helmet 收口）

- 所有响应（含 API 与同源静态 HTML）带 `Content-Security-Policy`：`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self' https://web.telegram.org https://*.telegram.org`；不启用 `upgrade-insecure-requests`（兼容本地 http 与隧道 http 调试）。
- 仅允许同源脚本（`apps/web/index.html` 已自托管 `/telegram-web-app.js`），无 `unsafe-eval`。

### 会话清理与验证补强

- 清理 CLI：`pnpm sessions:cleanup`（`apps/api/src/cli/cleanup-sessions.ts`；可用 `SESSION_REVOKED_RETENTION_DAYS` 0–3650 默认 7）；删除 `expires_at < now()` 的过期会话与 `revoked_at` 超过保留期的已吊销会话，不触碰用户/积分等业务数据，可重复执行。
- `GET /api/games/rounds/:id/verify` 与 `GET /api/games/racing/rounds/:id/trace` 篡改 `serverSeedHash/serverSeed/roll/hit/clientSeed` 的 `false` 分支已由 `tests/v10-verify-tamper.test.ts` 集成覆盖（`game_rounds` 仍由只追加触发器保护）。
- 压测脚本：`pnpm perf:check`（`scripts/b22-load-check.ts`，默认内存 PGlite `/api/health` 与 `/api/status` 各 100 并发；支持 `BASE_URL` 指向隔离实例）。

## V1.0 第八批后端（M4-B16，游戏工厂配置器，未部署）

> 受 `v10.factory` 门禁（`0020_v10_game_factory.sql` 种子默认 `enabled=false`、`requires_approval=false`）。全部管理端接口需管理员 token（用户 token/未登录 `401`）且受 flag 门禁（关闭 `403 FEATURE_DISABLED`）。**仅白名单结构化模板参数，无任意脚本执行、无赔率/投注/资金字段**。新增错误码：`FACTORY_CONFIG_INVALID`(400)、`FACTORY_MODULE_EXISTS`(409)；复用 `NOT_FOUND`(404)、`ADMIN_FORBIDDEN`(403)、`FEATURE_DISABLED`(403)。

### 草稿模型

- `game_factory_drafts`：`id` uuid PK、`game_code`（`^[a-z][a-z0-9_]{2,31}$`）、`template_type ∈ mod_bucket|range_split|wheel_sector|coin_flip`、`params_json`（object）、`status ∈ draft|validated|published|archived`、`created_by`/`approved_by`（FK admins）、`created_at`/`updated_at`；索引 `(status, created_at DESC)`、`(game_code)`。
- 白名单模板参数（全部 `.strict()` 拒绝多余字段；任何键/值不得含 `<`、`>`、`javascript:`、`__proto__`/`prototype`/`constructor` 等脚本/原型链内容；选项为 `^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$` 唯一令牌）：
  - `mod_bucket`：`{ modulus: int 2–16, options: string[]（长度=modulus） , nameKey?, summaryKey?, sortOrder? 0–9999, version? 1–1000000 }`
  - `range_split`：`{ boundaries: int[]（1–9999 严格递增，1–15 个）, options: string[]（长度=boundaries+1） , 公共可选字段 }`
  - `wheel_sector`：`{ sectors: string[]（2–16 个） , 公共可选字段 }`
  - `coin_flip`：`{ options: [string, string]（2 个唯一令牌） , 公共可选字段 }`
  - 公共可选 `nameKey/summaryKey` 匹配 `^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$`。
- 校验语义：zod strict + 数量/唯一/递增/等分检查 + 1000 样本边界模拟 + 0–9999 全量可达性覆盖（任一 option 不可达即拒绝）；任何不合法返回 `400 FACTORY_CONFIG_INVALID`（Fastify secure-json-parse 对含 `__proto__` 的 JSON 请求在路由前以 `400 BAD_REQUEST` 拒绝）。
- 发布：仅 `super_admin`；要求草稿状态为 `validated`（先校验后发布，未校验 `400 FACTORY_CONFIG_INVALID`）；目标 `game_modules.code` 不存在（已存在 `409 FACTORY_MODULE_EXISTS`）；事务内插入 `game_modules`（`enabled=false`、`rules_version=params.version??1`、`sort_order=params.sortOrder??100`、`name=params.nameKey??gameCode`）与 `game_rule_versions` 不可变快照（`{ derivation:'hmac-sha256-first8-mod10000-v1', templateType, options, summaryKey, nameKey, templateParams }`，受既有 `game_history_immutable` 触发器保护），草稿置 `published` 并记 `approved_by`。新模块默认停用且未进入引擎 `GAME_CODES` 白名单前不会出现在 `/api/games` 大厅（避免历史/现网复算受影响）。

### 接口

| 方法与路径 | 请求 / 响应 | 权限 |
| --- | --- | --- |
| `GET /api/admin/factory/drafts` | `AdminGameFactoryDraftsResponse = { items: AdminGameFactoryDraftItem[] }`（按 `createdAt DESC, id DESC`） | 全部管理员 + flag |
| `POST /api/admin/factory/drafts` | 严格 `{ gameCode, templateType, params }` → `201 { draft: AdminGameFactoryDraftItem }`（`status='draft'`）；非法配置 `400 FACTORY_CONFIG_INVALID`；审计 `admin.factory.draft_created` | super_admin/operator + flag（viewer 先审计 `admin.factory.write_denied` 再 `403 ADMIN_FORBIDDEN`） |
| `POST /api/admin/factory/drafts/:id/validate` | 空 body → `200 { draft }`（`status='validated'`，写 `admin.factory.draft_validated` 含 `simulationSamples:1000`）；未知/非法 uuid `404 NOT_FOUND`/`400 VALIDATION_ERROR`；已发布/归档 `409 FACTORY_CONFIG_INVALID` | super_admin/operator + flag（viewer 拒绝审计） |
| `POST /api/admin/factory/drafts/:id/publish` | 空 body → `200 { draft, module: FactoryPublishedModule }`（`{ code, name, enabled:false, rulesVersion, sortOrder }`）；仅 super_admin（operator/viewer 先审计 `admin.factory.write_denied` meta.action='publish' 再 `403 ADMIN_FORBIDDEN`）；审计 `admin.factory.published` | 仅 super_admin + flag |

### Agent 02 交接（M4-F09 已随本批完成）

- 后台 `/admin/factory`（`FactoryPage.tsx`，`v10.factory` 门禁、导航按 flag 显隐）：结构化表单（无脚本/textarea 输入）创建草稿、校验、super_admin 二次确认发布并展示已发布模块；viewer 只读。
- 与草案差异（如实记录）：迁移编号顺延 `0020_v10_game_factory.sql`（草案 `0006`）；发布创建新 `game_modules` 行（默认停用）而非激活已有游戏，`FACTORY_MODULE_EXISTS` 对应目标模块已存在；新增 `admin.factory.draft_created/draft_validated/published/write_denied` 审计动作。

## V1.1 / M5 第一批后端（M5-B01–B04：共用基础 + 免费赛季 + 7 日连签，未部署，flag 默认关闭）

> 规格：`docs/M5_SPEC.md` §4–§6；迁移：`database/migrations/0021_v11_retention.sql`。
> 本批实现 **M5-B01..B04**（另含 M5-B10 后台赛季管理接口，供 M5-F01 / 后台赛季页使用）；M5.2 / M5.3 的接口路径与 DTO 已写入 `shared-types` 作为契约底座，但路由尚未实现（受对应 flag，后续切片补齐）。
> 全部新接口受 `v11.*` 功能开关控制（默认 `enabled=false`，`requires_approval=false`）；关闭时返回 `403 FEATURE_DISABLED`（鉴权先于 flag 守卫，未登录仍 `401 UNAUTHORIZED`）。

### 新增错误码（已并入 `ERROR_CODES` 与 web zh/en / admin 中文文案）

| 错误码 | HTTP | 场景 |
| --- | --- | --- |
| `SEASON_NOT_FOUND` | 404 | 赛季 code / id 不存在 |
| `SEASON_ENDED` | 403 | 赛季未开始或已结束（含 draft / upcoming / 已过 ends_at / 已 ended），禁止领取 |
| `SEASON_OVERLAP` | 409 | 发布赛季时已存在其他 active 赛季（同一时间最多 1 个 active） |
| `SEASON_TASK_NOT_FOUND` | 404 | 赛季任务 code 不存在 |
| `SEASON_TASK_NOT_COMPLETED` | 409 | 进度未达 target 时领取 |
| `SEASON_ALREADY_CLAIMED` | 409 | 重复领取（含并发落败请求） |
| `SEASON_ALREADY_EXISTS` | 409 | 后台创建时赛季 code 重复 |
| `SEASON_INVALID_STATE` | 409 | 后台对非 draft 编辑、重复发布、对非 active 结束等状态冲突 |
| `LEADERBOARD_SCOPE_INVALID` | 400 | （M5-B05 预留）scope 非 `friends`/`team` |
| `PRIVACY_UPDATE_INVALID` | 400 | （M5-B06 预留）隐私设置非法/多余字段 |
| `FEATURED_UNAVAILABLE` | 404 | （M5-B07 预留）今日无可用精选玩法 |

### 新增常量与 DTO（`@hash-play/shared-types`）

- 常量：`V11_FEATURE_FLAGS`（6 个）、`SEASON_STATUSES`、`SEASON_EFFECTIVE_STATUSES`、`SEASON_METRICS`、`SEASON_LIMITS`（任务 1–10；target 1–100；rewardHp 1–20；rewardXp 1–40；时长 3–60 天）、`SEASON_CODE_REGEX`、`SEASON_TASK_CODE_REGEX`、`STREAK_CYCLE_DAYS=7`、`STREAK_BONUS={day:7,hp:3,xp:6}`、`LEADERBOARD_SCOPES`、`FEATURED_BONUS={hp:1,xp:2}`、`NOTIFICATION_PREF_CATEGORIES`。
- 赛季：`SeasonBase` / `SeasonItem` / `SeasonTaskItem` / `SeasonCurrentResponse` / `SeasonsMeResponse` / `ClaimSeasonRequest` / `ClaimSeasonResponse`；管理端 `AdminSeasonTaskItem` / `AdminSeasonStats` / `AdminSeasonItem` / `AdminSeasonsResponse` / `AdminSeasonResponse` / `AdminSeasonTaskInput` / `CreateAdminSeasonRequest` / `UpdateAdminSeasonRequest`。
- 连签：`StreakStatusResponse`、`DailySigninStreakInfo`；`ClaimTaskResponse` 新增可选 `streak?: DailySigninStreakInfo`（仅 `v11.streak` 开启且领取 `daily_signin` 时出现）。
- 后续切片契约底座（类型已导出）：`PrivacySettingsResponse` / `UpdatePrivacyRequest`、`LeaderboardItem` / `LeaderboardMe` / `LeaderboardResponse`、`FeaturedTodayResponse`、`CollectionResponse`（含 `CollectionAchievementItem` / `CollectionCosmeticItem`）、`NotificationPrefsResponse` / `UpdateNotificationPrefsRequest`。

公共字段口径：
- `effectiveStatus`：`upcoming | active | ended`。`draft` → `upcoming`；`status=active` 且 `now < startsAt` → `upcoming`；`now >= endsAt` → `ended`；否则 `active`（只有 `effectiveStatus='active'` 可领取）。
- 时间：`startsAt`/`endsAt` 为 ISO 8601 UTC 字符串；时间口径统一 `Asia/Phnom_Penh`（UTC+7，自然日 00:00 切日）；响应 `timezone: 'Asia/Phnom_Penh'`。
- 进度上限：`SeasonTaskItem.progress` 为真实事实派生值并截断到 `[0, target]`；`completed = 原始进度 >= target`；`claimable = effectiveStatus==='active' && completed && !claimed`。**不返回任何扣费/解锁/概率字段**。

### 免费赛季接口（`v11.seasons`）

| 方法与路径 | 请求 / 响应 | 说明 |
| --- | --- | --- |
| `GET /api/seasons/current` | `SeasonCurrentResponse = { season: SeasonItem \| null; tasks: SeasonTaskItem[]; serverTime: string }`；`cache-control: no-store` | 当前 `active` 赛季优先，否则最近 `ended` 赛季；`draft` 对用户不可见；无可见赛季返回 `{ season: null, tasks: [], serverTime }`。`season.claimed*` 为当前用户已领合计 |
| `GET /api/seasons/me` | `SeasonsMeResponse = { items: SeasonItem[]; totals: { claimedCount, claimedHp, claimedXp } }`；`no-store` | 我参与过（有领取记录，或赛季窗口内任一任务真实进度 > 0）的已发布赛季摘要（`startsAt DESC`）与合计；`draft` 不出现；未参与时 `{ items: [], totals: {0,0,0} }` |
| `POST /api/seasons/:code/claim` | body 严格 `{ taskCode }`（`^[a-z0-9_]{2,64}$`）→ `ClaimSeasonResponse = { season: SeasonItem, task: SeasonTaskItem, points: PointsMeResponse, granted: { hp, xp } }` | 需用户 token + flag；限流 `seasonClaim` 60/min（按已认证用户）。事务内：锁 `users` 行 → 校验赛季/窗口/任务/已领/进度 → 只追加 `user_season_claims` → 写幂等账本 `season:<season_code>:<task_code>:<uid>:HP\|XP`（reason `season_reward`，refType `season_task`，refId `<season_code>:<task_code>`）。重复领取 `409 SEASON_ALREADY_CLAIMED`；未达标 `409 SEASON_TASK_NOT_COMPLETED`；窗口外/未发布/已结束 `403 SEASON_ENDED`；未知赛季 `404 SEASON_NOT_FOUND`；未知任务 `404 SEASON_TASK_NOT_FOUND`；非法参数/多余字段 `400 VALIDATION_ERROR` |

进度派生口径（只读真实事实表，窗口 `[starts_at, ends_at)`，不落计数器）：

| metric | 事实来源 |
| --- | --- |
| `game_rounds` | `game_rounds` 中本人赛季窗口内已结算局数 |
| `daily_signin` | `user_task_progress` 中 `task_code='daily_signin'` 且 `claimed_at` 在窗口内的 `period_key` 去重天数 |
| `puzzle_solved` | `user_puzzle_attempts` 中本人 `solved=true` 且窗口内记录数 |
| `duel_revealed` | `point_ledger` 中本人 `reason='duel_participation' AND currency='HP'` 且窗口内记录数（揭示且有参与奖励） |
| `explore_activity` | 窗口内 `team_challenge_claims`（`claimed_at`）+ `user_stage_plays`（`created_at`）+ `user_chest_openings`（`created_at`）记录数之和 |

示例（`GET /api/seasons/current`）：

```json
{
  "season": {
    "id": "…", "code": "v11_m5_main", "name": "主测试赛季",
    "status": "active", "effectiveStatus": "active",
    "startsAt": "2026-12-22T04:00:00.000Z", "endsAt": "2027-01-05T04:00:00.000Z",
    "timezone": "Asia/Phnom_Penh", "taskCount": 7,
    "claimedCount": 1, "claimedHp": 3, "claimedXp": 6
  },
  "tasks": [
    {
      "code": "s_play_5", "metric": "game_rounds", "target": 5,
      "rewardHp": 3, "rewardXp": 6, "sortOrder": 10,
      "progress": 5, "completed": true, "claimable": false,
      "claimed": true, "claimedAt": "2027-01-01T04:00:00.000Z"
    }
  ],
  "serverTime": "2027-01-01T04:00:00.000Z"
}
```

### 7 日连签接口（`v11.streak`）

| 方法与路径 | 请求 / 响应 | 说明 |
| --- | --- | --- |
| `GET /api/streak` | `StreakStatusResponse = { currentStreak, longestStreak, cycleDay, claimedToday, lastClaimDate, nextBonusDay: 7 }`；`no-store` | 需用户 token + flag；只读。`cycleDay` 取值 1–7（`currentStreak<=0` 视为下一次签到为第 1 日 → 1；`((streak-1)%7)+1`）。若 `lastClaimDate` 既非今天也非昨天（UTC+7），视为已断签：返回 `currentStreak: 0`（不写库，下次领取时落库重置为 1），`longestStreak` 保留，`lastClaimDate` 原样返回真实值 |
| `POST /api/tasks/daily_signin/claim`（既有） | 响应在 `v11.streak` 开启时增量追加 `streak: { currentStreak, cycleDay, bonusGranted, bonusHp, bonusXp }`；关闭时与 V1.0 完全一致（无 `streak` 键） | 同事务内推进 `user_streaks`（`current_streak`/`longest_streak`/`last_claim_date`）；第 7/14/21… 日额外 +3 HP / +6 XP（幂等键 `streak7:<cycle_start_date>:<uid>:HP\|XP`，`cycle_start_date` 为本周期第 1 日 UTC+7 日期，reason `streak_bonus`，refType `streak`）。`granted` 仍为基础奖励 `{ hp: 2, xp: 10 }`（不含连签额外奖励），额外奖励计入 `points` 与 `streak.bonusHp/bonusXp`（未发时 0）；`bonusGranted` 为是否实际新增入账。同日重复仍 `409 TASK_ALREADY_CLAIMED` |

### 管理端赛季管理（`v11.seasons`；对应 M5-B10，随本批落地）

RBAC：全部管理员（含 viewer）可读；写操作仅 `super_admin`/`operator`，`viewer` 先持久化 `admin.season.write_denied` 审计再 `403 ADMIN_FORBIDDEN`。成功写审计：`admin.season.created` / `admin.season.updated` / `admin.season.published` / `admin.season.ended`（meta 仅赛季结构化字段，不含 PII）。后台无修改用户积分/单局结果/账本的能力。

| 方法与路径 | 请求 / 响应 | 说明 |
| --- | --- | --- |
| `GET /api/admin/seasons?status=draft\|active\|ended&page=1&pageSize=20` | `AdminSeasonsResponse = { items: AdminSeasonItem[], page, pageSize, total }` | query `.strict()`；按 `startsAt DESC, createdAt DESC, code ASC`；`stats = { participantCount, claimCount, grantedHp, grantedXp }`（真实聚合：有领取记录的去重用户数 / 领取记录数 / 已发奖励合计） |
| `POST /api/admin/seasons` | 严格 `{ code?, name(1–64), startsAt, endsAt, tasks: AdminSeasonTaskInput[1..10] }` → `201 { season }` | ISO 8601 时间必须带时区（`Z` 或 `±HH:MM`）；时长 3–60 天；任务 `code ^[a-z0-9_]{2,64}$` 且同赛季唯一；目标/奖励在 §4.1 上限；`code` 省略时自动生成 `v11_<8hex>`；重复 code `409 SEASON_ALREADY_EXISTS`；状态固定 `draft` |
| `PATCH /api/admin/seasons/:id` | 严格 `{ name?, startsAt?, endsAt?, tasks? }`（至少 1 字段）→ `{ season }` | 仅 `draft` 可编辑（否则 `409 SEASON_INVALID_STATE`）；`tasks` 提供时整体替换；未知 id `404 SEASON_NOT_FOUND` |
| `POST /api/admin/seasons/:id/publish` | 空 body → `{ season }`（`status='active'`） | 仅 `draft` 可发布；已存在任何 `active` 赛季 → `409 SEASON_OVERLAP`（DB 唯一 active 索引兜底） |
| `POST /api/admin/seasons/:id/end` | 空 body → `{ season }`（`status='ended'`） | 仅 `active` 可结束；重复结束 `409 SEASON_INVALID_STATE` |

### 新增限流档位（`ROUTE_RATE_LIMITS`，`RATE_LIMIT_ENABLED=true` 时生效）

- `seasonClaim`：60 次/分钟（`POST /api/seasons/:code/claim`，按已认证用户）。
- M5.2/M5.3 预留：`/api/me/privacy` 30/min、`/api/me/notification-prefs` 30/min、`/api/leaderboard` 60/min（实现对应切片时加入）。

### Agent 02 交接要点（M5-F01 赛季页 / M5-F02 连签日历）

1. 开关：`useFeatureFlags()` 读取 `v11.seasons` / `v11.streak`；关闭时不渲染入口、不发业务请求，直接访问 `/season` 显示未开放说明。后端关闭统一 `403 FEATURE_DISABLED`。
2. 赛季页（`v11.seasons`）：`GET /api/seasons/current` 返回 `{ season: null, tasks: [] }` → 空态「暂无进行中的赛季」，可再读 `GET /api/seasons/me` 展示历史（已结束只读）。倒计时用 `season.endsAt - serverTime`（`endsAt` 是 UTC ISO，按 UTC+7 展示）。任务项：`progress/target`、奖励胶囊 `+rewardHp HP · +rewardXp XP`、状态由 `claimed` / `claimable` / `completed` / `effectiveStatus` 决定；按钮仅在 `claimable===true` 时可点，请求中同步锁防双击；领取 `POST /api/seasons/:code/claim` body 严格 `{ taskCode }`，成功后用响应 `points` 刷新顶部 HP/XP（并派发 `POINTS_CHANGED_EVENT`），用响应 `task`/`season` 回填该行与顶部汇总；错误码按 `errors.*` 文案（`SEASON_ALREADY_CLAIMED` 409 等）。`effectiveStatus='upcoming'` 展示「未开始」，`'ended'` 展示「已结束」且全部只读。
3. 连签（`v11.streak`）：`GET /api/streak` 返回 `{ currentStreak, longestStreak, cycleDay, claimedToday, lastClaimDate, nextBonusDay: 7 }`。日历按 `cycleDay` 渲染当前循环：`claimedToday` 为 true 时第 1..cycleDay 日为已领取（勾），`cycleDay+1..7` 为未来；`claimedToday` 为 false 且 `currentStreak>0` 时第 1..cycleDay 为已领取、下一天为「今日可领」（当 `cycleDay===7` 且未领取今日时，下一次领取开启新循环第 1 日并可获第 7 日额外奖励逻辑见下）；`currentStreak===0` 时 7 日全空、第 1 日可领。第 7 日额外奖励标注 `+3 HP · +6 XP`（`STREAK_BONUS`）。
4. 领取动作复用既有 `POST /api/tasks/daily_signin/claim`：开启 `v11.streak` 时响应新增 `streak: { currentStreak, cycleDay, bonusGranted, bonusHp, bonusXp }`（`granted` 仍只有基础 2/10；额外奖励已包含在 `points` 中）；`bonusGranted=true` 时在既有 toast 后补充展示额外奖励；断签后 `currentStreak` 回到 1 可提示「连签已重置」（如 `streak.reset`）。关闭 flag 时响应无 `streak` 字段，保持 V1.0 UI 不变。
5. i18n 底座已加入 `seasons.*` / `streak.*` / `leaderboard.*` / `featured.*` / `collection.*` / `notifyPrefs.*`（zh/en 已对齐）与 11 个新错误码文案；可按需扩展 key，但需保持 zh/en 全量对齐并避开禁词表（提现/兑换现金/充值/下注/押注/赔率/奖金/返现/返佣/投注）。
6. 后台（`/admin/seasons`，`v11.seasons`）：管理端接口已就绪（见上表），`AdminSeasonItem.tasks` 与 `stats` 为真实值；错误码 `SEASON_*` 已映射 admin `ERROR_MESSAGES`；`AUDIT_ACTION_LABELS` 已加入赛季审计动作。

## V1.1 / M5 第二批后端（M5-B05–B07：真实榜单 + 隐私设置 + 今日精选，未部署，flag 默认关闭）

> 规格：`docs/M5_SPEC.md` §4.3–§4.4；实现：`apps/api/src/services/leaderboard.ts`、`routes/leaderboard.ts`、`services/featured.ts`、`routes/featured.ts`、`services/games.ts`（`play` 内后置精选加分）。
> 本批实现 **M5-B05 / M5-B06 / M5-B07**；无新增迁移（复用 `0021_v11_retention.sql` 的 `user_privacy_settings` 与索引 `point_ledger_user_currency_created_idx (user_id, currency, created_at)`），`packages/shared-types` 无改动（DTO / `API_PATHS` / 错误码已在 M5-B02 就绪）。
> 全部受对应 `v11.*` flag 门禁（默认 `enabled=false`）；鉴权先于 flag 守卫：未登录 `401 UNAUTHORIZED`，flag 关 `403 FEATURE_DISABLED`。

### 隐私设置接口（`v11.leaderboard`）

| 方法与路径 | 请求 / 响应 | 说明 |
| --- | --- | --- |
| `GET /api/me/privacy` | `PrivacySettingsResponse = { leaderboardOptIn: boolean }`；`cache-control: no-store` | 无记录默认 `false`（不写入数据库） |
| `PATCH /api/me/privacy` | body 严格 `{ leaderboardOptIn: boolean }` → `{ leaderboardOptIn }`；`no-store` | zod `.strict()`：缺失/非布尔/多余字段一律 `400 PRIVACY_UPDATE_INVALID`（非 `VALIDATION_ERROR`）。Upsert `user_privacy_settings` 与 `audit_logs` 同事务：`actorType='user'`、`actorId=<userId>`、`action='privacy_updated'`、`targetType='user_privacy'`、`targetId=<userId>`、`meta={ leaderboardOptIn }`（不含 telegramId/username 等敏感信息）。保存后清空榜单进程内缓存 → 即时生效 |

### 榜单聚合接口（`v11.leaderboard`）

| 方法与路径 | 请求 / 响应 | 说明 |
| --- | --- | --- |
| `GET /api/leaderboard?scope=friends\|team` | `LeaderboardResponse = { scope, periodStart, periodEnd, timezone: 'Asia/Phnom_Penh', items: LeaderboardItem[], me: { rank, score, optIn }, total }`；`no-store` | 需用户 token + flag；query `.strict()` 仅 `scope`；未知/缺失/重复/多余参数 → `400 LEADERBOARD_SCOPE_INVALID`。`LeaderboardItem = { rank, userId, displayName, score, isMe }`（`userId` 为内部 UUID，不含 telegramId / username） |

口径：
- **周期**：周榜，`Asia/Phnom_Penh`（UTC+7，无夏令时）周一 00:00 至下周一 00:00，半开区间 `[periodStart, periodEnd)`；`periodStart/periodEnd` 为 UTC ISO 8601（例：`2026-12-27T17:00:00.000Z` ~ `2027-01-03T17:00:00.000Z`）。
- **分数**：本周内 `point_ledger` 中 `currency = 'XP' AND delta > 0 AND reason <> 'admin_adjust'` 的 `SUM(delta)`（无入账为 0）。
- **范围**：`friends` = `invite_bindings.inviter_id = 我` 的受邀好友 + 我；`team` = 与我在同一 `team_members.team_id` 的成员 + 我（未入队时仅我本人，`items` 仅自己）。
- **可见集合**：范围内 `user_privacy_settings.leaderboard_opt_in = true` 的用户 + 我本人（本人始终可见自己，未 opt-in 时 `me.optIn=false` 且仅出现在自己的结果中；未 opt-in 用户不进入排序集合，不影响他人名次）。
- **排序 / 并列**：`score DESC` → 本周计入该分数的最早入账时间（`MIN(created_at)`）升序 → `userId`（uuid）升序；零分用户排在最后（同分按 `userId` 升序）。
- **返回**：`items` 取排序后前 50 名（`rank` 1..N 连续）；`me = { rank, score, optIn }`，`me.rank` 即使在 50 名之外也给出真实名次；`total` 为可见集合真实人数（含本人）。
- **展示名**：`nickname` 优先，否则 `firstName + lastName`（trim 连接），均无则固定 `玩家`；**不回退 username**。
- **无奖励**：只读聚合，不发放/扣除任何 HP/XP/装饰，不写任何用户数据。
- **缓存**：60s 进程内短缓存（key = `viewerId:scope:periodStart`），只缓存已计算结果；隐私 PATCH 成功时清空全部榜单缓存。

### 今日精选接口（`v11.featured`）

| 方法与路径 | 请求 / 响应 | 说明 |
| --- | --- | --- |
| `GET /api/featured/today` | `FeaturedTodayResponse = { date, gameCode: string \| null, bonusHp: 1, bonusXp: 2, completedToday: boolean }`；`no-store` | 需用户 token + flag。`date` 为 `Asia/Phnom_Penh` 自然日 `YYYY-MM-DD`。无可用玩法时 200 返回 `gameCode: null, completedToday: false`（不返回 `FEATURED_UNAVAILABLE`，前端整卡不渲染） |

口径：
- **确定性轮换**：`sha256("featured:<date>")` 取摘要首字节对可玩玩法数取模（`index = digest[0] % n`）。可玩玩法列表 = `GAME_CODES` 引擎白名单 ∩ `game_modules.enabled = true` ∩ 对应玩法开关生效（`hash-color`→`v04.hash_color`、`lucky-wheel`→`v04.lucky_wheel`、`hash-flip`→`v04.hash_flip`、`hash-racing`→`v10.games.racing`；旧三款只看模块开关，与大厅 `isGamePlayable` 一致），按 `game_modules.sort_order ASC, code ASC` 排序。同日所有实例一致，跨日自动切换。
- **额外奖励**：当日首次完成精选玩法并结算的轮次，后置固定发放 `+1 HP / +2 XP`（`FEATURED_BONUS`）。在既有 `POST /api/games/:code/play` 事务内 `handleGameRoundCompletedTx` 之后调用 `applyFeaturedBonusTx`（`v11.featured` 开启且今日精选玩法 === 本次玩法）；幂等账本键 `featured:<date>:<uid>:HP|XP`（`reason='featured_bonus'`、`refType='featured'`、`refId=<date>`），依赖 `(user_id, idempotency_key)` 唯一约束 + 用户行锁，重复/并发仅发 1 次。
- **不改既有语义**：不触碰 `game-engine`、roll/命中/承诺-揭示/复算、`game_complete` 奖励与每日 5 次上限（日限已满仍发精选后置奖励）；`play` 响应仍为 `{ round, nextCommitment }`（无新增字段）。
- **`completedToday`**：以当前用户是否存在 `point_ledger.idempotency_key = featured:<date>:<uid>:HP` 判定；`gameCode: null` 时恒为 `false`。

### 新增限流档位（`ROUTE_RATE_LIMITS`，`RATE_LIMIT_ENABLED=true` 时生效）

- `leaderboard`：60 次/分钟（`GET /api/leaderboard`，按已认证用户）。
- `mePrivacy`：30 次/分钟（`GET/PATCH /api/me/privacy`，按已认证用户）。
- `GET /api/featured/today` 不新增档位（沿用全局限流）。

### 新增审计动作

- `privacy_updated`（actorType=`user`，meta 仅 `{ leaderboardOptIn }`）；无管理端动作。

### Agent 02 交接要点（M5-F03 榜单页 / M5-F04 今日精选卡片）

1. 开关：`useFeatureFlags()` 读取 `v11.leaderboard` / `v11.featured`；关闭时不渲染入口、不发业务请求（后端统一 `403 FEATURE_DISABLED`）。`GET /api/me/privacy` 同受 `v11.leaderboard` 门禁。
2. 榜单页（`v11.leaderboard`）：`GET /api/leaderboard?scope=friends|team` 返回 `{ scope, periodStart, periodEnd, timezone, items, me, total }`；`items` 每项 `{ rank, userId, displayName, score, isMe }`（`displayName` 已按「昵称→姓名→玩家」脱敏，直接展示，不自行拼接 username/telegramId）。`items` 仅自己且 `me.optIn === false` 时展示隐私引导卡 + 开关（`PATCH /api/me/privacy` body 严格 `{ leaderboardOptIn: boolean }`，成功后重新拉取榜单，后端缓存已即时清空）；团队榜未入队时 `items` 仅自己、`total: 1`，展示「去团队挑战」引导。周期说明用 `periodStart/periodEnd`（UTC+7 展示）与「仅统计真实获得的 XP，不含管理员调整，不发放任何奖励」。错误码 `LEADERBOARD_SCOPE_INVALID` / `PRIVACY_UPDATE_INVALID`。
3. 今日精选（`v11.featured`）：`GET /api/featured/today` 返回 `{ date, gameCode, bonusHp, bonusXp, completedToday }`；`gameCode === null` 时整卡不渲染（无假入口）；`completedToday === true` 显示已完成勾；卡片点击进入 `/games/:code`，玩法页逻辑不变；完成后刷新 `GET /api/featured/today` 或监听 `POINTS_CHANGED_EVENT`（精选奖励 +1 HP / +2 XP 已计入积分，`play` 响应无新增字段）。奖励展示用 `bonusHp/bonusXp`（固定 1 / 2）。
4. 所有响应零 `telegramId` / 完整 `username`；i18n 复用 `leaderboard.*` / `featured.*` 既有 key（zh/en 已对齐），新增 key 须避开禁词表。

## V1.1 / M5 第三批后端（M5-B08/B09：收藏聚合 + 通知分类偏好，未部署，flag 默认关闭）

> 规格：`docs/M5_SPEC.md` §4.5–§4.6；实现：`apps/api/src/services/collection.ts`、`routes/collection.ts`、`services/notification-prefs.ts`、`routes/notification-prefs.ts`；通知过滤接入点：`services/duels.ts`、`services/invite.ts`、`services/achievements.ts`、`services/rewards.ts`。
> 本批实现 **M5-B08 / M5-B09**（M5-B10 管理端赛季管理已在 M5.1 落地；M5-B11 P2 可选工厂模板本轮跳过）；**无新增迁移**（复用 `0021_v11_retention.sql` 的 `user_notification_prefs`），**`packages/shared-types` 无改动**（`CollectionResponse` / `NotificationPrefsResponse` / `UpdateNotificationPrefsRequest` / `API_PATHS.collection` / `API_PATHS.meNotificationPrefs` 已在 M5-B02 就绪），**无新增错误码**（通知偏好校验复用 `400 VALIDATION_ERROR`）。
> 全部受对应 `v11.*` flag 门禁（默认 `enabled=false`）；鉴权先于 flag 守卫：未登录 `401 UNAUTHORIZED`，flag 关 `403 FEATURE_DISABLED`；管理员 / viewer token 访问用户接口一律 `401`。

### 收藏聚合接口（`v11.collection`）

| 方法与路径 | 请求 / 响应 | 说明 |
| --- | --- | --- |
| `GET /api/collection` | `CollectionResponse = { achievements: { unlockedCount, totalCount, items: CollectionAchievementItem[] }, cosmetics: { ownedCount, totalCount, items: CollectionCosmeticItem[] }, stages: { clearedCount, totalCount }, seasons: { claimedTaskCount } }`；`cache-control: no-store` | 需用户 token + flag；只读聚合本人真实事实表；无写入口（`POST`/`PATCH /api/collection` 为 404）；无新增限流档位（沿用全局限流） |

聚合口径（只读、不写库、不发奖励、不新增可交易物/赠送入口）：
- **成就** `items: { code, nameKey, unlocked, unlockedAt }`：目录 = `achievement_definitions` 中 `enabled = true`，按 `sort_order ASC, code ASC`；`unlocked = user_achievements 存在该 (user, code) 且 unlocked_at IS NOT NULL`（持久化的已解锁事实，不重算指标、不虚构）；`unlockedAt` 为 ISO 字符串或 `null`；`unlockedCount` = items 中 unlocked 数，`totalCount` = 目录数。
- **装饰** `items: { code, type, nameKey, assetKey, owned }`：目录 = `cosmetic_items` 中 `enabled = true`，按 `sort_order ASC, code ASC`（仅 `avatar`/`frame`/`badge` 三类）；`owned = user_cosmetics 存在该 (user, code)`；`ownedCount` = 目录内已拥有数（已禁用/不在目录的拥有记录不计），`totalCount` = 目录数。
- **闯关** `stages: { clearedCount, totalCount }`：`totalCount` = `stage_definitions` 中 `enabled = true` 数量；`clearedCount` = `user_stage_progress` 中 `cleared_at IS NOT NULL` 且 `stage_no ∈ 启用关卡` 的数量。
- **赛季** `seasons: { claimedTaskCount }`：`user_season_claims` 中本人记录数（历史已领赛季任务计数，只计数不列举）。
- **空数据**：无任何用户事实数据时计数全为 0、`items` 列出目录且 `unlocked/owned=false`；目录全部禁用时返回 `{ unlockedCount: 0, totalCount: 0, items: [] }` / `{ ownedCount: 0, totalCount: 0, items: [] }` / `{ clearedCount: 0, totalCount: 0 }` / `{ claimedTaskCount: 0 }`（零值/空数组，无占位假数据）。
- **隐私**：响应零 `telegramId` / `username` / `userId` / `firstName` / `lastName` / `nickname` 等敏感字段。

### 通知分类偏好接口（`v11.notify_prefs`）

| 方法与路径 | 请求 / 响应 | 说明 |
| --- | --- | --- |
| `GET /api/me/notification-prefs` | `NotificationPrefsResponse = { taskEnabled, socialEnabled, seasonEnabled, systemEnabled }`；`no-store` | 需用户 token + flag；无记录默认全 `true`（不写库） |
| `PATCH /api/me/notification-prefs` | body 严格 `{ taskEnabled?, socialEnabled?, seasonEnabled? }`（至少 1 字段）→ `NotificationPrefsResponse`；`no-store` | zod `.strict()`：空 body、非布尔、多余字段、携带 `systemEnabled`（true/false）一律 `400 VALIDATION_ERROR`。部分更新（未提供字段保留现值为默认 `true`）；Upsert `user_notification_prefs` 与 `audit_logs`（`actorType='user'`、`actorId=<userId>`、`action='notification_prefs_updated'`、`targetType='user_notification_prefs'`、`meta={ taskEnabled, socialEnabled, seasonEnabled, systemEnabled: true }`，不含敏感信息）同事务；响应 `systemEnabled` 恒为 `true`（`system` 固定开启不可关闭，DB `CHECK (system_enabled = true)` 兜底） |

限流：`meNotificationPrefs` 30 次/分钟（`GET/PATCH /api/me/notification-prefs`，按已认证用户）。

通知创建过滤（`services/notification-prefs.ts` `isNotificationAllowed(db, userId, type)`，各 `insert(notifications)` 调用点在写库前调用）：

| 分类 | 对应通知 `type` | 过滤条件 |
| --- | --- | --- |
| `task`（任务/奖励） | `achievement_unlocked`、`reward_redeemed` | `v11.notify_prefs` 开且 `taskEnabled = false` → 不写库 |
| `social`（好友/对战/团队） | `friend_joined`、`duel_invite` | `v11.notify_prefs` 开且 `socialEnabled = false` → 不写库 |
| `season`（赛季/精选） | 当前无既有真实通知类型创建；预留前缀 `season*` / `featured*` 自动归入 | `seasonEnabled = false` → 不写库（对未来的 season/featured 通知自动生效） |
| `system`（系统/客服/安全） | `system`、`support_reply`、`campaign_notice`、`risk_notice`（及未知类型兜底） | 固定放行，不受偏好影响、不查偏好库 |

- 生效点（本批接入的真实创建点）：`duels.ts`（`duel_invite`）、`invite.ts`（`friend_joined`）、`achievements.ts`（`achievement_unlocked`）、`rewards.ts`（`reward_redeemed`）；`support`/`feedback`/`campaigns`/`admin` 的 system 类通知语义不变。
- `v11.notify_prefs` 关闭：`isNotificationAllowed` 直接返回 `true`（不查库、不过滤），既有通知行为与 V1.0 完全一致。
- 用户无偏好记录：默认全开（返回 `true`）。
- 既有总开关 `notify_opt_in` 语义不变：关闭时仍在原有位置拦截站内通知（`support_reply` / `campaign_notice` 的原有豁免保持不变）；关闭 `notify_opt_in` 不影响偏好接口读写。
- 不新增任何 Bot 私信；不新增通知 `type`（`notifications_type_chk` 不变）。

### Agent 02 交接要点（M5-F05 收藏页 / M5-F06 通知设置 UI）

1. 开关：`v11.collection` / `v11.notify_prefs` 关闭时不渲染入口、不发业务请求（后端统一 `403 FEATURE_DISABLED`）。
2. 收藏页 `/collection`（`v11.collection`）：`GET /api/collection` 返回 `{ achievements, cosmetics, stages, seasons }`；成就分组用 `items`（`unlocked` 三态展示已解锁/未解锁，`nameKey` 走 i18n），装饰复用既有 `CosmeticIcon`（`type` + `assetKey`，`owned` 决定拥有/未拥有，不展示任何外链/头像 URL）；收集度直接使用 `unlockedCount/totalCount`、`ownedCount/totalCount`；闯关与赛季只展示计数（`clearedCount/totalCount`、`claimedTaskCount`）；空数据时计数为 0、列表按目录展示未解锁/未拥有，不编造；页面只读，无交易/赠送/领取按钮。
3. 通知设置（`v11.notify_prefs`，入口「我的 → 通知设置」）：保留既有总开关（`PATCH /api/me/settings { notifyOptIn }`）；下方 4 个分类开关数据来自 `GET /api/me/notification-prefs`，保存调用 `PATCH /api/me/notification-prefs`，body 只传变化的 `taskEnabled` / `socialEnabled` / `seasonEnabled`（**不要传 `systemEnabled`**，否则 400 `VALIDATION_ERROR`）；`systemEnabled` 恒为 `true`，UI 置灰并提示 `notifyPrefs.systemLocked`；保存失败回滚本地状态并 toast `errors.VALIDATION_ERROR` 或通用错误；开关防连点；成功可提示 `notifyPrefs.saved`。
4. 所有响应零 `telegramId` / `username`；禁词表继续 0 命中。

## V1.1 / M5 可选后端（M5-B11：游戏工厂白名单模板 `range_split_multi`，未部署，默认停用）

> 规格：`docs/M5_SPEC.md` §8.4；迁移：`database/migrations/0022_v11_factory_template.sql`；实现：`apps/api/src/services/factory.ts`、`packages/shared-types/src/index.ts`、`apps/admin/src/lib/v10.ts`、`apps/admin/src/pages/FactoryPage.tsx`。
> 本批实现 **M5-B11**（P2 可选）：为 `game_factory` 新增 1 个白名单模板 `range_split_multi`（`range_split` 多区间变体）；**无新表/新列/新 flag/新错误码/新 API 路径**（仅迁移放宽 `game_factory_drafts_template_chk` 枚举）；发布模块仍默认 `enabled=false` 且不进引擎 `GAME_CODES` 白名单（与既有 4 模板一致）。

### 模板 `range_split_multi`（多区间分割）

- 参数（zod `.strict()`；额外字段、权重/概率/赔率/押注/脚本一律 `400 FACTORY_CONFIG_INVALID`；继承原型污染/脚本递归拒绝）：

| 字段 | 约束 |
| --- | --- |
| `options` | `string[]`，2–16 个唯一令牌 `^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$`；每个声明选项必须至少被一段区间覆盖（否则 `Template option <x> is unreachable`） |
| `ranges` | 2–32 段；每段严格 `{ start: int 0–9999, end: int 1–10000, option: 属于 options }`；须 `start < end`；按 `start` 升序后必须从 0 开始、段间首尾相接（无重叠、无空隙）且最后一段 `end = 10000`（精确覆盖 `[0, 10000)`）；同一 `option` 可出现在多个互不相交区间 |
| 公共可选字段 | `nameKey` / `summaryKey` / `sortOrder`（0–9999，默认 100）/ `version`（1–1000000，默认 1），与既有模板一致 |

- 求值（纯函数 `factoryOutcomeFor(spec, roll)`）：`roll ∈ [0, 9999]` 命中半开区间 `[start, end)` 返回该段 `option`；越界/非法 roll 返回 `null`。不引入权重/概率/赔率/押注字段；仍是既有 `hmac-sha256-first8-mod10000-v1` 均匀 roll 的确定性分段映射。
- 校验与模拟：1000 样本边界模拟（`SIMULATION_SAMPLES = 1000`）+ 全量 0–9999 可达性覆盖；校验审计 `admin.factory.draft_validated` 的 `meta` 含 `templateType: 'range_split_multi'`、`options`、`simulationSamples: 1000`。
- 快照规范化：草稿/发布快照的 `templateParams.ranges` 按 `start` 升序存储（不同书写顺序得到一致快照）；`buildFactoryRulesSnapshot` 仍产出 `{ derivation, templateType, options, summaryKey, nameKey, templateParams }`；`game_rule_versions` 快照不可变（既有触发器）。
- 发布与运行隔离：沿用既有 `POST /api/admin/factory/drafts*` 接口与 RBAC（operator 可创建/校验；仅 super_admin 可发布，viewer/operator 发布拒绝并写 `admin.factory.write_denied`）；发布写入 `game_modules(enabled=false)` + 不可变快照；重复 `409 FACTORY_MODULE_EXISTS`；新模块不在 `GAME_CODES` 引擎白名单，不出现在 `/api/games` 大厅，`POST /api/games/:code/play` 返回 `400 VALIDATION_ERROR`，不影响既有 `game_rounds` 承诺-揭示与复算。
- 既有 4 种模板（`mod_bucket` / `range_split` / `wheel_sector` / `coin_flip`）校验与求值口径零变化；`FACTORY_TEMPLATE_TYPES` 追加 `range_split_multi`（既有 4 项顺序不变）；`FactoryRangeSplitMultiParams` / `FactoryRangeSplitMultiSegment` 类型已导出。
- 后台 UI（`/admin/factory`）：模板下拉新增「多区间分割（range_split_multi）」；输入选项令牌 + 区间段文本 `start-end:option`（逗号/换行分隔，如 `0-2000:low, 2000-5000:high, 5000-7000:low, 7000-10000:high`），由 `parseFactoryRanges` 解析为标准 `ranges` 数组提交；非法文本透传由后端 400 拒绝。

## V1.0 M4-B21 · 大厅插件接口 & 第三方游戏接入骨架（`v10.third_party`，默认关闭且需审批）

> 完整外部接入规范与新增内置游戏步骤见 [THIRD_PARTY_GAME_INTEGRATION.md](THIRD_PARTY_GAME_INTEGRATION.md)。迁移：`database/migrations/0023_v10_third_party.sql`。红线：仅免费娱乐，严禁资金/扣分/转账/充值/提现；不向第三方透传会话 `token`、`initData`、`telegramId`、`userId`。

### `/api/games` 新增字段（向后兼容）

旧字段（`code`, `name`, `nameKey`, `enabled`, `rulesVersion`, `sortOrder`, `rules`）语义不变，仅追加：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `provider` | `'builtin' \| 'third_party'` | 内置 7 款为 `'builtin'`；第三方为 `'third_party'` |
| `entry` | `'route' \| 'ticket'` | `'route'` = 前端路由 `/games/:code`；`'ticket'` = 用一次性票据在沙盒 iframe 打开 |
| `category` | `'classic' \| 'hash' \| 'third_party'` | 分类标签 |
| `badgeKey` | `string \| null` | 第三方固定 `'games.badge.thirdParty'`（zh「第三方」/ en「Third-party」）；内置 `null` |
| `iconKey` | `string` | 内置 = 游戏 code；第三方 = 运营配置的 `iconKey` |

`GET /api/games` 自动合并内置模块（`BUILTIN_GAMES` 注册表 + `game_modules`）与第三方应用（仅当 `v10.third_party` 生效、应用已审批且 `enabled=true` 且 `originUrl` 在 `THIRD_PARTY_ORIGIN_ALLOWLIST` 内），按 `sortOrder ASC, code ASC` 排序。

### 新增接口（均受 `v10.third_party` 门禁）

| 方法与路径 | 鉴权 | 说明 |
| --- | --- | --- |
| `POST /api/third-party/apps/:code/ticket` | 用户 token | 返回 `{ appCode, ticket, expiresAt }`（`no-store`，300s 有效，一次使用，零身份/会话字段） |
| `GET /api/third-party/apps/:code/launch` | 用户 token | 返回 `{ appCode, name, nameKey, originUrl, ticket, expiresAt }`（`no-store`，供 iframe 打开）；与 `ticket` 同档限流：各自按用户 30/min，超限 429 `RATE_LIMITED` |
| `POST /api/third-party/apps/:code/callback` | HMAC 签名 | 请求头 `x-third-party-secret/timestamp/nonce/signature`；strict body 仅允许 `{ event: 'session_completed', ticket, gameRoundExternalId, idempotencyKey }`；固定 `+1 HP / +2 XP`，受 `daily_hp_cap` 约束（超限 200 `status: 'capped'`）；幂等重试 `duplicate: true`；冲突（含并发撞 `idempotencyKey` / nonce）409 `IDEMPOTENCY_CONFLICT`；先验密钥与签名，应用不存在与密钥错误同为 401，认证后才返回应用状态类 403；用户已封禁 403 `USER_BANNED` |
| `GET /api/admin/third-party-apps` | 全部管理员 | 返回 `{ items: ThirdPartyApp[] }`（绝不含 `secret` / `secretHash`） |
| `POST /api/admin/third-party-apps` | `super_admin` | 创建应用（默认 `enabled=false` 未审批；校验 `https://` 且在白名单）；`201 { app, secret }`（明文仅返回一次） |
| `PATCH /api/admin/third-party-apps/:code` | `super_admin` | 修改元数据/启停；`originUrl` 变化即清除批准、停用并轮换密钥（新域名须在白名单内，须重新 `approve` 后启用；此时响应为 `{ app, secret }`，明文仅返回一次、`no-store`，后台页须一次性展示）；未审批应用设 `enabled=true` 返回 `403 THIRD_PARTY_NOT_ALLOWED` + 审计 |
| `POST /api/admin/third-party-apps/:code/approve` | `super_admin` | 记录审批人/时间（不自动启用） |
| `POST /api/admin/third-party-apps/:code/rotate-secret` | `super_admin` | 轮换密钥（`200 { app, secret }`，旧密钥立刻失效） |

新增错误码：`THIRD_PARTY_NOT_ALLOWED`（403）、`THIRD_PARTY_SIGNATURE_INVALID`（401），已同步 web zh/en 与 admin 错误字典。CSP `frame-src` 仅包含 `'self'` 与 `THIRD_PARTY_ORIGIN_ALLOWLIST`（默认空 = 仅同源）。

### M4-B20 会员权益与合规订阅骨架（`v10.membership` / `v10.subscription`，默认关闭且需审批，未部署）

迁移 `0024_v10_membership.sql`。无价格字段、无支付网关、无购买入口；权益接线见下文「会员专属装饰」（D-84）与广告下发（`adFree`，D-87）。

| 接口 | 权限 | 说明 |
| --- | --- | --- |
| `GET /api/membership/me` | 用户 | `{ membership, plan }`，无会员时均为 `null` |
| `GET/POST /api/admin/membership/plans`、`PATCH .../plans/:code` | 读全部管理员；写 `super_admin` | 新套餐默认停用；`perks` 仅允许 `exclusiveCosmetics` / `extraCosmeticSlots`(0–5) / `prioritySupport` / `adFree` |
| `GET/POST /api/admin/membership/grants`、`POST .../grants/:id/cancel` | 读全部管理员；写 `super_admin` | 手动授予 1–366 天；同款生效中 409 `MEMBERSHIP_ALREADY_ACTIVE`；取消非生效记录 403 `MEMBERSHIP_NOT_ACTIVE` |
| `GET /api/subscriptions/plans`、`GET /api/subscriptions/me`、`GET /api/admin/subscriptions/orders` | 用户 / 管理员 | 关闭或未批准统一 403 `SUBSCRIPTION_DISABLED` |
| `POST /api/subscriptions/webhook/:provider` | HMAC | 头 `x-subscription-timestamp`（±300s）、`x-subscription-signature`；密钥 `SUBSCRIPTION_WEBHOOK_SECRET`（默认空=全部 401） |

回调体：`{ event: pending|activated|cancelled|refunded|expired, providerRef, userId, planCode, periodStart, periodEnd, idempotencyKey }`，签名规范串见 `subscriptionSignaturePayload()`。状态机：pending→active/cancelled/refunded/expired；active→cancelled/refunded/expired；cancelled→refunded。同状态重放 `duplicate: true`；非法迁移 409 `SUBSCRIPTION_INVALID_STATE`。

两点口径须法务评审时确认：`cancelled` 与 `refunded` 均**立即**终止会员（不是到期后终止）；`v10.subscription` 关闭期间退款回调也会被 403 拒收，需由渠道方重试。

### Agent 02 交接要点（大厅第三方卡片 + 沙盒 iframe + 后台占位页 M4-F11）

1. **大厅卡片渲染**：`GET /api/games` 按 `entry` 与 `provider` 分发，不再硬编码游戏名单；`provider === 'third_party'` 时展示角标 `t(item.badgeKey)`（「第三方」/「Third-party」）和图标 `item.iconKey`，文案优先 `t(item.nameKey)`，缺 key 回退 `item.name`。
2. **点击打开**：`entry === 'route'` → 跳 `/games/:code`；`entry === 'ticket'` → 调 `GET /api/third-party/apps/:code/launch`（禁用按钮防双击），以受限 `iframe` 打开 `${originUrl}?ticket=${encodeURIComponent(ticket)}`（必须 `sandbox="allow-scripts allow-same-origin"`、`referrerpolicy="no-referrer"`，**禁止** `allow-top-navigation` / `allow-popups` / `allow-modals` / `allow-downloads`）。绝不把平台 token / initData / telegramId 传入 iframe。
3. **关闭与刷新**：用户关闭 iframe 后无需前端上报结果（第三方服务端已通过 HMAC 回调自动上报完成并触发固定限额 HP/XP）；前端可轻刷积分/任务状态。
4. **后台页（M4-F11）**：`v10.third_party` 关闭或未批准时仅展示「需审批，默认关闭」，不加载任何外部脚本；开启后用 `GET /api/admin/third-party-apps` 列表展示（无 `secret` 字段），`operator`/`viewer` 只读，`super_admin` 可创建（弹窗一次性展示 `secret` 提醒保存，关闭不再可见）、审批、启停、轮换密钥。编辑应用时若 `originUrl` 有变化，**保存前**须二次确认：「修改域名会清除审批、停用应用并更换密钥，旧密钥立即失效」，取消则不发请求；保存成功后按创建时的方式一次性弹窗展示响应里的 `secret`。


### 会员专属装饰（0025，D-84）

- `POST /api/admin/cosmetics` 可带 `memberOnly`；`PATCH /api/admin/cosmetics/:code` 接受 `enabled` 和/或 `memberOnly`。设置 `memberOnly` 仅 super_admin。
- `GET /api/cosmetics` 只返回调用者可用的专属装饰（`memberOnly: true`）。

## M4-B20 广告管理骨架（`v10.ads`，默认关闭且需审批，未部署）

迁移 `0026_v10_ads.sql`。不接任何第三方广告 SDK、外链脚本或外链素材；不发放 HP/XP；统计只来自 `ad_events`。

| 接口 | 权限 | 说明 |
| --- | --- | --- |
| `GET /api/ads/placements` | 用户 | `{ items: [{ code, slotType, dailyCap, remainingToday, languages, disclaimer, disclaimerEn }] }`，只含已启用广告位；`languages: []` 表示不限。`disclaimer` 是中文声明，`disclaimerEn` 是英文声明，缺失为 `null`；客户端按界面语言取用，缺当前语言的声明不展示、不回退。调用者有生效中的 `adFree` 会员权益时返回 `{ items: [] }`，其事件上报返回 403 `AD_PLACEMENT_DISABLED` 且不落库（D-87） |
| `POST /api/ads/events` | 用户，60/min | `{ placementCode, eventType: impression\|complete\|skip }` → `{ accepted, reason }` |
| `GET /api/admin/ads/placements`、`GET .../placements/:code` | 全部管理员 | `{ items }` / `{ placement }`：`code, slotType, provider, dailyCap, enabled, config, updatedAt, updatedBy`（后台用户名，未改过为 `null`） |
| `PATCH /api/admin/ads/placements/:code` | `super_admin` | `enabled` / `dailyCap`(0–100) / `provider`(`none`\|`house`) / `config`（整体替换：`languages`(`zh`\|`en`)、`disclaimer`（中文，沿用旧字段）、`disclaimerEn`（英文），各 ≤200 字纯文本。启用门禁见下文）。声明规则（前后端共用 `isPlainTextAdDisclaimer`）：拒绝 `<`/`>`、任何协议（`javascript:`、`data:`、`tg:` 等）、`//`、裸域名（含 `t.me/`、邮箱，含非拉丁顶级域如 `例子.在线`、`пример.рф`）、IPv4、Markdown 链接，违反返回 400。判断前剔除零宽、变体选择符、填充符等不可见字符；`。` 按点处理；`@用户名` 与营销/赌博用语不过滤。误伤边界：英文冒号紧跟非空格字符（`Note:x`）、`.` 紧跟两个以上字母（`end.No`、`Node.js`）会被拒，冒号后加空格或用中文标点即可。半角 `.` 后紧跟任意两个以上文字（含中文、俄文）同样会被拒；中文句号后接汉字/假名/谚文时，仅当其后恰是一个到此为止的顶级域才拒绝（`展示。游戏内…` 放行，`展示。游戏！` 会被拒）；`。` 后接英文单词（两个以上字母）且单词到此为止（后面是空格、标点或结尾，如 `活动。APP 内`）会被拒；`。` 前是 ASCII 字母、数字或连字符时，后接英文单词一律拒绝（`v2。APP内` 400，`活动。APP内` 200）。改写办法：在 `。` 或 `.` 后面加空格，或换成逗号。误拒清单见 `DECISIONS.md` D-86 |
| `POST /api/admin/ads/kill-switch` | `super_admin` | 空请求体（或 `{}`），一键关停全部 → `{ disabled: code[] }`；受 `v10.ads` 门禁 |
| `GET /api/admin/ads/stats?days=7` | 全部管理员 | `days` 1–90（UTC+7 自然日，含今日）→ `{ days, items: [{ code, impressions, completes, skips, uniqueUsers }] }` |

门禁与错误：用户端接口在开关关闭或未审批时统一 403 `AD_PLACEMENT_DISABLED`（不返回空列表）；事件指向停用或不存在的广告位同样返回该码。管理端 403 `FEATURE_DISABLED`，已开启但无审批记录时 403 `FEATURE_APPROVAL_REQUIRED`。非 `super_admin` 写：先写审计 `admin.ads.write_denied` 再 403 `ADMIN_FORBIDDEN`。单个修改审计 `admin.ads.placement_updated`（含 before/after），一键关停 `admin.ads.all_disabled`。

**启用门禁（双语声明）**：`PATCH` 结果为启用状态时（本次传 `enabled:true`，或原本已启用且本次未传 `enabled:false`），更新后的 `config` 必须同时带合规的 `disclaimer` 与 `disclaimerEn`，否则返回 400 `AD_DISCLAIMER_REQUIRED`，`message` 形如 `Enabled ad placement requires a valid disclaimer for: en`（`zh`、`en` 或 `zh, en`），不改数据、不写修改审计。缺失、空白、超长或含标签/链接都算缺。与 `languages` 限制无关，只投放一种语言也要两份齐全。停用和一键关停不受限；停用状态下可以只存一份。已启用但只有中文的旧配置，补齐英文前除停用外的修改都会被拒。

事件规则：`impression` 超过当日 `dailyCap`（每用户每广告位）返回 429 `AD_DAILY_CAP_REACHED` 且不落库；`dailyCap=0` 即不可展示。`complete`/`skip` 须对应当日一条未结束的展示，否则 `reason:'no_impression'`。事件由客户端上报，服务端只能限频与配对，**不能证明广告真的被看到**，不得用作结算依据。

### Agent 02 交接要点（M4-F11 广告占位页）

1. 后台页读 `GET /api/admin/ads/placements` 与 `GET /api/admin/ads/stats`。返回 `FEATURE_DISABLED` / `FEATURE_APPROVAL_REQUIRED` 时只展示「需审批，默认关闭」占位，不加载任何外部脚本。
2. 开启后：`super_admin` 可编辑启停、每日上限、provider、语言、声明；`operator`/`viewer` 只读。提供「关停全部广告位」按钮（二次确认，`POST /api/admin/ads/kill-switch`）。
3. 广告位只有迁移种入的 3 个（`home_banner`、`rewarded_slot`、`interstitial_slot`），没有新建/删除接口。
4. **用户端不得渲染任何广告容器、不得调用广告接口、不得加载广告 SDK。** 本批只做后台页。
5. 以上后台页已由 Agent 01 完成：`/admin/ads`（`pages/AdsPage.tsx`，文案 `lib/ads-i18n.ts`；后台固定显示中文，en 字典逐键对齐备用）。开关关闭时导航隐藏，直接访问显示占位页。

### 用户端广告位渲染实现说明（Agent 02 已做，M4-F11；未部署）

取代上节交接要点第 4 条中「用户端不渲染、不调用」的旧口径：仅 `apps/web/src/components/AdsSlot.tsx` 调用广告接口。

- 请求：`v10.ads` 开启且已登录时，首个广告位挂载时 `GET /api/ads/placements`，按「用户 + 会话」缓存在内存。flag 关闭时零请求零容器。401 后该用户不再重试（刷新页面恢复）；403 `AD_PLACEMENT_DISABLED` 缓存为空；网络/5xx 下次进入页面再试。
- 位置：`banner` 在首页末尾（快捷入口分组之后）；`rewarded_placeholder` 在游戏结果「再来一次」之下、任务页本次领取成功后的页末；`interstitial` **本期不渲染**，不弹窗、不发事件。
- 不渲染条件：接口未下发（停用或 adFree）、`dailyCap=0`、`remainingToday=0`、`languages` 非空且不含当前界面语言、**当前界面语言的声明为空**（zh 取 `disclaimer`，en 取 `disclaimerEn`；每张卡必须带声明）、运行环境没有 `IntersectionObserver`。
- 内容：本地固定文案 + 接口下发的当前语言声明（React 文本节点）。无图片、链接、脚本、iframe，不发 HP/XP，文案写明无奖励。
- 事件：卡片过半进入视口（扣除顶栏、底部导航）发一次 `impression`；关闭发 `skip`（仅当本次 `impression` 成功，且在其后发出），本会话内不再展示。**不发 `complete`**（占位内容没有可完成的行为）。429 `AD_DAILY_CAP_REACHED` 或 403 `AD_PLACEMENT_DISABLED` 收起该广告位；其它错误静默。
- 已知限制：缓存期间跨自然日（UTC+7）或后台改配置，需刷新页面才重新读取；重新挂载（换页返回、切换语言）算一次新的展示。


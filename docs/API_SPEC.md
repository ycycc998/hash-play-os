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
  "version": "0.1.0",
  "stage": "M1 / V0.1",
  "tasks": { "total": 40, "done": 35, "inProgress": 0, "failed": 0, "blocked": 1, "todo": 4 },
  "tests": { "available": true, "total": 61, "passed": 61, "failed": 0, "generatedAt": "2026-12-28T19:20:00.000Z" },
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
`200 { "status": "ok", "service": "hash-play-api", "version": "0.1.0", "database": "ok", "timestamp": "..." }`；数据库不可用时 `503 status: "degraded", database: "error"`。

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
{ "user": { "...UserPublic" }, "invite": { "...InviteOverview" } }
```
错误：`401 UNAUTHORIZED`、`429`。

### PATCH /api/me/settings —— 需要用户 token
请求（`UpdateSettingsRequest`，至少一个字段，未知字段 400）：
```json
{ "notifyOptIn": false, "languageCode": "en", "nickname": "Boss" }
```
- `nickname`：字符串 1–32 字符（禁止控制字符），或 `null` 清除昵称；不传则不改。
- `languageCode`：`zh | en`。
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
      "joinedAt": "2026-12-29T01:10:00.000Z", "status": "active", "channel": "telegram" }
  ],
  "page": 1, "pageSize": 20, "total": 1
}
```
- 只返回授权展示字段：**不含对方 telegramId**；`status` 反映对方当前状态（被封禁显示 `banned`）。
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
- `type`：`friend_joined`（新好友）或 `system`（系统消息，如 `data.event = "account_unbanned"`）。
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

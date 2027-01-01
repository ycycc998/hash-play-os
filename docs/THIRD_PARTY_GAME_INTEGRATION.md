# 第三方游戏接入规范 & 大厅插件指南（M4-B21）

> 适用范围：HASH PLAY OS 外部轻娱乐小游戏接入（`v10.third_party`）及内置新玩法登记。
> 默认状态：**关闭且需审批**（`v10.third_party`: `enabled=false`、`requires_approval=true`）。

---

## 一、红线（永久不可突破）

1. **仅免费娱乐**：严禁真实资金、投注、赔率、奖金、下注、充值、提现、返现、返佣、卡券或任何可交易/可兑现奖励。
2. **严禁资金/扣分操作**：平台不向第三方提供任何读写用户资金、扣减积分、转账、充值或提现接口。回调体采用 strict schema，出现任何未知字段一律 `400 VALIDATION_ERROR`。
3. **零身份/会话透传**：绝不向第三方透传平台会话 `token`、Telegram 原始 `initData`、`telegramId`、`userId` 或其他用户隐私信息；仅签发短时一次性 opaque `ticket`。
4. **受限奖励**：第三方只能上报 `event: "session_completed"`（完成一次娱乐局），触发平台固定奖励（`+1 HP / +2 XP`），受单应用单用户每日（`Asia/Phnom_Penh` UTC+7）`daily_hp_cap` 上限约束（默认 `0` = 不发分，硬上限 `20` HP/日/用户）。
5. **禁任意脚本注入**：仅允许 HTTPS 白名单 `origin` 以受控 `iframe sandbox` 加载；严禁动态 `<script>` 注入或 `eval`。

---

## 二、注册、白名单与审批流程

1. 运维在服务端环境变量配置 `THIRD_PARTY_ORIGIN_ALLOWLIST`（逗号分隔的严格 `https://host[:port]` 列表，如 `https://partner.example.com`；默认空 = 拒绝一切第三方 origin）。启动时自动注入 CSP `frame-src 'self' <allowlist>`；非法条目启动即失败。
2. 超级管理员（`super_admin`）先完成供应商安全与合规审核，再依次执行：
   - 审批开关：`POST /api/admin/features/v10.third_party/approve` → 启用 `PATCH /api/admin/features/v10.third_party` `{ "enabled": true }`。
   - 注册应用：`POST /api/admin/third-party-apps`（默认 `enabled=false`、未审批；响应**仅返回一次**明文 `secret`，平台库内只存 `sha256(secret)`，不入日志、不再可读）。
   - 审批应用：`POST /api/admin/third-party-apps/:code/approve`（记录 `approvedBy/approvedAt`，**不自动启用**）。
   - 更换域名：`PATCH` 修改 `originUrl` 会清除批准并停用应用，须重新审批后再启用。平台同时自动轮换密钥，旧密钥立即失效；新密钥只在该次 `PATCH` 响应的 `secret` 字段返回一次，须交给新域名一方保存。
   - 启用应用：`PATCH /api/admin/third-party-apps/:code` `{ "enabled": true }`。
3. 熔断方式：任意时刻可 `PATCH` 将应用 `enabled=false` 或关闭 `v10.third_party`，或从 `THIRD_PARTY_ORIGIN_ALLOWLIST` 移除 origin，大厅立即隐藏且票据与已通过认证的回调立即返回 `403`（认证失败的回调一律 `401`）。
4. 密钥轮换：`POST /api/admin/third-party-apps/:code/rotate-secret` 立即生成新 `secret`（仅返回一次），旧密钥立刻失效（回调 `401`）。

---

## 三、Ticket 启动与 iframe 沙盒流程

1. 用户登录大厅后，调用 `GET /api/games` 获取合并后的游戏列表；第三方条目满足 `provider: "third_party"`、`entry: "ticket"`、`badgeKey: "games.badge.thirdParty"`。
2. 用户点击第三方卡片 → 前端调用：
   - `GET /api/third-party/apps/:code/launch`（推荐，返回 `originUrl` + 一次性 `ticket`）或
   - `POST /api/third-party/apps/:code/ticket`（仅返回 `appCode`、`ticket`、`expiresAt`）。
   - 两个响应均带 `Cache-Control: no-store`，仅含 opaque `ticket`（300 秒有效，单次使用）。
   - 两个接口各自按用户限流 30 次/分钟，超限返回 429 `RATE_LIMITED`。
3. 前端使用受限 `iframe` 加载 `${originUrl}?ticket=${encodeURIComponent(ticket)}`（或按双方约定通过 `postMessage` 指定精确 `targetOrigin` 传递 ticket，**严禁使用 `*`**）：
   ```html
   <iframe
     src="https://partner.example.com?ticket=..."
     sandbox="allow-scripts allow-same-origin"
     referrerpolicy="no-referrer"
     allow=""
   ></iframe>
   ```
   - **必须禁止**：`allow-top-navigation`、`allow-top-navigation-by-user-activation`、`allow-popups`、`allow-popups-to-escape-sandbox`、`allow-modals`、`allow-downloads`。
   - 第三方小游戏结束后向自己的服务端上报本局结果，由**第三方服务端**调用平台回调 API（严禁在浏览器中持有或发送 `secret`）。

---

## 四、回调契约（`POST /api/third-party/apps/:code/callback`）

### 请求头

| 请求头 | 说明 |
| --- | --- |
| `x-third-party-secret` | 管理员注册/轮换时获得的一次性密钥（64 位小写 hex；仅经 HTTPS 服务端到服务端传输；平台只存 `sha256(secret)` 并恒定时间比对） |
| `x-third-party-timestamp` | Unix 秒级时间戳；与平台当前时间偏差不得超过 `±300s` |
| `x-third-party-nonce` | 唯一防重放随机串（`^[A-Za-z0-9_-]{8,64}$`；同应用内唯一） |
| `x-third-party-signature` | `HMAC_SHA256(key=secret, message=规范串)` 小写 hex（64 位） |

### 请求体（JSON，`.strict()`）

| 字段 | 类型 | 约束 |
| --- | --- | --- |
| `event` | `"session_completed"` | 仅允许此字面量 |
| `ticket` | `string` | 16–128 字符，`^[A-Za-z0-9_-]+$`；必须属于该 `:code` 应用、未过期、未使用（幂等重试除外） |
| `gameRoundExternalId` | `string` | 1–128 字符，`^[A-Za-z0-9_.:-]+$`（第三方本局唯一 ID） |
| `idempotencyKey` | `string` | 8–128 字符，`^[A-Za-z0-9_.:-]+$`（同应用内唯一，重试必须保持不变） |

### 签名算法

规范串（UTF-8，使用英文点号 `.` 拼接）：

```text
${timestamp}.${nonce}.${event}.${ticket}.${gameRoundExternalId}.${idempotencyKey}
```

```ts
const payload = [timestamp, nonce, body.event, body.ticket, body.gameRoundExternalId, body.idempotencyKey].join('.');
const signature = createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
```

### 发放规则与响应

- **固定奖励**：`+1 HP / +2 XP`（账本 `reason = "third_party_complete"`），与游戏输赢无关。
- **日限封顶**：按同一用户 + 同一应用 + `Asia/Phnom_Penh` 自然日累计 `granted_hp`。若 `daily_hp_cap < 1` 或 `hpGrantedToday + 1 > daily_hp_cap`，仍返回 HTTP `200` 并落库 `status: "capped"`、`grantedHp: 0`、`grantedXp: 0`。
- **幂等重试**：同 `(app_code, idempotency_key)` 且 `ticket` / `gameRoundExternalId` 一致 → 返回 `200`、`duplicate: true`，不重复发放；同 `idempotencyKey` 内容不同 → `409 IDEMPOTENCY_CONFLICT`。
- **只追加审计**：`third_party_rounds` 表配有数据库触发器禁止 `UPDATE`/`DELETE`。

```json
{
  "accepted": true,
  "event": "session_completed",
  "duplicate": false,
  "status": "granted",
  "grantedHp": 1,
  "grantedXp": 2,
  "dailyHpCap": 2,
  "hpGrantedToday": 1
}
```

---

## 五、错误码

| HTTP | 错误码 | 说明 |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | 字段缺失/格式非法/出现资金、扣分、`userId` 等未授权字段 |
| 401 | `THIRD_PARTY_SIGNATURE_INVALID` | 应用不存在/缺头/密钥错/签名错/时间戳超窗/nonce 重放/票据无效、过期、已用或跨应用 |
| 403 | `FEATURE_DISABLED` | `v10.third_party` 开关关闭 |
| 403 | `FEATURE_APPROVAL_REQUIRED` | `v10.third_party` 未经审批 |
| 403 | `THIRD_PARTY_NOT_ALLOWED` | 应用未审批、未启用、origin 不在白名单或 scope 不允许（回调须先通过认证；用户端票据接口的应用不存在也返回此码） |
| 403 | `USER_BANNED` | 回调时票据所属用户已被封禁；不发放、不记录 |
| 403 | `ADMIN_FORBIDDEN` | 非 `super_admin` 尝试写第三方应用配置 |
| 409 | `IDEMPOTENCY_CONFLICT` | 同一 `idempotencyKey` 对应了不同的 `ticket` 或 `gameRoundExternalId`；或并发请求撞同一 `idempotencyKey` / nonce |

---

## 六、接入验收清单

- [ ] 域名为有效 HTTPS origin，已加入 `THIRD_PARTY_ORIGIN_ALLOWLIST` 且无路径/查询/IP/localhost
- [ ] `v10.third_party` 与应用均已由 `super_admin` 审批，且初始 `daily_hp_cap` 按最小原则设置
- [ ] 密钥仅保存在第三方服务端环境变量，前端代码与网络响应不含密钥
- [ ] `iframe` 强制启用受限 `sandbox`（禁止 top navigation / popups），`referrerpolicy="no-referrer"`
- [ ] 回调签名校验、时间戳窗口、nonce 防重放、ticket 一次性/过期/跨应用校验全部通过
- [ ] 幂等重试返回 `duplicate: true` 且账本无重复发放；超 `daily_hp_cap` 返回 `capped` 且不发分
- [ ] 页面与接口不含任何投注/赔率/奖金/充值/提现/扣分语义与字段

---

## 七、怎么加一款内置新游戏（大厅插件接口）

大厅接口（`GET /api/games`）已收敛为统一插件模型：`GameModule` 追加了 `provider`（`'builtin' | 'third_party'`）、`entry`（`'route' | 'ticket'`）、`category`（`'classic' | 'hash' | 'third_party'`）、`badgeKey`、`iconKey`。

新增一款**内置**游戏只需 4 步（无需修改大厅后端合并逻辑或前端列表渲染框架）：

1. **迁移种子**：新建幂等迁移 SQL，向 `game_modules` 插入一行（默认 `enabled=false`，指定 `sort_order`）并向 `game_rule_versions` 插入 `version=1` 规则快照。
2. **注册表一行**：在 `packages/game-engine/src/index.ts` 的 `GAME_CODES` 与 `BUILTIN_GAMES` 各追加一项（`defineBuiltin(code, category, options)`，集中维护 `nameKey`、`options`、`derivation`、`summaryKey`、`provider: 'builtin'`、`entry: 'route'`、`iconKey`、`badgeKey: null`）。
3. **判定分支**：在 `packages/game-engine/src/index.ts` 的 `evaluate()` 中补充该 `code` 的纯函数判定分支（及必要边界单测）。
4. **开关与文案**（可选）：若需灰度发布，在 `apps/api/src/services/features.ts` 的 `GAME_FEATURE_FLAGS` 登记 flag key；在 `apps/web/src/i18n/locales/{zh,en}.ts` 补齐 `games.<code>.name` 与 `games.<code>.rules`。

完成上述步骤后，`GET /api/games` 会自动通过 `services/games.ts` 的 `lobbyModules()` 输出该游戏并与已批准启用的第三方应用按 `sortOrder ASC, code ASC` 合并返回。

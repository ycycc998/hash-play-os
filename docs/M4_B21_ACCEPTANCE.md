# M4-B21 / M4-F11（第三方部分）· 安全审核与 Agent 03 验收

- 日期：2027-01-02（Asia/Phnom_Penh）
- 对象：`be1abe7`（代码同部署版本 `cb6af40`，之后仅文档提交）
- 执行：Claude 担任 Agent 03。执行者未编写 B21/F11 代码，但执行了本次部署。
- 结论：**有条件通过**。白名单为空期间可保持现状；加入第一个第三方域名前须满足文末条件。
- 注意：本验收在部署与开启开关之后补做。

## 一、验收结果

| 项 | 结果 |
| --- | --- |
| `pnpm test` | 91 文件 889 passed / 0 failed / 0 skipped |
| `pnpm typecheck` | 退出 0 |
| M4_SPEC 6.14-1 非白名单 origin 拒绝 | PASS（既有测试 + 探针 p4：空白名单创建应用 400） |
| M4_SPEC 6.14-2 错签 / 过期票据 401 | PASS（既有测试） |
| M4_SPEC 6.14-3 单应用单日 HP 封顶 | PASS（既有测试，含并发不同票据） |
| M4_SPEC 6.14-4 无扣分 / 资金接口 | PASS（strict body + 代码审阅） |
| 浏览器验收（4010 隔离、临时库、Chrome 390×844 浅/深色） | PASS：创建→审批→启用→大厅打开→HMAC 回调发放→关闭；iframe 请求仅带 ticket，无 Referer / Authorization。第三方页面为本地拦截的占位页 |

## 二、安全审核（平台侧代码）

已核对无问题：
- 密钥与票据只存 sha256；审计不含密钥；`x-third-party-secret` 日志脱敏。
- origin 只接受 https 域名（拒绝 IP / localhost / 路径 / 凭据）；白名单默认空；CSP `frame-src 'self' <白名单>`，线上响应头现为 `frame-src 'self'`。
- iframe `sandbox="allow-scripts allow-same-origin"`、`referrerpolicy="no-referrer"`、`allow=""`；前端拒绝同源与非 https。
- 自托管 Telegram SDK 丢弃 `event.source !== window.parent` 的消息，第三方子框架无法向本应用伪造事件。
- 改域名会撤销审批、停用并轮换密钥；写操作仅 super_admin。

发现：

| 编号 | 级别 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- |
| S1 | 中 | 用户被封禁后，封禁前签发的票据在 300 秒内仍可经回调发放 HP/XP（回调不检查用户状态） | 探针实测：200 `granted`，账本写入 2 行 | 回调事务内锁用户行时检查 `status='active'`，补测试。**接入第一个第三方前修复** |
| S2 | 低 | 未认证请求可分辨应用编码是否处于可用状态（可用：400/401；否则 403） | 探针实测 | 先验密钥，再返回应用状态类错误 |
| S3 | 低 | PostgreSQL 下两张票据并发使用同一 `idempotencyKey`（或 nonce），可能触发唯一约束并返回 500（`mapDbError` 无对应映射） | 仅代码阅读；PGlite 探针得到 409，未在独立 PostgreSQL 复现 | 迁生产库前补映射与并发测试 |
| S4 | 观察 | 回调每次在请求头携带明文密钥，HMAC 在请求头泄露时不提供额外保护 | 代码与接入规范 | 接入方须全程 HTTPS、禁记请求头 |
| S5 | 观察 | 同一 super_admin 可独自创建并审批应用，无双人复核 | 代码阅读 | 由创始人决定是否需要 |
| S6 | 未验证 | Android Telegram WebView 的原生桥是否暴露给第三方子框架 | 无真机（同 R-23） | 接入前真机验证 |

### S1–S3 修复状态（Agent 01，2027-01-02；**尚未部署，未经 Agent 03 复验**）

| 编号 | 状态 | 测试证据（`tests/v10-third-party.test.ts`） |
| --- | --- | --- |
| S1 | 已修复（`5ee0e3b`）：回调事务内锁用户行后复核状态，封禁 → 403 `USER_BANNED` | 用例「S1：封禁前签发的票据…」：零账本、零记录、票据不消费 |
| S2 | 已修复（`5ee0e3b`）：先验密钥与签名；应用不存在与密钥错误统一 401 `THIRD_PARTY_SIGNATURE_INVALID`，认证后才返回 403 | 用例「S2：未认证请求…得到同样的响应」（不存在 / 未批准 / 停用 / 可用） |
| S3 | 已修复（`5ee0e3b`）：两个唯一约束映射为 409 `IDEMPOTENCY_CONFLICT` | 两项「S3」用例：PGlite 触发器构造真实约束冲突，断言 409 且整体回滚；**独立 PostgreSQL 未复现** |

上述 5 项相关用例（含改域名用例的 403→401 调整）在修复前失败、修复后通过；全量 91 文件 893 passed，`pnpm typecheck` 退出 0。

依赖审计 `pnpm audit --prod`：1 moderate + 1 low，均为 `@fastify/static > glob`，与第三方接入代码无直接关系。

## 三、未覆盖

- 供应商安全 / 合规审核：尚无供应商，**未做**，本文不能替代。
- Telegram 真机、真实第三方站点联调：未做。

## 四、接入第一个第三方域名前的条件

1. 修复 S1 并复验（代码已修复，待部署与 Agent 03 复验）。
2. 对该供应商完成安全 / 合规审核。
3. 真机验证 S6。

证据：`docs/evidence/m4-b21-acceptance/`（探针源码与输出、截图）。

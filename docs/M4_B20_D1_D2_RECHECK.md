# M4-B20 D1、D2 修复独立复核（Agent 03，2027-01-02）

对象：`5ea8a6a`（代码+测试）、`a0a3af9`（文档）。证据：`docs/evidence/m4-b20-d1d2-recheck/`。

## 结论

**PASS，带 1 项低级残留（N1）。** 原缺陷 D1、D2 已修复。但 D1 要求的「零宽字符绕过全部 400」**没有完全达到**：几类不可见字符仍能让裸域名返回 200。若按字面验收口径，这一项应记为未通过。

## 方法

在仓库独立副本（HEAD `a0a3af9`，无 `.env`、无 `.pglite`）里跑测试、构建、反向验证和 4010 实例，不读线上配置。黑盒走真实 HTTP，独立 PGLITE_DIR，`TRUST_PROXY=true` 用 `X-Forwarded-For` 模拟来源 IP。

## 逐项结果

| 项 | 结果 |
| --- | --- |
| 前后端同一规则 | 通过。`routes/ads.ts` 与 `AdsPage.tsx` 都调用 `isPlainTextAdDisclaimer`，都先 trim，长度上限同为 `AD_LIMITS` |
| D1 点名绕过 | 通过。协议、`//`、裸域名、`t.me/`、邮箱、IPv4、Markdown、HTML 标签、全角域名、ZWSP/ZWNJ/ZWJ/BOM/软连字符均 400 |
| D1 扩展绕过 | 见 N1–N3。另：全角尖括号 `＜b＞x` 返回 200（黑盒里唯一的 FAIL 行），浏览器不把它当标签，不记缺陷 |
| D1 正常中文/英文声明 | 通过，6 条均 200 |
| D2 按用户取键 | 通过。15 个限流点逐一打满：A 超限 429（带 `Retry-After`），A 换 IP 仍 429，同 IP 的 B 不是 429 |
| D2 未登录/坏 token | 通过。15 个点 × 2 种，各恰好 300 次 401，第 301 次 429 |
| D2 HEAD | 通过。4 个 GET 路由匿名 HEAD 恰好 300 次后 429，没有重复计数 |
| D2 与全局限流同桶 | 通过。150 次 `/api/me` + 150 次榜单后两者均 429；`/api/health`、`/api/status` 仍豁免 |
| D2 共用 preHandler 数组 | 通过。`duelCreate` 打满后 `GET /api/duels/me` 100 次全 200 |
| 反向验证 | 撤 D1：2 项失败；撤 D2：2 项失败；只去掉 `ipGuard`：2 项失败 |
| 全量测试 | 97 文件 / 933 passed / 0 failed / 0 skipped |
| typecheck | 0 错 |
| 构建 | admin、web 构建到 `/tmp` 成功后删除 |

`blackbox-d2.txt` 里 4 个 FAIL（adEvent、gamesPlay、tpTicket、tpLaunch）是探针前置条件不足：广告位未启用、游戏码无效、第三方应用未注册。补齐后重跑 4/4 通过（`blackbox-d2-rerun.txt`）。

## 新缺陷（交 Agent 01）

**N1（低）不可见字符可绕过裸域名过滤。** 以下输入返回 200，而标准 URL 解析器会解析成真实域名（`url-resolve.txt`）：

- `bet365\uFE0F.com`、`bet365.\uFE0Fcom`（变体选择符）
- `bet365\u034F.com`、`t\u034F.me/abc`（组合用字形连接符）
- `bet365.\u3164com`（韩文填充符）
- `/\uFE0F/evil`（同类手法拆开 `//`）

原因：只剔除了 `\p{Cf}`。建议改为同时剔除 `\p{Default_Ignorable_Code_Point}`（在 NFKC 之前），并补测试。风险有限：仅 `super_admin` 可写、有审计、需刻意构造、目前没有客户端渲染声明。建议开启 `v10.ads` 前修。

## 观察项

- N2：`。` 只在后接拉丁字母时按点处理，`192。168。1。1`、`例子。中国` 返回 200，解析器同样认作地址。
- N3：非拉丁顶级域只列了 中国/公司/网络，`例子.在线`、`пример.рф` 返回 200。
- `data: text/html,hi`（冒号后有空格）、全角协议名 `ｔｇ:`、`ｊａｖａｓｃｒｉｐｔ:` 返回 200。
- 口径记录：`Note:x`、`end.No`、`Node.js` 实测 400。`Note:x` 的误伤写在 `API_SPEC.md`，**`DECISIONS.md` D-86 只提了 `Node.js`**，建议补一句。
- 同一用户超过自己的额度后继续请求，仍消耗该 IP 的全局 300 次：实测 A 发 300 次后，同 IP 的 B 得到 429。符合 `API_SPEC`（请求同时计入全局），共享出口 IP 时需留意。
- HEAD 与 GET 各有独立的按用户桶（GET 打满后 HEAD 仍 200）。按插件逻辑修复前也是如此。`launch` 是 GET，HEAD 可能额外签发票据（本次未核实写库）。
- 被开关门禁或游戏码校验挡下的请求只计 IP，不计用户额度。

## 未覆盖

独立 PostgreSQL；多实例限流（计数在进程内存）；浏览器里走查后台页的错误提示（本次只跑了组件测试）；Telegram 客户端实际渲染与自动链接；`adFree` 仍未接线。未部署、未开 `v10.ads`、未 push。

# M4-B20 广告管理骨架 / M4-F11 广告后台页 `/admin/ads` · Agent 03 独立验收

- 日期：2027-01-02（Asia/Phnom_Penh）
- 对象：`f2c6c20`（本批 `5a842f4` / `a283bc0` / `6fb3acc` / `36155c4` / `f2c6c20`），开始时工作区干净
- 方式：全量回归；独立库迁移探针（0025→0026）；4010 真实 HTTP 黑盒；Chrome 1440×900 走查；新增代码扫描；线上只读健康检查。未改业务代码与测试。
- **结论：PASS（带 2 项低级缺陷）**。可在 `v10.ads` 保持关闭的状态下交付。其中第 5 项的「声明字段拒绝链接」子项 **FAIL（D1）**，开启 `v10.ads` 前须修。本结论不代表可以开启开关：开启仍需创始人批准、法务与平台政策审核，并先接线 `adFree`。

证据目录：`docs/evidence/m4-b20-ads-acceptance/`（下文只写文件名；复跑方法见 `run.txt`）。

## 一、逐项结果

| # | 项目 | 结果 | 证据与摘要 |
| --- | --- | --- | --- |
| 1 | 迁移 0026 | **PASS** | `migrate-output.txt`：独立 `PGLITE_DIR` 先到 0025（26 个），再只应用 0026；原有 32 个开关行逐字段不变；重复 `migrate` 为空，原始 SQL 再执行两次数据不变、种子不重复。Drizzle 与 SQL 的列/类型/非空/默认/外键数一致（check 约束与索引只在 SQL 中声明）。非法 `slot_type`、`event_type`、`daily_cap`、`code`、`provider` 均被拒；`ad_events` 的 UPDATE/DELETE 被触发器拒 |
| 2 | `v10.ads` 门禁 | **PASS** | `blackbox-output.txt`「门禁」段：种子 `enabled=false`、`requires_approval=true`；未批准启用 403 `FEATURE_APPROVAL_REQUIRED`。默认关闭、直接写库启用但未批准、已批准未启用、启用后再关闭四种状态下，用户端均 403 `AD_PLACEMENT_DISABLED`；管理端 5 个接口（含 kill-switch）在关闭时 403 `FEATURE_DISABLED`、未批准时 403 `FEATURE_APPROVAL_REQUIRED` |
| 3 | 用户端 | **PASS**（并发仅 PGlite） | 同上：只下发启用位且不含 `provider` 等管理字段；上报拒绝多余字段（`userId`/`createdAt`/`count`）、非法类型与非对象；无展示、他人展示、别的广告位、昨日展示的 `complete`/`skip` 均不落库；50 并发 cap=5 恰好接受 5、45 个 429 `AD_DAILY_CAP_REACHED`；昨日 23:59:59 不占额度、今日 00:00:00 计入；改数据库会话时区结果不变；封禁用户 403；账本无广告流水 |
| 4 | 管理端 | **PASS** | 同上：operator/viewer 读 200、PATCH 与 kill-switch 403，6 次拒绝对应 6 条 `admin.ads.write_denied`，数据无变化；PATCH 审计含 before/after；kill-switch 审计含关停清单，之后用户端 `[]`、上报 403；`days=1/2/7/8/30/31/90` 的 stats 与按原始行独立计算的结果一致（含窗口边界前后 1 秒） |
| 5 | 红线扫描 | **子项 FAIL（D1）**，其余 PASS | `scan-output.txt`：`apps/`、`packages/`、`database/` 新增 799 行中无外链、脚本、iframe、追踪像素、广告 SDK、中文禁词及常见英文对应词；无依赖与锁文件改动；构建产物中的 2 处 `doubleclick` 命中是 React 的 `onDoubleClick`（`bundle-hits.txt`）。`provider` 只接受 `none`/`house`；声明拒绝标签与带协议链接，但漏掉其他链接写法（D1） |
| 6 | 后台页 | **PASS** | `browser-output.txt`、三张 `admin-*.png`：未批准及已批准未启用时只显示占位页、零广告请求、导航无入口；开启后 3 行列表、统计空态 0；启停、编辑、一键关停均二次确认，取消零写请求；operator/viewer 无写按钮、零写请求；页面打开后降权，写入被服务端拒并显示中文提示；开关中途关闭回到占位页；1440 无横向溢出（含 200 字声明）；无外部请求、无页面错误。zh/en 逐键对齐（`tests/admin/ads.test.tsx` 通过）。开发脚本复跑 PASS（`rerun-dev-*`），原截图已还原 |
| 7 | 回归 | **PASS** | `regression.txt`：`pnpm test` 97 文件 **930 passed / 0 failed**；`pnpm typecheck` 退出 0；admin/web 构建到 `/tmp` 成功并已删除 |
| 8 | 已知口径 | **写清且合理**（附 O1、O2） | 见第三节 |

## 二、缺陷清单

### D1（低）声明字段的链接过滤不完整

- 位置：`apps/api/src/routes/ads.ts` 的 `disclaimer`（正则 `/[<>]|:\/\/|www\./i`）；`apps/admin/src/pages/AdsPage.tsx` 的 `submitEdit` 用同一正则。
- 复现：开启开关后 `PATCH /api/admin/ads/placements/home_banner`，体 `{"config":{"disclaimer":"<值>"}}`。
- 实际（`blackbox-output.txt`「声明字段」段）：`t.me/some_channel`、`bet365.com`、`//a.example/x.js`、`javascript:alert(1)`、`data:text/html,hi`、`[点此](a.example)` 均返回 **200** 并落库，随 `GET /api/ads/placements` 下发。标签、`http(s)://`、`tg://`、`www.` 正确返回 400。
- 预期：声明为不含链接的纯文本（`API_SPEC`「拒绝标签与链接」）。
- 现状影响：仅 `super_admin` 可写，目前没有任何客户端渲染声明。以后客户端若做自动链接或把它当 URL 用，会变成导流入口。
- 附带：`@some_bot` 与含赌博用语的声明（如「下注赢奖金」）也被接受。规格 6.10 要求「严禁接入灰产/赌博广告素材」，是否对管理员输入加词表由 Agent 01 决定，不计入本缺陷。

### D2（低）事件上报限流实际按 IP，不按用户

- 位置：`apps/api/src/routes/ads.ts` 的 `routeRateLimit('adEvent', { byUser: true })`。限流插件在 `onRequest` 执行，早于 `preHandler` 鉴权，取不到 `req.auth`，回退为 IP。
- 复现：`RATE_LIMIT_ENABLED=true`，用户 A 连发 60 次后，同 IP 的用户 B 首次上报即 429 `RATE_LIMITED`（`blackbox-output.txt` 末段）。
- 预期：`ROUTE_RATE_LIMITS.adEvent` 注释与 `API_SPEC` 写的是按用户 60/min。
- 影响：同一出口 IP（NAT）的用户共享额度，展示会少计；不会突破每日上限。代理后依赖 `TRUST_PROXY=1`（R-07）。
- 范围：机制在公共限流层，代码里其他使用 `byUser: true` 的路由大概率同样如此（本次只实测了广告接口），非本批引入。

## 三、已知口径核对

| 口径 | 判断 |
| --- | --- |
| 关开关后已启用广告位保留启用状态，重开恢复下发 | 实测一致；D-85、PROGRESS 已写明。合理，见 O1 |
| `adFree` 未接入，开启前必须先接 | 广告代码中无 `adFree`；D-85、TASKS、PROGRESS 已写明。是开启 `v10.ads` 的前置阻断项 |
| web 主包 506 kB 超过 500 kB | 实测 506.38 kB 并有 Vite 告警；PROGRESS 已记录。违反 M4_SPEC「主包 < 500 kB」与 M4-F12 验收口径，建议单独立项；本次未构建 `f2c6c20` 之前的版本对比基线 |
| 未做 `POST /api/admin/ads/placements` | **不是 M4-B20/F11 必做项**：M4_SPEC 6.10 的 API 草案只列 `GET/PATCH` 与 stats，M4_TASKS 两行未要求新增接口；`API_SPEC` 交接要点第 3 条已写明没有新建/删除接口 |
| 未做地域定向 | 规格 6.10 功能描述提到「地域/语言定向」，只做了语言；D-85 已写明原因（服务端无可靠地域来源） |

## 四、观察项（不计缺陷）

- O1：开关关闭后 kill-switch 不可用。若当时忘了先关停，想清除启用状态只能重开开关再关停，期间会短暂下发。现无客户端，无实际影响。
- O2：「语言限制由将来的客户端执行」，服务端不过滤；接客户端时须补。
- O3：`PATCH` 与 kill-switch 的审计未记 IP（`write_denied` 记了）。
- O4：开关关闭时 operator 的写请求直接 403 `FEATURE_DISABLED`，不记 `write_denied`（门禁先于角色检查）。
- O5：`TRUNCATE ad_events` 不受行级触发器限制（需数据库直连权限）。
- O6：`complete`/`skip` 只配对当日展示，零点前展示、零点后完成会记为 `no_impression`。
- O7：后台页角色取自登录时保存的会话，降权后需重新登录界面才变只读；服务端已拦截。属后台全局行为。

## 五、未覆盖

- 独立 PostgreSQL：未验证迁移与 advisory lock 下的真实并发。PGlite 单连接，50 并发实际串行执行；本机 Docker 处于手动暂停状态，未擅自恢复。
- Mini App 只看了未经 Telegram 登录的首页，加静态扫描与开发的红线测试；未逐页走查，未做真机。
- 后台页只验 1440 宽、浅色、中文界面（en 字典未被界面使用）。
- 线上只做了 `/api/health` 与文件时间/进程核对，未读线上开关与库（`live-readonly.txt`）。

## 六、给 Agent 01 的修复清单

1. D1：收紧声明校验（拒绝 `//`、`javascript:`/`data:` 等协议、裸域名与 `t.me/`），前后端用同一规则，补测试。开启 `v10.ads` 前完成。
2. D2：让按用户限流在鉴权之后取键（公共层处理，一并核对其他 `byUser` 路由），或把文档改成按 IP。
3. 开启前置项（已知）：接线 `adFree`；在独立 PostgreSQL 复验并发上限。

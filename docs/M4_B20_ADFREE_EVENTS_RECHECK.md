# M4-B20 adFree 事件上报拒收独立复核（Agent 03，2027-01-02）

对象：`f2610e8`（fix(m4-b20): adFree 会员的广告事件上报一并拒收，D-87），基线 `f2610e8^`（`b01f0f6`）。证据：`docs/evidence/m4-b20-adfree-events-recheck/`。

## 结论

**PASS。** 有效 `adFree` 会员调 `POST /api/ads/events` 返回 403 `AD_PLACEMENT_DISABLED`，不落库；非受影响用户行为不变；未发现功能缺陷和绕过路径。2 项低级发现（F1 文档、F2 测试缺口），3 项观察项，均不要求回滚。

## 仓库状态

- 开始时 HEAD `f2610e8`，工作树仅 `tests/web/web-app.test.tsx` 一处他人未提交改动，与预期一致。
- 复核期间仓库继续前进：出现 `f6e5aa8`（仅 `DECISIONS`/`PROGRESS`/`TASKS`，记录 D-88：内测站部署 `f2610e8` 并开启 `v10.ads`），工作树另增他人未提交的 `apps/web` 广告位改动与测试。以上均不在复核范围，本次未改、未提交、未还原。
- 按 D-88 与 `PROGRESS` 记录，线上现状是 `v10.ads` 已开、三个广告位停用、`v10.membership` 关闭（此时 `adFree` 不生效）。本次未访问线上核对。

## 方法

`git archive f2610e8` 到临时目录（不含 `.env`、`.pglite`、`.git` 和他人未提交改动），`cp -cR` 克隆 `node_modules`。行为用自写探针（`probe.test.ts.txt`，Fastify `inject` + 内存 PGlite）验证；反向验证在临时副本内改 `services/ads.ts`，结束后还原。未启动 4010，未动 4000 进程、线上库、`dist`、开关。

## 对照

| 项 | 结果 |
| --- | --- |
| diff 范围 | 5 个文件：`services/ads.ts` +2、`API_SPEC`、`DECISIONS`、`PROGRESS`、`tests/v10-ads.test.ts`。无迁移、无 flag、无无关改动 |
| 文档与代码 | `API_SPEC`、D-87 描述与代码一致；`PROGRESS` 条目见 F1 |
| 有效会员：3 广告位 × 3 事件类型 × 各 3 次重复 | PASS，27 次全部 403 `AD_PLACEMENT_DISABLED` |
| 有效会员：10 个并发展示 | PASS，全部 403 |
| 不落库、不影响计数与发奖 | PASS：`ad_events` 0 行，后台统计不变；`public` 下除 `sessions` 外 67 张表行数与内容摘要不变（比较时忽略 `last_seen_at`、`updated_at` 等时间列）。广告事件本身不发奖 |
| 非会员、未含 `adFree` 的套餐、已过期、未到开始时间 | PASS：展示/完成照常记录，无展示的 skip 仍为 `no_impression`，达上限仍 429 |
| `v10.membership` 关闭 / 重开 / 会员取消 | PASS：放行 / 拒收 / 放行 |
| `v10.ads` 关闭 | PASS：会员与非会员均 403，口径不变 |
| 判断顺序与错误码 | 401 → 开关 preHandler → 参数校验 400 → 事务内：开关复核、广告位启用、`adFree`、每日上限 429、配对 `no_impression`。错误码与停用广告位一致；会员即使已达上限也返回 403 而非 429（代码正确，现有测试未锁定，见 F2）；非法事件类型仍 400，匿名仍 401 |
| 绕过路径 | 全仓 `ad_events` 只有 `recordAdEvent` 一处写入；读取方只有上限计数与后台统计；无其它广告上报或广告发奖接口 |

## 实跑数字（临时副本，`f2610e8`）

- `pnpm_config_verify_deps_before_run=false pnpm test`：99 文件 / 943 passed / 0 failed，退出码 0。
- `pnpm_config_verify_deps_before_run=false pnpm typecheck`：退出码 0。
- 探针：3/3 通过（`probe-output.txt`）。

## 反向验证

「现有」= `v10-ads.test.ts` + `v10-ads-redlines.test.ts`（13 项）；「探针」= 本次 3 项。

| 变异 | 现有 | 探针 |
| --- | --- | --- |
| M1 删除 `adFree` 判断 | 抓到（1 失败） | 抓到 |
| M2 只拒 impression | 抓到 | 抓到 |
| M3 只拒 complete/skip | 抓到 | 抓到 |
| M4 只拒 `home_banner` | **漏** | 抓到 |
| M5 判断移到 `no_impression` 与写入之间 | 抓到 | 抓到 |
| M6 判断移到每日上限之后 | **漏** | 抓到 |
| M7 改为 200 `accepted:false` | 抓到 | 抓到 |
| M8 事务外先写入再拒收 | 抓到 | 抓到 |
| M9 事务内写入后拒收 | 漏（等价变异，事务回滚） | 通过（同左） |
| M10 任何生效会员一律拒 | 抓到 | 抓到 |
| M11 忽略到期时间 | **漏** | 抓到 |
| M12 忽略取消状态 | 抓到 | 抓到 |
| M13 忽略 `v10.membership` 开关 | **漏** | 抓到 |
| M14 换错误码 | 抓到 | 抓到 |
| 还原 | 13/13 | 3/3 |

M11–M13 第一轮的变异 SQL 列名写错（应为 `perks_json`），报 500，结果作废；表中是改正后的第二轮（`reverse-verify.txt` 两轮都保留）。

## 发现

- **F1（低，文档）** `PROGRESS` 中 Agent 01 的条目写「实跑数字见本条提交时的全量测试与 typecheck」，但提交信息和文档里都没有数字。建议补记（本次实测 943 passed、typecheck 0，系复核方数字，不能代替开发方自测记录）。
- **F2（低，测试缺口）** 现有测试抓不到 M4、M6、M11、M13：会员上报只测了 `home_banner`、且未达上限；过期和总开关关闭后只断言了广告位下发，没有断言上报。当前实现复用 `usersWithPerk` 且判断位置正确，所以只是回归保护不足。建议在现有用例补：会员对另一广告位上报、会员已达上限时仍 403、过期与总开关关闭后上报 200。

## 观察项

- **O1（边界，合理）** 展示后、上报 complete/skip 前开通 `adFree`：complete/skip 返回 403，此前的展示保留，统计里该展示没有结果（完成率略低）。符合 D-87「上报时判定、此前事件保留」；客户端应静默忽略该 403。事件不作结算依据，定级为观察项。
- **O2（仅读代码，未实测）** 会员授予与事件事务不互斥：授予恰好在权益检查之后、事件写入之前提交时，可能多记一条。可视为事件发生在开通之前，无需处理。
- **O3（低，文档）** `API_SPEC` 把上报拒收写在 `GET /api/ads/placements` 那一行；`POST /api/ads/events` 行和下方「门禁与错误」段没有提 `adFree`。对接客户端时容易漏看。

## 未覆盖

独立 PostgreSQL（仅内存 PGlite，并发结论限于此）；多实例；4010 / 真实网络 HTTP 黑盒；线上实例与开关现状；浏览器与 Telegram 客户端；他人未提交的 `apps/web` 广告位代码（含它如何处理该 403）。

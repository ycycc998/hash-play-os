# M5-A05 全量回归 + 独立验收 + 交付文档证据

- 日期：2027-01-01（Asia/Phnom_Penh）；角色：Agent 03（独立复核）。
- 结论：**PASS**（全量回归、双库迁移、隔离 HTTP、浏览器、DSH 复核、禁词/隐私扫描、交付文档全部完成；质量门禁发现 1 处可复现测试稳定性缺陷并已最小修复 `704da6c`，修复后 6/6 PASS；剩余极端负载观察 R-27）。

## 1. 全量回归（独立实跑）

| 命令 | 结果 |
| --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm test` | **88 文件 845 passed / 0 failed / 0 skipped**（Duration 171.90s，退出 0） |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 退出 0（database / achievement-engine / game-engine / point-engine / shared-types / api / bot / web / admin + 根 `tsc --noEmit`） |
| `pnpm --filter web exec vite build --outDir /tmp/hash-m5a-web-dist --emptyOutDir` | 退出 0（`✓ built in 544ms`） |
| `pnpm --filter admin exec vite build --outDir /tmp/hash-m5a-admin-dist --emptyOutDir` | 退出 0（`✓ built in 805ms`） |

原始日志（gitignored）：`artifacts/m5-a-regression/{test,typecheck,build-web,build-admin}.log`。

## 2. 质量门禁（`node scripts/quality-gate.mjs`）

| 次 | 结果 | 明细 |
| --- | --- | --- |
| 第 1 次（修复前） | **5/6 PASS**（406.0s，退出 1） | typecheck PASS 21.9s；build PASS 9.6s（线上 dist 哈希未变）；banned PASS；migrate PASS（23 迁移首跑 23 / 重复 0 / 重开 0）；browser PASS（116 断言）；**test FAIL**：`tests/web/web-app.test.tsx:455` `findByAltText` 默认 1s 超时（当时 load ≈18，另一工作区并行 vitest 争用 CPU；该文件 844/845 通过） |
| 第 2 次（修复前） | **5/6 PASS**（270.1s，退出 1） | 其余 5 项全部 PASS；**test FAIL**：`tests/static-hosting.test.ts` beforeAll 30s hook 超时 + `tests/web/v11-notify-prefs.test.tsx:178` 数据加载竞态（`expected 5 switches got 1`） |
| 第 3 次（修复前） | **5/6 PASS**（279.5s，退出 1） | 其余 5 项全部 PASS；**test FAIL**：`tests/web/v11-notify-prefs.test.tsx:178` 同一竞态（844/845 通过） |
| 最小修复 | 独立提交 **`704da6c`**（`fix(web)`，1 行） | `apps/web/src/components/NotificationPrefsSection.tsx` 加载骨架复用 `data-testid="notify-prefs"` → 加载态改用 `notify-prefs-loading`（数据/错误态保持 `notify-prefs`）；用户可见文案/布局/交互/接口不变；未修改任何测试。修复后 `tests/web/v11-notify-prefs.test.tsx` 7/7 passed |
| 第 4 次（修复后） | **6/6 PASS（138.2s，退出 0）** | typecheck PASS 11.2s；test PASS 106.7s（**88 文件 845 passed / 0 failed / 0 skipped**）；build PASS 1.2s（线上 dist 哈希未变）；banned PASS（0 违规 + 1 内部黑名单行豁免）；migrate PASS（23 迁移）；browser PASS（116 断言，隔离 4010 + 独立库 + `/tmp` 构建）。摘要 `quality-gate-run4-summary.json`，日志摘要 `regression.txt` |
| 修复后复跑 | — | 全量 `pnpm test` **88 文件 845 passed**（108.44s，退出 0）；`pnpm typecheck` 退出 0；web/admin `/tmp` 重构 exit 0；独立浏览器验收在最终 HEAD 重跑 **166/166 PASS**；`apps/web/src` 仅此 1 行产品改动 |

## 3. M5-B12 DSH 独立复核（`dsh-v11.json`）

- `artifacts/m5-a/a05-dsh.ts`（隔离 4010 + 独立 PGlite + pino 自定义 stream 捕获慢日志）：**10/10 PASS**。
- 401/403 语义不变：无/错/用户 token/管理员 token → `401 DSH_UNAUTHORIZED`；正确 token + `v10.dsh_status=false` → `403 DSH_DISABLED`。
- 200：`v11 = {seasonsActive:1, seasonClaims24h:2, streakActiveUsers24h:2, leaderboardOptInCount:1}` 与独立 SQL 期望完全一致（断签用户不计、未 opt-in 不计、draft 赛季不计）；`v11` 恰好 4 键。
- 递归键名白名单：无 `telegramId/telegram_id/username/userId/serverSeed/password/email/ip/token`；响应文本不含测试用户名/telegram id/只读 token。
- 慢查询日志（`SLOW_QUERY_LOG_MS=0`）：捕获 5 条，逻辑名 `dsh.flag_gate / dsh.schema_version / dsh.feature_flags / dsh.activity24h / dsh.v11_metrics`；每条仅 `{event:'slow_query', query, durationMs, thresholdMs}`（pino 附加 `level/time/pid/hostname/reqId/msg`），无 SQL 文本/参数/URL/IP/token/PII。
- 只读：请求前后 `feature_flags` 行数不变（29）。

## 4. 交付文档与索引

- `docs/M5_ACCEPTANCE.md`：M5-A01..A05 逐项验收标准 → PASS → 证据路径与数字。
- `docs/V11_LAUNCH_APPLICATION.md`：一页上线申请书（做了什么、测试数字、开启方式 6 个 `v11.*` + 迁移 `0021`/`0022`、已知风险、待批准事项、回滚方案）。
- `docs/RISKS.md`：追加 M5 观察项 R-26（内部标识符 `streak.bonus`）、R-27（高负载下限时测试偶发超时）、R-28（榜单 60s 缓存下昵称延迟）及最小修复建议；R-25 补充 V1.1 6 个 `v11.*` 默认关闭说明。
- `docs/TASKS.md`：新增 M5-A01..A05 行（真实状态 + 证据）。
- `docs/PROGRESS.md` / `docs/CHANGELOG.md`：顶部追加本次独立验收记录。
- 证据：`docs/evidence/m5-a01/`～`docs/evidence/m5-a04/`（各含 `verification.md` + JSON 结果 + 截图 + 禁词扫描）、`docs/evidence/m5-a05/`（本文件、`dsh-v11.json`、`banned-scan.txt`）。

# M4-F12 前端性能优化与视觉回归证据（未部署）

日期：2026-12-30（Asia/Phnom_Penh）。范围：Agent 02 的 M4-F12；开发自测记录，不代表 Agent 03 独立验收；未触碰线上 4000、`.pglite`、`.env`、`dist`，未 push。

> 体积数字已于 2027-01-02 按提交 `0092bc4` 重新实测并原地更新（原值：web 450,229 bytes、admin 343,402 bytes）。其余结果仍是 2026-12-30 的记录，[build.txt](build.txt) 也仍是当时的构建输出。

## 改动

- 路由级懒加载代码分割：
  - `apps/web/src/App.tsx`：除登录门禁所需 `LoginPage` 与 `NotFoundPage` 外，全部页面（首页/积分/任务/分享/好友/成就/活动/反馈/解谜/权益/我的/通知/即将开放/游戏大厅与游戏页/历史/验证）改为 `React.lazy` 动态 import；`AppShell.tsx` 在 `<Outlet />` 外增加 `Suspense` 页面级加载占位，切页时保留外壳。
  - `apps/admin/src/App.tsx`：除登录页与 404 外的全部后台页面改为 `React.lazy` 动态 import；`AdminLayout.tsx` 在 `<Outlet />` 外增加 `Suspense` 占位。
- 测试稳定性：`tests/admin/admin-app.test.tsx` 审计日志行改为异步断言；`tests/web/v10-racing.test.tsx` 轨迹面板等待轨迹数据到达后再断言，避免懒加载后的时序抖动。

## 实测结果

| 检查 | 真实结果 | 证据 |
| --- | --- | --- |
| `pnpm --filter web exec vite build --outDir /tmp/hash-f12-web --emptyOutDir` | 成功，**无 >500 kB chunk 警告**；主入口 `index-C2FxKBWQ.js` 460,840 bytes（460.84 kB），61 个 JS chunk，最大懒加载 chunk 47.28 kB（`en` 语言包） | 2027-01-02 实测（`0092bc4`） |
| `pnpm --filter admin exec vite build --outDir /tmp/hash-f12-admin --emptyOutDir` | 成功，**无 >500 kB chunk 警告**；主入口 `index-DtP5pWNe.js` 358,179 bytes（358.18 kB），47 个 JS chunk，最大懒加载 chunk 55.87 kB | 2027-01-02 实测（`0092bc4`） |
| `pnpm exec tsx scripts/f12-frontend-check.ts`（4010 + `artifacts/tmp-pglite-f12` + `/tmp` 构建） | **43 项检查 PASS**：web 10 路由 × 浅/深色 × 390×844 横向溢出 delta 均为 0；admin 5 路由 1440×900 溢出 delta 均为 0；console error 0、无意外失败请求 | [browser.txt](browser.txt)、截图 `web-home-{light,dark}-390.png` / `web-puzzles-{light,dark}-390.png` |
| `pnpm_config_verify_deps_before_run=false pnpm test` | 阈值前先修抖动：脚本复跑 551/551；最近一次全量 52 文件 551 passed / 0 failed / 0 skipped | 下方说明 |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace + 根 tsc 退出 0 |  |
| 禁词扫描 | `apps/web/src` + `apps/admin/src` 0 命中 |  |

补充：
- 首屏入口 JS 对比改造前（web 581.32 kB / admin 573.64 kB）现为 **460.84 kB** 与 **358.18 kB**，且构建不再出现 >500 kB chunk 提醒。
- 全量测试中途曾出现一次 `tests/admin/admin-app.test.tsx` 审计日志同步断言失败（懒加载后表格先渲染表头再出数据），已改为异步；随后一次全量又出现 `tests/web/v10-racing.test.tsx` 轨迹降级断言时序抖动，已改为等待 `data-reduced-motion` 后再断言；修复后全量 551/551 通过。
- 临时构建输出到 `/tmp` 后已删除，`apps/web/dist` 与 `apps/admin/dist` 未改动（时间戳保持 2026-12-29 22:20）。`artifacts/tmp-pglite-f12` 已在脚本 finally 中清理。

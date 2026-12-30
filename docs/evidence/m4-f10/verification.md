# M4-F10 客服中心与风控告警前端交付证据（未部署）

日期：2026-12-31（Asia/Phnom_Penh）。范围：Mini App 客服中心（FAQ + 多轮工单 + 满意度评价）、后台客服工作台、后台风控告警处置页与后台导航；开发自测记录，不代表 Agent 03 独立验收；未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关，未部署、未 push。

## 实测结果

| 命令 | 真实结果 |
| --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/web/v10-support.test.tsx tests/admin/v10-support.test.tsx tests/admin/v10-risk.test.tsx tests/admin/v10-nav.test.tsx` | 4 文件、**23 passed**（web 9 / admin support 5 / admin risk 5 / admin nav 4） |
| `pnpm_config_verify_deps_before_run=false pnpm test` | 65 文件、**667 passed / 0 failed / 0 skipped**（基线 632 + B17 7 + B18 5 + F10 23） |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace + 根 tsc 退出 0 |
| 禁词扫描 | 通过（`tests/web/points.test.tsx` 全源码扫描 0 命中） |
| `pnpm --filter web exec vite build --outDir /tmp/hash-m4f10-web-dist` | 成功（输出 `/tmp` 后删除；主入口 483.93 kB，新增 `SupportPage` 懒加载 chunk）；线上 `apps/web/dist/index.html` mtime 保持 2026-12-30 20:41:33 |
| `pnpm --filter admin exec vite build --outDir /tmp/hash-m4f10-admin-dist` | 成功（输出 `/tmp` 后删除；主入口 347.50 kB，新增 `SupportPage`/`RiskPage` 懒加载 chunk）；线上 `apps/admin/dist/index.html` mtime 保持 2026-12-30 20:41:35 |

## 覆盖

- `apps/web/src/pages/SupportPage.tsx`（`/support`，`v10.support` 门禁，flag 关零业务请求）：FAQ（`GET /api/support/faq` + zh/en `support.faq.*`）、`GET /api/support/tickets` 我的工单/空态 0、`POST /api/support/tickets` 新工单（分类 + 纯文本 1–1000 字校验）、`POST .../messages` 多轮消息、`POST .../rate` 1–5 评价、关闭工单提示且隐藏追加表单；全部消息纯文本渲染（不使用 `dangerouslySetInnerHTML`）；`RATE_LIMITED` / `TICKET_CLOSED`（重取真实工单）/ `FEATURE_DISABLED` 等错误与重试。
- `apps/web/src/pages/MePage.tsx` + `lib/features.ts` + `App.tsx`：`FEATURE_KEYS` 增加 `v10.support`；「我的」入口 `me-link-support` 按 flag 显隐；`/support` 懒加载路由。
- `apps/web/src/i18n/locales/zh.ts` / `en.ts`：`support.*` 新增约 45 个页面 key，递归 key/占位符对齐，禁词 0 命中。
- `apps/admin/src/pages/SupportPage.tsx`（`/support`，`v10.support` 门禁）：状态/优先级/分类筛选 + 分页、纯文本消息记录、回复（`POST .../reply`，触发 `support_reply` 通知说明）、状态/优先级/分类保存（仅发送变更字段；改为关闭需二次确认）、分配给我（`assignedAdminId`）；`TICKET_CLOSED` / `TICKET_NOT_FOUND` / `FEATURE_DISABLED` 错误提示；viewer 只读零写。
- `apps/admin/src/pages/RiskPage.tsx`（`/risk`，`v10.risk` 门禁）：规则列表（阈值/严重级/仅告警/状态），仅 super_admin 可见启停按钮并二次确认；告警状态/严重级筛选 + 分页；告警证据 JSON 纯文本展示防 XSS；显式扫描 `POST /api/admin/risk/scan`；告警详情确认/误报弹窗 + 可选原因 ≤200（`PATCH /api/admin/risk/alerts/:id`）；`RISK_ALERT_NOT_FOUND` / `FEATURE_DISABLED` 错误；viewer 只读零写。
- `apps/admin/src/components/AdminLayout.tsx` + `App.tsx` + `lib/v10.ts`：按 flag 显隐「客服中心」「风控审计」导航与标题；两条路由懒加载；状态/分类/优先级/严重级等中文标签与路径辅助。
- 测试：`tests/web/v10-support.test.tsx`(9)、`tests/admin/v10-support.test.tsx`(5)、`tests/admin/v10-risk.test.tsx`(5)、`tests/admin/v10-nav.test.tsx`(4)，覆盖 flag 关零请求、FAQ/列表/空态/错误码、纯文本 XSS、二次确认不发/发请求、筛选分页、评价、关闭态、viewer 只读、导航显隐。

## 未做 / 边界

- 未部署到内测站，未合并、未 push（当前分支同时含 M4-B18 后端与 M4-F10 前端改动）。
- M4-B16 游戏工厂 + M4-F09 前端、M4-B19 DSH、M4-B20/B21 + M4-F11（需批准）、M4-B22、M4-A04–A07 未做。
- 未跑真实浏览器 390×844 像素溢出截图（按现有布局与组件约束实现，留待 Agent 03 验收）。

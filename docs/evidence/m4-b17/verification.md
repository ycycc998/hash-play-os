# M4-B17 客服中心多轮工单后端交付证据（未部署）

日期：2026-12-31（Asia/Phnom_Penh）。范围：Agent 01 的 M4-B17 客服中心多轮工单 API 与迁移 `0016_v10_support_tickets.sql`；开发自测记录，不代表 Agent 03 独立验收；未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关，未 push。

## 实测结果

| 命令 | 真实结果 |
| --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/v10-support.test.ts` | 1 文件、**7 passed** |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/features-api.test.ts tests/v10-duel.test.ts tests/v05-feedback.test.ts tests/web/unit.test.ts tests/admin/features.test.tsx` | 5 文件、**60 passed** |
| `pnpm_config_verify_deps_before_run=false pnpm test` | 60 文件、**639 passed / 0 failed / 0 skipped**（基线 632 + 新 7） |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace + 根 tsc 退出 0 |
| 禁词扫描 `tests/web/points.test.tsx`（全量扫描 apps/web/src 与 apps/admin/src） | 通过（0 命中；修正 FAQ 措辞避免出现禁词） |

## 覆盖

- `database/migrations/0016_v10_support_tickets.sql`：`feedback_tickets` 扩展 `assigned_admin_id`（FK admins 可空）、`priority`（low/normal/high 默认 normal）、`category`（general/account/invite/points/game/other 默认 general）、`rating`（1–5 可空）及 CHECK/索引；`ticket_messages`（`sender_type ∈ user/admin/system`、`sender_id`、纯文本 1–1000 字）与索引；历史 `feedback_tickets.body` / `feedback_replies` 幂等回填；种子 `v10.support` 默认 false、`requires_approval=false`。
- `database/src/schema.ts`：`feedbackTickets` 追加列与 `ticketMessages` Drizzle 映射/类型导出。
- `packages/shared-types/src/index.ts`：错误码 `TICKET_NOT_FOUND`/`TICKET_CLOSED`；路径 `supportFaq/supportTickets/supportTicket/supportTicketMessages/supportTicketRate/adminSupportTickets/adminSupportTicket/adminSupportTicketReply`；Support FAQ/工单/消息/评价/管理端 DTO 与常量。
- `apps/api/src/services/support.ts` + `routes/support.ts` + `schemas.ts` + `app.ts`：受 `v10.support` 门禁，用户 token 与管理 token 隔离；FAQ 静态 4 条；创建工单写首条用户消息、限频 5 条/小时；纯文本 1–1000 字 strict 校验；本人列表/详情；跨用户 404 `TICKET_NOT_FOUND`；追加消息重开 `replied→open`；关闭工单用户/客服追加均 409 `TICKET_CLOSED`；评价 1–5 可更新；管理端列表筛选（status/priority/category/assignedAdminId）+分页+`userDisplayName` 不含 `telegramId`；客服回复写 `support_reply` 通知（豁免 `notify_opt_in`）与 `admin.support.replied` 审计（不含正文）；PATCH 状态/优先级/分类/分派写 `admin.support.updated` before/after；viewer 写先写 `admin.support.write_denied` 审计再 403 `ADMIN_FORBIDDEN`。
- 文案：web zh/en errors 新增 2 个错误码与 `support.faq.*` 4 条 FAQ 文案（key/占位符对齐）；admin 错误字典与 `features-i18n` 新增 `v10.support` 名称；`tests/features-api.test.ts` 同步迁移计数 17、flag 列表/总数 20；`tests/v10-duel.test.ts` flag 总数 20。
- `tests/v10-support.test.ts`（7）：flag 关闭全部接口 403 `FEATURE_DISABLED` 与未登录 401；FAQ 与双向鉴权；创建校验/限频 429；纯文本原样保存/跨用户 404/非法 uuid 400/本人列表；多轮消息与回复通知/审计/重开；后台筛选分页/viewer 拒绝审计/分派与更新审计/未知与非法入参；关闭工单 409 与评价 1–5。

## 未做 / 边界

- 未部署到内测站（未迁移 `.pglite`、未改 `dist`/开关/线上 4000），未合并、未 push。
- M4-F10 前端（Mini App 客服/FAQ、后台工作台与风控告警页）未做；M4-B18 风控、M4-B19–B22、M4-A04 未做。
- 仅使用测试内存 PGlite 验证迁移幂等与接口，未在独立 PostgreSQL 实例复跑（留待 M4-A06）。
- 未实现正文敏感词过滤（M4_SPEC 风险缓解项，非验收硬性项）；仅做长度/控制字符/strict schema 校验与限频。

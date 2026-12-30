# M4-B18 风控审计后端交付证据（未部署）

日期：2026-12-31（Asia/Phnom_Penh）。范围：Agent 01 的 M4-B18 风控审计 API 与迁移 `0017_v10_risk_audit.sql`；开发自测记录，不代表 Agent 03 独立验收；未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关，未部署、未 push。

## 实测结果

| 命令 | 真实结果 |
| --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/v10-risk.test.ts` | 1 文件、**5 passed** |
| `pnpm_config_verify_deps_before_run=false pnpm test` | 61 文件、**644 passed / 0 failed / 0 skipped**（基线 632 + B17 7 + B18 5） |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace + 根 tsc 退出 0 |

## 覆盖

- `database/migrations/0017_v10_risk_audit.sql`：`risk_rules`（4 条种子规则均 `enabled=true`、`action='alert_only'`、阈值/严重级）；`risk_alerts`（`user_id` 可空、`rule_code` FK、`severity/evidence_json/status/handled_by/handled_at/created_at`、open/处置 CHECK、4 个索引）；种子 `v10.risk` 默认 false、`requires_approval=false`。
- `database/src/schema.ts`：`riskRules` / `riskAlerts` Drizzle 映射与行类型导出。
- `packages/shared-types/src/index.ts`：错误码 `RISK_RULE_NOT_FOUND` / `RISK_ALERT_NOT_FOUND`；API 路径 `adminRiskRules/adminRiskRule/adminRiskAlerts/adminRiskAlert/adminRiskScan`；`RiskRuleItem`、`RiskAlertItem`、`AdminRiskRulesResponse`、`AdminRiskRuleResponse`、`UpdateAdminRiskRuleRequest`、`AdminRiskAlertsResponse`、`UpdateAdminRiskAlertRequest`、`AdminRiskAlertResponse`、`AdminRiskScanResponse` 与枚举常量。
- `apps/api/src/services/risk.ts` + `routes/risk.ts` + `schemas.ts` + `app.ts`：受 `v10.risk` 门禁；全部管理员可读，规则 PATCH 仅 super_admin，告警 PATCH/扫描 super_admin/operator，viewer 写先写 `admin.risk.write_denied` 审计再 403 `ADMIN_FORBIDDEN`；惰性扫描（`GET alerts` 读取前）与显式 `POST /scan` 幂等去重；真实事实表来源：`invite_events`（`invite_bound` 按邀请人 / `bind_rejected` 按用户）、`user_puzzle_attempts`（失败按用户）、`audit_logs`（admin `%write_denied` 按管理员，alert `user_id=null`）；告警处置写 `handled_by/handled_at` 与 `admin.risk.alert_updated`（before/after + 可选 note ≤200），规则启停写 `admin.risk.rule_updated`；不修改用户 `status`，evidence 不含完整 IP。
- 文案：web zh/en 与 admin 错误字典新增 2 个错误码；admin `features-i18n` 增加 `v10.risk` 名称；`tests/features-api.test.ts` 同步迁移 18 / flag 21，`tests/v10-duel.test.ts` flag 总数 21。
- `tests/v10-risk.test.ts`（5）：flag 关闭全部接口 403 与未登录/用户 token 401；规则列表与 super_admin 启停/拒绝审计/校验/未知规则；四类真实事实表触发告警 + 去重 + 筛选分页 + 无 telegramId/无 IP；告警确认/误报留原因与审计 + viewer 拒绝审计 + 非法入参/未知告警；停用规则抑制新告警与重新启用恢复、所有规则 `alert_only` 且用户仍为 active。

## 未做 / 边界

- 未部署到内测站（未迁移 `.pglite`、未改 `dist`/开关/线上 4000），未合并、未 push。
- M4-F10 前端（客服/风控后台页面）未做；M4-B19–B22、M4-A04 未做。
- 规则可调阈值/严重级未在本批提供（PATCH 仅 `{enabled}`）；仅内存 PGlite 验证，未在独立 PostgreSQL 实例复跑。

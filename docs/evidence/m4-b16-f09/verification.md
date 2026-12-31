# M4-B16 + M4-F09 游戏工厂 API 与后台配置器页交付证据（未部署）

日期：2026-12-31（Asia/Phnom_Penh）。范围：Agent 01 的 M4-B16（游戏工厂草稿/模板校验/发布 API）与 Agent 02 的 M4-F09（后台游戏工厂配置器页）；开发自测记录，不代表 Agent 03 独立验收；未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关，未部署、未 push。

## 实测结果

| 命令 | 真实结果 |
| --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/v10-factory.test.ts tests/admin/v10-factory.test.tsx tests/admin/v10-nav.test.tsx` | 3 文件、**16 passed**（后端 factory 5 / admin factory 6 / admin nav 5） |
| `pnpm_config_verify_deps_before_run=false pnpm test` | 70 文件、**695 passed / 0 failed / 0 skipped**（基线 632 + B17 7 + B18 5 + F10 23 + B19 5 + B22 11 + B16/F09 12） |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace + 根 tsc 退出 0 |

## 覆盖

- `database/migrations/0020_v10_game_factory.sql`：`game_factory_drafts`（`game_code ~ '^[a-z][a-z0-9_]{2,31}$'`、`template_type ∈ 4 模板`、`status ∈ draft|validated|published|archived`、`params_json` object、`created_by/approved_by` FK admins、索引）；seed `v10.factory` 默认 false、`requires_approval=false`；无脚本/赔率/资金字段。
- `database/src/schema.ts`：`gameFactoryDrafts` Drizzle 映射与 `GameFactoryDraftRow`。
- `packages/shared-types/src/index.ts`：错误码 `FACTORY_CONFIG_INVALID` / `FACTORY_MODULE_EXISTS`；路径 `adminFactoryDrafts/adminFactoryDraft/adminFactoryDraftValidate/adminFactoryDraftPublish`；`FACTORY_TEMPLATE_TYPES` / `FACTORY_DRAFT_STATUSES` 与 DTO（draft/publish/module）。
- `apps/api/src/services/factory.ts` + `routes/factory.ts` + `app.ts`：4 种白名单模板（`mod_bucket` / `range_split` / `wheel_sector` / `coin_flip`）`.strict()` + 令牌正则 + 数量/唯一/递增/等分检查 + 1000 样本边界模拟 + 0–9999 全量可达性；脚本字符串/`constructor`/`prototype`/多余字段/坏 gameCode 返回 400 `FACTORY_CONFIG_INVALID`（含 `__proto__` 的 JSON 由 Fastify secure-json-parse 在路由前 400 拒绝，未生效污染）；`GET/POST /api/admin/factory/drafts`、`POST .../:id/validate`（写 `admin.factory.draft_validated` 含 simulationSamples=1000）、`POST .../:id/publish`（仅 super_admin，未校验 400，目标模块已存在 409 `FACTORY_MODULE_EXISTS`，事务写 `game_modules(enabled=false)` + `game_rule_versions` 不可变快照 + `admin.factory.published`）；viewer/operator 越权写先审计 `admin.factory.write_denied` 再 403 `ADMIN_FORBIDDEN`；`services/games.ts modules()` 仅返回 `GAME_CODES` 白名单模块，发布后 `/api/games` 仍 200 且既有轮次 verify 仍 valid。
- `apps/admin/src/pages/FactoryPage.tsx` + `lib/v10.ts` + `App.tsx` + `AdminLayout.tsx`：`/admin/factory` 懒加载路由与按 flag 显隐导航；结构化表单（无脚本/textarea 输入）创建草稿、校验、super_admin 二次确认发布并展示已发布模块（默认停用）；operator 提示「仅超级管理员可发布」，viewer 只读零写；错误码 `FACTORY_CONFIG_INVALID` / `FACTORY_MODULE_EXISTS` / `FEATURE_DISABLED` 映射。
- 文案/文案同步：web zh/en 与 admin 错误字典新增 2 个错误码；admin `features-i18n` 增加 `name_v10_factory`；`tests/features-api.test.ts` 同步迁移 21 / flag 23；`tests/v10-duel.test.ts` flag 列表 23；`tests/v10-dsh.test.ts` flag 总数动态取真实行数。
- 测试：`tests/v10-factory.test.ts`（5：默认关闭 403/401、20 组非法配置 400 且零草稿、operator 4 模板创建+校验与 viewer 拒绝审计、super_admin 发布/快照不可变/历史局复算/重复模块 409/已发布不可再校验、篡改参数/未知草稿/非法 uuid）；`tests/admin/v10-factory.test.tsx`（6：flag 关零请求、operator 列表+结构化创建+校验无发布、创建错误映射、super_admin 发布二次确认+冲突错误、viewer 只读零写、加载 FEATURE_DISABLED）；`tests/admin/v10-nav.test.tsx` 扩展游戏工厂导航显隐与直达 flag 关零业务请求。

## 未做 / 边界

- 未部署到内测站（未迁移 `.pglite`、未改 `dist`/开关/线上 4000），未合并、未 push；`0020` 仅用于测试内存 PGlite。
- 引擎 `GAME_CODES` 未扩展：工厂发布的新模块仅生成 `game_modules(enabled=false)` + 规则快照，未进入 `/api/games` 大厅/可玩流程（后续如需实际可玩须同步引擎评估器与前端，属独立变更）。
- 草稿归档/删除与阈值区间预览 UI 未做（仅创建/校验/发布）；M4-B20–B21 + M4-F11（商业化/第三方，需批准）与 M4-A04–A07 验收未做。

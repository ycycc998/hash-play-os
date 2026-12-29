# M4 / V0.4 第一批后端验收记录

日期：2026-12-29（Asia/Phnom_Penh）。范围：Agent 01 的 M4-B01–B04；**开发自测通过，未部署，不代表 V0.4 全切片或 Agent 03 独立验收通过**。M3 A08/A09 前置状态保持原样，本次按创始人明确指令先开发。

## 实测结果

| 命令 | 真实结果 | 证据 |
| --- | --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm test` | 18 文件、236 passed、0 failed、0 skipped；原 199 + 新 37 | [完整输出](evidence/m4-b01-b04/test.txt) |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace 与根 tsc 成功退出 0 | [完整输出](evidence/m4-b01-b04/typecheck.txt) |
| `pnpm_config_verify_deps_before_run=false pnpm exec tsx artifacts/v04-smoke.ts` | 实际监听 127.0.0.1:4010；独立 PGlite；11 断言通过，finally 关闭 API/库 | [冒烟输出](evidence/m4-b01-b04/smoke.txt) |
| `git diff --check` | 通过 | 提交前执行 |

pnpm 11 默认在新增 workspace 后自动尝试安装，非交互模式首次触发 NO_TTY；显式离线 lockfile-only 尝试仍触发 registry 元数据请求（ENOTFOUND），已中止该临时命令。无依赖新增，lockfile 仅补空 workspace importer。最终命令通过进程级 `pnpm_config_verify_deps_before_run=false` 禁止自动重装，保留现有依赖；不改 `.env`。tsx 沙箱 IPC 首次 EPERM，获得自动审批后运行隔离冒烟成功。

## 覆盖

- `tests/features-api.test.ts` 13 项：六种子默认关闭、鉴权/隐私、三款 flag 关闭拒绝且模块不能绕过、缺失 flag/缺批准守卫、批准与开关独立、super_admin before/after、operator/viewer 更新/批准拒绝审计、严格参数/未知 key、三款承诺复算/验证/幂等、跨游戏五次积分、八种通知读写/已读/隔离、0003/0004 原 SQL 各重复执行两次并保留配置。
- `tests/achievement-engine.test.ts` 12 项：八种真实指标阈值、空输入、关闭定义、解锁过滤、纯函数不改输入、固定奖励/徽章与稳定 key、非法输入/重复 code。
- `tests/games-engine.test.ts` 新增 12 项：9 个 roll 边界、三款各 40 组独立 Node crypto 派生与 outcome，原三款判定用例保留。旧游戏列表断言保留旧三项并追加新三项默认关闭验证。
- 4010 冒烟：health、匿名 features 401、真实测试签名登录、六 flags 关闭/最小字段、新游戏 403、后台登录、敏感开关缺批准 403 和拒绝审计真实查询。仅测试账号/固定测试凭证，非线上用户。

## Agent 02 交接

1. 使用 `FeaturesResponse.items`（非草案 flags 对象），未知/未返回 key 当关闭；需登录，切换会话后重取。flag 关闭时隐藏入口且不请求该业务。
2. 新游戏对应 `v04.hash_color/lucky_wheel/hash_flip`；游戏列表 enabled 仍为模块配置，必须与 flags 同时判断。options/outcome、承诺复用、幂等及关闭后重试行为详见 [API_SPEC](API_SPEC.md)。
3. 管理列表返回 `requiresApproval/approvedBy/approvedAt`；operator/viewer 只读，super_admin 先批准后开关，approve 不自动启用。更新/批准响应均 `{ feature }`。
4. 三种新错误码已补字典；GameCode 类型扩展仅补后台名称字典以维持全仓类型检查，前端页面/交互/i18n 游戏规则由 Agent 02 完成。
5. 成就仅有包，无 GET/claim API；cosmetics/rewards 仅种子开关。勿提前发这些业务请求。后续 B05–B07 必须新增迁移序号，不编辑已交付 0004。

## 未完成与边界

- 本批无阻塞；B05–B07、前端、独立 PostgreSQL 17/并发锁专项与 Agent 03 验收、Telegram 真机、发布均未做。
- 内存 PGlite 自测与 HTTP 冒烟不能替代 PostgreSQL 并发锁验收。成就跨请求幂等/持久化由后续 B05 事务负责。
- 未启动 Bot，未读取或修改 `.env`、运行中 `.pglite`、dist；未停止/重启 4000/Bot/cloudflared。临时实例仅 4010，已正常退出；未推送。

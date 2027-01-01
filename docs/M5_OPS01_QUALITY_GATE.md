# M5-OPS01 · 质量门禁一键脚本

> 仓库：`hash-play-os` ｜ 入口：`node scripts/quality-gate.mjs`（等价 `pnpm quality-gate`）
> 配套脚本：`scripts/quality-gate-migrations.ts`（迁移幂等检查）、复用既有验收脚本（默认 `scripts/m5-f03-f04-acceptance-browser.ts`）
> 目标：单命令可复现；任一项失败退出非 0；输出每项 PASS/FAIL 与耗时；**不触碰线上 4000 / `.env` / `.pglite` / `apps/*/dist` / 线上开关**。

## 1. 用法

```bash
cd hash-play-os
pnpm_config_verify_deps_before_run=false pnpm quality-gate
# 或
pnpm_config_verify_deps_before_run=false node scripts/quality-gate.mjs
```

- 从任意目录调用均可（脚本内部切到仓库根目录）。
- 每项步骤的完整日志写入 `artifacts/quality-gate/<step>.log`，机器可读摘要写入 `artifacts/quality-gate/summary.json`（`artifacts/` 已在 `.gitignore`，不会提交）。
- 退出码：全部通过 `0`；任一项失败 `1`（即使前一项失败，后续步骤仍会继续执行并给出每项 PASS/FAIL，便于一次看全）。
- 运行前请确认隔离端口 `4010` 空闲（线上站点是 `4000`，门禁不会访问它）；若 `4010` 被占用，`browser` 项会 FAIL 并提示释放端口，不会去 kill 任何进程。

### 可覆盖的环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `QUALITY_GATE_WEB_OUT` | `/tmp/hash-m5f3-web-dist` | web 临时构建输出目录（与默认浏览器验收脚本约定一致） |
| `QUALITY_GATE_ADMIN_OUT` | `/tmp/hash-m5f3-admin-dist` | admin 临时构建输出目录 |
| `QUALITY_GATE_BROWSER_SCRIPT` | `scripts/m5-f03-f04-acceptance-browser.ts` | 390×844 浅/深色真实浏览器验收脚本 |
| `QUALITY_GATE_PGLITE_DIR` | `artifacts/tmp-quality-gate-migrate` | 迁移幂等检查使用的独立 PGlite 目录（仅允许 `artifacts/` 下） |
| `QUALITY_GATE_LOG_DIR` | `artifacts/quality-gate` | 步骤日志与 `summary.json` 输出目录 |
| `CHROME_PATH` | `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` | 真实 Chrome 可执行文件 |

切换浏览器验收脚本示例（例如接入新的 M5-F05/F06/F08 验收脚本时，构建目录也要改成脚本约定的 `/tmp` 路径）：

```bash
QUALITY_GATE_BROWSER_SCRIPT=scripts/m5-f05-f06-f08-acceptance-browser.ts \
QUALITY_GATE_WEB_OUT=/tmp/hash-m5f5-web-dist \
QUALITY_GATE_ADMIN_OUT=/tmp/hash-m5f5-admin-dist \
pnpm_config_verify_deps_before_run=false pnpm quality-gate
```

## 2. 六个步骤（按顺序）

| # | 步骤名 | 内容 | 判定 |
| --- | --- | --- | --- |
| 1 | `typecheck` | `pnpm typecheck`（各 workspace 包 + 根 `tsc --noEmit`） | 退出码 0 |
| 2 | `test` | `pnpm test`（全量 vitest，`artifacts/vitest-results.json` + `artifacts/test-summary.md`） | 退出码 0；摘要取 `[test-summary]` 行 |
| 3 | `build` | `pnpm --filter web exec vite build --outDir $QUALITY_GATE_WEB_OUT --emptyOutDir` 与 admin 同理，**只写 `/tmp`**；前后对 `apps/web/dist`、`apps/admin/dist` 做整目录 sha256 比对 | 两次构建退出码 0、`/tmp` 下生成 `index.html`、线上 `apps/*/dist` 哈希前后一致 |
| 4 | `banned` | 禁词扫描 `apps/web/src`、`apps/admin/src`、`apps/api/src`，词表：`提现 / 兑换现金 / 充值 / 下注 / 押注 / 赔率 / 奖金 / 返现 / 返佣 / 投注` | 违规命中 0（见 §3 黑名单豁免说明） |
| 5 | `migrate` | `pnpm exec tsx scripts/quality-gate-migrations.ts $QUALITY_GATE_PGLITE_DIR`：在独立 PGlite 目录按序应用 `database/migrations/0000..最新` 全部迁移；同一连接重复执行一次；关闭后**重开同一目录**再执行一次 | 首跑应用数 = 迁移文件数；重复执行新增 0 且不报错；`_migrations` 记录数 = 迁移文件数；结束后清理临时目录 |
| 6 | `browser` | 校验 Chrome 存在且 `4010` 空闲后，`pnpm exec tsx $QUALITY_GATE_BROWSER_SCRIPT`：真实 Chrome headless 390×844，浅色 + 深色，4010 端口 + 独立 `artifacts/tmp-pglite-m5f3` + 上一步 `/tmp` 构建产物 | 脚本退出码 0（日志末尾 JSON `result: "PASS"` 与断言数） |

## 3. 禁词扫描与已知豁免

- 扫描范围仅源码目录，不扫 `tests/`、`docs/`、构建产物与 `node_modules`。
- 已知豁免（与 M4_A04 / M4_A07 验收口径一致）：`apps/api/src/services/team-challenges.ts` 中的内部敏感词黑名单常量 `SENSITIVE_TEAM_WORDS` 含部分禁词，仅当其**整行是纯字符串字面量数组**（如 `'赌', '博彩', '下注', …`）时才豁免；它是过滤用户自定义队名的内部数据，不是用户可见文案或接口字段，`web`/`admin` 源码零命中。
- 除上述行之外任何命中（包括 `team-challenges.ts` 的其他行）都判定 FAIL，并打印 `文件:行号: 文本`。豁免记录同时写入 `artifacts/quality-gate/banned.log`。

## 4. 隔离性与安全约定

- 不读取也不改写 `.env`；所有子进程使用显式/测试环境（`NODE_ENV=test`、`PGLITE_DIR=memory://` 或 `artifacts/` 下独立目录）。
- 不连接/不重启/不探测线上 `127.0.0.1:4000`，不触碰 `apps/web/dist`、`apps/admin/dist`、`.pglite`、bot、隧道与任何线上功能开关。
- 迁移幂等脚本只接受仓库 `artifacts/` 下的临时目录（拒绝 `.pglite` 与任意其他路径），结束即删除临时库。
- 浏览器验收脚本按其既有约定会在 `docs/evidence/<本脚本目录>/` 写入截图（门禁不自动 `git add`/提交这些截图；需要归档时由执行者自行决定是否提交）。
- 当前默认浏览器验收脚本为 `scripts/m5-f03-f04-acceptance-browser.ts`（浅/深色 390×844、隔离 4010 + 独立库 + `/tmp` 构建）。后续若新增覆盖更多路由的 M5-F05/F06/F08 验收脚本，通过上表环境变量切换即可，无需改门禁代码。

## 5. 常见失败与处理

| 现象 | 可能原因 | 处理 |
| --- | --- | --- |
| `test` FAIL 且失败集中在 `tests/web/*` | 并行开发中未完成的前端改动 | 查看 `artifacts/quality-gate/test.log` 与 `artifacts/test-summary.md` 定位；待对应切片完成后复跑 |
| `build` FAIL「线上 apps/*/dist 被改动」 | 有命令误写了 `apps/*/dist` | 立即核对 `git status`/`apps/*/dist` 来源；门禁本身只写 `/tmp` |
| `banned` FAIL | 新文案/源码引入禁词 | 按日志 `HIT 文件:行号` 修改文案或代码 |
| `migrate` FAIL | 迁移顺序/幂等性被破坏，或该目录不可写 | 查看 `artifacts/quality-gate/migrate.log`；确保迁移只追加且幂等 |
| `browser` FAIL「端口 4010 已被占用」 | 另一进程正在占用隔离端口 | 等待/释放该进程后重试（不要 kill 未知进程；线上端口是 4000） |
| `browser` FAIL「找不到 Chrome」 | 本机 Chrome 路径不同 | 用 `CHROME_PATH` 指定 |

## 6. 交付记录

- 脚本：`scripts/quality-gate.mjs`、`scripts/quality-gate-migrations.ts`；根 `package.json` 增加 `quality-gate` 脚本入口。
- 关联任务：`docs/M5_TASKS.md` 的 **M5-OPS01**；相关接口扩展见 `docs/M5_TASKS.md` 的 **M5-B12** 与 `docs/API_SPEC.md` 的 `GET /api/dsh/status` 章节。

### 2027-01-01 首次全流程实跑（开发自测；`node scripts/quality-gate.mjs`，退出码 0）

| 步骤 | 结果 | 耗时 | 摘要 |
| --- | --- | ---: | --- |
| `typecheck` | PASS | 47.5s | `pnpm typecheck` 退出 0（含 `@hash-play/api`、`@hash-play/shared-types` 与根 `tsc --noEmit`） |
| `test` | PASS | 174.2s | 全量 `pnpm test`：**88 文件 845 passed / 0 failed / 0 skipped**（含并行 Agent 02 未提交的前端 `tests/web/*` 测试；本批新增 `tests/m5-dsh-v11.test.ts` 7 项） |
| `build` | PASS | 1.3s | web/admin 构建到 `/tmp/hash-m5f3-{web,admin}-dist`；`apps/web/dist` 与 `apps/admin/dist` 哈希前后一致 |
| `banned` | PASS | 0.0s | 0 处违规；1 处内部敏感词黑名单定义行豁免（`apps/api/src/services/team-challenges.ts:45`，`SENSITIVE_TEAM_WORDS` 纯字符串字面量行） |
| `migrate` | PASS | 3.4s | 独立 PGlite 目录 `artifacts/tmp-quality-gate-migrate`：23 个迁移（`0000_init.sql`..`0022_v11_factory_template.sql`）首跑应用 23、同连接重复 0、重开目录重复 0、`_migrations` 记录 23 |
| `browser` | PASS | 17.7s | 隔离 4010 + `artifacts/tmp-pglite-m5f3` + `/tmp` 构建，真实 Chrome headless 390×844 浅/深色：默认脚本 `scripts/m5-f03-f04-acceptance-browser.ts` 退出 0、**116 项断言 PASS** |

- 总耗时 244.1s，6/6 PASS；摘要 `artifacts/quality-gate/summary.json`（运行时生成，已忽略）。
- 隔离确认：未触碰线上 4000 / `.env` / `.pglite` / `apps/*/dist` / bot / 隧道 / 线上开关；未新增迁移与 flag；未部署、未 push。
- 说明：默认浏览器验收脚本会重写 `docs/evidence/m5-f03-f04/` 下 3 张截图（内容随构建产物变化），本次实跑后已还原为 HEAD 版本（未纳入本批提交）；如需归档新证据由执行者另行提交。
- 本次同时段并行 Agent 02 正在改动 `docs/TASKS.md` / `docs/PROGRESS.md` / `docs/CHANGELOG.md`（其 F05/F06/F08 未提交改动），为避免混入他人改动，本批未修改这三个文件，M5-B12 / M5-OPS01 的任务行与进度/变更记录留待合并时补入（内容见交付回复）。

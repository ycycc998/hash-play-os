# M4-F01 / M4-F02 前端交付与复核证据

交付提交：`10d850a`（web: useFeatureFlags + 三款新游戏门禁）、`d946f98`（admin: 功能开关管理页）、`5f4c418`（文档）。
复核日期：2026-12-30（Asia/Phnom_Penh）。仅开发自测/复核，不代表 Agent 03 独立验收；未触碰线上 4000、`.pglite`、`.env`、`dist`，未 push。

## 本次复核实测

| 命令 | 真实结果 | 证据 |
| --- | --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/web/features.test.tsx tests/web/games-v04.test.tsx tests/admin/features.test.tsx` | 3 文件、31 passed（12 / 8 / 11） | [targeted.txt](targeted.txt) |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/web/features.test.tsx tests/web/games-v04.test.tsx tests/web/games.test.tsx tests/web/web-app.test.tsx tests/admin/features.test.tsx tests/admin/admin-app.test.tsx tests/admin/games.test.tsx` | 7 文件、90 passed | [regression.txt](regression.txt) |
| `pnpm_config_verify_deps_before_run=false pnpm --filter web exec vite build --outDir /tmp/hash-f01-f02-web-dist --emptyOutDir` | 成功（581.32 kB / gzip 179.57 kB） | 输出到 `/tmp`，线上 dist 未变（index.html 2026-12-29 22:20） |
| `pnpm_config_verify_deps_before_run=false pnpm --filter admin exec vite build --outDir /tmp/hash-f01-f02-admin-dist --emptyOutDir` | 成功（573.64 kB / gzip 168.34 kB） | 同上 |
| `grep -rnE "提现\|兑换现金\|充值\|下注\|投注\|赔率\|奖金\|返佣" apps/web/src apps/admin/src` | 0 命中 | [banned-scan.txt](banned-scan.txt) |
| `pnpm_config_verify_deps_before_run=false pnpm --filter web typecheck` | 退出 0 | 见下方说明 |

## 全量测试与类型检查（2026-12-30 修复后）

工作区存在另一 chat 未提交的 V1.0（M4-B13）改动（哈希赛车 + 每日解谜纯函数/迁移 0013），本次未改其后端实现，仅同步前端文案、管理端游戏字典与既有测试断言：

- `tests/features-api.test.ts`：flag 列表与数量 13→15（新增 `v10.games.puzzle` / `v10.games.racing`）、迁移数 13→14（幂等复跑加入 `0013_v10_social_factory.sql`）、规则种子数 6→7。
- `tests/games-api.test.ts`：游戏模块列表补 `{ code: 'hash-racing', enabled: false }`。
- `apps/web/src/i18n/locales/{zh,en}.ts` 与 `apps/admin/src/lib/errors.ts`：补 `PUZZLE_NOT_FOUND` / `PUZZLE_ALREADY_SOLVED` 文案。
- `apps/admin/src/lib/game-i18n.ts`：补 `hash-racing` 中英名称键（修复 admin `GamesPage.tsx` 4 条类型错误）。

复跑结果：

- `pnpm_config_verify_deps_before_run=false pnpm test`：**47 文件 / 509 项，509 passed / 0 failed / 0 skipped**。
- `pnpm_config_verify_deps_before_run=false pnpm typecheck`：全部 workspace 与根 tsc 退出 0。

## 覆盖摘要

- `tests/web/features.test.tsx`（12）：六个 key 默认关闭；缺失/未知/非布尔/失败一律关闭；失败重试；登出、切换用户清空重取且未登录不发请求；大厅 flag 关闭不渲染三款新游戏入口且仅发 `/api/features` 与 `/api/games`；flag 开模块关显示不可用；双开才显示可点入口；直接打开新游戏页 flag 关闭不请求承诺；三款新游戏中英选项 key 对齐与禁词。
- `tests/web/games-v04.test.tsx`（8）：三款新游戏选项按 code 映射（hash-color 4 色 / lucky-wheel 8 扇区 / hash-flip 正反）、先 GET 承诺再 play、请求体含 `commitmentHash` 与幂等 key、网络重试复用同一请求体、`FEATURE_DISABLED` / `GAME_DISABLED` / `FEATURE_APPROVAL_REQUIRED` 提示、中英对齐。
- `tests/admin/features.test.tsx`（11）：真实 `GET /api/admin/features` 列表与未批准标识；operator/viewer 无写控件零写请求；super_admin 启用二次确认（取消不请求、确认 PATCH 严格 `{ enabled: true }`、以响应更新）；rewards 需先批准且批准不自动启用，再单独 PATCH；停用直接 PATCH；`FEATURE_APPROVAL_REQUIRED` / `ADMIN_FORBIDDEN` / `FEATURE_FLAG_NOT_FOUND` 失败不乐观更新并重取；加载失败重试；中英 key 对齐。

## 390×844 浅/深色截图验收（补做，2026-12-30）

运行方式（隔离环境，未触碰线上 4000 / `.env` / `.pglite` / `dist`）：

1. 临时构建：`pnpm_config_verify_deps_before_run=false pnpm --filter web exec vite build --outDir /tmp/hash-f01-f02-web-dist --emptyOutDir`；`pnpm_config_verify_deps_before_run=false pnpm --filter admin exec vite build --outDir /tmp/hash-f01-f02-admin-dist --emptyOutDir`（输出到 `/tmp`，`apps/web/dist`、`apps/admin/dist` 的 `index.html` sha256 前后一致）。
2. `pnpm_config_verify_deps_before_run=false pnpm exec tsx scripts/f01-f02-acceptance-browser.ts` → **PASS，135 项检查**；日志见 [browser.txt](browser.txt)。脚本仅使用 4010 端口、独立 PGlite 目录 `artifacts/tmp-pglite-f01-f02`（结束后删除）、临时前端构建和真实 Chrome headless；运行前已关闭临时浏览器/API，端口 4010 无残留监听。

截图（viewport 390×844，`fullPage: true`；均为真实 Chrome 渲染）：

- Web 大厅：`web-games-lobby-390-light.png`、`web-games-lobby-390-dark.png`
- 哈希猜色：`web-hash-color-390-light.png`、`web-hash-color-390-dark.png`；flag 关闭直链：`web-hash-color-flag-off-390-light.png`
- 幸运转盘：`web-lucky-wheel-390-light.png`、`web-lucky-wheel-390-dark.png`
- 哈希翻牌：`web-hash-flip-390-light.png`、`web-hash-flip-390-dark.png`
- 管理后台「功能开关」super_admin：`admin-features-super-390-light.png`、`admin-features-super-390-dark.png`；批准确认框：`admin-features-approve-dialog-390-light.png`
- 管理后台「功能开关」viewer 只读：`admin-features-viewer-390-light.png`、`admin-features-viewer-390-dark.png`

关键断言：

- 默认关闭态：API 中三款新游戏 flag 与模块均为 `false`；flag 关闭时大厅不渲染三款新游戏入口，直链 `/games/hash-color` 显示「该功能暂未开放」且零 `/api/games/commitment` 请求。
- 仅在隔离库开启 `v04.hash_color` / `v04.lucky_wheel` / `v04.hash_flip` 与对应模块后：大厅出现三张可点击卡片；三页分别渲染 4 色 / 8 扇区 / 正反两选项、已加载本轮承诺哈希，浅色与深色（`html.dark`，由 Telegram `colorScheme` 决定）均 `documentElement.scrollWidth - clientWidth <= 1`，可见文本无禁词；英文用户打开 `/games/lucky-wheel` 显示 `Lucky wheel` / `Sector 8` 且无横向溢出。
- 管理后台：super_admin 经 `/admin/login` 真实表单登录后进入 `/admin/features`，行数与 `GET /api/admin/features` 一致（15 行），`v04.hash_color` 行显示名称/key/「已启用」/「无需批准」，所有开关卡片在 390 宽视口内；切换 English 后显示 `Feature switches` / `Hash color` 且无溢出；`v04.rewards` 批准弹窗取消后 API 仍无批准记录，确认批准后保持「已关闭」，再确认启用后用户态 `/api/features` 为 `true`，停用后为 `false`；viewer 只读提示生效、行内零按钮、全程零非 GET 请求。
- 管理后台深色：admin 代码无主题切换 JS，仅提供 `.dark` CSS 变量；脚本在深色上下文（`colorScheme: 'dark'`）给 `html` 加 `.dark` 后验证 `--background` 从 `#f4f5f9` 变为 `#0a0d16`，浅/深色均无横向溢出。
- 禁词说明（需 Agent 03/后端知悉）：管理后台「功能开关」页原样展示后端 `feature_flags.description`。V1.0 种子 `database/migrations/0013_v10_social_factory.sql` 中 `v10.games.racing` 的描述含否定式表述「无投注/赔率/奖池」，因此该行在真实页面可见文本中命中禁词正则；该迁移不属于本次 F01/F02 改动且按边界要求未修改，脚本仅豁免该行并记录于 `browser.txt` 的 `bannedWordExemptionsFromBackendSeed`。F01/F02 源码扫描 0 命中，其余行与页面框架（含 v04.* 全部行、按钮、提示、英文界面）均无禁词。若需做到「功能开关全页零禁词」，需由后端种子负责人改写该描述。
- 说明：临时构建基于当前工作树（包含并行 F12 路由懒加载 WIP；仅影响加载方式，不影响 F01/F02 页面视觉与断言）；未提交 `dist` 变更。

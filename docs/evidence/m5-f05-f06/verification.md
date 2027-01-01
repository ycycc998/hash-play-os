# M5-F05 / M5-F06 / M5-F08 前端交付证据（未部署）

日期：2027-01-01（Asia/Phnom_Penh）。范围：Agent 02 的 **M5-F05**（收藏/徽章墙页 `/collection`）、**M5-F06**（「我的 → 通知设置」分类开关 UI）、**M5-F08**（可访问性与弱网收尾 + 浏览器验收扩展）。开发自测记录，不代表 Agent 03 独立验收；未触碰线上 4000、`.env`、`.pglite`、`apps/*/dist`、bot、隧道与线上开关，未部署、未 push。

## 实测结果

| 命令 | 真实结果 |
| --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/web/v11-collection.test.tsx tests/web/v11-notify-prefs.test.tsx tests/web/error-boundary.test.tsx` | 3 文件、**18 passed**（8 + 7 + 3），见 `targeted.txt` |
| `pnpm_config_verify_deps_before_run=false pnpm test`（21:00 实跑） | **88 文件 845 passed / 0 failed / 0 skipped**（HEAD 基线 820 + 本批新增 18 + 同工作区并行未提交 `tests/m5-dsh-v11.test.ts` 7 项；未改/未暂存对方文件），见 `regression.txt` |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 全部 workspace 与根 `tsc` 退出 0，见 `typecheck.txt` |
| `pnpm --filter web exec vite build --outDir /tmp/hash-m5f5-web-dist --emptyOutDir` / `pnpm --filter admin exec vite build --outDir /tmp/hash-m5f5-admin-dist --emptyOutDir` | web/admin 构建成功（web 新增懒加载 chunk `CollectionPage-*.js`）；输出仅在 `/tmp`，`apps/*/dist` 未被覆盖（`git status` 无 dist 变更），见 `build-log.txt` |
| `pnpm_config_verify_deps_before_run=false pnpm exec tsx scripts/m5-f05-f06-f08-acceptance-browser.ts` | **PASS，233 项断言**（隔离 4010 + `artifacts/tmp-pglite-m5f3` + `/tmp/hash-m5f5-{web,admin}-dist`；运行结束自动关闭临时浏览器/API/PGlite 并删除临时库），见 `browser-report.txt` |
| `grep -rnE "提现\|兑换现金\|充值\|下注\|押注\|赔率\|奖金\|返现\|返佣\|投注" apps/web/src apps/admin/src` | **0 命中**（`banned-scan.txt` 为空） |

## 覆盖

### M5-F05 收藏/徽章墙页 `/collection`（`v11.collection`，默认关闭）

- 路由：`apps/web/src/pages/CollectionPage.tsx`，`App.tsx` 中 `React.lazy` 懒加载 `/collection`；入口在「我的」更多功能 `me-link-collection`（`MePage.tsx`），仅 `flags.enabled('v11.collection')` 时渲染。
- flag 关闭：直链显示 `collection-unavailable`「该功能暂未开放」，只发 `GET /api/features`，**零业务请求**（不请求 `/api/collection`）；「我的」不渲染入口、不发请求。
- flag 开启：`GET /api/collection` → 4 组卡片 + 收集度，全部来自真实响应：
  - 成就：`collection-achievements`，收集度 `已解锁 {unlockedCount} / {totalCount}` + `<progress>`；条目三态（已解锁含 UTC+7 `unlockedAt` 时间 / 已解锁但未记录时间 / 未解锁），`nameKey` 走 i18n（缺失回退 code）；已解锁/未解锁徽章同时有文字，不只靠颜色。
  - 装饰：`collection-cosmetics`，收集度 `已拥有 {ownedCount} / {totalCount}`；复用 `CosmeticIcon`（`type` + `assetKey`，白名单内置 SVG，不渲染外链/头像 URL、无 `<img>` 请求），`owned` 决定已拥有/未拥有（未拥有半透明灰度 + 徽章）。
  - 闯关：`collection-stages`，只读计数 `已通关 {clearedCount} / {totalCount}` + `<progress>` + 说明；`totalCount === 0` 显示「暂无开放关卡」空态 0/0。
  - 赛季：`collection-seasons`，只读计数 `已领赛季任务 {claimedTaskCount}` + 大号 `tabular-nums` 数字；0 时显示「暂无赛季领取记录」。
  - 空数据：目录为空时全部显示 `0 / 0` 与空列表说明，不编造；无数据用户（bob）计数为 0、成就按真实目录全部未解锁。
- 只读：页面主内容区只有 1 个「刷新」按钮（`aria-label=刷新`，只重新 GET），无链接/无交易/无赠送/无领取入口；底部 `collection-readonly` 说明只读。
- 加载/错误/弱网：加载骨架屏；读取失败（如 `NETWORK_ERROR`）复用 `InlineError` 错误码文案 + 重试。

### M5-F06 「我的 → 通知设置」分类开关（`v11.notify_prefs`，默认关闭）

- 组件：`apps/web/src/components/NotificationPrefsSection.tsx`，挂载在 `MePage.tsx` 设置卡既有总开关下方；flag 关闭返回 `null`（不渲染、不请求，仅保留既有总开关 1 个）。
- 保留既有总开关：`PATCH /api/me/settings { notifyOptIn }` 行为与布局不变。
- flag 开启：`GET /api/me/notification-prefs` 读取；`role="group" aria-label="通知分类"` 内 4 行开关（`notify-pref-row-task|social|season|system`，`Switch` 带 `aria-label` / `aria-checked`）：
  - task / social / season：`PATCH /api/me/notification-prefs`，body 严格只传变化的那 1 个字段 `{ taskEnabled }` / `{ socialEnabled }` / `{ seasonEnabled }`（**绝不传 `systemEnabled`**，避免 400）；乐观更新，成功 toast `notifyPrefs.saved`（「通知偏好已保存」）并以响应回填；失败（如 `VALIDATION_ERROR`）**回滚本地开关**并 toast `errors.*` 文案；在途锁 + 禁用全部分类开关防连点（连续点击只发 1 次 PATCH）。
  - system：`aria-checked=true`、`disabled`、说明 `notifyPrefs.systemLocked`（「系统类通知固定开启，无法关闭」）并通过 `aria-describedby` 关联；前端不会对其发 PATCH。
  - 读取失败：复用 `InlineError` + 重试。
- i18n：`collection.*` / `notifyPrefs.*` / `errorBoundary.*` 补齐 zh/en，key 全量对齐、占位符一致、禁词 0 命中。

### M5-F08 可访问性与弱网

- 全局 `ErrorBoundary`：`apps/web/src/components/ErrorBoundary.tsx`（类组件 `getDerivedStateFromError` + `componentDidCatch`），兜底界面 `role="alert"`、标题/说明/「重试」按钮/「返回首页」，不白屏、不暴露堆栈；重试重置边界重新渲染子树。`main.tsx` 以 `<ErrorBoundary>` 包裹 `<App />`；`AppShell.tsx` 在 `<main>` 内用 `RouteErrorBoundary`（按 `location.pathname` 作为 key）包裹路由出口，路径切换自动重置旧错误态。
- 新页面 a11y：`/collection`、`/season`、`/leaderboard` 在浅/深色 390×844 下校验：唯一 `<main>`、唯一 `h1`、标题层级不跳级（h1→h2→h3）、按钮均有可访问名称、`aria-labelledby` 引用均有效、switch 均有 `aria-checked`、键盘 Tab 焦点匹配 `:focus-visible` 且有可见 outline/box-shadow、可见交互元素触控目标 ≥44px。
- 触控目标：`ui/switch.tsx` 命中区域改为 48×44（可见轨道仍为 48×28 胶囊，由 `::before` 绘制），满足 ≥44px 且不改变视觉尺寸；MePage/LeaderboardPage/通知设置全部 Switch 受益。
- 弱网/离线：`/collection` 与通知设置读取失败、通知偏好保存失败均复用 `InlineError` / `errors.*` 文案与重试/回滚路径。
- reduced-motion：真实 Chrome `reducedMotion: 'reduce'` 上下文下 `/collection`、`/season`、`/leaderboard` 内容 `opacity=1`、尺寸可见、`.stagger-item/.page-enter` 无位移（`transform: none`）、无横向溢出。
- 浏览器验收扩展：新增 `scripts/m5-f05-f06-f08-acceptance-browser.ts`（沿用 M5 各切片独立脚本模式；`docs/M5_SPEC.md §9.1` 允许新增 `scripts/m5-*-acceptance-browser.ts`），将 `/season`、`/leaderboard`、`/collection` 纳入浅/深色 390×844 自动验收（对比度 ≥4.5、溢出 ≤1px、console error 0、无意外失败请求、禁词 0、标题/aria/焦点/触控 ≥44px、reduced-motion 可见）。

## 真实浏览器验收（隔离环境，233 项断言 PASS）

脚本 `scripts/m5-f05-f06-f08-acceptance-browser.ts`：隔离端口 **4010** + `artifacts/tmp-pglite-m5f3`（跑全部迁移）+ `/tmp/hash-m5f5-{web,admin}-dist` 临时构建；真实 Chrome headless 390×844。

- 默认关闭：`GET /api/collection` 与 `GET /api/me/notification-prefs` 均 403 `FEATURE_DISABLED`；flag 关 `/me` 无收藏入口、无通知分类开关（仅 1 个总开关）、不请求上述两个接口；flag 关直链 `/collection` 显示「该功能暂未开放」且零 `/api/collection` 请求。
- 仅在隔离库开启 `v11.collection` / `v11.notify_prefs` / `v11.seasons` / `v11.leaderboard`，并写入 alice 真实事实数据（已解锁成就 1、已拥有装饰 2、已通关关卡 1、已领赛季任务 2）；bob 为空数据用户。
- 浅色 390×844：
  - `/me`：收藏入口 → `/collection`；通知设置 4 类开关（系统类 `aria-checked=true` 且 disabled + 不可关闭说明）；关闭 task → 仅 1 次 PATCH body `{ taskEnabled: false }`（无 `systemEnabled`）→ toast「通知偏好已保存」→ 后端回读 `taskEnabled=false`、`systemEnabled=true`；刷新后保持关闭。
  - `/collection`（点击入口进入）：成就 `已解锁 1 / 7`、装饰 `已拥有 2 / 14`、闯关 `已通关 1 / 5`、赛季 `已领赛季任务 2`，与 `GET /api/collection` 逐项一致；`first_round` 已解锁（名称「首次挑战」、解锁于 `2027-01-01 10:00` UTC+7）、`rounds_10` 未解锁；`avatar_nova` owned=`true` + 内置 SVG，`avatar_default` owned=`false`；`frame_gold` 为 frame SVG；无 `<img>`、主内容无链接、仅「刷新」1 个按钮；无溢出/禁词/console error；对比度与触控 ≥44px、标题/aria/焦点通过。
  - `/season`、`/leaderboard`：真实页面渲染、a11y 结构/焦点/对比度/溢出/禁词/触控 ≥44px 全通过。
- 深色 390×844：`/collection`、`/me`（通知设置）、`/season`、`/leaderboard` 全部通过；`html.dark` 生效。
- reduced-motion：`/collection`、`/season`、`/leaderboard` 内容可见（opacity=1、无位移动画）、无溢出、console error 0。
- 通知偏好保存失败回滚（拦截 PATCH → 400 `VALIDATION_ERROR`）：social 开关点击后回滚为开启并 toast「提交的内容不符合要求，请检查后重试」，请求完成后解除禁用。
- 空数据用户 bob：`/collection` 显示 `已解锁 0 / 7`、`已拥有 0 / 14`、`已通关 0 / 5`、`已领赛季任务 0`，赛季空态说明、成就全部未解锁。
- 英文界面（english 用户）：`/collection` 显示 `My collection / Unlocked 0 / 7 / Owned 0 / 14 / Cleared 0 / 5 / Season tasks claimed 0`；`/me` 显示 `Notification settings`、`System notifications always stay on and cannot be disabled`、`My collection`；无溢出/禁词。

截图（`docs/evidence/m5-f05-f06/`）：`collection-390-light.png`、`collection-390-dark.png`、`me-notify-390-light.png`、`me-notify-390-dark.png`。

## 未做 / 边界

- 未部署到内测站（未覆盖 `apps/*/dist`，未改线上 4000 / 开关 / `.pglite`），未 push。
- 未改 `apps/api`、`database`、`packages/shared-types`（未发现需要修复的契约 bug）；同工作区并行 Agent 的未提交改动（`apps/api` DSH、`packages/shared-types` DSH 字段、`scripts/quality-gate*`、`docs/API_SPEC.md` 等）未触碰、未暂存、未提交。
- Agent 03 独立验收（M5-A04 / M5-A05）未做；本文件仅为 Agent 02 开发自测证据。
- 既有 `scripts/design-v2-acceptance-browser.ts` 未改动（其断言基于 23 个 flags 的历史基线）；本轮按 M5_SPEC §9.1 允许的方式新增 `scripts/m5-f05-f06-f08-acceptance-browser.ts` 覆盖 M5 新路由与 a11y。

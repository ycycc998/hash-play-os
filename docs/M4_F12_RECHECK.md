# M4-F12 主包体积回归修复 · 独立复核（Agent 03）

日期：2027-01-02（Asia/Phnom_Penh）。对象：`5da9daa`（HEAD `c6ffcff`）。只做验证与文档，未改业务代码与测试。

**结论：PASS。** web 主入口降到 500 kB 以下、构建无告警、中英行为正常。另有 3 项低级遗留（D1–D3），不阻塞。

## 1. 逐项结论

| 项 | 结论 | 实测 |
| --- | --- | --- |
| diff 审查 | PASS | 只改 `i18n/index.ts`、`main.tsx`、`tests/web/unit.test.ts`（+48/−27）。`chunkSizeWarningLimit` 未设置；路由与 vite 配置未动；`zh` 仍静态导入；`locales/en` 在业务代码里只有一处动态 `import()` |
| 测试改写 | PASS | 原断言 `resources` 仅含 zh/en；新断言 `SUPPORTED_LANGUAGES` 为 zh/en，且切到 en 后资源包等于 `en`。覆盖面没有缩小；加载失败路径无单测 |
| web 体积 | PASS | 主入口 `index-BxJyylRe.js` 460,235 bytes（460.23 kB，gzip 149.97）；`en` chunk 47,278 bytes（gzip 15.50）；无 >500 kB 告警 |
| 基线对照 | PASS | `5da9daa^` 临时导出后构建：主入口 507,203 bytes（507.20 kB），出现 `Some chunks are larger than 500 kB` 告警 |
| admin 体积 | PASS | 主入口 358,179 bytes（358.17 kB），无告警（本提交未改 admin） |
| zh 首屏 | PASS | 26 个路由 × 浅/深色，`en` chunk 请求 0 |
| en 首屏 | PASS | `en` chunk 有请求，首个可见文本即英文（不先闪中文）；26 个路由仅 `/me` 有 2 个中文字符（语言按钮「中文」） |
| 切换与刷新 | PASS | zh→en 请求 `en` chunk 1 次；刷新后仍为 English；切回中文并刷新后仍为中文 |
| 加载失败 | PASS | 首屏 `en` chunk 中断与 404 两种：回退中文、不白屏、无 pageerror；刷新后恢复英文 |
| 登录页 | PASS | zh-CN→中文、en-US→英文、fr-FR→中文 |
| 路由与布局 | PASS | 390×844 横向溢出 0；除资源加载类日志外 console error 0；站内跳转不重复请求 `en` |
| 全量测试 | PASS | 97 文件 / 934 passed / 0 failed / 0 skipped |
| typecheck | PASS | 退出 0 |
| 线上未动 | PASS | 复核前后 web/admin `dist/index.html`、`.env` 的哈希与时间、4000 监听进程一致 |

HTTP ≥400 只有两类：`404 /api/auth/dev`（开发登录探测）与 `403 /api/events`。

## 2. 命令

```
pnpm --filter web   exec vite build --outDir /tmp/hp-f12rc.XXXXXX/web   --emptyOutDir
pnpm --filter admin exec vite build --outDir /tmp/hp-f12rc.XXXXXX/admin --emptyOutDir
pnpm_config_verify_deps_before_run=false pnpm test
pnpm_config_verify_deps_before_run=false pnpm typecheck
T=<临时目录> pnpm exec tsx scripts/tmp-f12-recheck.ts   # 副本：evidence/m4-f12-recheck/recheck-script.ts.txt
```

浏览器检查：Chrome 159.0.8154.113，4010 端口，独立 PGlite 临时目录。

- `browser.txt`：38 PASS / 0 FAIL。
- `browser-run1.txt`：首轮 37 PASS / 1 FAIL。FAIL 是脚本断言问题：把 `404 /api/auth/dev` 产生的资源日志算成了 console error。改为单独核对失败请求清单后重跑通过。

## 3. 发现

均为低级。D1、D2 是按需加载带来的新路径，D3 与本提交无关。

- **D1 · `en` chunk 请求挂起时白屏。** 渲染等 `i18nReady`，没有超时。实测请求挂住 8 秒时 `#root` 为空（`en-hang-8s-390.png`），放行后正常显示英文。只影响首屏语言为 en 的用户；请求明确失败时会回退中文。可考虑超时后先按中文渲染。
- **D2 · 运行中切换时加载失败，同一页面内不重试。** 界面保持中文，但语言按钮已选中 English，服务端偏好也已是 en，`<html lang="en">`。网络恢复后点「中文」再点「English」仍不发新请求（累计请求 1 次），刷新后才恢复。开发记录里已写明需刷新。
- **D3 · `scripts/f12-frontend-check.ts` 原样已跑不过。** `a65ad85`（2026-12-30）自托管 `/telegram-web-app.js` 后，SDK 覆盖了脚本注入的 `window.Telegram`，停在 `platform-user-id` 超时（`f12-frontend-check-asis.txt`）。在临时副本里拦截该文件后 43/43 通过（`f12-frontend-check.txt`）；副本同时把构建目录、库目录、输出目录指向临时目录，避免覆盖原证据。仓库脚本未改。

观察项（不是本次引入）：切换语言后的成功提示仍用切换前的语言（en 界面弹出「设置已保存」）。

## 4. 未覆盖

- Telegram iOS/Android 真机；浏览器检查用的是模拟的 `window.Telegram`。
- 真实慢网与弱网耗时对比；Safari / WebView 内核对失败的动态 import 的处理。
- 重新部署后旧页面请求旧哈希 chunk 的场景（仅用 404 模拟了 `en` chunk）。
- 线上仍是旧构建（`index-CFjr8181.js`），本修复未部署，线上行为未验证。
- 独立 PostgreSQL。

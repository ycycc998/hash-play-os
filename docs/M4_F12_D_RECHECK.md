# M4-F12 复核遗留 D1–D3 修复 · 独立复核（Agent 03）

日期：2027-01-02（Asia/Phnom_Penh）。对象：`e37873f`、`e92d37e`、`60e8ba8`（HEAD `60e8ba8`）。只做验证与文档，未改业务代码与测试，未 push，未部署，未开 flag。

**结论：PASS。** D1、D2、D3 均按原口径修到。另有 1 项低级测试覆盖缺口（T1），不阻塞。

## 1. 对照原口径

| 项 | 原问题（`M4_F12_RECHECK.md`） | 实测 | 结论 |
| --- | --- | --- | --- |
| D1 | `en` 请求挂起时白屏，无超时 | 挂起 8 秒时是中文界面；延迟 4000 ms 时导航起 2911 ms 出现中文标题（含页面加载与 2.5 秒等待），4058 ms 切英文；延迟 1500 ms 时直接英文、无中文闪现；9 个路由在包到达后的中文字数与正常英文首屏一致 | PASS |
| D2 | 切换失败后按钮、偏好、`<html lang>` 与界面不一致，同页不重试 | abort / 404 / 500 各连续失败两次：界面、选中态、`<html lang>`、服务端偏好都停在 zh，PATCH 0；放行后同页点击即成功 | PASS |
| D3 | F12 脚本原样跑不过 | 副本中原样运行 43 项 PASS | PASS |

## 2. diff 与边界

- 业务代码只改 `apps/web` 的 `i18n/index.ts`、`main.tsx`（注释）、`contexts/AuthContext.tsx`、`pages/MePage.tsx`。
- 测试：新增 `tests/web/i18n-load.test.ts`，`web-app.test.tsx` 只增一个用例，`vitest.config.ts` 增 `i18next` 别名。
- `chunkSizeWarningLimit` 未设置。`apps/api`、`apps/admin`、`apps/bot`、`database`、`packages`、`App.tsx`（路由）、`vite.config.ts`、`package.json`、锁文件无改动。无迁移、无 flag、未删功能。

## 3. 实跑

环境：`git archive HEAD` 导出的独立副本（不含 `.env`、`.pglite`），依赖用 APFS 克隆；4010 端口，独立 PGlite；Chrome 159.0.8154.113，390×844。

| 项 | 结果 |
| --- | --- |
| `pnpm test` | 98 文件 / 941 passed / 0 failed / 0 skipped（本次跑 1 轮） |
| `pnpm typecheck` | 退出 0 |
| web 构建（`/tmp`） | 主入口 460,840 bytes，`en` chunk 47,278 bytes，无 >500 kB 告警 |
| admin 构建（`/tmp`） | 主入口 358,179 bytes，无 >500 kB 告警 |
| 原 F12 脚本 | 43 PASS |
| 独立浏览器脚本 | 43 PASS / 0 FAIL，首屏失败补测 12 PASS / 0 FAIL |
| 线上 | 复核前后 `.env`、web/admin `dist/index.html` 哈希与时间、4000 监听进程一致 |

浏览器另外覆盖了：

- 首屏挂起中点「中文」：偏好存为 zh，迟到的包不抢占。
- 首屏挂起中点「English」：8 秒后提示失败；包随后到达时按已存偏好 en 切换，全程 1 个请求、PATCH 0。
- Telegram 语言 en、已存偏好 zh、首屏挂起：迟到的包不覆盖偏好。
- 首屏 `en` 请求 abort / 404 / 500：回退中文、不白屏、无 pageerror，偏好仍为 en；放行后同页点 English 恢复（`browser-first-load-fail.txt`，另跑 12 PASS / 0 FAIL）。
- `PATCH` 失败：界面与偏好不变，恢复后重试成功。
- zh 用户走 9 个路由：`en` 请求 0。

首轮脚本有两处自身错误（`tsx` 注入 `__name`；用 Telegram 语言为 en 的账号去测“切换失败”，此时包已加载），修正脚本后整套重跑；证据里是最终一轮。

## 4. 反向验证

在副本里逐项改坏再跑 `i18n-load` 与 `web-app` 两个测试文件（`mutations.txt`）：

| 改坏 | 结果 |
| --- | --- |
| 首屏超时改为 60 秒 | 1 失败，抓到 |
| `reloadResources` 换成 `loadLanguages` | 3 失败，抓到 |
| 迟到的包不作废 | 2 失败，抓到 |
| 语言按钮选中态改回读 `user.languageCode` | **34 全过，未抓到** |

## 5. 发现与观察

- **T1（低，测试覆盖）**：没有单测覆盖「已存偏好 en、界面回退中文」这一状态，所以 `MePage.tsx` 的选中态与“点中文改存偏好”两处回退不会被测试发现。当前行为正确（浏览器脚本已验证）。可补一个用例。
- 请求一直不返回时，再次点击复用同一请求，需刷新才恢复（实测与修复说明一致）。
- 首屏加载失败后，已登录且偏好为 en 时，登录同步会再请求一次（实测共 2 次）；两次都失败后不再自动重试，停在中文。修复说明写的“首屏加载失败后不自动重试”指这之后。
- 切换成功提示仍用切换前的语言（原有问题）。

## 6. 未覆盖

- 非 Chrome 内核（本机未装 Playwright WebKit）。部分内核会缓存失败的动态 import，同页重试可能无效。
- Telegram iOS/Android 真机、真实慢网。
- 独立 PostgreSQL。
- 线上仍未部署本修复。

证据：[evidence/m4-f12-d-recheck/](evidence/m4-f12-d-recheck/)。

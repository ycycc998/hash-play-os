# M4-F12 复核遗留 D1–D3 修复 · 第二轮独立复核（Agent 03）

日期：2027-01-02（Asia/Phnom_Penh）。对象：`e37873f`、`e92d37e`、`60e8ba8`（基线 `382aaac`）。第一轮见 [M4_F12_D_RECHECK](M4_F12_D_RECHECK.md)；本轮独立重做，未改业务代码与测试，未 push。

派发时给出的 HEAD 是 `60e8ba8`，实际仓库已前进到 `f2610e8` 以后，所以全部实跑在 `git archive 60e8ba8` 的隔离副本里进行。

**结论：D1、D2、D3 原始要求 PASS；另发现 1 个修复引入的缺陷 F1（中低），建议修。F1 已随 `f2610e8` 在内测站上线（见第 7 节）。**

## 1. 逐项

| 项 | 结论 | 实测（Chrome 159，390×844，4010，独立 PGLite） |
| --- | --- | --- |
| D1 挂起不白屏 | PASS | `/me`：导航起 3091 ms 出中文，8 秒时仍为中文界面，放行后英文，`en` 请求 1 次；延迟 1500 ms 时直接英文、无中文闪现；登录页挂起 2856 ms 出中文，放行后英文 |
| D2 失败一致且可重试 | PASS | 中断 / 404 / 500 / 挂起各连续点两次：界面、按钮、`<html lang>`、服务端均为 zh，PATCH 0；放行后同页不刷新成功。首屏中断 / 404 / 500（偏好 en）后同页点 English 恢复 |
| D3 F12 脚本 | PASS | `60e8ba8` 副本原样运行 43 项，退出 0；换回 `382aaac` 版本脚本，15 秒超时停在 `platform-user-id`，退出 1 |
| 正常切换与刷新 | PASS | zh→en、en→zh、刷新保持；zh 首屏不请求 `en` |
| 登录页 | PASS | zh-CN / en-US / fr-FR（真实自托管 SDK）；`en` 包中断、404 时显示中文 |
| 约束 | PASS | 无 `chunkSizeWarningLimit`；`apps/api`、`apps/admin`、`apps/bot`、`database`、`packages`、`vite.config.ts`、`package.json`、锁文件、`unit.test.ts` 无改动 |

其它通过项：鼠标连点 5 次只发 1 个 PATCH；来回点 6 次后界面与服务端一致；PATCH 500 后状态不变且可重试；语言包与 `/api/me` 两种到达顺序下最终都以服务端语言为准；首屏挂起中点「中文」后迟到的包不抢占。

## 2. 发现

### F1（中低，本修复引入）：等语言包期间登出，会被自动重新登录

复现（Telegram 环境，本次会话还没下载过 `en` 包）：

1. 打开 `/me`，让 `en` chunk 请求变慢或挂起。
2. 点 English。
3. 8 秒内点「退出登录」并确认，看到「你已退出登录」。
4. 放行 `en` chunk。

实测：新增 1 次 `POST /api/auth/telegram`，`sessionStorage` 重新写入 `hp_user_token`，页面跳回已登录首页。复现 2/2。
对照：没有挂起中的切换时普通登出保持登出（S7c）；同一步骤跑 `382aaac` 构建保持登出（PATCH 在点击时就发出）。

原因：`MePage.tsx` 的 `handleLanguage` 在 `await loadLanguage` 之后调用 `patchSettings`，此时 token 已清空；`AuthContext.request` 发现无 token 会调 `reloginAfterUnauthorized()`。
浏览器（非 Telegram、无 initData）下按代码会落到 `needsTelegram` + `UNAUTHORIZED`，本轮未实测。
建议：加载返回后，若会话已变（登出、组件卸载或用户改了选择），直接放弃这次切换。

### F2（低）：离开「我的」再回来改点「中文」，旧的英文切换仍会生效

复现：`en` 挂起 → 点 English → 回首页 → 再进 `/me` → 点「中文」（按钮可点，但因界面和偏好都是 zh 直接忽略）→ 放行。结果：发出 `PATCH en`，界面变英文，与最后一次点击相反。窗口最长 8 秒。可与 F1 一起修。

### O1（中，既有问题，非本次引入）：重新打开小程序后，手动选的语言被覆盖

Telegram 语言 zh 的用户切到 English（服务端 en），清掉 `sessionStorage` 后重开：服务端回到 zh，界面中文。原因是 `loginWithTelegram`（`apps/api/src/services/users.ts`）每次登录都用 Telegram 的 `language_code` 覆盖 `users.language_code`。同一会话内刷新不受影响。是否应保留手动选择需要产品决定。

### 测试缺口与观察

- 去掉手动切换的 8 秒超时（M6），两个测试文件 34/34 仍通过。
- 没有用例固定首屏超时落在 2–3 秒（常量改大仍通过）；整体去掉超时兜底会被抓到（M1b）。
- 按钮选中态改回读服务端偏好，在 `60e8ba8` 上抓不到（第一轮 T1，已由 `28cd0f1` 补测，本轮不重复验证）。
- 反向验证时 `web-app.test.tsx`「探测到 /api/auth/dev 返回 400 时显示开发登录卡片」偶发失败 1 次（机器负载约 20，重跑通过，与所改代码无关）。

## 3. 反向验证（仓库外副本）

| 改坏 | 结果 |
| --- | --- |
| 业务代码整体回退到 `382aaac`，保留新测试 | 6 失败 / 28 通过 |
| i18nReady 去掉超时兜底 | 1 失败 |
| `reloadResources` 换 `loadLanguages` | 3 失败 |
| 去掉迟到包作废判断 | 2 失败 |
| 去掉 `languageChanging` 监听 | 1 失败 |
| 切换前不等语言包 | 1 失败 |
| 手动切换去掉超时 | 未抓到 |
| 按钮选中态读服务端偏好 | 未抓到（见上） |

M1（常量改为 600000）未抓到，即上面第二条缺口。

## 4. 实跑数字

| 项 | 结果 |
| --- | --- |
| 全量 `pnpm test` × 5 | 每次 98 文件 / 941 passed / 0 failed，退出 0；单次 229–399 秒（期间机器负载 10–52，另有他人的测试在跑），未见偶发失败 |
| `pnpm typecheck` | 退出 0 |
| web 构建（`/tmp`） | 主入口 460,840 bytes，`en` chunk 47,278 bytes，无 >500 kB 告警 |
| admin 构建（`/tmp`） | 主入口 358,179 bytes，无告警 |
| 原 F12 脚本 | 43 PASS，退出 0 |

## 5. 浏览器记录怎么读

- `browser.txt` 首轮整套 53 PASS / 6 FAIL。6 个 FAIL 里，S7、S8 是上面的 F1、F2；S6 是脚本错误（在同一个 JS 任务里调用 5 次 `click()`，真实操作做不到）；S12 三项是脚本前提错误（Telegram 重新登录会覆盖预设的服务端语言，即 O1）。
- `browser-2.txt`：S6 改用鼠标点击、S11/S12 改为预置 token 后重跑，并加对照 S7c 与 S14；9 PASS / 2 FAIL（仅 F1、F2）。S11 首轮虽通过但前提同样不成立，以本次结果为准。
- `browser-baseline-s7.txt`：同一 S7 步骤跑 `382aaac` 的 web 构建，PASS。
- S3 第二次点击记录的耗时（25–43 ms）是匹配到了上一条未消失的提示，不代表请求耗时；状态断言是在按钮恢复可点之后做的。

## 6. 未覆盖

- 非 Chrome 内核：本机 Playwright 缓存只有 chromium，没有 WebKit，未下载。失败的动态 import 在 iOS WebKit 上能否同页重试仍未知。
- Telegram iOS/Android 真机、真实慢网、独立 PostgreSQL、浏览器开发登录下的 F1。
- 线上页面未做浏览器走查。

## 7. 线上状态

本轮没有重启或改动线上 4000、`.env`、`.pglite`、`dist`、bot、隧道和开关。

复核期间线上由他人部署过一次（D-88，部署 `f2610e8`）：4000 监听 PID 由 31019 变为 12527，两个 `dist/index.html` 在 10:03:36 更新，`.env` 哈希与时间未变（见 `live-before.txt` / `live-after.txt`）。线上 web 主入口为 `index-C2FxKBWQ.js`，与本轮构建同名，说明 D1–D3 修复与 F1 现在都在内测站上。第一轮报告和此前 PROGRESS 里“未部署”的说法已过时。

证据：[evidence/m4-f12-d-recheck-r2/](evidence/m4-f12-d-recheck-r2/)。

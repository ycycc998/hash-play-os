# M4-F12 第二轮复核 F1 / F2 修复（Agent 02）

日期：2027-01-02（Asia/Phnom_Penh）。来源：[M4_F12_D_RECHECK_R2](M4_F12_D_RECHECK_R2.md)。代码提交 `a787b0e`、`9d058bb`。**未部署、未 push，未经独立复核。内测站运行的代码仍含 F1 / F2。**

## 改了什么

第一批（`a787b0e`，`MePage.tsx`）：用计数 ref 标记「这次切换是否还有效」，本页卸载或确认退出后，`loadLanguage` 返回时直接放弃，不发 PATCH、不弹提示。解决 F1、F2。

第二批（`9d058bb`，`AuthContext.tsx`、`MePage.tsx`）：处理 PATCH 已发出、未返回的情况。

- 语言保存移到 `AuthContext.saveLanguage`，离开页面后仍有效。请求按点击顺序串行发送；被后来选择取代的结果只记录服务端现状，不切换界面。
- 有未返回的保存时，回到「我的」点「中文」不再当作无操作。
- 登出后，排队的请求不再发送，迟到的成功结果不写回。
- `request` 收到 401 时，如果正在登出或请求所属会话已结束，不再静默重新登录。这条对所有接口生效，不只语言设置。

行为变化：

- 点 English 后在语言包到达前离开「我的」，这次切换会取消，需要再点一次。
- 改选的请求要等前一个返回才发出，期间按钮不可点。前一个一直不返回时，后一个也一直等着。

## 验证

| 项 | 结果 |
| --- | --- |
| `tests/web/web-app-language-abandon.test.tsx` | 11 个用例通过 |
| 反向验证 | 第一批 4 组、第二批 7 组，全部抓到（`mutations.txt`） |
| `pnpm test` | 退出 0；101 文件 / 978 passed / 0 failed |
| `pnpm typecheck` | 退出 0 |
| web 构建 | 主入口 461,869 bytes，`en` chunk 47,535 bytes，无 >500 kB 告警 |
| admin 构建 | 主入口 358,179 bytes，无告警 |
| 4010 + 真实 Chrome 159，独立 PGLite，390×844 | 修复后 7 PASS / 0 FAIL；修复前（线上 `dist` 的只读副本）1 PASS / 6 FAIL |

测试、typecheck、构建和浏览器均在 `git archive 9d058bb` 的隔离副本里跑（另一个会话同时在改后端）。

修复前副本是当时的线上构建，与基线 `b58d19b` 不是同一份代码（不含 M4-F11）。

证据：[evidence/m4-f12-r2-fix/](evidence/m4-f12-r2-fix/)。浏览器脚本存为 `browser-script.ts.txt`，运行时放在 `scripts/` 下。

## 未改、未覆盖

- O1（重新打开小程序后，手动选的语言被 Telegram 语言覆盖）本任务不改，由另一个会话处理。
- 昵称、通知开关的 PATCH 在登出后返回成功时，仍会写回本地 `user`（登录页不受影响），本次未改。
- 未做：Telegram 真机、WebKit、真实慢网、独立 PostgreSQL、浏览器开发登录下的场景。

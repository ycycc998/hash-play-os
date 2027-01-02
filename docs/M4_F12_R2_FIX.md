# M4-F12 第二轮复核 F1 / F2 修复（Agent 02）

日期：2027-01-02（Asia/Phnom_Penh）。来源：[M4_F12_D_RECHECK_R2](M4_F12_D_RECHECK_R2.md)。代码提交 `a787b0e`。**未部署、未 push，未经独立复核。内测站运行的代码仍含 F1 / F2。**

## 改了什么

只改 `apps/web/src/pages/MePage.tsx`。用一个计数 ref 标记「这次切换是否还有效」：本页卸载、或用户点了确认退出，计数加一；`loadLanguage` 返回后计数变了就直接返回，不发 PATCH、不切换、不弹提示。

- F1：登出完成后语言包才到，本页已卸载；登出请求还没返回时语言包就到，由确认退出时的加一拦住（此时 token 未清、页面未卸载）。
- F2：离开「我的」后旧切换作废，回来后的最后一次点击生效。

行为变化：点 English 后在语言包到达前离开「我的」，这次切换会取消，需要再点一次。

## 验证

| 项 | 结果 |
| --- | --- |
| 新增 `tests/web/web-app-language-abandon.test.tsx` | 5 个用例通过 |
| 反向验证 4 组 | 分别 5 / 5 / 1 / 3 个用例失败 |
| `pnpm test` | 退出 0；101 文件 / 972 passed / 0 failed |
| `pnpm typecheck` | 退出 0 |
| web 构建（临时目录） | 主入口 461,177 bytes，`en` chunk 47,535 bytes，无 >500 kB 告警 |
| admin 构建（临时目录） | 主入口 358,179 bytes，无告警 |
| 4010 + 真实 Chrome 159，独立 PGLite，390×844 | 修复后 5 PASS / 0 FAIL；修复前（线上 `dist` 的只读副本）1 PASS / 4 FAIL |

修复前副本复现：F1 登出后新增 1 次 `/api/auth/telegram` 并回到首页；F2 发出 `PATCH en`、界面变英文。它是当前线上构建，与本次基线 `b58d19b` 不是同一份代码（不含 M4-F11）。

证据：[evidence/m4-f12-r2-fix/](evidence/m4-f12-r2-fix/)。浏览器脚本存为 `browser-script.ts.txt`，运行时放在 `scripts/` 下。

## 未改、未覆盖

- O1（重新打开小程序后，手动选的语言被 Telegram 语言覆盖）属产品决定，本次不改。
- PATCH 已发出、响应未回时离开页面或登出，不在本次范围：例如离开后回来点「中文」仍会被当作无操作，随后旧的 PATCH 结果生效。本次未实测。
- 未做：Telegram 真机、WebKit、真实慢网、独立 PostgreSQL、浏览器开发登录下的 F1。

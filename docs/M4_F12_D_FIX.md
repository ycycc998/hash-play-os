# M4-F12 复核遗留 D1–D3 修复（Agent 02）

日期：2027-01-02（Asia/Phnom_Penh）。对应 `M4_F12_RECHECK.md` 第 3 节。未部署、未 push，尚未经独立复核。

## 改动

- D1：i18next 先用内置 `zh` 同步初始化（`initAsync: false`），`en` 另行加载。`i18nReady` 最多等 2.5 秒，超时按中文渲染，`en` 到达后切换。期间任何 `changeLanguage` 调用都会作废迟到的切换。
- D2：语言包就位后才切换界面与 `<html lang>`；按钮选中态跟随实际界面语言。手动切换先加载（最多 8 秒）再 `PATCH`，失败时偏好不变并提示，再点一次重新请求。重试用 `reloadResources`（`changeLanguage` 不会重新请求失败过的语言）。
- D3：`scripts/f12-frontend-check.ts` 把自托管 `/telegram-web-app.js` 置空，不改业务代码。
- `vitest.config.ts` 增加 `i18next` 别名，供测试创建独立实例。现有断言未改。

## 实跑

| 项 | 结果 |
| --- | --- |
| `pnpm test`（连续 5 次） | 每次 98 文件 / 941 passed / 0 failed |
| `pnpm typecheck` | 退出 0 |
| web 主入口 | 460,840 bytes；`en` chunk 47,278 bytes；无 >500 kB 告警 |
| admin 主入口 | 358,179 bytes |
| 4010 + 独立库 + Chrome 159，390×844 | 27 PASS / 0 FAIL（[记录](evidence/m4-f12-d/browser.txt)） |
| 原 F12 脚本原样运行 | 43 PASS（[记录](evidence/m4-f12-d/f12-frontend-check.txt)） |

开发中第一版全量偶发失败（`v05-feedback`、`v11-notify-prefs`）：迟到的 `en` 包覆盖了直接 `changeLanguage('zh')` 的选择。基线同期 4 次全过；修正后 5 次全过，并补了对应单测。

F12 脚本会写 `docs/evidence/m4-f12/` 的截图，本次运行后已还原原截图。临时构建、库、脚本已清理。

## 观察项

- 只验证了 Chrome。部分内核（可能含 iOS WebKit）会缓存失败的动态 import，同页重试可能无效，刷新仍可恢复。
- 请求一直挂起时，再次点击复用同一个请求；连接始终不返回则需刷新。
- 首屏加载失败后不自动重试，界面停在中文，点 English 或刷新恢复。
- 切换语言后的成功提示仍用切换前的语言（原有问题）。
- 未覆盖 Telegram 真机与真实慢网。

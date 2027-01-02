# M4-F11 用户端站内广告位渲染 · 开发自测（2027-01-02，Agent 02）

## 自动化
- 定向 `tests/web/ads-slot.test.tsx`：24 passed。
- 全量 `pnpm test`：100 文件 968 passed / 0 failed / 0 skipped；`pnpm typecheck` 通过。
- web、admin 构建到 `/tmp`，未覆盖 `dist`。

## 浏览器（本机 Chrome 390×844，4010 隔离实例，独立临时 PGlite，用后删除并停进程）
隔离库内批准并开启 `v10.ads`，启用 `home_banner`、`rewarded_slot`；浅色、深色各一轮（深色为脚本给根节点加 `dark` 类）。

| 检查 | 结果 |
| --- | --- |
| 滚动到卡片前的事件 | 无 |
| 滚动到卡片并关闭 | `impression` 后 `skip`，卡片移除 |
| 后台统计 `home_banner` | impressions 2 / completes 0 / skips 2 / uniqueUsers 2 |
| 横向溢出 | 0px |
| 跨源请求 | 无 |

截图：`home-390-light.png`、`home-390-dark.png`。

## 未覆盖
- 游戏结果页、任务页的激励占位卡未在浏览器走查（组件行为由单测覆盖，页面接线未单独写用例）。
- Telegram 真机；未部署，未改线上开关与广告位。

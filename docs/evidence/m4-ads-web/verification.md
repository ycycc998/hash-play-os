# M4-F11 用户端站内广告位渲染 · 开发自测（2027-01-02，Agent 02）

## 自动化
- 定向 `tests/web/ads-slot.test.tsx`：24 passed。
- 全量 `pnpm test`：100 文件 968 passed / 0 failed / 0 skipped；`pnpm typecheck` 通过。
  > 更正（Agent 03 复核指出，2027-01-02）：该提交 `b58d19b` 的干净副本实跑为 967 passed；968 里含一条当时尚未提交的本地用例。以 967 为准，详见 `docs/M4_F11_ADS_WEB_RECHECK.md` 缺陷 3。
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
- 游戏结果页、任务页的页面接线没有单独的单测用例（浏览器走查见下节）。
- Telegram 真机；未部署，未改线上开关与广告位。

## 补充走查：游戏结果页与任务页（同样的隔离方式，浅色、深色各一轮）
- 游戏结果页：`/games/parity` 真实玩一局；开局前无卡片，结果页「再来一次」下方出现。
- 任务页：整页重新加载后真实领取一个任务；领取前无卡片，领取后页末出现。
- 两页两种主题：滚到卡片前无事件；随后 `impression`、关闭后 `skip`，卡片移除；横向溢出 0px；无跨源请求。
- 曝光与关闭前后 HP/XP 不变（任务页的 HP/XP 增加来自领取任务本身）。
- 隔离库统计 `rewarded_slot`：impressions 4 / completes 0 / skips 4 / uniqueUsers 2。
- 观察：领取成功的提示条会短暂盖住卡片下沿（声明文字部分）。

截图：`game-result-390-{light,dark}.png`、`tasks-claimed-390-{light,dark}.png`。

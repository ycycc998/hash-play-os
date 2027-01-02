# PROGRESS · 进度记录

> 以 Asia/Phnom_Penh 本地时间记。每条只写「确实完成并有证据」的事。

## 2027-01-02 · Agent 03 复核 M4-F11 广告声明中英双份（缺陷 5）

- 对象 `e3b4b16..797fe90`。结论 PASS；低级缺陷 R1（只含不可见字符的声明可通过启用门禁）；公共接口两种语言同时下发，符合 D-90。见 `M4_F11_ADS_DISCLAIMER_RECHECK.md`。
- 实跑（`git archive 797fe90` 副本）：全量 105 文件 / 1034 passed，typecheck 0，web 主入口 462,010 bytes；9 组改坏全部拦住；4010 独立库 + Chrome 73/0。
- 复核进行中该版本已于 13:42 部署内测（下一条）。本复核未改业务代码、未操作 4000、未 push。

## 2027-01-02 13:42 · 发布执行：main `797fe90` 部署内测站（d18n）

- 范围：广告声明中英双份（缺陷 5，D-90）、M4-F11 缺陷 1/2/4 修复、M4-F12 语言切换前端修复。无新迁移，schema 仍为 `0027_user_language_manual.sql`。上述条目中的「未部署」自此过时。
- 操作：仅按 4000 端口停旧 API（PID 50574），备份后构建并起新 API（listener 41234）；bot 与 cloudflared 未动，未改 `.env`、开关、广告位，未 push。
- 备份（`.runtime/backups/`）：`pglite-pre-d18n-1342.tar.gz`、`dist-pre-d18n-1342.tar.gz`；部署前 HEAD 记于 `.runtime/pre-d18n-head.txt`（`797fe90`）。
- 构建：web `index-CXB2AGCW.js`（462,010 bytes）/ `index-BM4Okszs.css`，admin `index-BeXfcIJk.js` / `index-CD1cNIeM.css`；无 >500 kB 告警。
- 验证：本地与公网 `/`、`/admin/`、`/api/status` 200，页面引用新资产；tests 1036/1036、telegram connected、database healthy；开关 31/33（`v10.membership`、`v10.subscription` 关）；三个广告位均 `enabled=false`；新 API 日志 0 条 error / 5xx。未做浏览器走查与真机验证。
- 回滚：停 4000 → 解包 `dist-pre-d18n-1342.tar.gz` → 后端退回 11:16 旧进程启动时的提交 `ac328d1`（`git checkout ac328d1 -- apps/api packages/shared-types`；**不是** `pre-d18n-head.txt` 里的 `797fe90`）→ 起 API。本次无迁移，通常无需还原 `.pglite`（还原会丢失备份之后的数据）。
- 备注：`.runtime/bot.pid`（12-30 写入）已过时，运行中的 bot 进程为 46848。

## 2027-01-02 · Agent 02 M4-F11 广告位声明中英双份（缺陷 5，未部署）

- 后台可分别填中英声明；两份齐全才能启用；用户端按界面语言显示，缺则不展示（D-90）。无迁移。
- 实跑（已提交内容的干净副本）：全量 105 文件 / 1034 passed，typecheck 0；工作区（含他人未提交的 `ads-slot` 改动）1036 passed。web 主入口 462,010 bytes、admin 358.31 kB，无 >500 kB 告警；8 组反向验证均被抓到。见 `M4_F11_ADS_DISCLAIMER_I18N.md`。
- 未经独立复核、未做浏览器走查、未部署、未改线上开关与广告位、未 push。

## 2027-01-02 · Agent 02 文档小修：M4-F11 复核缺陷 F1

- `evidence/m4-ads-web/verification.md` 已注明 968 实为 967（多出的一条当时未提交），`M4_F11_ADS_FIX_RECHECK.md` F1 标为已修。只改文档，未跑测试。

## 2027-01-02 · Agent 03 复核 M4-F11 广告缺陷 1/2/4 修复

- 对象 `ac328d1..ace51cf`。结论 PASS；1 项低级文档缺陷（原缺陷 3 的数字差交代不完整），观察项 5 项（延迟发 `complete` 等测试盲区、键盘关闭后 `<main>` 描边），见 `M4_F11_ADS_FIX_RECHECK.md`。
- 实跑（`git archive ace51cf` 副本）：全量 103 文件 / 1005 passed，typecheck 0，web 主入口 461.86 kB 无告警；指定类别的改坏全部拦住；4010 独立库 + Chrome 390×844 走查 316/0（开发登录探测的 404 单独计数）。
- 缺陷 5（声明不分语言）未处理，启用广告位前须定。未覆盖 Telegram 真机。未部署、未改线上开关与广告位、未 push。

## 2027-01-02 · 更正：M4-F12 O1 后端已在内测站生效

- 11:16（+07）换 bot token 时重启了 API；API 从工作区源码运行，`38432ad`（O1）随之上线，启动时应用迁移 `0027`。下面 O1 条目的「未部署」已过时。
- 依据：进程启动时间与环境标识、Alma 会话记录、`/api/status` 的 `schemaVersion`。
- 前端 `dist` 仍是 10:03 的构建，F1 / F2 / PATCH 在途修复未上线。重启前备份：`.runtime/backups/pglite-pre-token-1115.tar.gz`。

## 2027-01-02 · Agent 02 M4-F11 广告复核缺陷 1/2/4 修复（未部署）

- 广告红线测试加固、三页接线单测、关闭按钮名称带上下文且焦点回到主区域。
- 实跑：全量 103 文件 / 1005 passed，typecheck 0，主入口 461.86 kB；13 组变异全部被拦住。
- 未经独立复核、未做真实浏览器走查、未部署、未 push；缺陷 5 留待开启广告位前决定。

## 2027-01-02 · Agent 02 M4-F12 O1：保留手动选择的语言（未部署）

- 迁移 `0027_user_language_manual` + `users.ts`：手动选过语言后，重新打开小程序不再被 Telegram 语言覆盖（D-89）。
- 实跑（9d058bb + 本改动的隔离副本）：全量 102 文件 / 984 passed，typecheck 0，迁移门禁 28 条首跑全应用、重跑 0 新增；撤掉服务层改动后新用例失败。
- 部署须知：API 启动时自动应用 `0027`；历史手动选择无法识别。未经独立复核、未部署、未 push。

## 2027-01-02 · Agent 03 复核 M4-F11 用户端站内广告位渲染

- 对象 `d3155c1..b58d19b`。结论 PASS，带缺陷（最高中低）：红线测试漏过 4 类改坏、页面接线无单测、自测数字 968 复现为 967、关闭后焦点丢失、声明不分语言。见 `M4_F11_ADS_WEB_RECHECK.md`。
- 实跑（`git archive b58d19b` 副本）：全量 100 文件 / 967 passed，typecheck 0，web 主入口 461,177 bytes 无告警；4010 独立库 + Chrome 390×844 走查 145/0。
- 未覆盖 Telegram 真机、独立 PostgreSQL。未部署、未改线上开关与广告位、未 push。

## 2027-01-02 · Agent 02 修复 M4-F12 F1 / F2（未部署）

- `a787b0e`：等 `en` 语言包期间确认退出或离开「我的」，这次切换作废、不发 PATCH。只改 `MePage.tsx`，新增 5 个用例，反向验证 4 组均能抓到。见 `M4_F12_R2_FIX.md`。
- `9d058bb`：PATCH 在途时改选以最后一次为准；登出中或登出后迟到的 401 不再自动登录。
- 实跑（隔离副本 `9d058bb`）：101 文件 / 978 passed，typecheck 0，web 主入口 461,869 bytes 无告警；4010 真实 Chrome 修复后 7/7，线上构建副本 1 过 6 挂。
- 内测站运行的代码仍含 F1 / F2，修复尚未部署。O1 属产品决定，未改。未经独立复核、未 push。

## 2027-01-02 · Agent 02 M4-F11 用户端站内广告位渲染（未部署）

- 新增 `AdsSlot`：首页横幅、游戏结果页与任务领取后的占位卡；`interstitial` 不渲染；不发 HP/XP、不发 `complete`。
- `tests/v10-ads-redlines.test.ts` 原断言「用户端不调用广告接口」，改为仅允许 `AdsSlot.tsx`，并把该文件纳入外链/SDK/禁词扫描。
- 实跑数字与浏览器检查见 `docs/evidence/m4-ads-web/verification.md`。
- 未做：Telegram 真机、Agent 03 独立验收；未部署、未改线上开关与广告位、未 push。

## 2027-01-02 · Agent 03 复核 adFree 事件上报拒收

- 对象 `f2610e8`。结论 PASS，无功能缺陷与绕过路径；低级 F1（开发方条目缺实跑数字）、F2（测试抓不到只拒单一广告位、移到上限之后、忽略到期或总开关的改坏），见 `M4_B20_ADFREE_EVENTS_RECHECK.md`。
- 实跑（`git archive f2610e8` 临时副本）：全量 99 文件 / 943 passed，typecheck 0；探针 3/3；反向验证见报告。
- 未做独立 PostgreSQL、4010 / 线上黑盒；未改业务代码和测试，未部署、未改开关、未 push。

## 2027-01-02 · Agent 03 第二轮复核 M4-F12 D1–D3 修复

- 对象 `60e8ba8`（隔离副本）。D1、D2、D3 原始要求 PASS；新发现 F1（中低，本修复引入）：等 `en` 语言包期间登出会被自动重新登录；F2（低）：离开页面后改选中文无效；既有问题 O1：重开小程序后手动语言被 Telegram 语言覆盖。见 `M4_F12_D_RECHECK_R2.md`。
- 实跑：全量 5 次均 98 文件 / 941 passed，typecheck 0，web 主入口 460,840 bytes、admin 358,179 bytes 无告警，原 F12 脚本 43/43。
- F1 未修，且已随 `f2610e8` 部署在内测站（D-88）。未 push。

## 2027-01-02 10:04 · 开启 v10.ads（内测站，创始人批准）

- 部署 `f2610e8`（此前运行 `07ee529`）：干净 worktree 构建 web/admin，仅重启 API；启动时应用迁移 `0026_v10_ads.sql`。批准记录见 D-88。
- 备份（`.runtime/backups/`）：`pglite-pre-ads-20270102-100333.tar.gz`（及 `.info`）、`dist-pre-ads-20270102-095650.tar.gz`。注意 `git-commit-pre-ads-20270102-095650.txt` 记的是部署目标 `f2610e8`，回滚代码应检出 `07ee529`。
- 开关：部署前 `v10.ads` 关闭、未审批；`approve` 后 `enabled` 仍 false，再 `PATCH` 启用。开关总数 33，已启用 30 → 31，其余 32 个状态未变；仅 `v10.membership`、`v10.subscription` 关闭。审计有 `admin.feature.approved` 与 `admin.feature.updated`。
- 广告位：3 个全部 `enabled=false`、`dailyCap=0`、`provider=none`；统计均为 0。开关关闭时广告位管理接口返回 403，所以停用状态是启用开关后立即复核的。
- 验证：`/api/status` schema `0026`、开关 31、tests 944/944（02:55Z 生成的结果文件，本次未重跑）、database healthy；匿名 `/api/ads/placements` 401；本地 `/`、`/admin/`、`/admin/ads` 与新资产 200；公网 `/`、`/admin/`、`/api/health`、`/api/status` 200；本次启动后新增日志无 level 50/60。
- **异常（部署前已存在）**：bot 进程未运行，`.runtime/bot.log` 末尾为 `getUpdates` 401 Unauthorized（文件时间 02:21）；`/api/status` 的 `telegram.connected` 只反映配置，不代表 bot 存活。本次未处理。
- 回滚：先在后台停用 `v10.ads`。需整体回退时：停 API（按 4000 端口找 PID）→ 用上述备份还原 `.pglite`（会丢弃备份点之后的数据）与两个 `dist` → 检出 `07ee529` → 起 API。
- 未覆盖：浏览器走查、Telegram 真机、管理后台页面实操、法务与平台政策审核。未 push。

## 2027-01-02 · Agent 01 无广告会员的事件上报拒收

- `adFree` 有效会员调 `POST /api/ads/events` 返回 403 `AD_PLACEMENT_DISABLED`、不落库（D-87 更新）。
- 实跑数字见本条提交时的全量测试与 typecheck。未部署、未开 `v10.ads`、未 push；未经独立复核。

## 2027-01-02 · Agent 03 复核 M4-F12 T1 观察项 O1 / O2

- 对象 `e0b7656`、`eeb5c75`、`20e728a`。结论 PASS，无缺陷，见 `M4_F12_T1_OBS_RECHECK.md`。
- 实跑（临时副本）：全量 99 文件 / 943 passed，typecheck 0，新文件连跑 10 次加乱序 5 次稳定；业务变异 M1–M5 全部变红，还原后 36/36。
- 未做浏览器走查（业务代码无改动）。未部署、未 push。

## 2027-01-02 · Agent 02 收尾 M4-F12 T1 观察项 O1 / O2

- O1：T1 用例移到 `tests/web/web-app-i18n-fallback.test.tsx`，按用例重置模块（`e0b7656`）；两种缓存变异下仍变红，报错为“应调用 2 次，实际 1 次”。
- O2：重跑 typecheck，exit 0，已记录。
- 实跑：全量 99 文件 / 943 passed，新文件连跑 10 次稳定。业务代码未改，未部署、未 push。报告 `M4_F12_T1_OBS_CLEANUP.md`。

## 2027-01-02 · Agent 03 复核 M4-F12 T1 单测

- 对象 `28cd0f1`、`3ff5fa5`。结论 PASS，无缺陷，观察项 O1–O3，见 `M4_F12_T1_RECHECK.md`。
- 实跑（临时副本）：全量 98 文件 / 943 passed，typecheck 0；自设变异均使相关用例变红，含 `MePage.tsx` 选中态改回读 `user.languageCode`（2 失败 / 34 通过），还原后 36/36。
- 未做浏览器走查（业务代码无改动）。未部署、未 push。

## 2027-01-02 · Agent 02 补 M4-F12 T1 单测

- `web-app.test.tsx` 新增 2 个用例，覆盖“已存偏好 en、语言包加载失败回退中文”时的按钮选中态、点「中文」存 zh、点 English 重试。业务代码未改。
- 反向验证：在临时副本里改坏 `MePage.tsx` 的 4 处写法，新用例全部抓到，还原后 36/36。
- 实跑：全量 98 文件 / 943 passed，typecheck 0。未部署、未 push。报告 `M4_F12_T1_COVERAGE.md`。

## 2027-01-02 · Agent 03 复核 M4-F12 D1–D3 修复

- 对象 `e37873f`、`e92d37e`、`60e8ba8`。结论 PASS，见 `M4_F12_D_RECHECK.md`。
- 实跑（独立副本）：全量 98 文件 / 941 passed，typecheck 0，web 主入口 460,840 bytes、admin 358,179 bytes 无告警；原 F12 脚本 43/43；4010 独立库 + Chrome 390×844 浏览器 43/43，首屏失败补测 12/12；线上指纹前后一致。
- 发现（低）：T1 语言按钮选中态改回读服务端偏好时，现有单测抓不到。
- 未覆盖：非 Chrome 内核、Telegram 真机、慢网、独立 PostgreSQL。未部署、未 push。

## 2027-01-02 · Agent 02 修复 M4-F12 复核遗留 D1–D3

- D1：`en` 语言包挂起时首屏最多等 2.5 秒后按中文渲染，包到达后切英文。D2：加载失败时不改偏好、界面状态一致，同页再次点击可重试。D3：原 F12 脚本可原样跑通。
- 实跑：全量 98 文件 / 941 passed（连续 5 次），typecheck 0，web 主入口 460,840 bytes 无告警，4010 + Chrome 27/27，原 F12 脚本 43/43。
- 未覆盖：独立复核、非 Chrome 内核、Telegram 真机、慢网。未部署、未 push。报告 `M4_F12_D_FIX.md`。

## 2027-01-02 · Agent 03 复核 M4-F12 主包体积回归修复

- 对象 `5da9daa`（HEAD `c6ffcff`）。结论 PASS，见 `M4_F12_RECHECK.md`。
- 实跑：web 主入口 460,235 bytes（修复前基线复现 507.20 kB 并带告警）、admin 主入口 358,179 bytes，修复后构建无 >500 kB 告警；全量 97 文件 / 934 passed；typecheck 0；4010 独立库 + 真实 Chrome 390×844 行为检查 38/38；原 F12 脚本副本 43/43。
- 遗留（低）：D1 en chunk 请求挂起时英文用户白屏、无超时；D2 运行中切换时 en 加载失败，界面停在中文且同一页面内不重试；D3 `scripts/f12-frontend-check.ts` 因自托管 Telegram SDK 覆盖 mock 而原样跑不过（非本次引入）。
- 未覆盖：Telegram 真机、真实慢网、非 Chrome 内核。未部署、未 push。

## 2027-01-02 · Agent 02 修复 M4-F12 主包体积回归

- 回归：web 主入口超过 500 kB 并触发 Vite 告警（本机复现 507.20 kB，派单记录 506.38 kB）。
- 修复（`5da9daa`）：`en` 语言包改经 i18next backend 动态 `import()`；`zh`（默认兼 fallback）仍在主包；`main.tsx` 等语言包就绪再渲染。未改告警阈值，未删功能，未改路由。`unit.test.ts` 里依赖旧 `resources` 导出的一条断言随之改写。
- 体积：主入口 507.20 → 460.23 kB（gzip 164.82 → 149.97 kB），新增 `en` chunk 47.27 kB，构建无 >500 kB 告警。英文用户首屏多一个请求，总下载量基本不变。
- 实跑：全量 97 文件 934 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0；4010 独立库 + 真实 Chrome 390×844：zh/en × 浅/深色 × 9 个路由横向溢出 0、console error 0；zh 用户不请求 `en` chunk；中英切换、刷新保持、中英登录页正常；`en` chunk 加载失败回退中文。临时构建、库、脚本已清理。
- 未覆盖：Telegram 真机、慢网、独立复验。运行中切换语言时 `en` 加载失败会停留在中文，需刷新重试。未部署、未 push。

## 2027-01-02 · Agent 03 复核 N1–N3 与 adFree 接线

- 对象 `d660987`、`344ac2d`、`78b8df2`。结论 PASS；1 项低级文档缺陷 D1（D-86 未写全新误拒写法），观察项 O1–O6，见 `M4_B20_N1_ADFREE_RECHECK.md`。
- 实跑（独立副本）：全量 97 文件 / 934 passed，typecheck 0，admin/web 构建到 `/tmp` 后删除；4010 黑盒 85/85；五项反向验证均失败后还原通过。
- 未覆盖：独立 PostgreSQL、多实例、浏览器走查、Telegram 客户端渲染。未部署、未开 `v10.ads`、未 push。开启仍须创始人批准。

## 2027-01-02 · Agent 01 修 N1–N3、接线 adFree

- 广告声明过滤：剔除不可见字符（N1）、`。` 按点处理（N2）、非拉丁顶级域（N3）；口径与边界见 D-86。
- `adFree` 接线：有效会员不下发广告位（D-87），D-85 前置件完成；后台套餐页标注同步更新。
- 实跑：全量 97 文件 / 934 passed，typecheck 0，admin/web 构建到 `/tmp` 通过后删除；4010 独立库真实 HTTP 复验（flag 关 403、adFree 会员空列表、非会员正常、N1–N3 输入 400、正常中英文 200）后已清理。
- 未覆盖：独立复验、独立 PostgreSQL、浏览器走查、Telegram 客户端实际自动链接。未部署、未开 `v10.ads`、未 push。

## 2027-01-02 · Agent 03 复核 D1、D2 修复

- 对象 `5ea8a6a`、`a0a3af9`。结论 PASS，带 1 项低级残留 N1：变体选择符等不可见字符可让裸域名通过声明过滤（D1「零宽绕过全 400」未完全达到）。D2 通过。
- 实跑：独立副本全量 97 文件 / 933 passed，typecheck 0，admin/web 构建到 `/tmp` 后删除；4010 独立库黑盒 15 个按用户限流点通过；撤掉修复后新增测试失败。
- 未覆盖：独立 PostgreSQL、限流多实例、浏览器走查。未改业务代码、未动线上、未 push。报告 `M4_B20_D1_D2_RECHECK.md`。

## 2027-01-02 · Agent 01 修复广告验收缺陷 D1、D2

- D1：声明过滤收紧并前后端共用（协议、`//`、裸域名、`t.me/`、Markdown 链接、标签均 400）；`@用户名` 与赌博用语不过滤（D-86）。
- D2：所有 `byUser` 限流路由改为鉴权后按用户取键，`onRequest` 保留全局 IP 限流（公共层 `route-rate-limits.ts` / `app.ts`）。第三方票据路由原已按用户计，现补上未登录请求的 IP 限流。
- 实跑：全量 97 文件 / 933 passed，typecheck 0，admin/web 构建到 `/tmp` 通过后删除；4010 独立库真实 HTTP 复验通过后已清理。
- 未覆盖：独立复验、独立 PostgreSQL 并发、限流多实例（计数在进程内存）。`adFree` 仍未接线；未部署、未开 `v10.ads`、未 push。

## 2027-01-02 · Agent 03 独立验收 M4-B20 广告骨架 / M4-F11 `/admin/ads`

- 对象 `f2c6c20`。结论 PASS（带 2 项低级缺陷）：D1 声明字段放过裸域名、`t.me/`、`//`、`javascript:` 等链接；D2 事件上报限流实际按 IP 而非按用户。
- 实跑：全量 97 文件 / 930 passed，typecheck 0，构建到 `/tmp` 通过；0025→0026 迁移探针、4010 黑盒 120 项、Chrome 1440 走查通过。
- 未覆盖：独立 PostgreSQL 并发（仅 PGlite）、Mini App 逐页与真机。
- 未改业务代码与测试、未动线上、未 push。报告 `M4_B20_ADS_ACCEPTANCE.md`。

## 2027-01-02 · Agent 01 M4-F11 广告后台页 + B20 广告接口对齐

- 新增 `/admin/ads`（占位、列表、启停、编辑、一键关停、统计；仅 super_admin 可写）。接口调整：一键关停改 `POST .../kill-switch` 且受开关门禁，超限改 429，新增 `updatedBy`。
- 全量 97 文件 / 930 passed / 0 failed / 0 skipped，typecheck 0，admin/web 构建到 `/tmp` 通过。
- 4010 + 独立 PGLITE_DIR + 真实 Chrome 1440×900 走通，截图 `docs/evidence/m4-f11-ads/`，脚本 `scripts/m4-f11-ads-acceptance-browser.ts`。
- web 主包 506 kB，超过 M4 要求的 500 kB（本批仅加两条文案，未处理）。
- 未部署、未重启 4000、未改线上开关、未 push；未经独立验收。开启前须接线 `adFree`（D-85）。

## 2027-01-02 · Agent 01 M4-B20 广告管理骨架

- `v10.ads`（默认关闭、需审批）+ 迁移 `0026` + 用户端/管理端接口 + `tests/v10-ads.test.ts`（6 项）。flag 32→33，迁移 26→27。
- 全量 95 文件 / 917 passed / 0 failed / 0 skipped，typecheck 0；web/admin 构建到临时目录成功后已清理。
- 4010 + 独立 PGLITE_DIR 启动两次（含重启复跑迁移）：33 个 flag，`v10.ads` 关闭未审批。
- 未部署、未重启 4000、未改线上开关、未 push；未经独立验收。开启前须接线 `adFree`（D-85）。

## 2027-01-02 · Agent 03 独立复核 D1：PASS

- 对象 `aa35097`。4010 隔离黑盒 26 项 0 FAIL；撤掉修复的对照副本 5 项 FAIL。全量 94 文件 / 911 passed，typecheck 0，构建到 `/tmp` 通过。
- 发现两条既有的「退款被拒后仍可开通」路径：账期不一致（O6）、订阅开关关闭期间（O7），开启订阅前须定口径。
- 未改业务代码、未部署。见 `M4_B20_ACCEPTANCE.md` 第八节。

## 2027-01-02 · 修复 D1（pending 订单退款）

- `TRANSITIONS.pending` 增加 `refunded`；新增 1 项测试（修复前失败）。全量 94 文件 / 911 passed，typecheck 0。
- 未部署、未重启 4000；修复者即验收者，未经独立复核。

## 2027-01-02 · Agent 03 独立验收 M4-B20 / F11（会员订阅）与 S1–S3 复验

- 结论：M4-B20 有条件通过（D1：`pending` 订单退款被拒、迟到开通仍授予会员，开启订阅前须修）；后台页通过；S1–S3 复验通过（S3 未在独立 PostgreSQL 验证）。
- 实跑：全量 94 文件 / 910 passed，typecheck 0，构建通过；4010 隔离黑盒 + Chrome 1440；线上开关只读核对（会员/订阅关闭未审批）。
- 未改业务代码、未动线上进程与数据。报告 `M4_B20_ACCEPTANCE.md`。

## 2027-01-02 03:12 · M4-B20 会员权益接线（已部署内测，开关未开）

- 会员专属装饰（迁移 `0025`、后台标记、按权益下发/佩戴/回退）与会员客服优先已接入；范围见 D-84。
- 验证：全量 94 文件 / 910 用例通过，typecheck 通过，web/admin 构建到临时目录通过。未做浏览器走查与独立验收。
- 部署 `07ee529`：备份 `.runtime/backups/*-pre-perks-20270102-031248*`，`0025` 先在备份副本上演练；`schemaVersion=0025_v10_member_cosmetics.sql`，本次启动日志无 error，公网 `/`、`/admin/`、`/api/health` 200；会员开关保持关闭。回滚：停 API，还原备份并检出 `36d1955`。
- `adFree`、`extraCosmeticSlots` 无对应功能，仍不生效。

## 2027-01-02 02:39 · M4-B20 会员/订阅骨架 + B21 S1–S3 修复部署内测站（开关未开）

- 依据：用户指示「推送并部署到内测环境」。部署代码 `f23a176`。
- 备份：`.runtime/backups/pglite-pre-b20-20270102-023848.tar.gz`、`dist-pre-b20-20270102-023848.tar.gz`；`0024` 先在备份副本上演练通过。
- 验证：`schemaVersion=0024_v10_membership.sql`，开启开关仍为 30（`v10.membership`、`v10.subscription` 关闭且未审批）；本次启动后日志无 error；公网 `/`、`/admin/`、`/api/status` 200；新接口未登录 401，订阅回调 403 `SUBSCRIPTION_DISABLED`；未配置 `SUBSCRIPTION_WEBHOOK_SECRET`。
- 未做：浏览器/真机走查；M4-B20 独立验收。回滚：停 API，还原上述两个备份并检出 `c98a549`。

## 2027-01-02 · M4-B20 会员权益与合规订阅骨架 + 后台页（未部署，默认关闭）

- 迁移 `0024_v10_membership.sql`；接口见 `API_SPEC.md`；后台 `/admin/membership`。用户端无界面、无购买入口；不接支付。
- 未做：广告管理（6.10）；权益效果接线；Agent 03 独立验收；独立 PostgreSQL 验证。开启前须创始人书面批准 + 法务与平台政策审核。
- 注意：内测 API 从本工作目录启动，下次重启会自动应用 0024（两个开关默认关闭）。

## 2027-01-02 · M4-B21 安全遗留 S1–S3 修复（未部署）

- `5ee0e3b`：封禁用户回调 403 `USER_BANNED`；回调先验密钥再判应用状态；唯一约束冲突 409。
- 全量 91 文件 893 passed、typecheck 0。线上 4000 未重启、`.env`/`.pglite`/开关未动；S3 未在独立 PostgreSQL 复现。

## 2027-01-02 · M4-B21 / M4-F11（第三方部分）安全审核与 Agent 03 验收：有条件通过

- 报告 `docs/M4_B21_ACCEPTANCE.md`；889 passed、typecheck 0、隔离浏览器验收通过。
- 接入第一个第三方前：修复 S1（封禁用户仍可经回调获奖）、完成供应商审核、真机验证 S6。白名单保持为空，未改代码、`.env` 与开关。

## 2027-01-02 02:01 · M4-B21 / M4-F11（第三方部分）部署内测站，开启 `v10.third_party`

- 依据：创始人批准部署内测站 `https://www.hashtoy.shop` 并开启 `v10.third_party`。部署代码 `cb6af40`。
- 备份：`.runtime/backups/pglite-pre-b21-20270102-0200.tar.gz`（6.4 MB，停 API 后打包）、`.runtime/backups/dist-pre-b21-20270102-0200.tar.gz`。
- 构建：web `index-HOicCtvQ.js` / `index-Cg1w_XA5.css`；admin `index-Bv-anYuB.js` / `index-6Mz8d5W7.css`。
- 迁移：API 启动自动应用 `0023_v10_third_party.sql`，`schemaVersion=0023_v10_third_party.sql`。
- 开关：先 `approve`（200，复核已批准且仍关闭）再 `PATCH enabled=true`（200）；30/30 开启。
- 验证：`/api/health` 200；`/api/status` telegram connected、database healthy、tests 889/889（读取既有测试摘要，本次未重跑）；公网 `/`、`/admin/` 200 且引用新哈希；`/api/admin/third-party-apps` 与 `/api/third-party/apps/:code/launch` 未登录 401；管理员列表 200（空）；本次启动后的 API 日志无 error；bot 与 cloudflared 未动。
- 现状限制：`.env` 未配置 `THIRD_PARTY_ORIGIN_ALLOWLIST`（默认空=拒绝一切第三方 origin），目前无法创建第三方应用，大厅不会出现第三方卡片。
- 未做：真机 / 浏览器人工走查；供应商安全/合规审核；Agent 03 独立验收；未 push。
- 回滚注意：`.runtime/pre-b21-head.txt` 记录的 `cb6af40` 已含 B21 代码；回到 B21 之前的代码应使用 `329233a`，并配合上述数据库备份。

## 2027-01-02 · M4-F11（第三方部分）大厅第三方卡片、沙盒 iframe 与后台接入页（未部署）

- 大厅：按 `provider` 分发（缺省视为 `builtin`，线上旧服务进程启动早于 B21 提交、不返回该字段，内置卡片照旧）；第三方卡片仅在 `v10.third_party` 开启时渲染；点击调 `launch` 后以 `sandbox="allow-scripts allow-same-origin"` + `referrerpolicy="no-referrer"` 打开；关闭后广播积分刷新，不上报结果。前端另外拒绝非 https 或与本站同源的 `originUrl`（同源会使该 sandbox 组合失效）。
- 后台 `/admin/third-party-apps`：开关关闭/未批准仅占位；`super_admin` 创建/编辑/审批/启停/轮换（全部二次确认，密钥一次性展示），其他角色只读；导航项随开关显示。
- 验证：全量 91 文件 **889 passed**；typecheck 退出 0；web/admin 构建到临时目录，线上 `dist` 哈希未变；4010 隔离环境真实 Chrome（创建→审批→启用→大厅打开→真实 HMAC 回调发放→关闭）通过，截图 `docs/evidence/m4-b21-fe/`。
- 未做：M4-F11 的会员/订阅/广告占位（依赖 M4-B20）；未部署、未 push；Agent 03 独立验收未做。

## 2027-01-02 01:15 · 创始人批准 V1.1 内测上线（审批记录 + 上线状态复核；无新部署动作）

- 审批：创始人 2027-01-02 01:07 回复「批准上线」→ 批准范围：V1.1（M5）部署内测站 + 开启 6 个 `v11.*` 开关（`docs/V11_LAUNCH_APPLICATION.md` 新增「八、创始人审批记录」、`docs/DECISIONS.md` D-82）。正式域名/生产 PostgreSQL/Bot Token 重置/R-23 真机门禁/商业化/M5-OPS02 的 V1.0 门禁项/M4-B21 第三方接入部署均未在本次批准内。
- 复核（未重启、未改配置、未改开关、未 push；仅只读检查 + 管理员 API 查询）：V1.1 已于 2027-01-01 22:41–22:54 按 `docs/V11_ROLLOUT.md` 部署到内测站，本次无需重复部署。`/api/status` → `version=1.1.0`、`stage=M5 / V1.1`、`schemaVersion=0022_v11_factory_template.sql`、`featureFlagsEnabled=29`；`/api/admin/features` **29/29 enabled=true**（6 个 `v11.*` 全部开启，原有 23 个未动）；`/api/admin/seasons` → `v11_s1_free`（免费赛季 S1）`active`，窗口 2027-01-01 00:00 → 2027-01-15 00:00（UTC+7），7 条任务；`/api/health` 200；公网 `https://www.hashtoy.shop` `/`、`/admin/`、`/api/health`、`/api/status` 200；新路由 `/api/seasons/current`、`/api/leaderboard?scope=friends`、`/api/featured/today`、`/api/collection`、`/api/me/notification-prefs` 未登录 401；`/season`、`/leaderboard`、`/collection`、`/admin/seasons` 带 HTML Accept 200；线上静态产物 web `index-DSdK6soJ.js` / `index-BDKuxAJd.css`、admin `index-DBhOTfCl.js` / `index-Cf5a--I7.js` 与磁盘一致。
- 运行状态：API 仍为 PID 16172（2027-01-01 22:54 起，监听 127.0.0.1:4000），当前进程日志无 5xx、无 error；bot `@hashtoy_bot` 长轮询在线；cloudflared 命名隧道进程在；`.env` / `.pglite` / 开关均未改动；`git status` 干净（本次仅提交文档）。
- 下一步：创始人按 `docs/V11_FOUNDER_CHECKLIST.md` 真机自测；未部署的 M4-B21（`0023_v10_third_party.sql`、`v10.third_party` 默认关闭需审批）仍待另行批准。

## 2027-01-01 23:20 · M4-B21 游戏大厅插件接口 + 第三方游戏接入骨架（未部署，默认关闭且需审批）

- 目标：游戏大厅可插拔（新增内置玩法或第三方小游戏不改大厅前端），落地 M4_SPEC 6.14 第三方接入规范骨架；仅后端 + 共享类型 + 规范文档 + 测试，前端大厅第三方卡片/iframe 与后台占位页由 Agent 02（M4-F11）后续接入。
- 内置注册表：`packages/game-engine/src/index.ts` 新增 `BUILTIN_GAMES` / `BUILTIN_GAME_LIST` / `builtinGameDefinition`（内置 7 款定义唯一真源：`code/nameKey/options/derivation/summaryKey/category/iconKey/provider:'builtin'/entry:'route'/badgeKey:null`），`ruleDefinition` 由其导出（判定/选项/摘要零变化）；`apps/api/src/services/games.ts` 新增 adapter 与 `lobbyModules()`，合并内置（`game_modules`）与已启用且已审批且 origin 在白名单内的第三方应用，按 `sortOrder ASC, code ASC` 排序；`GET /api/games` 返回 `provider/entry/category/badgeKey/iconKey`（旧字段语义不变）。
- 共享类型：`GameProvider` / `GameEntry` / `GameCategory`、`GameModule` 追加 5 字段、`API_PATHS` 新增 `thirdPartyTicket/Launch/Callback` 与 `adminThirdPartyApps/App/Approve/RotateSecret`、错误码 `THIRD_PARTY_NOT_ALLOWED`（403）/ `THIRD_PARTY_SIGNATURE_INVALID`（401）、常量 `THIRD_PARTY_FLAG='v10.third_party'`、`THIRD_PARTY_TICKET_TTL_SECONDS=300`、`THIRD_PARTY_CALLBACK_TOLERANCE_SECONDS=300`、`THIRD_PARTY_ROUND_REWARD={hp:1,xp:2}`、`THIRD_PARTY_LEDGER_REASON='third_party_complete'`、`THIRD_PARTY_ALLOWED_SCOPES=['session_completed']`、`THIRD_PARTY_DEFAULT_DAILY_HP_CAP=0`、`THIRD_PARTY_MAX_DAILY_HP_CAP=20`、`THIRD_PARTY_CALLBACK_HEADERS`、`thirdPartySignaturePayload()`、`normalizeThirdPartyOrigin()` 与第三方/管理端 DTO。
- 迁移：新增 `database/migrations/0023_v10_third_party.sql`（幂等，不改 0000–0022）：`third_party_apps`（`code` PK、`name/name_key/origin_url/secret_hash`（只存 sha256 哈希）/`icon_key/sort_order/enabled` 默认 `false`/`daily_hp_cap` 0–20 默认 0/`allowed_scopes <@ ['session_completed']`/`created_by/approved_by/approved_at/created_at/updated_at`，`origin_url` 仅 `https://host[:port]` 且禁 `localhost`）、`third_party_tickets`（`id` PK、`app_code/user_id/nonce=sha256(ticket) UNIQUE/expires_at/used_at/created_at`）、`third_party_rounds`（`id/app_code/user_id/ticket_id/game_round_external_id/idempotency_key/nonce/status granted|capped/granted_hp/granted_xp/created_at`，`(app_code, idempotency_key)` 与 `(app_code, nonce)` 唯一，只追加触发器 `third_party_rounds_immutable`）；种子 `feature_flags` `v10.third_party`（`enabled=false`、`requires_approval=true`、`ON CONFLICT DO NOTHING`）；同步 `database/src/schema.ts` 三张表与行类型。
- API（`apps/api/src/services/third-party.ts` + `routes/third-party.ts`，`app.ts` 注册）：
  - 用户端（`requireUser` + flag 门禁）：`POST /api/third-party/apps/:code/ticket` → `{ appCode, ticket, expiresAt }`（`no-store`、opaque 32 字节 base64url、TTL 300s、单次使用、库内只存 `sha256(ticket)`、不含 token/initData/telegramId/userId）；`GET .../launch` → `{ appCode, name, nameKey, originUrl, ticket, expiresAt }`；应用不存在/未审批/未启用/origin 不在白名单 403 `THIRD_PARTY_NOT_ALLOWED`，flag 关 403 `FEATURE_DISABLED`，flag 启用未审批 403 `FEATURE_APPROVAL_REQUIRED`。
  - 回调（无用户会话）：`POST /api/third-party/apps/:code/callback` 头 `x-third-party-secret/timestamp/nonce/signature`；strict body 仅 `{ event:'session_completed', ticket, gameRoundExternalId, idempotencyKey }`（扣分/转账/充值/金额/赔率/userId/telegramId 等任何未知字段 400 `VALIDATION_ERROR`）；`sha256(secret)` 与库内 `secret_hash` 恒定时间比对 + `HMAC_SHA256(secret, 规范串)` 恒定时间比对 + ±300s 时间窗口 + nonce 防重放 → 失败 401 `THIRD_PARTY_SIGNATURE_INVALID`；票据必须属于该应用、未过期、未使用（过期/已用/跨应用 401）；幂等 `(app_code, idempotency_key)`：重试 200 `duplicate:true` 不重发、同 key 不同内容 409 `IDEMPOTENCY_CONFLICT`；首次成功在事务内锁票据行 → 锁用户行 → 计算当日（UTC+7）该应用已发 HP → 固定 `+1 HP / +2 XP`（账本 reason `third_party_complete`，幂等键 `third_party:<app>:<roundId>:HP|XP`）或超 `daily_hp_cap` 时 200 `status:'capped'` + 0/0 落库 → 置 `used_at`。
  - 管理端（`requireAdmin` + flag 门禁）：`GET /api/admin/third-party-apps`（全部角色可读，绝不含 `secret`/`secretHash`）；`POST`（创建，`201 { app, secret }` 明文仅返回一次；origin 必须为白名单内 https origin；默认 `enabled=false` 未审批）；`PATCH /:code`（改元数据/启停；未审批应用启用 403 `THIRD_PARTY_NOT_ALLOWED` + 审计）；`POST /:code/approve`（记录审批，不自动启用）；`POST /:code/rotate-secret`（新 secret 仅返回一次，旧密钥立即失效）。写仅 `super_admin`，`operator`/`viewer` 先写审计 `admin.third_party.write_denied` 再 403 `ADMIN_FORBIDDEN`；审计 `admin.third_party.created/updated/approved/secret_rotated` 均不含密钥/哈希。
- 安全：`apps/api/src/config.ts` 新增 `thirdPartyOriginAllowlist`（`THIRD_PARTY_ORIGIN_ALLOWLIST`，逗号分隔严格 `https://host[:port]`，非法条目启动失败，默认空=拒绝一切第三方 origin）；`app.ts` CSP 新增 `frame-src 'self' <allowlist>`，pino redact 追加 `req.headers["x-third-party-secret"]`；`route-rate-limits.ts` 新增 `thirdPartyTicket` 30/min（按用户）、`thirdPartyCallback` 120/min（按 IP）；`errors.ts` 映射 `third_party_rounds_immutable` → 409。绝不在日志打印 secret/明文 ticket（服务只记码值，不记 body/头）。
- i18n/后台字典：web zh/en 新增 `games.badge.thirdParty`、`games.thirdParty.rules` 与 `errors.THIRD_PARTY_NOT_ALLOWED` / `errors.THIRD_PARTY_SIGNATURE_INVALID`；admin 错误字典与审计动作标签、功能开关名 `name_v10_third_party` 同步；`.env.example` 新增 `THIRD_PARTY_ORIGIN_ALLOWLIST`。
- 文档：新增 `docs/THIRD_PARTY_GAME_INTEGRATION.md`（外部接入规范：注册/白名单/审批、ticket + iframe sandbox 建议、回调请求头/签名算法/幂等/时间窗口、发放规则、错误码、验收清单、红线 + 「怎么加一款内置新游戏」4 步）；`docs/API_SPEC.md` 新增章节含 `/api/games` 新字段、新接口表与 Agent 02 交接要点；`docs/DATABASE.md`（0023）、`docs/DECISIONS.md`（D-81）、`docs/TASKS.md`（本批章节 + M4-B21 行 + 快照）、本文件、`docs/CHANGELOG.md`。
- 测试：新增 `tests/v10-third-party.test.ts` 13 项（`BUILTIN_GAMES` 注册表一致性、origin 规范化、`loadConfig` 白名单、迁移 0023 幂等/flag/约束/触发器、CSP frame-src、flag 关 403 + 大厅仅 7 款内置、flag 审批门禁、管理端 RBAC/origin/密钥哈希/审批/审计、大厅合并 7+1 与禁用消失、ticket/launch 零敏感字段 + 哈希存储 + 过期/跨应用/一次性拒绝、回调 HMAC/时间窗/nonce 重放/幂等/冲突/日封顶/禁资金字段/只追加/跨用户归属、并发重复回调仅发一次、rotate-secret 与 cap=0）；契约计数同步 `tests/features-api.test.ts`、`tests/v10-duel.test.ts`、`tests/m5-seasons.test.ts`、`tests/v10-dsh.test.ts`。
- 验证：定向 `tests/v10-third-party.test.ts` **13 passed**；`tests/v10-third-party.test.ts` + `tests/features-api.test.ts` + `tests/games-api.test.ts` + `tests/games-engine.test.ts` → 4 文件 **56 passed**；全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **89 文件 858 passed / 0 failed / 0 skipped**（测试耗时 110.13s，总耗时 159.36s）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。
- 覆盖复核补测（2027-01-01）：`tests/v10-third-party.test.ts` 由 13 项增至 18 项（super_admin 写审计、跨用户归属、篡改请求体/未来时间戳、并发日限、总开关关闭后下架与拒绝）；全量 **89 文件 863 passed / 0 failed / 0 skipped**，typecheck 退出 0。
- 开启前修复（2027-01-01）：① 修改应用 `originUrl` 即清除批准（`approved_by/approved_at`）并停用，写审计 `admin.third_party.approval_revoked`，须重新审批才能启用（同一请求改域名并启用返回 403）；② `ticket` / `launch` 限流改在登录校验之后执行，各自按用户 30/min（此前 `ticket` 实际按 IP 计数，`launch` 仅受全局限流）。`tests/v10-third-party.test.ts` 增至 20 项；全量 **89 文件 865 passed / 0 failed / 0 skipped**，typecheck 退出 0。
- 补充（2027-01-02）：修改 `originUrl` 时同时自动轮换密钥（旧密钥立即失效，`PATCH` 响应一次性返回 `secret`，审计 `secret_rotated` 不含明文）。
- 说明/口径：实际内置游戏为 **7 款**（`GAME_CODES` 7 项；任务说明「内置 8 款」与旧文档「8 款挑战」把每日解谜计入），测试按「7 款内置 + 1 个启用第三方 = 8 项」断言；跨用户保护按设计验证（票据绑定签发用户，回调夹带 `userId`/`transferTo` 等他人标识 400 拒收，奖励只入票据签发用户账本、他人账本零变化），回调无用户会话，用户端不存在按 ticket 读他人票据的接口。
- 隔离（红线）：未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关；未对 `.pglite` 跑迁移 0023；未开 `v10.third_party`（默认 false + requires_approval=true）；未部署、未 push。前端大厅第三方卡片/iframe 与后台占位页待 Agent 02 接入，**接入前不要开启 `v10.third_party`**。

## 2027-01-01 22:54 · M5 / V1.1 版本号收尾重新构建部署（`/api/status` 生效 `1.1.0` / `M5 / V1.1`）

- 部署前：`main @ ebdc522`，工作区干净；仅按 4000 端口定位旧 API（listener 90541）`kill` 并确认 4000 释放；bot（33894）与 cloudflared（63838/63841）未停未重启；未改 `.env` / `WEBAPP_URL` / `.pglite` 内容 / 开关。
- 备份：`.runtime/backups/pglite-pre-v11-ver-20270101-2252.tar.gz`（6.4M，顶层 `.pglite/`，`tar -tzf` 校验通过）+ 同名 `.info`（记录 HEAD `ebdc522`）。
- 构建：`pnpm_config_verify_deps_before_run=false pnpm build` 成功。web 因 `APP_VERSION` 改为 `1.1.0` 哈希变化：`assets/index-DSdK6soJ.js` + `assets/index-BDKuxAJd.css`（原 `index-Bl2iUvsE.js`）；admin 未变：`assets/index-DBhOTfCl.js` + `assets/index-Cf5a--I7.js`；`apps/web/dist/assets/index-*.js` 含 `1.1.0` 与 `M5 / V1.1` 字面量。
- 起 API：`(nohup env pnpm_config_verify_deps_before_run=false pnpm start:api >> .runtime/api.log 2>&1 &)` → `Server listening at http://127.0.0.1:4000` / `HASH PLAY API ready`（新 listener PID 16172）；启动无新迁移（`_migrations` 仍至 `0022`）。
- 验证（本地）：`/api/status` → `version=1.1.0`、`stage=M5 / V1.1`、`schemaVersion=0022_v11_factory_template.sql`、`featureFlagsEnabled=29`、`tests=845/845`、`telegram=true`、`database=true`；`/api/health` `status=ok` / `version=1.1.0` / `database=ok`；`/api/seasons/current`、`/api/streak`、`/api/leaderboard?scope=friends`、`/api/featured/today`、`/api/collection`、`/api/me/notification-prefs` 未登录均 401；`/api/dsh/status` 未授权 401；`/` 引用 `assets/index-DSdK6soJ.js` + `assets/index-BDKuxAJd.css`，JS 200；新 API 进程启动后日志 32 行、`level>=50` 0 条。
- 验证（公网 `https://www.hashtoy.shop`）：`/api/status` → `version=1.1.0`、`stage=M5 / V1.1`、`schemaVersion=0022_v11_factory_template.sql`、`featureFlagsEnabled=29`、`tests=845/845`；`/` 引用 `assets/index-DSdK6soJ.js`（资产 200）；`/admin/` 200；`/api/seasons/current` 未登录 401。bot 与 cloudflared 进程仍在；未 push。

## 2027-01-01 22:50 · M5 / V1.1 版本号收尾（校准到 1.1.0 / M5 / V1.1，未部署）

- 问题：V1.1 已部署内测站（迁移 `0022`、29/29 flag、赛季 S1 `active`），但 `packages/shared-types/src/index.ts` 中 `APP_VERSION='1.0.0'`、`CURRENT_STAGE='M4 / V1.0'`，`/api/status` 与前端「我的」页/登录页仍显示 V1.0 口径。
- 改动：`APP_VERSION → '1.1.0'`、`CURRENT_STAGE → 'M5 / V1.1'`；根 `package.json`、`database/package.json`、`packages/{shared-types,game-engine,point-engine,achievement-engine}/package.json`、`apps/{api,bot,web,admin}/package.json` 共 10 个版本号由 `1.0.0` 统一为 `1.1.0`；同步测试断言 `tests/v10-dsh.test.ts`（2 处 version）、`tests/admin-system.test.ts`（1 处 version）、`tests/web/web-app.test.tsx`（fixture version/stage + 「我的」页 `v1.1.0` / `M5 / V1.1` 2 处）。
- 文档：`docs/TASKS.md` 顶部「当前状态快照」更新为 V1.1 口径；`docs/CHANGELOG.md` 新增 `[1.1.0]` 条目（记录 V1.1 已上内测站）；本文件新增本条。未触碰 `docs/M4_A03_ACCEPTANCE.md` 与 `docs/evidence/m4-a03/`。
- 验证：`pnpm_config_verify_deps_before_run=false pnpm test` → **88 文件 845 passed / 0 failed / 0 skipped**（110.89s，退出 0）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。
- 未做（红线）：未重启 4000 API、未改 `.env` / `.pglite` / `dist` / 线上开关、未 push；`/api/status` 需待主对话重新构建部署后才会返回 `1.1.0` / `M5 / V1.1`。历史验收脚本 `scripts/ops-f08-acceptance-browser.ts`、`scripts/design-v2-acceptance-browser.ts` 中对旧口径 `v1.0.0` / `M4 / V1.0` 的断言属于当时批次的时点性证据脚本，本次未改。

## 2027-01-01 22:43 · M5 / V1.1 内测站部署（已部署内测：迁移 0022、6 个 v11.* 开关开启、免费赛季 S1 已发布）

- 按 `docs/V11_ROLLOUT.md` §1–§8 执行，部署前 HEAD `4240e0a`（已记入 `.runtime/pre-v11-head.txt`），工作区干净；迁移目录 `0000..0022` 齐全且无未提交改动；旧 API 仅按 4000 端口定位 PID（listener 54192）`kill`，确认端口释放；bot（33894）与 cloudflared（63838/63841）未停未重启；未改 `.env` / `WEBAPP_URL`，未 push。
- 备份：`.runtime/backups/pglite-pre-v11-20270101-2241.tar.gz`（6.2M，解压约 58M；1320 条目与 `.pglite` 文件数一致、`tar -tzf` 校验通过，顶层 `.pglite/`）+ 同名 `.info`（记录 STAMP 与 pre-v11 HEAD）。
- 构建：`pnpm_config_verify_deps_before_run=false pnpm build` 成功（web/admin；admin 新增 `SeasonsPage` chunk，web 新增 `SeasonPage`/`LeaderboardPage`/`CollectionPage` chunk）。新 dist 哈希：web `assets/index-Bl2iUvsE.js` + `assets/index-BDKuxAJd.css`；admin `assets/index-DBhOTfCl.js` + `assets/index-Cf5a--I7.css`。
- 起 API：`(nohup env pnpm_config_verify_deps_before_run=false pnpm start:api >> .runtime/api.log 2>&1 &)` → `Server listening at http://127.0.0.1:4000` / `HASH PLAY API ready`（新 listener PID 90541）。启动自动应用 `0021_v11_retention.sql` + `0022_v11_factory_template.sql`；`/api/status`：`schemaVersion=0022_v11_factory_template.sql`、`tests 845/845`、`telegram=true`、`database=true`、`version 1.0.0` / `stage M4 / V1.0`（未 bump）；`/api/health` 200。
- 新路由验证（未登录）：`/api/seasons/current`、`/api/streak`、`/api/leaderboard?scope=friends`、`/api/featured/today`、`/api/collection`、`/api/me/notification-prefs` 全部 **401**（部署前 `/api/seasons/current` 为 404）；`/`、`/admin/` 200。公网 `https://www.hashtoy.shop`：`/` 200（引用新 `index-Bl2iUvsE.js`/`index-BDKuxAJd.css`，资产 200）、`/admin/` 200（引用新 `index-DBhOTfCl.js`/`index-Cf5a--I7.css`，资产 200）、`/api/status` 200、`/api/seasons/current` 未登录 401。
- 开关（管理员 API，super_admin，按顺序逐项 PATCH `/api/admin/features/:key` 并复核）：`v11.streak` → `v11.seasons` → `v11.leaderboard` → `v11.featured` → `v11.collection` → `v11.notify_prefs` 全部 HTTP 200 `enabled=true`；最终 `/api/admin/features` **29/29 enabled=true**（原有 23 个未动 + 新增 6 个 v11.*），`/api/status` `featureFlagsEnabled=29`。
- 赛季：种子 `v11_s1_free`（免费赛季 S1，7 任务）原为 `draft`、`startsAt` 2027-01-04 00:00 +07。按 §7.2 用 super_admin 管理员 API 将 `startsAt` 改为 `2027-01-01T00:00:00+07:00`（UTC `2026-12-31T17:00:00Z`）、`endsAt` 改为 `2027-01-15T00:00:00+07:00`（UTC `2027-01-14T17:00:00Z`，14 天窗口）并 `POST /api/admin/seasons/:id/publish` → 状态 `active` / `effectiveStatus=active`；`GET /api/admin/seasons?status=active` 返回该赛季（7 任务，participantCount 0 / claimCount 0，未写真实用户数据）。
- 验证：新 API 进程（PID 90541）日志 0 条 `level 50/60` error；bot 日志仍 `[bot] connected as @hashtoy_bot`；cloudflared 进程仍在；`git status` 干净（本次仅提交文档）。

## 2027-01-01 22:30 · M5-A01..A05 独立验收（未部署，未开线上开关）

- 全量回归（独立实跑）：`pnpm_config_verify_deps_before_run=false pnpm test` → **88 文件 845 passed / 0 failed / 0 skipped**（修复前 171.90s；最小修复 `704da6c` 后 108.44s，均退出 0）；`pnpm typecheck` 退出 0（修复前后各一次）；web/admin 临时构建到 `/tmp/hash-m5a-{web,admin}-dist` 均退出 0（未覆盖线上 `dist`）。
- M5-A01（PASS）：独立脚本在 **PGlite 18/18** 与 **PostgreSQL 17.12 18/18**（`/tmp/hash-m5-pg` 临时实例，仅绑 `127.0.0.1:55438`，用后停止并删除）双库验证迁移 `0000..0022`（23 文件含 0021）幂等（首跑全应用、同连接重复 0、重开重复 0）、`_migrations` 23 行、6 个 `v11.*` flag 默认 false、种子赛季 7 任务 25/50、零用户数据、0021 SQL 重复执行幂等、索引/CHECK/唯一 active/只追加触发器、隐私默认 opt-in=false、通知偏好默认全开且 `system_enabled=false` 被拒；隔离 4010 真实 HTTP **45/45**（未登录 401 / flag 关 403 `FEATURE_DISABLED`、隐私默认不写库、`PRIVACY_UPDATE_INVALID`、通知偏好 `systemEnabled` 400、审计无 PII）。证据 `docs/evidence/m5-a01/`。
- M5-A02（PASS）：隔离 4010 真实 HTTP **83/83**（并发赛季领取 1×200/7×409、重复/未达标/未知/窗口外分支、全 7 任务合计 **25 HP / 50 XP**、账本/账户/API 对账误差 0、窗口边界旧局不计、6 并发同日签到仅 1 次、第 7 日 6 并发仅发 **3 HP / 6 XP** 一次、第 8 天无额外、第 14 天再发且 14 日额外 6 HP/12 XP、断签重置、flag 关既有签到响应无 `streak` 键且不写 `user_streaks`）；真实 Chrome 390×844 浅/深色 `/season` + 连签 Sheet（双击领取/签到均仅一次、7 格与第 7 日额外标注、溢出 0、console error 0、禁词 0、对比度 ≥4.5、i18n；本项视图 67/67）；禁词扫描 web/admin 0 命中。证据 `docs/evidence/m5-a02/`。
- M5-A03（PASS）：隔离 4010 真实 HTTP **47/47**（榜单与独立 SQL 对账误差 0、`admin_adjust`/周外/HP 不计、未 opt-in 不出现于他人结果、并列规则、展示名规则、未知 scope 400、零敏感字段、隐私开关清缓存即时生效、Top50+me.rank=56；精选 `sha256("featured:<date>")%3` 确定性、跨日切换、非精选仅 +1/+2、精选首次本局 +2/+4、同日再次不发、6 并发仅 1 次 granted、无玩法 `gameCode:null`、既有结算响应与 verify 不变）；真实 Chrome 390×844 浅/深色 `/leaderboard` + 精选卡（隐私引导→开关→队友即时可见、口径说明、点击进入玩法页；本项视图 68/68）。证据 `docs/evidence/m5-a03/`。
- M5-A04（PASS）：隔离 4010 真实 HTTP **68/68**（viewer 零写 403 + 拒绝审计、operator 写审计、状态冲突 409、唯一 active 409、上限/`.strict()` 17/17 400、工厂 `range_split_multi` 16/16 400 与仅 super_admin 发布/默认停用、收藏只读对账与空态全 0、无写入口、通知分类过滤（social/task 关闭不写库、system 固定放行、总开关语义不变）、XSS 纯文本）；真实 Chrome 390×844 浅/深色 `/collection`、`/me` 通知 4 开关 + 后台 1440 `/admin/seasons`、`/admin/factory`（溢出 0、禁词 0、console error 0、XSS 纯文本）——全量浏览器 **166/166**（本项视图 73/73，最终 HEAD 重跑仍 166/166）。证据 `docs/evidence/m5-a04/`。
- M5-A05（PASS）：质量门禁 `node scripts/quality-gate.mjs` 修复前 3 次实跑 **5/6**，暴露 `NotificationPrefsSection` 加载骨架复用 `data-testid="notify-prefs"` 导致 `tests/web/v11-notify-prefs.test.tsx:178` 在高 CPU 争用下竞态（另 run1 `web-app.test.tsx:455` 1s findBy、run2 `static-hosting` 30s hook 极端负载超时）；**最小修复独立提交 `704da6c`**（1 行：加载态改 `notify-prefs-loading`，无用户可见行为变化，未改任何测试）→ 修复后质量门禁 **6/6 PASS（138.2s，退出 0）**：typecheck 11.2s / test 106.7s（845/845）/ build 1.2s（线上 dist 哈希未变）/ banned 0 违规 / migrate 23 迁移幂等 / browser 116 断言；M5-B12 DSH 独立复核 **10/10 PASS**（401/403/200、v11 四键与独立 SQL 一致、零 PII、慢查询日志 5 条仅逻辑名+耗时）；新增 `docs/M5_ACCEPTANCE.md`、`docs/V11_LAUNCH_APPLICATION.md`（含回滚方案：关闭全部 `v11.*` 即回 V1.0 行为、迁移 0021 只加表不改旧表）、`docs/evidence/m5-a01..a05/`（含 A05 `quality-gate-run4-summary.json`、`regression.txt`）；`docs/RISKS.md` R-25 补 V1.1 flag 说明并追加 R-26/R-27/R-28（低风险非阻塞）。
- 隔离与红线：全部验证在 4010 + 独立 PGlite 目录 + 临时 PG17 + `/tmp` 构建；未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关；临时进程、PG17 实例与 `/tmp` 目录已清理；`docs/evidence/m5-f03-f04/` 被门禁默认脚本重写的 3 张截图已还原 HEAD；未部署、未 push。

## 2027-01-01 21:02 · M5-B12 DSH 只读指标扩展 + M5-OPS01 质量门禁一键脚本（未部署）

- DSH 只读指标扩展（M5-B12，`apps/api/src/lib/dsh.ts` + `routes/dsh.ts` + `config.ts`，`packages/shared-types` 追加 `DshV11Metrics`/`v11`）：`GET /api/dsh/status` 新增 `v11` 嵌套对象（JSON 字段 `v11.seasonsActive` = 当前生效 active 赛季数 `status='active' AND starts_at <= now < ends_at`；`v11.seasonClaims24h` = 近 24h 赛季任务领取数；`v11.streakActiveUsers24h` = `current_streak>0 AND last_claim_date >= 昨日(UTC+7 自然日)` 的有效连签用户数；`v11.leaderboardOptInCount` = `leaderboard_opt_in=true` 用户数），全部真实表匿名聚合、无数据为 0、不随 `v11.*` flag 变化、只读不写库；401/403/200/503/429 语义与既有 `tests/v10-dsh.test.ts` 不变；响应字段白名单更新 `docs/API_SPEC.md`（含白名单表）。
- 慢查询日志（复用现有 Fastify pino `request.log.warn`，无新依赖）：阈值 `SLOW_QUERY_LOG_MS`（默认 200，0–60000，0 表示全部记录），逻辑查询名 `dsh.flag_gate`/`dsh.schema_version`/`dsh.feature_flags`/`dsh.activity24h`/`dsh.v11_metrics`，仅记 `{ event:'slow_query', query, durationMs, thresholdMs }`，不记 SQL 文本/参数/URL/IP/token/PII。
- 质量门禁（M5-OPS01）：新增 `scripts/quality-gate.mjs`（根 `package.json` 增加 `quality-gate` 入口）+ `scripts/quality-gate-migrations.ts`；单命令依次 typecheck → test → `/tmp` 构建（校验线上 `apps/*/dist` 哈希未变）→ 禁词扫描（web/admin/api src）→ 独立 PGlite 迁移幂等（`0000..最新` 重复执行）→ 隔离 4010 + 独立库 + `/tmp` 构建的真实 Chrome 390×844 浅/深色验收（默认调用既有 `scripts/m5-f03-f04-acceptance-browser.ts`，可用 `QUALITY_GATE_BROWSER_SCRIPT`/`QUALITY_GATE_WEB_OUT`/`QUALITY_GATE_ADMIN_OUT` 切换）；逐项 PASS/FAIL 与耗时，日志/摘要写 `artifacts/quality-gate/`，任一项失败退出非 0。
- 测试：新增 `tests/m5-dsh-v11.test.ts` 7 项（401/403 语义不变、无数据全 0、真实数据与独立 SQL 对账 + active 窗口外不计、零敏感字段白名单、只读、`timedQuery` 单元 + pino 集成慢查询日志）；定向 `tests/m5-dsh-v11.test.ts` + `tests/v10-dsh.test.ts` → 2 文件 **12 passed**（7 + 5，既有 v10-dsh 未改动）。
- 门禁实跑（2027-01-01，`node scripts/quality-gate.mjs`）：**6/6 PASS，总耗时 244.1s，退出码 0** — typecheck PASS 47.5s；test PASS 174.2s（全量 **88 文件 845 passed / 0 failed / 0 skipped**，含并行 Agent 02 已提交的 `tests/web/*` 与本批 7 项）；build PASS 1.3s（web/admin 仅写 `/tmp/hash-m5f3-{web,admin}-dist`，线上 `apps/*/dist` 哈希未变）；banned PASS 0.0s（0 违规；1 处 `apps/api/src/services/team-challenges.ts:45` 内部敏感词黑名单定义行豁免，沿用 M4_A04/A07 口径）；migrate PASS 3.4s（23 迁移 `0000_init.sql`..`0022_v11_factory_template.sql` 首跑应用 23 / 同连接重复 0 / 重开目录重复 0）；browser PASS 17.7s（隔离 4010 + `artifacts/tmp-pglite-m5f3` + `/tmp` 构建，`scripts/m5-f03-f04-acceptance-browser.ts` 退出 0，116 项断言 PASS）。
- 文档：新增 `docs/M5_OPS01_QUALITY_GATE.md`（用法/步骤/环境变量/黑名单豁免口径/失败处理/实跑记录）；`docs/API_SPEC.md` 更新 DSH 字段白名单与慢查询日志；`docs/DEPLOYMENT.md` 新增 §3.1；`docs/DECISIONS.md` 追加 D-79（M5-B12）/ D-80（M5-OPS01）；`docs/TASKS.md` 增加 M5-B12 / M5-OPS01 行。
- 隔离：未触碰线上 4000 / `.env` / `.pglite` / `dist` / bot / 隧道 / 线上开关；未新增迁移与 `v11.*` flag；门禁重写的 `docs/evidence/m5-f03-f04/` 3 张截图已还原为 HEAD；未部署、未 push。

## 2027-01-01 21:05 · M5 / V1.1 第三批前端 + 收尾完成：收藏页 `/collection`、通知分类开关、全局 ErrorBoundary 与 a11y（M5-F05 / M5-F06 / M5-F08，未部署，flag 默认关闭）

- 收藏/徽章墙页（`apps/web/src/pages/CollectionPage.tsx`，`React.lazy` 路由 `/collection`，受 `v11.collection`）：flag 关直链「该功能暂未开放」且零业务请求；「我的」更多功能 `me-link-collection` 按 flag 显隐；flag 开 `GET /api/collection` 渲染成就/装饰/闯关/赛季四组卡片与收集度（`已解锁 unlocked/total`、`已拥有 owned/total`、`已通关 cleared/total`、`已领赛季任务 count`），成就三态（已解锁含 UTC+7 时间 / 已解锁未记录时间 / 未解锁）且 `nameKey` 走 i18n，装饰复用 `CosmeticIcon` 内置 SVG，空目录/空数据显示 0 不编造；主内容仅「刷新」1 个按钮，只读无交易/赠送/领取入口；读取失败复用 `InlineError` + 重试。
- 通知设置（`apps/web/src/components/NotificationPrefsSection.tsx` 挂载于 `MePage.tsx`，受 `v11.notify_prefs`）：保留既有总开关（`PATCH /api/me/settings { notifyOptIn }`）；flag 关不渲染且零请求；flag 开 `GET /api/me/notification-prefs` 渲染 4 类开关（task/social/season/system），`PATCH` 只传变化的 `taskEnabled`/`socialEnabled`/`seasonEnabled`（不传 `systemEnabled`），乐观更新、成功 toast、失败回滚并 toast 错误码，在途锁 + 禁用防连点；系统类固定开启置灰并显示 `notifyPrefs.systemLocked`；读取失败复用 `InlineError` + 重试。
- 可访问性与弱网（M5-F08）：`apps/web/src/components/ErrorBoundary.tsx` 全局兜底（`role="alert"` + 重试 + 返回首页，不白屏），`main.tsx` 包裹 `<App />`、`AppShell.tsx` `<main>` 内 `RouteErrorBoundary` 按路径自动重置；`ui/switch.tsx` 命中区域 48×44（可见轨道尺寸不变）；`/collection`、`/season`、`/leaderboard` 纳入浅/深色 390×844 自动验收（对比度 ≥4.5、溢出 ≤1px、console error 0、禁词 0、标题层级/aria/焦点可见/触控 ≥44px、reduced-motion 内容可见）。
- i18n：web zh/en 补齐 `collection.*`、`notifyPrefs.*` 并新增 `errorBoundary.*`，key 全量对齐、禁词 0 命中。
- 测试：新增 `tests/web/v11-collection.test.tsx`（8）、`tests/web/v11-notify-prefs.test.tsx`（7）、`tests/web/error-boundary.test.tsx`（3），共 **18 项**；新增浏览器验收脚本 `scripts/m5-f05-f06-f08-acceptance-browser.ts`。
- 验证：定向 3 文件 **18 passed**；全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **88 文件 845 passed / 0 failed / 0 skipped**（HEAD 基线 820 + 本批 18 + 同工作区并行未提交 `tests/m5-dsh-v11.test.ts` 7 项）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；web/admin 临时构建到 `/tmp/hash-m5f5-{web,admin}-dist` 成功（web 新增懒加载 chunk `CollectionPage-*`），`apps/*/dist` 未被覆盖；隔离 4010 + `artifacts/tmp-pglite-m5f3` + 真实 Chrome headless **233/233 断言 PASS**，截图 4 张与报告归档 `docs/evidence/m5-f05-f06/`。
- 未触碰线上 `127.0.0.1:4000` / `.env` / `.pglite` / `dist` / bot / Cloudflare 隧道 / 线上开关；未改 `apps/api`、`database`、`packages/shared-types`；未触碰/未暂存同工作区并行 Agent 的未提交改动；未部署、未 push。

## 2027-01-01 16:34 · M5 / V1.1 第二批前端完成：真实榜单页 `/leaderboard` + 「今日精选」卡片（M5-F03 / M5-F04，未部署，flag 默认关闭）

- 榜单页（`apps/web/src/pages/LeaderboardPage.tsx`，`React.lazy` 路由 `/leaderboard`，受 `v11.leaderboard`）：flag 关直链显示「该功能暂未开放」且零业务请求；首页 `home-leaderboard-link` / 「我的」`me-link-leaderboard` 按 flag 显隐；双 tab 滑动分段（好友榜/团队榜，按 scope 请求）；我的排名固定条（真实 `me.rank`/`me.score`/`total`，50 名外也显示 `#rank`，含 `tabular-nums`）；Top 列表（前 3 名 gold/warm/cool 渐变名次圆片 + 其余中性 + `displayName` 直接展示 + 分数）；空态「暂无排名数据」；未 opt-in 展示隐私引导卡 + 开关（`PATCH /api/me/privacy` 严格 `{ leaderboardOptIn: boolean }`，在途锁防双击，成功 toast 后重新拉取当前 scope 榜单，失败展示 `PRIVACY_UPDATE_INVALID` 等错误码文案）；仅自己时好友榜「去邀请好友」引导（`/share`）、团队榜「去团队挑战」引导（`/team`）；周期 `periodStart/periodEnd` 按 UTC+7 展示 + 口径说明「仅统计真实获得的 XP，不含管理员调整，不发放任何奖励」；读取错误 `LEADERBOARD_SCOPE_INVALID`/`FEATURE_DISABLED` 用 `InlineError` + 重试。
- 今日精选（`apps/web/src/components/FeaturedTodayCard.tsx` + `apps/web/src/lib/gameMeta.ts`，受 `v11.featured`）：大厅游戏列表上方（`GamesPage`，`featured-card`）与首页快捷入口区（`HomePage`，`home-featured-card`）渲染玩法图标/名称/固定奖励 `+bonusHp HP · +bonusXp XP`（数值来自响应，非写死）/已完成勾；`gameCode === null` 或请求失败整卡不渲染（无假入口）；flag 关零请求零入口；点击进入 `/games/:code`（玩法页逻辑不变，`GAME_META` 从 `GamesPage` 抽出到 `lib/gameMeta.ts` 共用）；监听 `POINTS_CHANGED_EVENT` 重新请求 `GET /api/featured/today`。
- i18n：web zh/en 扩展 `leaderboard.*`（副标题、每周徽章、口径说明、我的排名、未上榜、我、XP 单位、总人数、tab 标签、隐私提示/保存中/已更新、好友/团队引导、去邀请好友、未开放、刷新）与 `featured.reward`；key 全量对齐、禁词 0 命中。
- 测试：新增 `tests/web/v11-leaderboard.test.tsx`（15）与 `tests/web/v11-featured.test.tsx`（9），共 **24 项**；覆盖 flag 关零入口零请求、榜单三态/未 opt-in 引导与开关 PATCH 后刷新/隐私不泄露/团队未入队引导/Top50 外排名/错误码、精选卡片位置与已完成勾/`gameCode=null` 不渲染/点击进入玩法页/`POINTS_CHANGED_EVENT` 刷新、i18n 对齐与禁词。
- 验证：定向 2 文件 **24 passed**；全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **84 文件 820 passed / 0 failed / 0 skipped**（既有 776 基线 + 本批 24 + 并行 Agent 01 已提交 M5-B08/B09/B11 的 20 项）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；`pnpm_config_verify_deps_before_run=false pnpm build` 成功（新增懒加载 chunk `LeaderboardPage` / `FeaturedTodayCard`），`apps/*/dist` 已从 `artifacts/tmp-dist-backup` 还原（90 文件 sha256 一致）；隔离 4010 + `artifacts/tmp-pglite-m5f3` + 真实 Chrome headless（`scripts/m5-f03-f04-acceptance-browser.ts`）**116/116 断言 PASS**（浅/深色 390×844 无溢出、console error 0、禁词 0；真实好友/对局 XP；未 opt-in 隐私引导 → 开关 → 回读；Bob 未 opt-in 不出现在他人榜单；团队引导；精选卡片位置/已完成勾/点击进玩法页；英文界面），截图 6 张与报告归档 `docs/evidence/m5-f03-f04/`。
- 未触碰线上 `127.0.0.1:4000` / `.env` / `.pglite` / `dist` / bot / Cloudflare 隧道 / 线上开关（23/23 保持）；未改 `apps/api`、`database`、`packages/shared-types`；未部署、未 push。

## 2027-01-01 16:30 · M5 / V1.1 可选后端完成：游戏工厂白名单模板扩展 range_split_multi（M5-B11，未部署，默认停用）

- 模板 `range_split_multi`（`range_split` 多区间变体，`services/factory.ts`）：单个 option 可占多个互不相交半开区间 `[start, end)`；参数 `{ options: 2–16 唯一令牌, ranges: 2–32 × { start(0–9999), end(1–10000), option } }` 全对象 zod `.strict()`；语义校验 `start < end`、段 option ∈ options、按 start 升序无重叠无空隙精确覆盖 `[0,10000)`、每个声明 option 至少覆盖一段；权重/概率/赔率/押注/脚本/原型污染/多余字段一律 400 `FACTORY_CONFIG_INVALID`；`factoryOutcomeFor(spec, roll)` 纯函数确定性求值（越界返回 null）；1000 样本模拟 + 全量 0–9999 可达性；草稿与发布快照 `templateParams.ranges` 按 start 升序规范化；既有 4 模板口径零变化。
- 迁移 `0022_v11_factory_template.sql`（幂等、只追加）：仅 DROP/ADD `game_factory_drafts_template_chk` 枚举追加 `range_split_multi`；无新表/列/索引/flag/种子/用户数据。
- 契约与后台：`packages/shared-types` `FACTORY_TEMPLATE_TYPES` 追加 `range_split_multi`（第 5 位）+ 导出 `FactoryRangeSplitMultiParams/FactoryRangeSplitMultiSegment`；后台 `/admin/factory` 同步模板标签「多区间分割」与结构化区间文本输入（`parseFactoryRanges`，`start-end:option`，无脚本输入框），提交标准 `ranges` 数组。
- 发布与隔离：复用既有 factory 路由与 RBAC（operator 创建/校验，仅 super_admin 发布，viewer/operator 拒绝审计 `admin.factory.write_denied`）；校验审计 `meta` 含 `templateType/options/simulationSamples:1000`；发布 `game_modules(enabled=false)` + 不可变 `game_rule_versions` 快照（`derivation='hmac-sha256-first8-mod10000-v1'`），重复 409 `FACTORY_MODULE_EXISTS`；新模块不进 `GAME_CODES` 白名单/大厅、`play` 400 `VALIDATION_ERROR`；既有 `game_rounds` 复算不受影响。
- 测试：新增 `tests/m5-factory.test.ts`（6 项：契约/标签/区间解析、flag 关 403/401、严格校验 25+ 非法样例、全量 0–9999 模拟与边界/多区间确定性、HTTP 全流程 + 1000 样本审计 + 默认停用 + 快照不可变 + 重复 409 + 零概率/押注字段、承诺-揭示与复算：快照重校验 + `game-engine` `commitment/deriveRoll` 与独立 Node HMAC 100 nonce 逐位一致 + 新模块不可玩 + 历史局 verify 仍有效）；同步 `tests/features-api.test.ts` 迁移计数 22→23 与 `0022` 重复执行、`tests/m5-seasons.test.ts` 计数 23。
- 回归：定向 4 文件 **31 passed**（含新增 6）；后台工厂/导航 2 文件 **11 passed**；全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **84 文件 820 passed / 0 failed / 0 skipped**（含本批 6 项与并行 Agent 02 未提交的前端测试）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。
- 未触碰线上 `127.0.0.1:4000` / `.env` / `.pglite` / `dist` / bot / Cloudflare 隧道 / 线上开关；未改/未提交 Agent 02 的 `apps/web`、`tests/web`、`scripts/m5-f03-f04-*` 与证据目录；未部署、未 push。

## 2027-01-01 16:12 · M5 / V1.1 第三批后端完成：收藏聚合 + 通知分类偏好（M5-B08/B09，未部署，flag 默认关闭）

- 收藏聚合（`services/collection.ts`、`routes/collection.ts`，受 `v11.collection`）：`GET /api/collection` 只读返回 `{ achievements: { unlockedCount, totalCount, items }, cosmetics: { ownedCount, totalCount, items }, stages: { clearedCount, totalCount }, seasons: { claimedTaskCount } }`；成就取 `achievement_definitions(enabled)` ∩ `user_achievements.unlocked_at`；装饰取 `cosmetic_items(enabled)` ∩ `user_cosmetics`；闯关按启用关卡与本人 `cleared_at` 计数；赛季为本人 `user_season_claims` 计数；禁用目录项不计入，目录全禁用返回 0/`[]`；无写入口（POST/PATCH 404）、不写库不发奖励；响应零 `telegramId`/`username`/`userId`；未登录 401、flag 关 403、管理员/viewer token 401。
- 通知分类偏好（`services/notification-prefs.ts`、`routes/notification-prefs.ts`，受 `v11.notify_prefs`）：`GET/PATCH /api/me/notification-prefs`；无记录默认全 `true`（GET 不写库）；PATCH `.strict()` 仅 `taskEnabled/socialEnabled/seasonEnabled` 且至少 1 字段，空 body / 多余字段 / 携带 `systemEnabled` / 非布尔 → 400 `VALIDATION_ERROR`；`systemEnabled` 恒 `true`（DB CHECK `system_enabled = true` 兜底）；写 `notification_prefs_updated` 审计（meta 仅 4 布尔）；`meNotificationPrefs` 限流 30/min。
- 通知过滤生效点：`isNotificationAllowed(db, userId, type)` 接入 `duels.ts`（`duel_invite`→social）、`invite.ts`（`friend_joined`→social）、`achievements.ts`（`achievement_unlocked`→task）、`rewards.ts`（`reward_redeemed`→task）；`system`/`support_reply`/`campaign_notice`/`risk_notice` 归 system 固定放行；`season*`/`featured*` 前缀预留归入 season；flag 关闭时不过滤（既有通知行为不变）；既有总开关 `notify_opt_in` 语义与豁免不变；不新增通知 `type` 与 Bot 私信。
- 测试：新增 `tests/m5-collection.test.ts`（5 项：flag 关 403/401/管理员与 viewer 401/无写入口、空数据真实目录总数与只读零敏感字段、有数据逐项聚合与用户隔离/SQL 对账、禁用目录项与全禁用 0/`[]`、再次关 flag）与 `tests/m5-notify-prefs.test.ts`（9 项：flag 关 403/401/既有行为不变、GET 默认全开不写库、PATCH 严格校验 + system 不可关 + DB CHECK + 审计、类型→分类映射覆盖、social 过滤 friend_joined/duel_invite、task 过滤 achievement_unlocked、season 谓词与 system 固定放行 + 解封 system 通知、notify_opt_in 语义不变、再次关 flag）。未新增迁移与 `shared-types` 改动。
- 回归：定向 2 文件 **14 passed**；相关回归 15 文件 **134 passed**；全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **83 文件 813 passed / 0 failed / 0 skipped**（基线 776 + 本批 14 + 并行 Agent 02 未提交的前端 `tests/web/v11-*` 测试 23；本批首次全量 81 文件 790 passed）；`pnpm --filter @hash-play/api typecheck` 与根 `tsc --noEmit -p tsconfig.json` 退出 0，完整 `pnpm_config_verify_deps_before_run=false pnpm typecheck` 最终退出 0（首次运行时 `apps/web` 因并行 Agent 02 未提交 WIP 暂缺 `FeaturedTodayCard` 失败，其补齐后复跑通过）。
- 未触碰线上 `127.0.0.1:4000` / `.env` / `.pglite` / `dist` / bot / Cloudflare 隧道 / 线上开关（23/23 保持）；未改/未提交 Agent 02 的 `apps/web`、`apps/admin`、`tests/web`、`tests/admin`、`scripts` 改动；未部署、未 push。

## 2027-01-01 15:01 · M5 / V1.1 第一批前端完成：免费赛季页 `/season` + 后台赛季管理 `/admin/seasons` + 7 日连签日历（M5-F01 / M5-F02，未部署，flag 默认关闭）

- 开关与入口：`apps/web/src/lib/features.ts` `FEATURE_KEYS` 增加 6 个 `v11.*`（与 `V11_FEATURE_FLAGS` 对齐）；`App.tsx` 懒加载路由 `/season`；`HomePage`（`home-season-link`）与 `MePage`（`me-link-season`）按 `v11.seasons` 显隐；`HomePage` 成长卡下方 `StreakCapsule` 按 `v11.streak` 显隐；flag 关不渲染入口、不发业务请求，直接访问 `/season` 显示「该功能暂未开放」。
- 赛季页（`apps/web/src/pages/SeasonPage.tsx` + `apps/web/src/lib/v11.ts`）：赛季头（名称/状态/UTC+7 时间范围/`endsAt - serverTime` 倒计时含服务端时钟偏移/顶部真实 HP·XP）、进度卡（已完成/总数 + 已领合计）、7 类任务列表（进度条 `progress/target` + 奖励胶囊 + 未达标/已达标/可领取/已领取）、空态「暂无进行中的赛季」+ `GET /api/seasons/me` 历史只读；领取 `POST /api/seasons/:code/claim` body 严格 `{ taskCode }`（在途锁防双击、成功刷新任务/汇总/顶部 HP·XP、派发 `POINTS_CHANGED_EVENT`、错误码映射并回读；按 API_SPEC `.strict()` 不附加 `idempotencyKey`，幂等由服务端账本键保证）。
- 连签日历（`apps/web/src/components/StreakCapsule.tsx`）：首页胶囊 `Flame` +「已连续签到 N 天」；底部 Sheet 7 日三态（已领/今日可领/未来，文字 + `data-state`）、每格基础奖励（来自 `/api/tasks` 的 `daily_signin`）、第 7 日额外 +3 HP / +6 XP 标注、断签/新一轮提示；领取复用 `POST /api/tasks/daily_signin/claim`，`bonusGranted=true` 补充额外奖励 toast，断签回 1 提示「连签已重置」，随后 `GET /api/streak` 刷新；flag 关既有签到 UI 不变。
- 后台赛季管理（`apps/admin/src/pages/SeasonsPage.tsx` + `apps/admin/src/lib/v11.ts` + `AdminLayout` 导航按 flag 显隐）：状态筛选/分页列表、真实统计（参与人数/领取次数/已发 HP·XP）、UTC+7 时间展示、结构化新建/编辑草稿（UTC+7 → 带时区 ISO 8601，本地校验上限）、发布/结束二次确认、`SEASON_*` 文案映射与回读；`viewer` 只读零写，`super_admin`/`operator` 可写。
- i18n：web zh/en 扩展 `seasons.*` / `streak.*`（倒计时、只读提示、7 条任务名与说明、日历三态、额外奖励、断签/新一轮提示、规则、最长连续等），key 全量对齐、禁词 0 命中。
- 测试：新增 `tests/web/v11-seasons.test.tsx`（16）、`tests/web/v11-streak.test.tsx`（15）、`tests/admin/v11-seasons.test.tsx`（13）、`tests/admin/v11-seasons-nav.test.tsx`（3），共 **47 项**；覆盖 flag 关零入口零请求、空态/历史、领取成功刷新与防双击、错误码文案、日历三态/额外奖励/断签重置、后台列表/表单/启停/RBAC/二次确认、i18n 对齐与禁词扫描。
- 验证：定向 4 文件 **47 passed**；全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **79 文件 776 passed / 0 failed / 0 skipped**（基线 713 + 本批 47 + 并行 Agent 01 已提交 M5-B05..B07 的 16 项）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；`pnpm_config_verify_deps_before_run=false pnpm build` 成功（`SeasonPage` / `SeasonsPage` 懒加载 chunk），`apps/web/dist`、`apps/admin/dist` 已从 `artifacts/tmp-dist-backup` 还原（90 文件 sha256 一致）；隔离 4010 + `artifacts/tmp-pglite-m5f1` + 真实 Chrome headless（`scripts/m5-f01-f02-acceptance-browser.ts`）**120/120 断言 PASS**（浅/深色 390×844 无溢出、console error 0、禁词 0；后台 1440；真实领取赛季 +3 HP 与签到 +2 HP），截图 6 张与报告归档 `docs/evidence/m5-f01-f02/`。
- 未触碰线上 `127.0.0.1:4000` / `.env` / `.pglite` / `dist` / bot / Cloudflare 隧道 / 线上开关（23/23 保持）；未改 `apps/api`、`database`、`packages`；未部署、未 push。

## 2027-01-01 14:05 · M5 / V1.1 第二批后端完成：真实榜单 + 隐私设置 + 今日精选（M5-B05..B07，未部署，flag 默认关闭）

- 榜单聚合（`services/leaderboard.ts`、`routes/leaderboard.ts`，受 `v11.leaderboard`）：`GET /api/leaderboard?scope=friends|team` 周榜（`Asia/Phnom_Penh` 周一 00:00 切周）；分数 = `point_ledger` 中 `currency='XP' AND delta>0 AND reason<>'admin_adjust'` 的 `SUM(delta)`；好友范围 = `invite_bindings.inviter_id=我` + 我，团队范围 = 同 `team_members.team_id` + 我（未入队仅我）；可见集合 = 范围 ∩ opt-in ∪ 我（本人始终可见自己，未 opt-in 用户不出现在他人结果且不参与排序）；Top50 + `me.rank`（50 名外仍给名次）+ `total` 可见真实人数；并列 `score DESC → MIN(created_at) ASC → userId ASC`；展示名 `nickname` → 名+姓 → `玩家`（不回退 username）；响应零 `telegramId`/`username`；只读零奖励；未知/缺失/多余参数 400 `LEADERBOARD_SCOPE_INVALID`；60s 进程内短缓存（隐私变更清空即时生效）；`leaderboard` 限流 60/min。
- 隐私设置（同文件，受 `v11.leaderboard`）：`GET/PATCH /api/me/privacy`，默认 `{ leaderboardOptIn: false }`；PATCH 严格 `{ leaderboardOptIn: boolean }`（缺失/非布尔/多余字段 400 `PRIVACY_UPDATE_INVALID`）；同事务写 `user_privacy_settings` 与 `audit_logs`（`privacy_updated`，meta 仅 `{ leaderboardOptIn }`，无敏感信息）；未登录 401；`mePrivacy` 限流 30/min。
- 今日精选（`services/featured.ts`、`routes/featured.ts`，受 `v11.featured`）：`GET /api/featured/today` 返回 `{ date, gameCode, bonusHp:1, bonusXp:2, completedToday }`；`sha256("featured:<date>")` 首字节 % 可玩玩法数（`GAME_CODES` ∩ 模块启用 ∩ 玩法 flag，按 `sort_order, code` 排序），无可用玩法返回 `gameCode: null, completedToday: false`；在 `games.play` 既有结算事务内、`handleGameRoundCompletedTx` 之后调用 `applyFeaturedBonusTx`，当日首次结算精选玩法后置固定 `+1 HP / +2 XP`（幂等键 `featured:<date>:<uid>:HP|XP`，reason `featured_bonus`，refType `featured`，refId date），并发/重复仅 1 次；不触碰 `game-engine`、`game_complete` 日限（日限已满仍发）与 `play` 响应字段。
- 测试：新增 `tests/m5-leaderboard.test.ts`（10 项：周界纯函数、flag 关 403/401、隐私默认/严格校验/审计、未知 scope 400/未 opt-in 仅见自己、好友榜对账误差 0 + `admin_adjust` 不计 + UTC+7 边界 + 并列规则 + 零敏感字段、团队榜/无团队、隐私切换即时生效、Top50 截断 + `me.rank`、60s 缓存、再次关 flag）与 `tests/m5-featured.test.ts`（6 项：flag 关 403 且不写账本、确定性轮换与固定奖励、跨日切换/无玩法 null/可玩列表、首局 +1 HP / +2 XP 与幂等键、不改响应字段与复算、并发仅 1 次 + 日限满仍发精选、再次关 flag）。未新增迁移（复用 0021）与错误码（复用 M5-B02）。
- 回归：定向 `tests/m5-leaderboard.test.ts` + `tests/m5-featured.test.ts` → 2 文件 **16 passed**；相关后端回归 9 文件 **90 passed**；全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **77 文件 759 passed / 0 failed / 0 skipped**（含本批 16 项与另一个 chat 并行未提交的前端 `tests/web/v11-*`、`tests/admin/v11-seasons` 测试，未改其文件）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。
- 未触碰线上 `127.0.0.1:4000` / `.env` / `.pglite` / `dist` / bot / Cloudflare 隧道 / 线上开关（23/23 保持）；未改 `apps/web` / `apps/admin` / `tests/web` / `tests/admin`；未部署、未 push。

## 2027-01-01 12:20 · M5 / V1.1 第一批后端完成：迁移 0021、shared-types 契约、免费赛季 API（含后台赛季管理）与 7 日连签（M5-B01..B04，未部署，flag 默认关闭）

- 迁移 `database/migrations/0021_v11_retention.sql`：新增 `seasons`、`season_tasks`、`user_season_claims`（只追加触发器 `user_season_claims_immutable`）、`user_streaks`、`user_privacy_settings`、`user_notification_prefs`；索引 `point_ledger_user_currency_created_idx (user_id, currency, created_at)`、`user_season_claims_season_idx`、`seasons_single_active_uq`（唯一 active 部分索引）；种子 6 个 `v11.*` flag（全部默认 false、`requires_approval=false`）+ 示例赛季 `v11_s1_free`（draft，14 天，UTC+7 周一 00:00 对齐）+ 7 条赛季任务（合计 **25 HP / 50 XP**）；Drizzle 映射/行类型同步 `database/src/schema.ts`；未写任何用户数据。
- 共享契约：`packages/shared-types` 新增 `V11_FEATURE_FLAGS`、`SEASON_*` 常量/DTO、连签/隐私/榜单/精选/收藏/通知偏好 DTO、`API_PATHS` 13 条（赛季/连签/管理端 + M5.2/M5.3 预留）；`ERROR_CODES` 新增 11 码（规格 9 码 + `SEASON_ALREADY_EXISTS`、`SEASON_INVALID_STATE`）；web zh/en 错误文案与 `seasons/streak/leaderboard/featured/collection/notifyPrefs` 命名空间底座、admin 错误码/开关名/审计动作标签同步。
- 赛季 API（`services/seasons.ts`、`routes/seasons.ts`，受 `v11.seasons`）：`GET /api/seasons/current`、`GET /api/seasons/me`、`POST /api/seasons/:code/claim`（事务 + users 行锁 + 只追加 claims + 幂等账本 `season:<code>:<task>:<uid>:HP|XP`；进度由 7 类真实事实表只读派生；`seasonClaim` 60/min 限流）；管理端 `GET/POST /api/admin/seasons`、`PATCH /:id`、`POST /:id/publish`、`POST /:id/end`（受 `v11.seasons`，viewer 403 + `admin.season.write_denied` 审计，operator/super_admin 可写；`.strict()` + 上限校验；唯一 active → 409 `SEASON_OVERLAP`；审计 `admin.season.created/updated/published/ended`；真实统计）。无扣费/解锁/排名奖励字段。
- 7 日连签（`services/streak.ts`、`routes/streak.ts`，受 `v11.streak`）：`GET /api/streak` 只读状态；扩展既有 `POST /api/tasks/daily_signin/claim` 同事务推进 `user_streaks`，第 7/14… 日额外 +3 HP / +6 XP（幂等键 `streak7:<cycle_start_date>:<uid>:HP|XP`，reason `streak_bonus`），响应增量追加 `streak`；关闭 flag 时响应与 V1.0 完全一致且不写 `user_streaks`；断签重置为 1、`longestStreak` 只增不减、Asia/Phnom_Penh 自然日边界通过。
- 测试：新增 `tests/m5-seasons.test.ts`（7 项：迁移幂等/约束/触发器/种子、flag 关闭 403/401、管理端校验与 RBAC/审计、状态机与 SEASON_OVERLAP、UTC+7 跨日界/跨窗口与独立 SQL 对账、主流程并发幂等 + 7 任务合计 25/50 + /me + 真实统计）与 `tests/m5-streak.test.ts`（6 项：flag 关闭兼容、初始状态与 API 领取、连续 14 日第 7/14 日额外奖励与上限 6 HP/12 XP、断签重置与只读过期状态、UTC+7 日界、再次关闭兼容）；同步 `tests/features-api.test.ts`（迁移 22、flags 29、0021 重复执行）与 `tests/v10-duel.test.ts`（flags 29）。
- 回归：`pnpm_config_verify_deps_before_run=false pnpm test` → **73 文件 713 passed / 0 failed / 0 skipped**（基线 700 + 13）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。
- 未触碰线上 `127.0.0.1:4000` / `.env` / `.pglite` / `dist` / bot / Cloudflare 隧道 / 线上开关（23/23 保持）；未部署、未 push。

## 2027-01-01 07:42 · Design v2 收尾：admin 令牌同步 Aurora、全站 21 路由浅/深色验收（326 断言）并重新部署

- 背景：Design v2 首轮仅改 `apps/web` 与 13 条主路由；本次把 `apps/admin` 令牌同步到同一套 Aurora v2（`apps/admin/src/index.css`：品牌主色 `#4f46e5`/`#818cf8`、背景 `#f4f5fb`/`#070812`、卡片 `#fff`/`#12141f`、语义色与 `info`、`--grad-primary`/`brand-gradient` 渐变、`font-bold`→700），让 `docs/DESIGN_SYSTEM.md`「web/admin 同步同一组值」成立；并把浏览器验收扩展到全部次级路由。
- 浏览器验收扩展（`scripts/design-v2-acceptance-browser.ts`）：由 13 条增至 **21 条路由**（新增 `/notifications`、`/games/history`、`/achievements`、`/rewards`、`/campaigns`、`/feedback`、`/support`、`/share`），浅色+深色各跑一遍：**2/2 组、326 断言 PASS**（横向溢出全 0、console error 全 0、正文/辅助对比度 ≥4.5、无意外失败请求、关键标题存在）；新增 4 张截图 `docs/evidence/design-v2/{games-dark,points-dark,puzzles-light,tasks-light}-390.png`（共 10 张），`browser-results.json` / `browser-report.txt` 已更新（4 张旧截图随新隔离用户重新生成）。
- 回归：`pnpm_config_verify_deps_before_run=false pnpm test` → **71 文件 700 passed / 0 failed / 0 skipped**（退出 0）；`pnpm typecheck` 退出 0。
- 部署：备份 `.runtime/backups/{dist,pglite}-pre-designv2b-20270101-074223.tar.gz` 与 `git-commit-pre-designv2b-20270101-074223.txt`；仅停旧 4000 API 链 28042/28067/28161/28197，bot（33881）与 cloudflared（63838/63841）未动，未改 `.env`/`.pglite`/线上开关（23/23）。`pnpm build`：web 资产不变 `assets/index-BHksyKkP.js` + `assets/index-CQ5JQAkf.css`；admin 更新为 `assets/index-DpKOY4xn.js`（348.80 kB）+ `assets/index-C24IQu5X.css`（42.43 kB，含 Aurora v2 令牌）；新 API wrapper **54125** / listener **54192**（`.runtime/api.pid`=54125），无新迁移。
- 线上验证（已追加至 `docs/evidence/design-v2/deploy-verification.txt`）：公网 `/` 200（web 资产同上），`/admin/` 200 且 `/admin/assets/index-DpKOY4xn.js`、`/admin/assets/index-C24IQu5X.css` 均 200；`/api/health` 200；`/api/status` 200（version `1.0.0`、stage `M4 / V1.0`、tests 700/700、schema `0020_v10_game_factory.sql`、flag 23、pglite healthy、telegram live）；新 API 进程 0 error / 0 5xx。

## 2027-01-01 07:22 · 推送 main 到 GitHub 并按最新 main 重新部署内测站

- 推送：经创始人明确指示，`git push origin main` 快进推送 `4c36ad4..5f9c19d`（7 个提交：`53b9950` M4-A07 验收 / `5c9cc0c` 1.0.0 版本号 / `f7918b0` OPS-F09 / `5e2b062` Design v2 代码 / `f05d31b` 设计规范与证据 / `f5bdbd7` 部署记录 / `5f9c19d` `/games/hash-puzzle` 回退记录）；推送后 `origin/main = 5f9c19d`，本地与远端 0/0 对齐。
- 部署（最新 main @ `5f9c19d`，工作区干净）：备份 `.runtime/backups/{dist,pglite}-pre-mainpush-20270101-071933.tar.gz` 与 `git-commit-pre-mainpush-20270101-071933.txt`；仅停旧 4000 API 链 73287/73303/73318/73328，bot（33881）与 cloudflared（63838/63841）未动，未改 `.env`/`.pglite`/线上开关（23/23）。`pnpm build` 重新构建：因 `5e2b062` 之后均为文档改动，产物哈希与 Design v2 部署一致——web `assets/index-BHksyKkP.js`（485.86 kB / gzip 157.41 kB）+ `assets/index-CQ5JQAkf.css`（68.27 kB / gzip 11.96 kB），admin `assets/index-BGRfQryP.js` / `index-Bc306ciR.css`（未变）；新 API wrapper **28042** / listener **28197**（`.runtime/api.pid`=28042），无新迁移。
- 线上验证：本地 `/api/health` 200；公网 `https://www.hashtoy.shop/` 200 且引用 `index-BHksyKkP.js` / `index-CQ5JQAkf.css`（均 200）；公网 `/api/health` 200、`/api/status` 200（version `1.0.0`、stage `M4 / V1.0`、tests 700/700、schema `0020_v10_game_factory.sql`、featureFlagsEnabled 23、database healthy(pglite)、telegram connected live）；新 API 进程日志 level 50/60 与 5xx = 0。

## 2027-01-01 04:12 · Design v2「Aurora」深度 UI 重设计、390×844 浅/深色验收并部署内测站

- 背景：创始人反馈 Apple HIG 版首页「跟没设计一样，太素、缺色彩/记忆点、排版动效不够精致」。本轮做完整设计语言 v2 升级（不改功能逻辑/API/业务数据/不加假数据/不删既有测试与 i18n key）。
- 提交：`5e2b062 feat(web): Design v2「Aurora」品牌渐变色彩系统、深度版式与丝滑动效`（apps/web/src 33 文件 + `scripts/design-v2-acceptance-browser.ts`）；`f05d31b docs(design): 更新设计规范为 v2「Aurora」…并收录 390×844 验收证据`（`docs/DESIGN_SYSTEM.md` 重写 + `docs/evidence/design-v2/`）。
- 色彩（`apps/web/src/index.css`）：品牌主渐变 `--grad-brand`（indigo→violet→deep teal，浅 `#4f46e5→#5b21b6→#0e7490`，深 `#3b34c9→#5b21b6→#0b6477`，白字每个色标 ≥5.3:1）；主 CTA `--grad-primary`（indigo→violet）；图标块 `--grad-cool/warm/gold/success`；`--grad-bar`（进度条）与独立 `--grad-text`（渐变文字，深色 `#a5b4fc→#67e8f9` 保证可读）；语义色 success `#15803d`/`#34d399`、warning `#b45309`/`#fbbf24`、destructive `#dc2626`/`#f87171`、info `#0369a1`/`#38bdf8`；中性表面浅 `#f4f5fb`/`#fff`/`#eceef6` + 深 `#070812`/`#12141f`/`#1c1f30` + `--surface-2`/`--glass-bg`；正文对比度浅 16.63 / 深 18.2，辅助文案全部 ≥5.3。
- 排版与版式：`PageHeader` 30px/700 + 8×4px 品牌渐变短横线；首页 hero「成长卡」（`hero-card` 渐变 + 装饰光晕 + 等级胶囊 `L{n}` + `AnimatedNumber` 34px HP / 26px XP + SVG `ProgressRing` 圆环 + 原生 `<progress>` 保留语义/value）；「积分中心/任务中心」2 列渐变图标磁贴；身份卡渐变头像环 + 内嵌 USER ID 块；邀请码渐变文字；统计卡 3 列渐变图标 + 渐变数字；快捷入口（游戏大厅 `brand` / RhinoxCoin 外链 `cool`）共用同一 `CARD_CLASS`（`apple-press rounded-[22px] p-4`，48px 渐变图标块 + accent 徽章 + 圆形箭头）。游戏大厅每款游戏 `GAME_META` 独立图标 + 渐变顶部色条 + 48px 图标块 + 状态徽章 + 新/热门角标（新增 `games.newBadge/hotBadge` zh/en 对齐）+ tag/版本胶囊 + 渐变主按钮；分段控件改为滑动滑块；V1.0 入口同构分组行；GAME 会话/结果/验证/历史/赛车轨迹面板统一升级。积分明细/任务/好友/通知/我的-更多功能统一 `apple-grouped divide-y` 分组行 + 40px 渐变图标块 + 标题/说明/箭头；任务奖励胶囊与状态徽章；「我的」渐变个人头卡 + 分段语言选择 + 分组更多入口。底部 Tab Dock：`glass-bar` 毛玻璃 + 安全区 + `translateX` 滑动选中胶囊（300ms）+ 顶部 3px 渐变短线；应用列背后 `ambient-bg` 单层径向光晕；顶部 56px 毛玻璃栏 + 渐变 BrandMark。
- 动效：页面切场 220ms ease-out（`page-enter`/`animate-fade-in`）、列表/卡片 `.stagger-item` 45ms 步进、按压 `scale(0.97)` 120–160ms、`AnimatedNumber` 数值变化 280ms rAF 补间（首帧真实值，jsdom/reduced-motion 直接终值）、`ProgressRing` 700ms `stroke-dashoffset`、Sheet 360ms / Toast 320ms 弹簧近似；仅 transform/opacity，未引入任何动画依赖；`prefers-reduced-motion` 全量降级且内容可见。
- 测试与验收：全量 `pnpm_config_verify_deps_before_run=false pnpm test` → **71 文件 700 passed / 0 failed / 0 skipped**（退出 0）；`pnpm typecheck` 退出 0。真实 Chrome headless 390×844 浅色+深色隔离验收（`scripts/design-v2-acceptance-browser.ts`，4011 + `artifacts/tmp-pglite-design-v2` + `/tmp` 构建，避免触碰线上）：13 条路由 `/`、`/games`、`/games/hash-racing`、`/games/hash-puzzle`（非有效游戏码，安全回退不白屏）、`/puzzles`（实际每日解谜路由）、`/duel`、`/team`、`/stages`、`/chest`、`/points`、`/tasks`、`/me`、`/friends` × 浅/深色 = **2/2 组、230 断言 PASS**：横向溢出全 0、console error 全 0、每页正文/辅助文案对比度 ≥4.5、成长卡/主 CTA 计算样式含 linear-gradient、Tab 4 项且主题类正确、rhinoxcoin 外链紧随游戏大厅且类名一致；截图 6 张 `docs/evidence/design-v2/{home,games,duel,chest}-light-390.png`、`{home,me}-dark-390.png`，结果 `browser-results.json` / `browser-report.txt`。禁词扫描 apps/web/src 与 apps/admin/src 0 命中。
- `/games/hash-puzzle` 回退处理：该路径**不是有效游戏码**（每日哈希解谜的真实路由为 `/puzzles`）。`apps/web/src/App.tsx` 的 `games/:code` 路由进入 `GamePage`（`apps/web/src/pages/GamesPage.tsx`），以 `Object.hasOwn(options, code)` 白名单校验（仅 `parity` / `high-low` / `lucky-number` / `hash-color` / `lucky-wheel` / `hash-flip` / `hash-racing`），未命中时不挂载 `GameSession`、不请求承诺/挑战等业务接口，直接渲染 `NotFoundPage`（`EmptyState`：标题「页面不存在」、说明「你访问的页面不存在或已移动。」、主按钮「返回首页」→ `/`；zh/en 文案对齐）——不白屏、不报错、不改 API 与路由表。设计 v2 下该回退页复用升级后的 `EmptyState`（渐变浅底图标块 + 主按钮渐变）与 Tab/主题令牌；`scripts/design-v2-acceptance-browser.ts` 在浅色与深色 390×844 均实测：不白屏、横向溢出 0、console error 0、无意外失败请求、正文/辅助对比度 16.63/6.2（浅）与 18.2/7.9（深）（见 `docs/evidence/design-v2/browser-report.txt` 的 `light|dark /games/hash-puzzle` 行与 `browser-results.json`）；同期 `/puzzles` 真实解谜页亦通过验收。
- 部署（OPS）：备份 `.runtime/backups/{dist,pglite}-pre-designv2-20270101-040941.tar.gz` 与 `git-commit-pre-designv2-20270101-040941.txt`；仅停旧 API 链 12525/12541/12556/12564，bot（33881/33909）与 cloudflared（63838/63841）未动，未改 `.env`/`.pglite`/线上开关（23/23）；`pnpm build` 后 web 资产 `assets/index-BHksyKkP.js`（485.86 kB / gzip 157.41 kB）、`assets/index-CQ5JQAkf.css`（68.27 kB / gzip 11.96 kB），admin 未变；nohup 起新 API wrapper **73287** / listener **73328**（`.runtime/api.pid`=73287），无新迁移。
- 线上验证（`docs/evidence/design-v2/deploy-verification.txt`）：公网 `https://www.hashtoy.shop/` 引用 `index-BHksyKkP.js` / `index-CQ5JQAkf.css` 均 200；懒加载 chunk `GamesPage-BqJikZRb.js` / `HomePage-C2LbUx9E.js` / `MePage-B39egV1q.js` / `PointsPage-ZboYByKI.js` 均 200；公网 `/api/health` 200、`/api/status` 200（version `1.0.0`、stage `M4 / V1.0`、tests 700/700、schema `0020_v10_game_factory.sql`、featureFlagsEnabled 23、database healthy(pglite)、telegram connected live）；新 API 进程日志 level 50/60 与 5xx = 0。未 push。

## 2027-01-01 03:59 · OPS-F09：版本号 1.0.0 受控部署上线并验证（web 新主包 `index-BFuk4Y-E.js`）

- 基线：`main` @ `5c9cc0c`（`APP_VERSION=1.0.0`；`CURRENT_STAGE=M4 / V1.0`）。受控流程：**干净 worktree** 从已提交 `5c9cc0c` 构建（避免把主工作区并行任务未提交的 `apps/web/src` 改版带入线上；部署产物 `newBadge|hotBadge` 扫描 0 命中），仅重启 API，bot 与 cloudflared 未动，未改 `.env`、线上 flag（23/23 保持）。
- 备份（`.runtime/backups/`）：`dist-pre-v100-20270101-035513.tar.gz`（web+admin dist，90 entries，463,067 B）、`pglite-pre-v100-20270101-035513.tar.gz`（停旧 API 后一致性快照，6,534,450 B）、`git-commit-pre-v100-20270101-035513.txt`（`5c9cc0c`）。
- 构建与替换：web `assets/index-BFuk4Y-E.js`（484.33 kB / gzip 156.90 kB，原 `index-DKoyJA3m.js`；`MePage-ZATBKU1X.js` 随 `APP_VERSION` 更新）、CSS `index-D6Ut7Q2S.css` 未变；admin `index-BGRfQryP.js` / `index-Bc306ciR.css` 未变（重新构建结果哈希一致）。旧 dist 先整体备份，再替换 `apps/web/dist`、`apps/admin/dist`。
- 重启：仅停旧 API 进程链 95979/95992/96007/96013；`(nohup env pnpm_config_verify_deps_before_run=false pnpm start:api >> .runtime/api.log 2>&1 &)` 起新 API wrapper **12525** → pnpm 12541 → tsx 12556 → listener **12564**（`.runtime/api.pid=12525`）；bot（33909）与 cloudflared（63838/63841）未动、PID/etime 未变；启动无新迁移（schema 仍 `0020`），`devAuth:false`、`database:pglite`。
- 验证（`docs/evidence/ops-f09/deploy-verification.txt`）：本地 `/api/health` 200 `version=1.0.0`；`/api/status` `version=1.0.0` / `stage=M4 / V1.0` / `schemaVersion=0020_v10_game_factory.sql` / `featureFlagsEnabled=23` / `tests 700/700` / `database healthy(pglite)` / `telegram connected live`；本地与公网 `https://www.hashtoy.shop` 的 `/api/health` 200、`/` 200（引用 `index-BFuk4Y-E.js` / `index-D6Ut7Q2S.css`）、`/admin/` 200（引用 `index-BGRfQryP.js` / `index-Bc306ciR.css`），新资产均 200；公网 `/api/status` 同步为 `version=1.0.0`；真实 Chrome headless 访问公网首页渲染出「HASH PLAY · v1.0.0」；匿名新端点 `/api/chests`、`/api/teams/me`、`/api/stages`、`/api/duels/me`、`/api/support/faq`、`/api/admin/risk/rules`、`/api/admin/factory/drafts`、`/api/dsh/status` 均 401；运行实例（pid 12564）启动后新增 58 行 API 日志，level 50/60 = 0、5xx = 0。
- 说明：04:00 一次重复的 `pnpm start:api` 尝试因端口占用 `EADDRINUSE` 立即退出（pid 27375），未影响运行中的 12564，也未改任何数据；该失败仅在 `.runtime/api.log` 留下 pid 27375 的 level 50 记录，非运行实例错误。
- 清理：`/tmp/hash-v100-build` worktree 已移除，`/tmp` 构建与旧 dist 临时目录已删除。收尾：更新 `docs/TASKS.md`（新增 OPS-F09 → DONE）、`docs/ROADMAP.md`、`docs/RISKS.md` R-24、`docs/CHANGELOG.md`、`docs/M4_A07_ACCEPTANCE.md`、`docs/V1_LAUNCH_APPLICATION.md` 并提交（未 push）。

## 2027-01-01 04:05 · 版本号升至 1.0.0（创始人同意；代码/配置/文档/测试断言同步，未部署）

- 变更：`packages/shared-types/src/index.ts` `APP_VERSION` `0.2.0` → `1.0.0`（`CURRENT_STAGE` 保持 `M4 / V1.0`；`/api/status`、`/api/dsh/status`、Me 页与登录页自动同步）；根与 `apps/api`、`apps/bot`、`apps/web`、`apps/admin`、`database`、`packages/shared-types`、`packages/game-engine`、`packages/point-engine`、`packages/achievement-engine` 共 **10 个 `package.json`** `version` 升至 `1.0.0`；决策记录 `docs/DECISIONS.md` D-66。
- 测试与脚本同步（仅预期值更新，未删除/放宽断言）：`tests/admin-system.test.ts`、`tests/v10-dsh.test.ts`（2 处）、`tests/web/web-app.test.tsx`（mock 与「v1.0.0」断言）、`scripts/ops-f08-acceptance-browser.ts`。
- 文档同步：`docs/API_SPEC.md`（`/api/status`、`/api/health`、DSH 示例版本与 schema/flag 同步）、`docs/PROJECT_MASTER.md`、`docs/ROADMAP.md`、`docs/TASKS.md` 顶部快照、`docs/V1_LAUNCH_APPLICATION.md`、`docs/RISKS.md` R-24（版本号部分已校准，遗留 PRD/ARCHITECTURE/LICENSE_AUDIT 标题口径）、`docs/M4_A07_ACCEPTANCE.md` §4/§5 加注；历史验收记录（M4_A04/A06、既往 PROGRESS/CHANGELOG）中的 0.2.0 保持原样。
- 验证：`pnpm_config_verify_deps_before_run=false pnpm test` → **71 文件 700 passed / 0 failed / 0 skipped**（221.48s，退出 0）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0（9 个 workspace 项目 Done）。注：首次全量运行时同工作区另一并行任务正编辑 `apps/web/src`（UI 改版，非本批），`tests/web/points.test.tsx` 因 `PointsPage.tsx` 瞬态中间态报 `Badge is not defined`；对方保存完成后单文件 11/11 通过、复跑全量 **700/700** 通过；对方 `apps/web/src` 等未暂存、未纳入本提交；未触碰线上 `4000` / `.pglite` / `dist` / `.env` / bot / 隧道 / 线上 flag；**未部署、未重启线上服务**（线上内测站需下次受控部署后显示 v1.0.0）；未 push。

## 2027-01-01 03:45 · M4-A07 V1.0 完整交付验收（非真机部分 PASS / 真机 BLOCKED）+ M3 A09 汇总完成

- 基线：`main` @ `4c36ad4`（工作区干净）。本批只新增/更新文档与证据，未改产品代码、测试、迁移、版本号；未触碰线上 `4000` / `.pglite` / `dist` / `.env` / bot / 隧道 / 线上 flag（23/23 保持开启）；未启动临时进程（无需 4010）；未 push。
- 回归实跑：`pnpm_config_verify_deps_before_run=false pnpm test` → **71 文件 700 passed / 0 failed / 0 skipped**（89.68s，退出 0）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` → 退出 0（9 个 workspace 项目 Done）；web/admin `vite build` 输出 `/tmp/hash-a07-{web,admin}` 均退出 0（web 主包 484.33 kB、admin 348.80 kB，无 >500 kB 警告），临时目录已删除，线上 `dist` mtime 未变。
- 红线复核（证据 `docs/evidence/m4-a07/`）：禁词 7 词 `apps/web/src` 0 / `apps/admin/src` 0 / `apps/api/src` 仅 `services/team-challenges.ts:45` 队名敏感词黑名单 1 行；英文禁词 0；无支付/广告/分析 SDK 与外部脚本（仅同源 `/telegram-web-app.js`）；管理端全部写路由核对，无设置 seed/roll/result 或修改单局结果的接口；HP 无转账/提现路由（`transferable:false`，文案为否定声明）；telegramId 管理端仅 `telegramIdMasked`、好友列表不含、仅本人接口返回本人值；`.env` 0600 未跟踪、`git log --all -- .env` 0 提交、dist/日志/文档/git 密钥形态扫描 0 命中。线上只读：`4000/api/status` version `0.2.0` / stage `M4 / V1.0` / schema `0020_v10_game_factory.sql` / featureFlagsEnabled 23 / tests 700/700 / database healthy(pglite) / telegram live；公网 `https://www.hashtoy.shop/api/health` 200、`/` 200、`/admin/` 200；匿名访问 8 个新端点（`/api/chests`、`/api/teams/me`、`/api/stages`、`/api/duels/me`、`/api/support/faq`、`/api/admin/risk/rules`、`/api/admin/factory/drafts`、`/api/dsh/status`）均 401。
- 文档完整性：15/15 必备文档齐全（另 33 份 Markdown）；发现并同步过时处——`docs/ROADMAP.md` 当前快照（原停在 `3779f85` / 695 / 19-23 flag / 宝箱关闭 / 待部署）、`docs/PROJECT_MASTER.md` 阶段（原 M2 · V0.2）、`docs/TASKS.md` 顶部快照与 A07/A09/M4-A05/M4-A07 行、`docs/ACCEPTANCE.md` 版本说明。保留建议未改代码：`APP_VERSION=0.2.0` 与 `M4 / V1.0` 不一致，正式发布时统一 bump 1.0.0；PRD/ARCHITECTURE/API_SPEC/LICENSE_AUDIT 的 V1.0 口径正式发布前统一。
- 产出：新增 `docs/M4_A07_ACCEPTANCE.md`（逐项 PASS/BLOCKED）、`docs/V1_LAUNCH_APPLICATION.md`（给创始人的一页上线申请书）、`docs/evidence/m4-a07/{regression.txt,banned-words-scan.txt,redline-scan.txt}`；`docs/M3_ACCEPTANCE.md` 追加「A09 验收汇总」（A07 PASS / A08 BLOCKED 真机 0 项 / A09 DONE）；`docs/RISKS.md` 新增 R-23（真机验收 BLOCKED，高·正式上线阻塞）、R-24（版本号与文档口径不一致，低）、R-25（内测站 23/23 flag 全开与正式默认值未区分，中）。
- 结论：M4-A07 **部分通过**（非真机部分 PASS，真机端到端 BLOCKED——无 adb/devicectl/USB 设备与独立测试 bot/HTTPS 测试入口，真机执行 0 项，未伪造）；M4-A05 保持 TODO（依赖 M4-B20/B21/F11，需创始人书面批准）；M3-A09 **DONE**。

## 2027-01-01 03:28 · OPS-F08：内测站升级到最新 main、开启宝箱池与剩余 4 个开关、补 390×844 浏览器验收

- 基线：`main` @ `99636b7`（含 `5f13806` M4-F08 团队/闯关/宝箱/好友对战页与 rhinoxcoin 外链卡片、`99636b7` R-22 `CURRENT_STAGE=M4 / V1.0`；工作区干净）。只读核对：`dist` 与公网首页一致且已含 M4-F08 前端，但因 `99636b7` 改动 `shared-types`（影响 Me 页阶段展示与 `/api/status.stage`），按步骤 1 重新构建并重启 4000 API。
- 备份（`.runtime/backups/`）：`dist-pre-opsf08-20270101-032559.tar.gz`（web+admin dist，463,240 B）、`pglite-pre-opsf08-20270101-032559.tar.gz`（停旧 API 后 `.pglite` 一致性快照，6,498,043 B）、`git-commit-pre-opsf08-20270101-032559.txt`（`99636b7`）。仅停旧 API 进程链（52737/52759/52781/52787），bot（33881）与 cloudflared（63838）未动；未改 `.env`、未直接改 `.pglite`。
- 构建与重启：`pnpm build` 成功；web `assets/index-DKoyJA3m.js` / `assets/index-D6Ut7Q2S.css`（原 `index-7ieqFVRv.js`，CSS 不变），admin `assets/index-BGRfQryP.js` / `assets/index-Bc306ciR.css`（未变）；`(nohup env pnpm_config_verify_deps_before_run=false pnpm start:api >> .runtime/api.log 2>&1 &)`，新 wrapper **95979** / listener **96013**，`.runtime/api.pid`=95979；启动无新迁移，`/api/health` 200。
- 开关（全部走管理员 API，一次一项并逐项复核）：宝箱池 `explore_basic` / `explore_frame` 启用前确认 `lootTable` 概率合计均 100，`PATCH /api/admin/chests/:code { enabled: true }` 均 200，复核 `enabled=true`、合计 100；剩余 4 个开关 `v10.support` / `v10.risk` / `v10.factory` / `v10.dsh_status`（均 `requiresApproval=false`）逐项 `PATCH /api/admin/features/:key { enabled: true }` 均 200，逐项复核 `enabled=true`。最终 `/api/admin/features` **23/23 enabled=true**（`v04.rewards` 等维持原开启），`/api/status.featureFlagsEnabled=23`。
- 验证：未登录 `/api/chests`、`/api/chests/commitment`、`/api/teams/me`、`/api/stages`、`/api/duels/me`、`/api/support/faq`、`/api/support/tickets` 与 `/api/admin/risk/rules`、`/api/admin/factory/drafts`、`/api/admin/support/tickets`、`/api/admin/chests`、`/api/admin/stages`、`/api/admin/team-challenges` 均 **401**（非 404；注：请求里提到的 `/api/team-challenges`、`/api/duel` 非真实路径，实际用户路径为 `/api/teams/me`、`/api/duels/me`）；`/api/dsh/status` 无凭据 401 `DSH_UNAUTHORIZED`。公网 `https://www.hashtoy.shop/api/health` 200、`/` 200、`/admin/` 200，公网首页引用 `assets/index-DKoyJA3m.js` / `assets/index-D6Ut7Q2S.css` 且均 200；`/api/status`：version `0.2.0`、stage `M4 / V1.0`、tests 700/700、schemaVersion `0020_v10_game_factory.sql`、featureFlagsEnabled 23、telegram connected live、database healthy；重启后新增日志 0 error / 0 5xx。
- 390×844 真实浏览器验收（隔离 `127.0.0.1:4010` + `artifacts/tmp-pglite-opsf08` + `/tmp/hash-opsf08-{web,admin}` 最新 main 构建；脚本 `scripts/ops-f08-acceptance-browser.ts`，真实 Chrome headless）：11 条路由 `/`、`/games`、`/games/hash-racing`、`/puzzles`（实际每日哈希解谜路由；`/games/hash-puzzle` 非有效游戏码）、`/duel`、`/team`、`/stages`、`/chest`、`/points`、`/tasks`、`/me`，**1/1 检查组、88 断言 PASS**：横向溢出全 0、console error 全 0、关键元素齐备（首页 rhinoxcoin 外链 `https://www.rhinoxcoin.com` 位于游戏大厅卡片下方且 `target=_blank rel=noopener noreferrer`；游戏大厅含 V1.0 入口与哈希赛车卡；赛车页承诺哈希；宝箱两池公开概率合计显示 100；Me 页显示 `v0.2.0` / `M4 / V1.0`）。截图 4 张 `docs/evidence/ops-f08/{home,games,duel,chest}-light-390.png`，结果 `browser-results.json` / `browser-report.txt`。临时 4010 进程已停、临时 DB 与 `/tmp` 构建已清理。
- 收尾：提交文档/证据/脚本到 main（未 push）。

## 2027-01-01 03:22 · R-22 校准 CURRENT_STAGE 为 M4 / V1.0（单独提交）

- 变更：`packages/shared-types/src/index.ts` 的 `CURRENT_STAGE` 由 `M2 / V0.2` 校准为 `M4 / V1.0`（`/api/status`、`/api/dsh/status` 与 Me 页共用；`APP_VERSION` 保持 `0.2.0`）。同步 `tests/web/web-app.test.tsx` 阶段断言与 `docs/API_SPEC.md` DSH 响应示例；更新 `docs/RISKS.md` R-22 状态、`docs/M4_A06_ACCEPTANCE.md` / `docs/M4_A04_ACCEPTANCE.md` 观察项。
- 验证：全量 `pnpm_config_verify_deps_before_run=false pnpm test` **71 文件 700 passed / 0 failed / 0 skipped**；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；隔离重跑 `artifacts/m4-a06/dsh-security.ts` **3/3 组 PASS**，响应摘要 `stage="M4 / V1.0"`（证据 `docs/evidence/m4-a06/dsh-security-results.json` 已更新）；未触碰线上 4000 / `.pglite` / `dist` / `.env` / 线上开关；未部署、未 push。

## 2027-01-01 03:19 · M4-A04 与 M4-A06 独立验收 PASS（隔离环境，未触碰线上）

- 范围：Agent 03 独立重跑 M4-A04（V1.0 扩展玩法/客服/风控）与 M4-A06（DSH 接口安全、100 并发压测、独立 PostgreSQL 17 备份恢复演练）；不采信开发自报数字，不修改产品代码/测试/迁移。
- 基线回归：`pnpm_config_verify_deps_before_run=false pnpm test` → **71 文件 700 passed / 0 failed / 0 skipped**；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0。
- M4-A04（PASS）：隔离 `127.0.0.1:4010` + `artifacts/tmp-pglite-a04`（显式合成 env，不读取 `.env`）运行 `artifacts/m4-a04/http-checks.ts`，9/9 检查组 PASS：flag 默认关闭全部 403/401；哈希赛车承诺-揭示与 5×12 帧轨迹独立复算一致；每日解谜响应零答案、独立暴力求解、8 并发正确仅 1 次发奖（+3HP/+8XP）其余 409；好友对战 8 并发加入仅 1 成功、双 seed 独立复算、双方固定 +1HP/+2XP、无扣除/转移、同对手日限 3 局；团队 8 并发加入仅 1 成功、单人限 1 队、6 并发领取仅 1 次 +5HP/+10XP；闯关 `STAGE_LOCKED`、承诺-揭示复算/verify、5 并发挑战 3 成功 2 日限、通关领取仅一次并解锁下一关；宝箱公开概率和严格 100%、错误 400/DB 触发器兜底、冷却与日限 6 并发各仅 1 成功、装饰掉落；客服跨用户 404、关闭工单 409、回复写 `support_reply` 与审计（不含正文）、viewer 只读并审计；风控 3 类真实事实触发告警（高频邀请/解谜异常/后台越权写拒绝）、去重、处置写审计且不复制 evidence、不自动封禁。真实 Chrome headless 390×844 浅/深色 7 路由（大厅/赛车/解谜/对战/团队/闯关/宝箱）溢出 0、页面 JS error 0、客服页 XSS 纯文本断言通过（3/3 检查 41 断言），截图 4 张存 `docs/evidence/m4-a04/`。禁词扫描：web/admin 0 命中，api 仅敏感词黑名单定义 1 行（附注）。详见 `docs/M4_A04_ACCEPTANCE.md`。
- M4-A06（PASS）：DSH `GET /api/dsh/status` 无/错/用户与管理员会话 token 均 401 `DSH_UNAUTHORIZED`、flag 关 403 `DSH_DISABLED`、正确 token 200（23 字段白名单零密钥/PII/`serverSeed`），隔离库删表模拟 DB 异常返回 503 degraded；100 并发 × 30s 隔离压测：PGlite 25,128 请求 / 0 错误 / 整体 P95 163.6ms，PostgreSQL 17 34,478 请求 / 0 错误 / 整体 P95 167.2ms（均达标；PG17 分接口 3 项约 205–206ms 记 R-21）；独立 PostgreSQL **17.12**（`/tmp` 原生实例 127.0.0.1:55438，因 Docker Desktop 手动暂停未改动 Docker）迁移 0000→0020 共 21 文件（1,049ms，重跑 553ms up to date）、`pg_dump` 146ms / 121,888 bytes（gzip 17,379 bytes）、`psql` 恢复 270ms、10 表行数一致、恢复库 `/api/health` 200 且备份前会话与战绩找回；已停临时进程并清理容器/临时库。详见 `docs/M4_A06_ACCEPTANCE.md`。
- 收尾：临时 4010/4011/55438 进程与临时 PGlite/PG 数据目录、`/tmp` 临时构建与工具目录已清理；未触碰线上 `4000`/`.pglite`/`dist`/`.env`/bot/隧道与线上开关；未 push；新增 RISKS R-21/R-22（非阻塞观察项）。

## 2027-01-01 02:52 · 首页恢复 rhinoxcoin 外部链接卡片（与游戏大厅同卡样式）并部署内测站

- 背景：按创始人要求，在首页游戏大厅卡片下方恢复外部链接卡片 `https://www.rhinoxcoin.com`，外观与游戏大厅卡片完全一致，并按 `docs/DESIGN_SYSTEM.md`（Apple HIG）检查首页结构。
- 组件：新增 `apps/web/src/components/HomeEntryCard.tsx`（`HomeLinkCard` / `HomeExternalCard`），游戏大厅与外部链接共用同一 `CARD_CLASS`（`apple-press`、`rounded-[22px]`、`border-border bg-card p-4`、`hover:bg-secondary/40`、`focus-visible` 焦点环、44px `bg-accent` 图标底、17px/600 标题 + secondary Badge、13px `leading-relaxed` 说明、右侧 `ChevronRight`）与同一 `apple-scroll-reveal` 分组入场动效；未新增独立 CSS。外链为语义 `<a href="https://www.rhinoxcoin.com" target="_blank" rel="noopener noreferrer">`。
- 安全打开：`apps/web/src/lib/telegram.ts` 新增 `openExternalLink`（Telegram 内 `WebApp.openLink(url)` 外部打开，浏览器退回 `window.open(url, '_blank', 'noopener,noreferrer')`）；卡片点击走该 helper。
- 首页结构（`HomePage.tsx`）：根分组间距 `space-y-6`；顺序为 成长卡片（PointsSummary）/ 身份（姓名改 `h2`）/ 邀请码 / 统计（`h2` + 副标题）/ 快捷入口分组（`h2` + 游戏大厅卡片 + 外部链接卡片，两张卡片同组相邻，外链紧随游戏大厅下方）；未删除任何既有入口；`docs/DESIGN_SYSTEM.md` 补充「首页入口卡片」组件规范。
- i18n：新增 `home.entriesTitle` 与 `home.externalSite.{title,badge,description}`，zh/en 对齐（快捷入口 / RhinoxCoin 官网 / 外部链接 / 打开外部站点 www.rhinoxcoin.com 了解更多项目信息；Quick links / RhinoxCoin website / External link / Open the external site ...）；无禁词。
- 测试：新增 `tests/web/home-external-link.test.tsx` 5 项（外链卡片紧随游戏大厅且 class 完全一致、href/target/rel、浏览器 `window.open` 与 Telegram `openLink` 点击、中英文案与 zh/en key 对齐及无禁词、首页区块顺序）；全量 `pnpm_config_verify_deps_before_run=false pnpm test` **71 文件 700 passed / 0 failed / 0 skipped**；`pnpm typecheck` 退出 0。
- 提交：`5f13806 feat(web): 首页恢复 rhinoxcoin 外链卡片并重排结构（Apple HIG）`（代码/i18n/测试/设计规范）；文档提交见其后 main 顶部。
- 部署：备份 `.runtime/backups/dist-pre-rhinox-20270101-025149.tar.gz`、`.runtime/backups/pglite-pre-rhinox-20270101-025149.tar.gz`（停旧 API 后一致性快照）、`.runtime/backups/git-commit-pre-rhinox-20270101-025149.txt`；`pnpm build` 后 web 资产 `index-7ieqFVRv.js` / `index-D6Ut7Q2S.css`、`HomePage-B2VvWL5R.js`（含 `https://www.rhinoxcoin.com`），admin 未变（`index-BGRfQryP.js` / `index-Bc306ciR.js`）；仅停旧 API 进程链（86492/86507/86523/86531）并 nohup 起新 API（wrapper **52737** / listener **52787**，`.runtime/api.pid`=52737）；bot（33909）与 cloudflared（63838）、`.env`、`.pglite` 数据、线上开关均未动。
- 线上验证：本地与公网 `https://www.hashtoy.shop/` 均引用 `assets/index-7ieqFVRv.js` / `assets/index-D6Ut7Q2S.css`；公网 `/`、新主包、CSS、`HomePage-B2VvWL5R.js`、`/api/health` 均 200，HomePage chunk 内含 `https://www.rhinoxcoin.com`；`/api/status` tests 700/700、database healthy（pglite）、schemaVersion `0020_v10_game_factory.sql`、featureFlagsEnabled 19、telegram connected live；启动后新日志 18 条均为 30（info），0 error / 0 个 5xx。未 push。

## 2027-01-01 01:27 · 前端 Apple HIG 设计语言深度优化、结构重排并部署到内测站（www.hashtoy.shop）

- 设计基线：按 `github:Returndate/dsh-apple-design-skill#a1ec46d55d4870877e844eb2e5a7c8846ea80d2f`（`skills/apple-design/SKILL.md`）整理落地，新增 `docs/DESIGN_SYSTEM.md` 作为后续版本统一设计规范（令牌、排版、组件、动效故事板、IA、无障碍、自检清单）。
- 设计令牌（`apps/web/src/index.css`，`apps/admin/src/index.css` 同步）：Apple 系统分组背景（浅 `#f2f2f7`、深 `#000`）、卡片 `#fff`/`#1c1c1e`、单一强调色 system blue（`#0071e3`/`#0a84ff`）、发丝边框、系统字体栈、400/500/600 字重归一（遗留 `font-bold` 统一 600）、16px 输入防缩放、`prefers-reduced-motion` 全量降级。
- 组件：Button 胶囊（≥44px 命中、hover 提亮 + active scale 0.97 + 焦点环）、Card/Input/Textarea/PageHeader/BrandMark/EmptyState/Toast/InviterBanner 重做；Dialog 移动端改为底部 Sheet（拖拽条/88dvh/安全区，桌面居中）；进度条/分段 Tab 样式。
- 结构重排：底部 Tab Bar 收敛为固定 4 项 **首页 / 游戏 / 好友 / 我的**（分享、通知、成就、权益等次级能力通过首页/顶栏铃铛/「我的」分组入口按 flag 访问，Tab 不超过 5 项）；顶部 56px 毛玻璃导航栏 + 44px 铃铛/品牌命中区；首页重写为 Apple 分组式布局（大标题、成长卡片、身份分组、邀请码卡片、统计、游戏大厅卡片）；游戏大厅改大标题 + 分段控件 + 分组卡片；积分/任务页分组列表化。
- 动效：首屏 `apple-reveal` 分组级联（520ms 曲线）、可点击行 `apple-press`、支持 `animation-timeline: view()` 的滚动渐显（不支持则默认可见）、Sheet/Toast 过渡；`prefers-reduced-motion` 下禁用非必要动效且内容完整可见。
- 验证：全量 `pnpm_config_verify_deps_before_run=false pnpm test` **70 文件 695 passed / 0 failed / 0 skipped**；`pnpm typecheck` 退出 0；隔离 4010 + `/tmp` 构建的真实 Chrome 390×844 浅/深色检查 **32 项 PASS**（9 条路由横向溢出 0、深/浅背景令牌正确、Tab 4 项、品牌/铃铛/Tab 命中 ≥44px、rhinox 链接位于游戏大厅下方、console error 0）；截图存 `artifacts/design-check/`（gitignored）。
- 部署：备份 `.runtime/backups/dist-pre-design-20270101-012133.tar.gz`、`pglite-pre-design-20270101-012133.tar.gz`、`git-commit-pre-design-20270101-012133.txt`；仅停旧 API 进程链（84368/84361/84346/84331），bot（33909）与 cloudflared（63838）未动；`pnpm build` 后重启 API（新 listener **97564** / wrapper **97558**，`.runtime/api.pid`=97558）；新资产 web `index-CQfxCvr4.js` / `index-D09mHftJ.css`、admin `index-BGRfQryP.js` / `index-Bc306ciR.css`；公网 `/`、`/admin/`、新 JS/CSS/HomePage chunk 均 200，CSP 生效，`/api/status` schemaVersion `0020_v10_game_factory.sql`、tests 695/695；线上开关未动（23 个中 19 开启，`v10.support`/`v10.risk`/`v10.dsh_status`/`v10.factory` 仍关闭）；启动后新日志 0 error / 0 个 5xx。未提交、未 push。

## 2026-12-31 10:17 · M4 全量前端/治理后端重新部署到内测站（4000 / www.hashtoy.shop）

- 代码基线：`main` @ `3779f85`（含 M4-B13–B19、B22、B16/F09 与 M4-F07/F08/F10/F12；仓库干净）。
- 备份（`.runtime/backups/`）：`dist-pre-redeploy-20261231-100730.tar.gz`（旧 web/admin dist，409K）、`pglite-pre-redeploy-20261231-100730.tar.gz`（停 API 后 `.pglite` 一致性备份，5.8M）、`git-commit-pre-redeploy-20261231-100730.txt`。
- 停旧 API：仅按进程链停 listener 28187 / wrapper 28181 / pnpm 28166 / 28153，端口 4000 释放；未触碰 bot（PID 33909）与 cloudflared（PID 63838）。
- 构建：`pnpm build` 成功；web `assets/index-BDlYzUOh.js` / `index-DDrWRwba.css`，admin `assets/index-B1zIavow.js` / `index-BR39Bi2X.css`。
- 启动：从主仓 `(nohup env pnpm_config_verify_deps_before_run=false pnpm start:api >> .runtime/api.log 2>&1 &)`；新 listener **84368** / wrapper **84361**，`.runtime/api.pid` 更新为 `84361`。
- 迁移：启动自动应用 `0016`–`0020`，`/api/status` 返回 `schemaVersion: 0020_v10_game_factory.sql`；tests 695/695、database healthy、telegram connected live。
- 开关与数据（未改动）：23 个 flag 中 19 个保持开启；新增 `v10.support` / `v10.risk` / `v10.dsh_status` / `v10.factory` 保持 `enabled=false`；宝箱池 `explore_basic` / `explore_frame` 仍 `enabled=false`；未改 `.env`（未配置 `DSH_READONLY_TOKEN`）。核对 dashboard：总用户 5 / 活跃 5 / 封禁 0 / 绑定邀请 3。
- 验证：本地 `/api/health` 200、`/api/status` 200；公网 `https://www.hashtoy.shop/api/health`、`/api/status` 200；公网 `/`、`/admin/` 200 且引用新资产；新 chunk（ChestPage/DuelPage/StagesPage/SupportPage/TeamPage/FactoryPage/RiskPage 等）公网均 200；CSP 响应头生效；新门禁接口实测 `/api/admin/support/tickets`、`/api/admin/risk/rules`、`/api/admin/risk/alerts`、`/api/admin/factory/drafts` 均 `403 FEATURE_DISABLED`，`/api/dsh/status` `401 DSH_UNAUTHORIZED`；启动后新日志 0 error / 0 个 5xx；bot 与隧道公网正常。未更新 git 跟踪文件之前状态干净；本次仅更新文档记录。

## 2026-12-31 · Agent 01/02 M4 V1.0 第八批（M4-B16 游戏工厂 + M4-F09 后台配置器页，未部署）

- 迁移 `0020_v10_game_factory.sql`：新建 `game_factory_drafts`（id/game_code/template_type/params_json/status/created_by/approved_by/created_at/updated_at、CHECK 与索引），seed `v10.factory` 默认 false（`requires_approval=false`）。
- 后端（`apps/api/src/services/factory.ts` + `routes/factory.ts` + `app.ts`）：4 种白名单模板 `mod_bucket`/`range_split`/`wheel_sector`/`coin_flip`，`.strict()` + 令牌正则 + 1000 样本边界模拟 + 0–9999 全量可达性；脚本/原型污染（`__proto__` 由 Fastify secure-json-parse 路由前 400、`constructor`/`prototype`/脚本字符串服务层 400）/非等分/多余字段均 `FACTORY_CONFIG_INVALID`；接口 `GET/POST /api/admin/factory/drafts`、`POST .../:id/validate`、`POST .../:id/publish`（仅 super_admin，需先校验，目标 `game_modules` 不存在，事务写 `game_modules(enabled=false)` + 不可变 `game_rule_versions` 快照；已存在 409 `FACTORY_MODULE_EXISTS`）；审计 `draft_created`/`draft_validated`/`published`/`write_denied`；`services/games.ts modules()` 仅返回 `GAME_CODES` 白名单，避免工厂新模块导致 `/api/games` 500 且不影响历史局复算。
- 后台（`apps/admin/src/pages/FactoryPage.tsx`，`/admin/factory`，`v10.factory` 门禁）：结构化表单（无脚本/textarea 输入）创建 4 类模板草稿、校验、super_admin 二次确认发布并展示已发布模块（默认停用）；operator 不可发布并提示，viewer 只读零写；路由懒加载与 `AdminLayout` 导航按 flag 显隐；错误码 `FACTORY_CONFIG_INVALID`/`FACTORY_MODULE_EXISTS`/`FEATURE_DISABLED` 映射。
- 契约/文案：shared-types 新增错误码 `FACTORY_CONFIG_INVALID`/`FACTORY_MODULE_EXISTS`、工厂路径与 DTO；web zh/en、admin 错误字典与 `v10.factory` 开关名同步；`features-api` 同步迁移 21 / flag 23，`v10-duel` flag 列表 23，`v10-dsh.test.ts` 的 flag 总数改为动态取真实行数。
- 测试与验证：新增 `tests/v10-factory.test.ts` 5 项、`tests/admin/v10-factory.test.tsx` 6 项，扩展 `tests/admin/v10-nav.test.tsx`（游戏工厂显隐）；全量 `pnpm_config_verify_deps_before_run=false pnpm test` **70 文件 695 passed / 0 failed / 0 skipped**（基线 632 + B17 7 + B18 5 + F10 23 + B19 5 + B22 11 + B16/F09 12）；`pnpm typecheck` 退出 0。证据 `docs/evidence/m4-b16-f09/verification.md`。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关；未部署、未 push。剩余：M4-B20–B21 + M4-F11（需批准）、M4-A04–A07 验收。

## 2026-12-31 · Agent 01 M4 V1.0 第七批后端（M4-B22 安全与性能加固，未部署）

- 迁移 `0019_perf_indexes.sql`：仅补 7 个 `CREATE INDEX IF NOT EXISTS`（game_rounds 组合/时间索引、users.last_seen_at、notifications/audit_logs 排序索引、sessions (expires_at,id)）。
- 游标分页：新增 `lib/pagination.ts`（base64url `{t,id}` 游标，非法 400 `VALIDATION_ERROR`）；`/api/games/history` 与 `/api/admin/games/rounds` 支持 `cursor`，响应追加 `nextCursor`（offset 模式有下一页也返回）；`(created_at,id)` 严格递减避免并发插入翻页漂移。
- 会话清理：`lib/sessions-cleanup.ts` + CLI `apps/api/src/cli/cleanup-sessions.ts`（root/api 脚本 `sessions:cleanup`；`SESSION_REVOKED_RETENTION_DAYS` 0–3650 默认 7），删除过期会话与超保留期已吊销会话，幂等且不触碰业务表。
- 路由分级限流：`lib/route-rate-limits.ts` 接入 adminLogin 10/min、authTelegram/authDev 30/min、gamesPlay/stagePlay/chestOpen 120/min、puzzleSubmit 30/min、duelCreate 60/min、teamCreate 30/min（已认证按用户 ID，登录类按 IP）；全局 300/min 与 `/api/status`/`/api/health` 豁免保持。
- CSP 收口：helmet 启用严格 CSP（`default-src 'self'`、`script-src 'self'`、`object-src 'none'`、`frame-ancestors` 允许 Telegram、无 `unsafe-eval`、关闭 `upgrade-insecure-requests`）。
- 验证补强：新增 `tests/v10-verify-tamper.test.ts` 6 项（篡改 serverSeedHash/serverSeed/roll/hit/clientSeed 与 hash-racing trace 的 false 分支）与 `tests/v10-b22.test.ts` 5 项（CSP、游标分页+并发插入不漂移、路由限流、会话清理）；`scripts/b22-load-check.ts` 100 并发内存压测 `/api/health` P95 14.5ms、`/api/status` P95 168.9ms、错误率 0%；`pnpm audit --prod` 0 high/critical（1 moderate glob 传递依赖）；`features-api` 迁移计数同步 20；`tests/v10-dsh.test.ts` schemaVersion 改为动态取最新迁移。
- 测试与验证：定向 2 文件 11 passed；全量 `pnpm_config_verify_deps_before_run=false pnpm test` **68 文件 683 passed / 0 failed / 0 skipped**（基线 632 + B17 7 + B18 5 + F10 23 + B19 5 + B22 11）；`pnpm typecheck` 退出 0。证据 `docs/evidence/m4-b22/verification.md`。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关；未部署、未 push。M4-B16、M4-B20–B21、M4-F09/F11、M4-A04 未做。

## 2026-12-31 · Agent 01 M4 V1.0 第六批后端（M4-B19 DSH 只读监控，未部署）

- 迁移 `0018_v10_dsh_status.sql`：仅幂等种子开关 `v10.dsh_status`（默认 false、`requires_approval=false`），无新表；`config.ts` 增加 `DSH_READONLY_TOKEN`（`.env.example` 补充，留空则全部 401）。
- 接口 `GET /api/dsh/status`：独立只读 Bearer token（SHA-256 + `timingSafeEqual` 恒定时间比较；用户/管理员会话 token 不可用）→ flag 门禁（`401 DSH_UNAUTHORIZED` / `403 DSH_DISABLED`）；豁免全局 300/min 限流并自带 60 次/分钟专属限流（超限 429 `RATE_LIMITED`）；`Cache-Control: no-store`；返回版本/阶段/`schemaVersion`（`_migrations` 最新）/数据库健康与连接池（PostgreSQL 真实 pg.Pool 计数、PGlite null）/300s 进程内滑窗 `p95LatencyMs` 与 `error5xxCount`/flag 总数·有效启用·待批准数/24h 活跃·新增·游戏局数·未决风控告警/telegram 模式；DB 异常返回 `503 {status:'degraded',database:'error',generatedAt}`；零 PII/密钥/pending seed，只读不写库。
- `/api/status` 兼容追加 `schemaVersion` 与 `featureFlagsEnabled`（采用 6.13 命名）；新增 `apps/api/src/lib/metrics.ts`、`lib/dsh.ts`、`routes/dsh.ts`；错误码 `DSH_UNAUTHORIZED`/`DSH_DISABLED` 同步 shared-types、web zh/en、admin 字典与 `v10.dsh_status` 开关名称；`features-api` 同步迁移 19 / flag 22，`v10-duel` flag 列表 22。
- 测试与验证：新增 `tests/v10-dsh.test.ts` 5 项（鉴权/开关、真实聚合与零敏感字段扫描、`/api/status` 兼容、只读行数不变、60 次专属限流）；全量 `pnpm_config_verify_deps_before_run=false pnpm test` **66 文件 672 passed / 0 failed / 0 skipped**（基线 632 + B17 7 + B18 5 + F10 23 + B19 5）；`pnpm typecheck` 退出 0。证据 `docs/evidence/m4-b19/verification.md`。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关；未部署、未 push。M4-B16、M4-B20–B22、M4-F09/F11、M4-A04 未做。

## 2026-12-31 · Agent 02 M4 V1.0 前端（M4-F10 客服中心 + 风控告警处置，未部署）

- Mini App `/support`（`SupportPage.tsx`，受 `v10.support` 门禁；`FEATURE_KEYS` 增加 `v10.support`；MePage「我的」入口按 flag 显隐）：FAQ（API `support.faq.*` 文案）、我的工单列表/空态 0、提交新工单（分类 + 纯文本 1–1000 字校验）、多轮消息、1–5 满意度评价、关闭工单禁追加提示、全部纯文本防 XSS；错误码 `RATE_LIMITED` / `TICKET_CLOSED`（并重取工单）/ `FEATURE_DISABLED` 等映射；zh/en `support.*` 约 45 个新 key 全量对齐。
- 后台 `/support`（admin `SupportPage.tsx`，`v10.support` 门禁）：状态/优先级/分类筛选 + 分页、纯文本消息记录、回复（POST reply 触发 `support_reply` 通知）、状态/优先级/分类保存（关闭工单二次确认）、分配给我、错误码提示；viewer 只读零写。
- 后台 `/risk`（admin `RiskPage.tsx`，`v10.risk` 门禁）：规则列表与 super_admin 二次确认启停、告警状态/严重级筛选 + 分页、证据纯文本展示、显式扫描（`POST /api/admin/risk/scan`）、告警确认/误报弹窗 + 可选原因 ≤200 写审计；viewer 只读零写。
- 后台导航 `AdminLayout` 新增按 flag 显隐的「客服中心」「风控审计」，路由 `/support`、`/risk` 懒加载；admin `lib/v10.ts` 标签与路径辅助。
- 测试：新增 `tests/web/v10-support.test.tsx`(9)、`tests/admin/v10-support.test.tsx`(5)、`tests/admin/v10-risk.test.tsx`(5)、`tests/admin/v10-nav.test.tsx`(4)，共 23 项；全量 `pnpm_config_verify_deps_before_run=false pnpm test` **65 文件 667 passed / 0 failed / 0 skipped**（基线 632 + B17 7 + B18 5 + F10 23）；`pnpm typecheck` 退出 0；禁词扫描通过；web/admin `vite build` 输出 `/tmp`（后删除）成功且线上 `dist` 未变。证据 `docs/evidence/m4-f10/verification.md`。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关；未部署、未 push。M4-B16、M4-B19–B22、M4-F09/F11、M4-A04 未做。

## 2026-12-31 · Agent 01 M4 V1.0 第五批后端（M4-B18 风控审计，未部署）

- 迁移 `0017_v10_risk_audit.sql`：`risk_rules`（种子 4 条规则均 `alert_only`：`high_frequency_invite` / `invite_rejected_burst` / `puzzle_abuse` / `admin_write_denied_burst`）、`risk_alerts`（`open/confirmed/dismissed` + 处理人 CHECK 约束与索引）；种子 `v10.risk` 默认 false（`requires_approval=false`）。
- API：`GET /api/admin/risk/rules`、`PATCH /api/admin/risk/rules/:code`（仅 super_admin，只接受 `{enabled}`，审计 `admin.risk.rule_updated`，非超管拒绝审计 `admin.risk.write_denied`）、`GET /api/admin/risk/alerts`（status/severity 筛选 + 分页，读取前惰性扫描，按规则+对象时间窗去重）、`PATCH /api/admin/risk/alerts/:id`（confirmed/dismissed + 可选 note≤200，写 `handledBy/handledAt` 与 `admin.risk.alert_updated`，未知 404 `RISK_ALERT_NOT_FOUND`）、`POST /api/admin/risk/scan`（显式扫描，审计 `admin.risk.scanned`）；全部管理员可读，告警处置/扫描仅 super_admin/operator，viewer 拒绝并审计。
- 检测：只读真实事实表生成告警（`invite_events` `invite_bound` 按邀请人 / `bind_rejected` 按用户；`user_puzzle_attempts` 失败按用户；`audit_logs` admin `%write_denied` 按管理员且 `user_id=null`），默认仅告警不修改用户状态，evidence 不存完整 IP；错误码 `RISK_RULE_NOT_FOUND`/`RISK_ALERT_NOT_FOUND` 同步 web zh/en 与 admin 字典/开关名称，`features-api` 同步迁移 18 / flag 21，`v10-duel` flag 列表 21。
- 测试与验证：新增 `tests/v10-risk.test.ts` 5 项；全量 `pnpm_config_verify_deps_before_run=false pnpm test` **61 文件 644 passed / 0 failed / 0 skipped**（基线 632 + B17 7 + B18 5）；`pnpm typecheck` 退出 0。证据 `docs/evidence/m4-b18/verification.md`。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关；未部署、未 push。M4-F10 前端、M4-B19–B22、M4-A04 未做。

## 2026-12-31 · Agent 01 M4 V1.0 第四批后端（M4-B17 客服中心多轮工单，未部署）

- 迁移 `0016_v10_support_tickets.sql`：`feedback_tickets` 追加 `assigned_admin_id`/`priority`/`category`/`rating`（CHECK 约束 + 索引），新增 `ticket_messages`（`sender_type ∈ user/admin/system`，纯文本 1–1000 字），历史反馈与回复 `NOT EXISTS` 幂等回填；种子 `v10.support` 默认 false（`requires_approval=false`）。
- API：`GET /api/support/faq`（4 条静态 FAQ）、`GET/POST /api/support/tickets`、`GET /api/support/tickets/:id`、`POST /api/support/tickets/:id/messages`、`POST /api/support/tickets/:id/rate`（1–5）；管理端 `GET /api/admin/support/tickets`（status/priority/category/assignedAdminId 筛选 + 分页，含 userDisplayName 不含 telegramId）、`POST /api/admin/support/tickets/:id/reply`、`PATCH /api/admin/support/tickets/:id`（状态/优先级/分类/分派）；全部受 `v10.support` 门禁与双向鉴权隔离。
- 行为：跨用户访问/追加/评价返回 404 `TICKET_NOT_FOUND`；关闭工单用户与客服追加消息均 409 `TICKET_CLOSED`；用户追问将 `replied` 重开为 `open`；创建 5 条/小时 429 `RATE_LIMITED`；纯文本原样保存（不解析 HTML）；客服回复写 `support_reply` 通知（豁免 `notify_opt_in`）与审计 `admin.support.replied`（不含正文）；更新写 `admin.support.updated`（before/after）；viewer 写先审计 `admin.support.write_denied` 再 403 `ADMIN_FORBIDDEN`。
- 契约/文案：shared-types 新增错误码 `TICKET_NOT_FOUND`/`TICKET_CLOSED`、support 路径与 DTO；web zh/en 错误码文案与 `support.faq.*` 字典补齐（禁词扫描 0 命中）；admin 错误字典与 `v10.support` 功能开关名称补齐；`tests/features-api.test.ts` 同步迁移 17 / flag 20，`tests/v10-duel.test.ts` flag 列表 20。
- 测试与验证：新增 `tests/v10-support.test.ts` 7 项，相关回归 5 文件 60 passed；全量 `pnpm_config_verify_deps_before_run=false pnpm test` **60 文件 639 passed / 0 failed / 0 skipped**（基线 632 + 新 7）；`pnpm typecheck` 退出 0。证据 `docs/evidence/m4-b17/verification.md`。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关；未部署、未 push。M4-F10 前端、M4-B18 风控、M4-B19–B22、M4-A04 未做。

## 2026-12-30 21:35 · Agent 02 M4 V1.0 前端（M4-F08 团队挑战 / 哈希闯关 / 探索宝箱 + 好友对战页收口 M4-F07，未部署）

- 开关与入口：web `FEATURE_KEYS` 增加 `v10.team_challenge` / `v10.hash_stages` / `v10.explore_chest` / `v10.games.duel`；游戏大厅新增 4 个入口（各自 flag 开才渲染）；`App.tsx` 新增 `/team`、`/stages`、`/stages/:no`、`/chest`、`/duel` 全部 `React.lazy` 懒加载。
- 团队挑战 `/team`：未入队创建（名称 1–32、人数 2–10 校验）/ 按 8 位码加入；已入队成员列表（不含 telegramId）、挑战进度条与固定 HP/XP 奖励领取、离队；创建/加入/领取/离队均二次确认；入第二队 `TEAM_ALREADY_IN_TEAM` 文案并回读真实状态；请求锁防双击。
- 哈希闯关 `/stages` + `/stages/:no`：顺序解锁（锁定态 + `STAGE_LOCKED` 提示）、每日限次、空态 0；挑战页读取 API 规则版本/选项/目标 → `POST /api/stages/:no/play`（幂等 key，网络/5xx 原样重试）→ 结果 → `GET /api/stages/plays/:id/verify` 复算 → 分享 → 通关领取固定 HP/XP。
- 探索宝箱 `/chest`：顶部「免费开箱，无付费入口」声明；完整展示接口公开概率表（各档概率合计 100%）、今日剩余次数、每秒刷新冷却倒计时；「免费开启」→ 二次确认 → `POST /api/chests/:code/open`（`idempotencyKey`+`commitmentHash`）→ 结果展示并用 `nextCommitment` 更新；`CHEST_COOLDOWN` / `CHEST_DAILY_LIMIT_REACHED` / `COMMITMENT_MISMATCH` 映射与幂等重试；无购买/付费按钮或字段。
- 好友对战 `/duel`（收口 M4-F07）：建房（可选 seed）、按房间码或链接加入（`?code=` 预填）、等待/刷新、`reveal` 揭示双方 Roll/胜负/验证/双 seed 与 `/duel?id=` 复算链接与分享、仅创建者可取消（二次确认）、过期/已取消、我的对战列表；固定参与奖励 +1 HP / +2 XP（双方相同，与输赢无关）；`DUEL_SELF_NOT_ALLOWED` / `DUEL_FULL` / `DUEL_NOT_FOUND` / `DUEL_INVALID_STATE` / `FEATURE_DISABLED` 映射。
- i18n：zh/en 新增 `team.*`、`teamChallenges.*`、`stages.*`、`chests.*`、`duel.*`、`games.moreTitle` 并保持 key/占位符对齐；禁词扫描 0 命中。
- 测试与验证：新增 `tests/web/v10-team.test.tsx`(13)、`v10-stages.test.tsx`(13)、`v10-chest.test.tsx`(12)、`v10-duel.test.tsx`(12)，定向 50 passed；全量 `pnpm_config_verify_deps_before_run=false pnpm test` **59 文件 632 passed / 0 failed / 0 skipped**（基线 582 + 新 50）；`pnpm typecheck` 退出 0；web `vite build` 输出 `/tmp`（后删除）成功且线上 `dist` 未变（mtime 2026-12-30 20:41:33）。证据 `docs/evidence/m4-f08/verification.md`。未改后端逻辑/迁移，未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关；未部署、未 push。

## 2026-12-30 20:42 · M4-B15（团队挑战 / 哈希闯关 / 探索宝箱后端）部署到内测站（4000）

- 仓库干净（`wip/v10-duel` @ `389b624`）。停掉监听 127.0.0.1:4000 的旧 API（listener pid 98245 / wrapper 98224，cwd 为 `.runtime/deploy-g08-70e9376/apps/api`），确认端口释放；bot（pid 33881 等）与 cloudflared（pid 63838/63841）未动。
- 备份：`.pglite` 整体复制到 `.runtime/backups/pglite-pre-b15-2041`（41M，与源目录大小一致）；旧前端产物备份 `.runtime/backups/dist-pre-b15-20261230-204126.tar.gz`。
- 构建：`pnpm_config_verify_deps_before_run=false pnpm build` 成功；新产物 web `apps/web/dist/index.html` 引用 `assets/index-BAKBlW87.js` / `assets/index-pPjHpEkG.css`，admin 引用 `assets/index-BtQotuZC.js` / `assets/index-CBkN_Bz6.css`（含 V1.0 赛车/解谜/对战等页面）。
- 启动：从主仓执行 `(nohup env pnpm_config_verify_deps_before_run=false pnpm start:api >> .runtime/api.log 2>&1 &)`；新 listener pid 28187 / wrapper 28181，`.runtime/api.pid` 已更新；`/api/health` 200、`/api/status` 200（tests 582/582、telegram connected @hashtoy_bot live、database healthy pglite）；启动日志 0 error / 0 个 5xx。
- 迁移：`.env` 无 `MIGRATIONS_MAX`，启动自动迁移已应用 `0015_v10_team_stages_chest.sql`（`/api/admin/features` 由 16 → 19 个 flag，新增 3 个默认 `enabled=false`；管理员 `GET /api/admin/team-challenges|stages|chests` 均 200，分别返回 2 项团队挑战 / 5 关 / 2 个宝箱池种子）；未改 `.env`。
- 验证（本地）：未登录调新接口 `/api/teams/me`、`POST /api/teams`、`/api/teams/abc/join`、`/api/stages`、`POST /api/stages/1/play|claim`、`/api/chests`、`/api/chests/commitment`、`POST /api/chests/basic/open`、`/api/admin/team-challenges|stages|chests` 及对应 PATCH 全部 401（非 404）；公网 `https://www.hashtoy.shop/api/health` 200、`/api/status` 200、`/api/stages` 401；公网 `/` 200 引用新 `index-BAKBlW87.js`、`/admin/` 200 引用新 `index-BtQotuZC.js`，新 JS 公网可取（200）。
- 开关：管理员 PATCH `/api/admin/features/{v10.team_challenge,v10.hash_stages,v10.explore_chest}` `{enabled:true}` 三次均 200，复核 19/19 全部 enabled；`/api/admin/games` 无这 3 项对应游戏模块（7 个模块保持原启用状态，未动）。**遗留**：0015 种子宝箱池 `explore_basic` / `explore_frame` 默认 `enabled=false`（规格如此），本次未改，用户端 `GET /api/chests` 需经 `PATCH /api/admin/chests/:code` 启用宝箱池后才有可见内容。
- 未 push。

## 2026-12-30 13:10 · G08 部署到内测站（4000）

- 用 `git archive 70e9376` 生成干净快照 `.runtime/deploy-g08-70e9376`（同 V0.5 前端那次的做法：`node_modules` 软链主仓 store、`apps/*/node_modules/@hash-play/*` 指向快照自身源码、`.env` 软链主仓、`dist` 复制自上一快照）；按端口停旧 API（58951），tar 备份 `.pglite` 到 `.runtime/backups/pglite-pre-g08-20261230-130919.tar.gz`（5.5M），从快照 `apps/api` 启动新 API（listener pid 73533，wrapper 73526，`.runtime/api.pid` 已更新，带 `PGLITE_DIR` 与 `TEST_RESULTS_PATH` 指向主仓）。
- 无新迁移（库内仍 0014）；`/api/health` 200、`/api/status` database.healthy=true、telegram.connected=true；三个 `v05.growth_*` 仍为 true；管理员调漏斗 200（2026-12-24~12-30，窗口全 0，属真实值）；公网 `deploy/check-live.mjs` 连跑 3 次 13 项 0 失败；公网 `/`、`/admin/` 均 200 且返回与主仓相同的构建产物 `index-BddB7kGC.js` / `index-BwYT8irh.js`。
- 重启瞬间公网 502/530 约 20–40 秒：cloudflared 日志 `connection with edge closed` 后自动重连（链路抖动，同 12-29 记录），重连后恢复；未重启 tunnel 与 bot。
- 未 push。

## 2026-12-30 12:50 · G08 · `chat_type` 归因（并复核线上增长页）

- 问题：G05 所有分享按钮把渠道写死 `--dm`，消息被转发到群再点开时 `byChannel` 仍记私聊，group/channel 行永远是 0。
- 改动：`validateInitData` 返回 `chatType`（Telegram 直链打开时下发的 `sender|private|group|supergroup|channel`）→ `routes/auth.ts` → `loginWithTelegram` → `attemptBindInvite` → `resolveInviteRef` 优先用 `shareChannelFromChatType`，取不到再退回 `start_param` 的 `--渠道` 后缀；开关关闭时整段不生效。不改表结构。
- 验证：`tests/growth-attribution.test.ts` 15 → 28 项（五类 chat_type 映射、无后缀旧链接可归因、未知 chat_type 退回后缀、无 chat_type 行为不变、开关关闭不生效）；全量 `pnpm test` **52 文件 561 passed / 0 failed / 0 skipped**；`pnpm typecheck` 退出 0。未部署（线上 API 跑的是 `.runtime/deploy-v05-3df3768` 快照），未改线上数据。
- 线上复核（隧道已恢复，pid 70862，`gardening-nail-fighters-specification.trycloudflare.com`）：`deploy/check-live.mjs` 全过；真实 Chrome 打开公网 `/admin/growth` 正常渲染（区间 2026-12-24~2026-12-30，窗口全 0 —— 线上 4 个用户末次登录在开关开启之前，属真实值），无页面错误；截图 `docs/evidence/v05-growth/live-admin-growth.png`。线上库已到 `0014_v10_duel.sql`，16 个开关全开。

## 2026-12-30 11:30 · V1.0 部署上线（4000）并开启 v10 / v05 运营开关

- 部署源：先 `git push origin main`（`86925b0..f805d37`，含 V1.0 racing/puzzle/duel 后端与前端、F12 懒加载）→ `git archive f805d37` 生成干净快照 `.runtime/deploy-v10-f805d37` 构建 web/admin（web `index-BddB7kGC.js` 450.22 kB + `index-BzG1oYJ4.css`；admin `index-BwYT8irh.js` 343.40 kB + `index-DZpJEvP4.css`，路由懒加载分块、无 >500 kB 警告）。
- 备份：`.runtime/backups/dist-pre-v10-20261230-110840.tar.gz`（368K）、`.runtime/backups/pglite-pre-v10-20261230-110840.tar.gz`（5.4M）。停旧 API（pid 47128）→ 迁移检查 `[db:migrate] up to date (driver=pglite)`（库已在 `0014`）→ 同步 dist 到 `apps/web/dist`、`apps/admin/dist` → 从快照 `apps/api` 启动（listener pid 87956，wrapper 87949，`.runtime/api.pid`=87949）。
- 部署后核验：`/api/health` 200、`/api/status` 显示 tests 551/551、database healthy、telegram connected；本地与公网 `/`、`/admin/` 均 200 且引用新资产（公网隧道已恢复）；数据未变（totalUsers 4 / activeUsers 4 / banned 0 / boundInvites 2）；初始保持 `v10.*` 与 `v05.crm/analytics/campaigns/feedback` 关闭，新路由 `/api/puzzles/today`、`/api/duels/me` 匿名 401（路由已注册）。
- 按用户指令开启全部开关：`v10.games.racing` / `v10.games.puzzle` / `v10.games.duel` 均 PATCH 200（`requiresApproval=false`），并开启游戏模块 `hash-racing`（PATCH 200）；随后 `v05.crm` / `v05.analytics` / `v05.campaigns` / `v05.feedback` 均 PATCH 200。最终 16 个 flag 全部 `enabled=true`；`/api/admin/tags`、`/api/admin/analytics/overview`、`/api/admin/campaigns`、`/api/admin/notifications/templates`、`/api/admin/feedback` 均 200。
- 说明：当前部署的 `f805d37` 前端包含哈希赛车入口（游戏大厅）与每日解谜页（「我的」入口）；`duel` 仅后端 API 已上线，前端页面尚未包含在本次构建中。未改动任何代码文件，仅运行库 flag/模块状态与部署产物变化。


## 2026-12-30 · Agent 02 M4 V1.0 前端性能优化（M4-F12，未部署）

- 路由级懒加载代码分割：web `App.tsx`（登录/404 之外页面全部 `React.lazy`；`AppShell` 在 `Outlet` 外增加 `Suspense` 页面占位）；admin `App.tsx`（登录/404 之外全部 `React.lazy`；`AdminLayout` 在 `Outlet` 外增加 `Suspense`）。
- 构建验证（输出 `/tmp`，随后删除；线上 `dist` 未变）：web 主入口 581.32 kB → 450,229 bytes、admin 573.64 kB → 343,402 bytes，均无 >500 kB chunk 警告。
- 新增 `scripts/f12-frontend-check.ts`：4010 + 独立 PGlite + `/tmp` 构建的真实 Chrome 检查 **43 项 PASS**（web 10 路由 × 浅/深色 × 390×844 横向溢出 delta 0；admin 5 路由 1440 溢出 0；console error 0）；截图与日志见 `docs/evidence/m4-f12/`。
- 修复懒加载引发的两处测试时序抖动（`tests/admin/admin-app.test.tsx` 审计日志行、`tests/web/v10-racing.test.tsx` 轨迹降级断言）；复跑全量 `pnpm test` 52 文件 551 passed / 0 failed / 0 skipped，`pnpm typecheck` 退出 0。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关；未 push。


## 2026-12-30 · Agent 02 M4 V1.0 第一批前端（M4-F07 部分：哈希赛车 + 每日哈希解谜，未部署）

- 哈希赛车：web `FEATURE_KEYS` 增加 `v10.games.racing`/`v10.games.puzzle`，`hash-racing` 映射 `v10.games.racing`（大厅与游戏页 flag+模块双开关）；游戏页新增 5 条赛道选项，结果后请求 `GET /api/games/racing/rounds/:id/trace` 渲染逐帧轨迹进度条与冠军/排名/最终分数，低端设备（`hardwareConcurrency<=2`）或 `prefers-reduced-motion` 自动降级为静态 CSS 进度条；提供复算/验证链接，验证页同步展示轨迹。
- 每日哈希解谜：新增 `/puzzles` 页面（受 `v10.games.puzzle` 门禁，flag 关零业务请求），展示 `GET /api/puzzles/today` 的题面、公开参数、奖励与剩余次数（不展示答案/哈希），严格 `{ answer }` 提交 `POST /api/puzzles/:id/submit` 并刷新积分、防双击、处理错答/用尽/已解出/限流/不存在错误；「我的」入口按 flag 显隐。
- 中英 zh/en 新增 `games.racing.*` 与 `puzzles.*` 全部键并保持对齐，禁词扫描 0 命中。
- 验证：新增 `tests/web/v10-racing.test.tsx`（6 项）与 `tests/web/v10-puzzle.test.tsx`（9 项），定向 15 passed；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 52 文件 551 passed / 0 failed / 0 skipped（含同工作区另一 chat 未提交的 M4-B14 对战改动）；`pnpm typecheck` 退出 0；web 构建到 `/tmp` 成功且线上 `dist` 未变。证据见 `docs/evidence/m4-f07/verification.md`。未改后端逻辑/迁移；未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关；未 push；好友对战页待 M4-B14 后端。

## 2026-12-30 · Agent 01 M4 V1.0 第二批后端（M4-B14 好友对战，未部署）

- 迁移 `0014_v10_duel.sql`：新建 `duel_matches`（waiting/ready/revealed/expired/cancelled，24h TTL）、种子/结果/终态固化触发器，种子 flag `v10.games.duel` 默认 false；未对 `.pglite` 执行。
- 引擎/接口：`deriveDuelRolls` 纯函数（`creatorSeed:opponentSeed:0` / 反向，高分胜、平分 draw）；`POST /api/duels`、`GET /api/duels/me`、`GET /api/duels/:id`、`POST /api/duels/:code/join`、`POST /api/duels/:code/reveal`、`POST /api/duels/:code/cancel`（统一 `requireUser` + `v10.games.duel` 门禁）。禁自战 400 `DUEL_SELF_NOT_ALLOWED`；并发加入仅 1 人成功（`FOR UPDATE`），其余 409 `DUEL_FULL`；揭示前不泄 `serverSeed`/seed，揭示后返回可独立复算字段与 `verification`；固定参与奖励双方各 +1 HP / +2 XP（幂等账本，无 HP 扣除或输赢转移）；同对手每日上限 3 局；取消仅创建者（waiting/ready）；超时自动 `expired` 且不发奖；`duel_invite` 通知尊重 `notify_opt_in`。
- 验证：新增 `tests/v10-duel.test.ts` 9 项，定向 2 文件 22 passed（duel 9 + features 13）；全量测试与 typecheck 结果见 `docs/evidence/m4-b14/`（本批新增 9 项）；4010 + `artifacts/tmp-pglite-v10b14` 独立 HTTP 冒烟 22 项通过并已停临时进程。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关，未 push。M4-F08 前端由另一 chat 并行进行中；M4-B15..B20、M4-A04 未做。

## 2026-12-30 · Agent 01 M4 V1.0 第一批后端（M4-B13，未部署）

- 接手同一工作区上一 agent 未提交的 V1.0 草稿（未回退）：补齐 `hash-racing` 校验/轨迹复算、实现每日哈希解谜完整 API 与管理端出题/启停，同步错误码与中英文案，修正 0013 尝试记录约束以只存答案哈希。
- 迁移 `database/migrations/0013_v10_social_factory.sql`：追加 `hash-racing` 模块（默认 `enabled=false`）与规则快照 v1，新建 `puzzle_definitions` / `user_puzzle_attempts`（答案只存哈希；每人每题唯一 attempt_no 与仅 1 条 solved 索引），种子 `v10.games.racing` / `v10.games.puzzle` 默认关闭。未对 `.pglite` 执行，未碰线上 4000。
- 接口：`GET /api/games/racing/rounds/:id/trace`（flag 门禁）；`GET /api/puzzles/today`、`POST /api/puzzles/:id/submit`、`GET/POST /api/admin/puzzles`、`PATCH /api/admin/puzzles/:id`（`v10.games.puzzle` 门禁、viewer 写先审计再 403）。解谜固定 3 HP/8 XP、幂等账本 `puzzle:<id>:HP|XP`；用尽 `PUZZLE_ATTEMPTS_EXHAUSTED`(409)、已解出 `PUZZLE_ALREADY_SOLVED`(409)。
- 验证：新增 `tests/v10-racing.test.ts`（10 项）与 `tests/v10-puzzle.test.ts`（8 项），定向 2 文件 18 passed；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 49 文件 527 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0；4010 + `artifacts/tmp-pglite-v10b13` 独立 HTTP 冒烟 25 项通过并已停止临时进程。证据见 `docs/evidence/m4-b13/`。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关，未 push。M4-F07/F08、M4-B14..B18、M4-A04 未做。

## 2026-12-30 · 复核 M4-F01/F02 前端交付并补证据

- 确认 M4-F01/F02 已在 `10d850a`（web `FeatureFlagsProvider`/`useFeatureFlags` + 三款新游戏双开关门禁）、`d946f98`（admin 功能开关页）、`5f4c418`（文档）交付，本次未重复实现、未改业务代码。
- 复核实跑：定向 `tests/web/features.test.tsx` + `tests/web/games-v04.test.tsx` + `tests/admin/features.test.tsx` 3 文件 31 passed；相关前后端 7 文件 90 passed；禁词扫描 0 命中；web/admin 构建到 `/tmp` 成功，线上 `dist` 时间戳未变（2026-12-29 22:20）。
- 随后按用户指令修复该 V1.0 未提交改动引出的前端/测试同步问题（未改其后端实现）：web/admin 补 `PUZZLE_NOT_FOUND`/`PUZZLE_ALREADY_SOLVED` 文案，admin `game-i18n` 补 `hash-racing` 名称（修复 `GamesPage.tsx` 4 条类型错误），`tests/features-api.test.ts` 同步 flags 13→15、迁移 13→14、规则种子 6→7，`tests/games-api.test.ts` 补 `hash-racing` 禁用模块。复跑全量 `pnpm test` 47 文件 509 passed / 0 failed / 0 skipped，`pnpm typecheck` 退出 0。证据见 `docs/evidence/m4-f01-f02/`。

## 2026-12-29 22:22 · Agent 02 部署 V0.5 前端到内测站（4000 + 独立 PGlite 独库 `.pglite`）（4000 + 独立 PGlite 独库 `.pglite`）

- 用户确认“网站自己搞定 / 部署内测站（4000）”。为避免把同一工作区另一 chat 未提交的 V1.0（M4-B13）文件带进线上，使用 `git archive 3df3768` 生成干净快照 `.runtime/deploy-v05-3df3768`（仅含已提交 main；快照内 `node_modules` 链接主仓 store、各 workspace 包指向快照自身已提交源码；`.env` 仅符号链接主仓 `.env` 未改），在快照内构建 web/admin 并由快照目录启动 API。另一 chat 的 8 个未提交文件保持原样未动。
- 备份：停 4000 API（原 listener pid 88873）→ `.runtime/backups/pglite-pre-v05-front-20261229-222047.tar.gz`（5.0M，tar 校验可读）与 `.runtime/backups/dist-pre-v05-front-20261229-222047.tar.gz`（334K，含旧 web/admin dist）。
- 迁移：用快照 CLI 对 `.pglite` 执行 `PGLITE_DIR="$PWD/.pglite" tsx database/src/cli.ts` → `applied: 0012_v05_crm_ops.sql (driver=pglite)`；再次执行 `up to date (driver=pglite)`（幂等）；快照迁移目录只含 `0000`–`0012`，**未应用 0013**。
- 前端产物：构建到快照后同步到 `apps/web/dist`（`index-Bwv4voo_.js` / `index-DTTJTIb-.css` / `GamesPage-MfWWI7Sg.js`）与 `apps/admin/dist`（`index-srBAVjH_.js` / `index-DZpJEvP4.css`）；旧 dist 备份于上方 tar。
- 重启 API：从快照 `apps/api` 启动（新 listener pid 91347，wrapper 91340；`.runtime/api.pid` 已更新；命令带 `PGLITE_DIR=<主仓>/.pglite` 与 `TEST_RESULTS_PATH=<主仓>/artifacts/vitest-results.json`，其余配置来自未改的 `.env` 符号链接）。验证：`/api/health` 200、`/api/status` 显示 `database.healthy=true`、`telegram.connected=true`（@hashtoy_bot，bot 进程未动）；`/` 200 返回新 `index-Bwv4voo_.js`、`/admin/` 200 返回新 `index-srBAVjH_.js`、匿名 `/api/features` 401；管理员登录 200、`/api/admin/dashboard` 与部署前一致（totalUsers 4 / activeUsers 4 / banned 0 / boundInvites 2）；`/api/admin/features` 共 13 个 flag，原有 9 个已开启（6 个 `v04.*` + 3 个 `v05.growth_*`）保持不变，新增 `v05.crm` / `v05.analytics` / `v05.campaigns` / `v05.feedback` 均为 `enabled=false`（未开任何线上新开关）；上述 4 个新业务管理接口均返回 `403 FEATURE_DISABLED`，确认路由已加载且门禁生效。
- 公网隧道：未触碰 cloudflared（另一 chat 21:51 启动的 pid 70862 仍在，新 quick tunnel 域名 `gardening-nail-fighters-specification.trycloudflare.com` 与 `.env` 旧 `WEBAPP_URL`/bot 的旧域名均不可达，属另一 chat 在 `PROGRESS` 已记录的 Cloudflare quick tunnel 故障，需另行处理/等待域名）。本地内测入口 `http://127.0.0.1:4000` 正常。
- 注意：当前 API 进程 cwd 为快照 `.runtime/deploy-v05-3df3768/apps/api`，**勿删除该快照目录**；在另一 chat 未提交的 V1.0 文件处理完之前，不要在主仓直接 `pnpm start:api`（会加载其未提交 API 代码并自动迁移 0013）。回滚：停 API → `tar -xzf` 还原 dist 备份 → 还原 `.pglite` 备份（或保留 0012 表）→ 用处理后的主仓代码重启。

## 2026-12-29 20:50 · V0.5 增长三个开关在内测环境开启

- 线上 4000 API 已含 V0.5 增长代码（`POST /api/events`、`GET /api/admin/analytics/funnel` 匿名均 401 而非 404），线上 `apps/web/dist` 也已是含 G05 前端（分享带 `--dm`、邀请横幅）的构建；但三个 `v05.growth_*` 开关仍是 `false`。**在 attribution 关闭时，线上新分享链接 `startapp=<邀请码>--dm` 会被服务端判为无效邀请码并静默忽略**（绑定丢失），因此这次开启也同时修复了该回归。
- 用新增运维脚本 `scripts/v05-growth-toggle.ts`（走线上管理 API，不直接写库）开启三个开关：`v05.growth_attribution` / `v05.growth_rewards` / `v05.growth_funnel`，三次 PATCH 均 200，`GET /api/admin/features` 复核三个均为 `enabled=true`。
- 只读自检：管理员 token 调 `GET /api/admin/analytics/funnel` 返回 200，默认最近 7 天（2026-12-23 ~ 2026-12-29），五个窗口均为 0（此前开关关闭、无埋点，属真实值）。证据见 `docs/evidence/v05-growth/live-enable.txt`。
- 未重启 API（现场工作区有另一窗口未提交的 V1.0 代码与 `0013` 迁移，重启会被一起迁入线上库）、未改 `.env`、未动 bot。
- **公网隧道仍在故障**：原域名 `harrison-perl-knowledgestorm-bracelet.trycloudflare.com` 在 Cloudflare 侧已失效（日志 `Unauthorized: Tunnel not found`，1.1.1.1 查为 NXDOMAIN）。按手册重启 3 次（`improvement-similar-neon-important` / `authorization-pearl-routers-interesting` / `fixes-essentially-erik-livestock`），cloudflared 每次都显示 `Registered tunnel connection` 且 precheck healthy，但新域名在 1.1.1.1 / 8.8.8.8 上均为 NXDOMAIN、边缘返回 530。期间本机网络有两次 DNS 超时（`lookup region1.v2.argotunnel.com: i/o timeout`）。当前公网入口不可用，`.env` 的 `WEBAPP_URL` 未改（仍指旧域名）。

## 2026-12-29 · Agent 02 M4 V0.5 前端 F05–F06（未部署）

- M4-F05 后台：新增「用户标签」页（`GET/POST/DELETE /api/admin/tags`，删除二次确认显示解除关联数）；用户列表在 `v05.crm` 开启时加载标签下拉并按 `tag`/`level` 筛选、展示 `level` 与 `tags` 列；用户详情新增标签分配（`PUT /api/admin/users/:id/tags` 覆盖式保存）与备注（`GET/POST /api/admin/users/:id/notes`，隐私提示「请勿填写证件号/手机号等敏感信息」、纯文本渲染）；新增「运营统计」页（`GET /api/admin/analytics/overview` + `/channels`、时间范围前端预校验 ≤90 天超限/倒置不发请求、标注 Asia/Phnom_Penh（UTC+7）、空库 0/空态、全部真实聚合数字）。
- M4-F05 通用：新增 `AdminFeatureFlagsContext` 读取 `/api/admin/features`，后台导航按 `v05.crm`/`v05.analytics`/`v05.campaigns`/`v05.feedback` 隐藏入口；页面级门禁关时只显示未开启且不发业务请求；viewer 只读不渲染写控件且不发写请求；admin API 客户端 `HttpMethod` 增加 `PUT`。
- M4-F06 Mini App：新增活动页（`GET /api/campaigns` 卡片、进行中/未开始/已结束状态、固定 HP/XP/装饰白名单奖励、`POST /api/campaigns/:code/join` 防双击与 409/403 处理、空态、flag 关不渲染不发请求）与反馈页（`POST /api/feedback` 纯文本 1–2000 校验与防重复提交、429 文案、`GET /api/feedback/me` 历史与回复、XSS 纯文本渲染）；「我的」更多功能入口按 `v05.campaigns`/`v05.feedback` 显示；web `FEATURE_KEYS` 补入 `v05.*` key 并新增 zh/en `campaigns`/`feedback` 文案（key 完全对齐、无禁词）。
- M4-F06 后台：新增「活动管理」页（列表真实参与/领取计数，新建/编辑/启停二次确认，时间按 Asia/Phnom_Penh UTC+7 输入转 UTC，奖励仅固定 HP/XP 与 `/api/admin/cosmetics` 白名单下拉）；「消息派发」页（模板列表与创建、合并模板/目标等级筛选、通过 `GET /api/admin/users?status=active&minLevel=&maxLevel=` 预览真实受众 total 后弹窗二次确认、展示 `notify_opt_in` 跳过说明与单批 5000 说明、同一 `idempotencyKey` 失败重试复用/成功后轮换、409 冲突提示）；「反馈处理」页（状态筛选/分页/详情、回复 `PATCH /api/admin/feedback/:id` 并提示写入 `support_reply` 站内通知、状态更新、纯文本防 XSS、viewer 只读）。
- 验证：新增 7 个测试文件 52 项全部通过；既有前端 9 文件 117 项回归通过；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 47 文件 509 项 504 passed / 5 failed（5 项失败全部来自同工作区另一 chat 未提交的 V1.0 改动，非本次文件，详见 `docs/evidence/m4-f05-f06/verification.md`）；`web` typecheck 退出 0，admin/根 tsc 仅剩另一 chat `GamesPage.tsx` 的 `hash-racing` 4 条错误；4010 + `artifacts/tmp-pglite-v05-front` 独立 HTTP 契约冒烟 57 项、真实 Chrome 冒烟 29 项（390×844 无横向溢出）均通过；web/admin 构建到 `/tmp` 成功且 `diff -r` 确认线上 dist 未变。未改 apps/api、database、packages 后端逻辑；未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关；未 push；M4-A03 未做。

## 2026-12-29 · Agent 01 M4 V0.5 第二批后端 B11–B12（未部署）

- M4-B11 活动：新增 `services/campaigns.ts` + `routes/campaigns.ts`。用户 `GET /api/campaigns`（仅 enabled，状态按 `starts_at/ends_at` 实时算 `upcoming|active|ended`）与 `POST /api/campaigns/:code/join`（校验活动状态与参与唯一性，事务内锁用户行、发固定 HP/XP/内置装饰并写幂等账本 `campaign:<code>:HP|XP`、装饰入 `user_cosmetics`）；管理端 `GET/POST /api/admin/campaigns`、`PATCH /api/admin/campaigns/:code`（strict 拒绝现金/赔率等字段，校验时间窗/非负奖励/存在装饰键，写 `admin.campaign.created/updated`）。
- M4-B11 消息自动化：`GET/POST /api/admin/notifications/templates`、`POST /api/admin/notifications/dispatch`，统一受 `v05.campaigns` 门禁；模板筛选仅等级范围；派发先占位 `message_dispatches.idempotency_key` 唯一索引，仅向 `notify_opt_in=true` 且匹配等级的在册活跃用户写 `notifications.type='campaign_notice'`（每批 1000、单批上限 5000），返回真实 `total/enqueuedCount/skippedCount`，重复 key `409 IDEMPOTENCY_CONFLICT`。
- M4-B12 反馈：新增 `services/feedback.ts` + `routes/feedback.ts`，受 `v05.feedback` 门禁；`POST /api/feedback`（纯文本 1–2000、库内近 1 小时计数限频 5 条/小时 → 429）、`GET /api/feedback/me`（仅本人含回复）、管理端 `GET /api/admin/feedback`（状态筛选/分页/`userDisplayName`，不含 `telegramId`）与 `PATCH /api/admin/feedback/:id`（回复写 `feedback_replies`、置 `replied`、写 `support_reply` 站内通知，审计不复制正文）。
- 共享类型新增 API_PATHS、活动/消息/反馈 DTO 与 6 个错误码；admin/web 中英文案与审计动作标签同步；`app.ts` 注册新路由。`viewer` 只读，写先持久审计 `admin.campaign.write_denied` / `admin.notification.write_denied` / `admin.feedback.write_denied` 再 403。
- 验证：新增 `tests/v05-campaigns.test.ts`（7 项）与 `tests/v05-feedback.test.ts`（7 项）定向 14 passed；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 40 文件 457 passed / 0 failed / 0 skipped；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；证据见 `docs/evidence/m4-b11-b12/`。未新增迁移/flag（复用 0012 与既有表）；未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与线上开关，未 push。M4-F05/F06 与 M4-A03 未做。

## 2026-12-29 · Agent 01 M4 V0.5 第一批后端 B08–B10（未部署）

- 新增幂等迁移 `database/migrations/0012_v05_crm_ops.sql`：`user_tags`、`user_tag_links`、`user_notes`、`campaigns`、`campaign_participations`、`message_templates`、`message_dispatches`、`feedback_tickets`、`feedback_replies`、`daily_metrics_snapshots`；索引覆盖时间/用户筛选；无敏感隐私/支付列；种子 `v05.crm`、`v05.analytics`、`v05.campaigns`、`v05.feedback` 全部默认关闭。未回写 0000–0011，未对 `.pglite` 执行。
- 新增 CRM 管理 API（`services/crm.ts` + `routes/admin-crm.ts`，受 `v05.crm` 门禁）：标签 CRUD、`PUT /api/admin/users/:id/tags` 覆盖式分配、备注纯文本读写、用户列表 `?tag=&level=&minLevel=&maxLevel=&status=` 与详情 `tags/notes` 兼容追加；全部管理员可读，写仅 `super_admin`/`operator`，`viewer` 403 并持久审计 `admin.crm.write_denied`；写审计 `admin.tag.created/deleted`、`admin.user.tags_updated`、`admin.user.note_added`（不复制备注正文）。
- 新增分析 API（`services/analytics.ts` + `routes/admin-analytics.ts`，受 `v05.analytics` 门禁）：`GET /api/admin/analytics/channels`（粗渠道 `invite_bindings.channel` + `unattributed` 按日系列/漏斗/D1·D7 留存）与 `GET /api/admin/analytics/overview`（DAU/WAU/留存/游戏局数/任务领取/HP 通胀比）；复用 `resolveFunnelRange` 强制 ≤90 天、UTC+7 自然日标注 `Asia/Phnom_Penh` / `utcOffsetMinutes: 420`；空库 0/[]；与原始 SQL 逐项对账误差 0。
- 共享类型/DTO/错误码（`TAG_NOT_FOUND`、`TAG_ALREADY_EXISTS`）、admin/web 中英文案与审计标签同步；CORS 允许 `PUT`；`features-api` 迁移计数 13 / flag 13 与 admin 测试夹具随新契约更新。
- 验证：新增 `tests/v05-crm.test.ts`（9 项）与 `tests/v05-analytics.test.ts`（8 项）；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 38 文件 443 passed / 0 failed / 0 skipped（基线 426 + 新 17）；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；4010 + `artifacts/tmp-pglite-v05b` 隔离 HTTP 冒烟通过（13 flags、默认关闭 403、开启后标签/备注/筛选/分析空库与 90 天校验）并已停止临时 API；证据见 `docs/evidence/m4-b08-b10/`。
- 未触碰线上 4000、`.env`、`.pglite`、`dist`、bot、隧道与任何线上开关；未 push。M4-B11/B12 API、M4-F05/F06、M4-A03 未做。

## 2026-12-29 18:38 · v04.rewards 经创始人确认后批准并启用

- 创始人确认可启用后按 `V04_ROLLOUT.md` §6.3 两步操作：先 `POST /api/admin/features/v04.rewards/approve`（200，`approvedAt=2026-12-29T11:38:20.949Z`，批准后开关仍为关闭），再 `PATCH /api/admin/features/v04.rewards {"enabled":true}`（200，`enabled=true`）。
- 复核：9 个 flag 中 `v04.achievements`、`v04.cosmetics`、`v04.hash_color`、`v04.lucky_wheel`、`v04.hash_flip`、`v04.rewards` 为启用；3 个 `v05.*` 保持关闭。6 个游戏模块 `parity`、`high-low`、`lucky-number`、`hash-color`、`lucky-wheel`、`hash-flip` 全部启用。
- 冒烟：管理员 token 调 `/api/admin/features`、`/api/admin/games`、`/api/admin/achievements`、`/api/admin/cosmetics`、`/api/admin/rewards` 均 200；未登录 `/api/achievements`、`/api/cosmetics`、`/api/rewards` 均 401；本地 `127.0.0.1:4000/api/health` 200；公网 `--resolve` 至 `104.16.231.132` 的 `/` 200、`/admin/` 200、`/api/status` 200、`/api/features` 401；cloudflared pid 88081（http2）运行中。创始人手机已确认可看到并打开入口。未 push、未动 `.pglite`。

## 2026-12-29 18:16 · V0.4 内测隧道改用 HTTP/2（TCP 443）恢复公网入口

- 现象：`standard-coat-happiness-patrol.trycloudflare.com`（cloudflared 77061，QUIC）自 `11:07Z` 起反复 `Failed to dial a quic connection ... timeout` / `Register tunnel error`，公网复验 530。
- 诊断结论：非本机 API/出网全阻断；cloudflared 自带 precheck 显示 region1/region2 `UDP Connectivity PASS`、`TCP Connectivity PASS`、API reachable，但 `suggested_protocol=http2`，且 QUIC 隧道连接约 1–2 分钟即 `datagram manager error: no recent network activity` 后无法重新拨号，Cloudflare 侧随即返回 530。改用 `--protocol http2` 走 TCP 443 后 `Registered tunnel connection ... protocol=http2` 持续在线、请求正常；根因锁定为本机网络到 Cloudflare 边缘的 QUIC(UDP 443) 丢包/超时不稳定。`deploy/tunnel.sh` 已把默认协议改为 `http2`（可用 `TUNNEL_PROTOCOL=quic` 覆盖），并写入 DEPLOYMENT.md 与 V04_ROLLOUT.md §8。
- 处理：`deploy/tunnel.sh` 增加可选 `TUNNEL_PROTOCOL` 环境变量（传给 cloudflared `--protocol`，并将 URL 提取 grep 加 `-a` 避免二进制日志误判）；以 `TUNNEL_PROTOCOL=http2 deploy/tunnel.sh start` 重启，新进程 pid 88081，`--protocol http2`，新域名 `https://harrison-perl-knowledgestorm-bracelet.trycloudflare.com`；日志 `Registered tunnel connection ... protocol=http2`（11:11:13Z），precheck `SUGGESTED_PROTOCOL=http2`。
- 同步：`.env` 的 `WEBAPP_URL` 更新为新域名（其余未动）；按端口 4000 重启 API（新 pid 88873，`/api/health` 200）；重启 bot（日志 `connected as @hashtoy_bot`，Mini App URL 为新域名）；`setChatMenuButton` 更新并经 `getChatMenuButton` 读回一致。
- 公网复验（`--resolve harrison-perl-knowledgestorm-bracelet.trycloudflare.com:443:104.16.231.132`）连续 4 轮（18:14:51 / 18:15:04 / 18:15:16 / 18:15:46，跨度约 55 秒）及 18:34 追加复验：`/` 200、`/admin/` 200、`/api/status` 200、`/api/features` 401 全部通过；隧道返回新资产 `index-DKewEYMD.js` / `index-D2Cqdnoi.js`；`node deploy/check-live.mjs "https://<新域名>"` 13 项检查 0 失败（系统 DNS 亦正常）。运行约 24 分钟内日志有 1 次 `connection with edge closed`（11:32:29Z）与 1 次 DNS resolver 刷新超时，HTTP/2 均在约 8 秒内自动重连回 `Registered tunnel connection ... protocol=http2`（11:32:38Z），期间复验仍 200；本机网络整体有间歇抖动，但 HTTP/2 可自愈，未再出现 QUIC 那种长时间 `failed to dial` 掉线。本地 `127.0.0.1:4000` 健康；`v04.rewards` 与 3 个 `v05.*` 仍关闭。

## 2026-12-29 18:05 · V0.4 内测隧道恢复与公网复验（创始人授权）

- 按 `V04_ROLLOUT.md` §8 重启 cloudflared（旧 pid 2581 自 `06:58:30Z` 起 `Unauthorized: Tunnel not found`）：`deploy/tunnel.sh` 起新进程 pid 77061，新临时域名 `https://standard-coat-happiness-patrol.trycloudflare.com`，日志确认 `Registered tunnel connection`。
- 同步 `.env`：仅更新 `WEBAPP_URL` 为新域名（`CORS_ORIGINS` 无 trycloudflare 域名，未改；其余 `.env` 内容未动、未打印）；按端口 4000 重启 API（旧 pid 71252 → 新 pid 78786，`/api/health` 200、启动日志 0 错误）；重启 bot（新 pid 79168 等，日志 `[bot] connected as @hashtoy_bot (Mini App: https://standard-coat-happiness-patrol.trycloudflare.com)`）。
- Bot 菜单按钮：`setChatMenuButton` 设置 `https://standard-coat-happiness-patrol.trycloudflare.com/` 后 `getChatMenuButton` 读回一致；BotFather 里的 Main Mini App 地址仍需创始人在 Telegram 内手动同步。
- 公网复验（`--resolve standard-coat-happiness-patrol.trycloudflare.com:443:104.16.231.132`）：`/` 200（引用 `assets/index-DKewEYMD.js`、`assets/index-Cg5irUJv.css`）、`/admin/` 200（引用 `assets/index-D2Cqdnoi.js`、`assets/index-C7hKdlf.css`）、`/api/status` 200（tests 426/426、telegram connected、database healthy）、`/api/features` 401；未登录 `/api/achievements`、`/api/cosmetics`、`/api/rewards` 均 401。本地 `127.0.0.1:4000` 健康、监听正常。
- 开关与模块状态重启后复核不变：`v04.achievements`、`v04.cosmetics`、`v04.hash_color`、`v04.lucky_wheel`、`v04.hash_flip` 及对应 3 个新模块启用；`v04.rewards`、3 个 `v05.*` 保持关闭；未 push、未动 `.pglite`。

## 2026-12-29 17:52 · V0.4 内测环境上线（前端重建 + 重启 API + 开关开启）

- 范围：本机内测环境 `127.0.0.1:4000` + PGlite `.pglite`（已迁移至 `0011`）；未 push，未改 `.env`，未停/未重启 bot（pid 38081）与 cloudflared（pid 2581），未删除测试。
- 停 API（仅按端口 4000 定位 pid 50742）并确认端口释放；备份 `.pglite` 到 `.runtime/backups/pglite-pre-v04-1747`（40M）。
- 构建：`pnpm_config_verify_deps_before_run=false pnpm build` 成功。新 dist：web `index-DKewEYMD.js`（562.0 kB，旧 `index-CnP9E1Jz.js`）、`index-Cg5irUJv.css`、`GamesPage-DFOyRo-y.js`；admin `index-D2Cqdnoi.js`（494.6 kB，旧 `index-BsouCH0r.js`）、`index-C7hKdlf.css`。新包内含成就/装饰/兑换页面与 `hash-color`/`lucky-wheel`/`hash-flip`（构建另有 >500 kB warning，非失败）。
- 重启 API：`pnpm start:api` 新 pid 71252 监听 `127.0.0.1:4000`；启动日志无迁移执行、无报错；`/api/health` 200，`/api/status` tests 426/426、telegram connected、database healthy。
- 静态入口：`/` 引用 `assets/index-DKewEYMD.js`、`/admin/` 引用 `assets/index-D2Cqdnoi.js`，本地全部 200。功能开关开启结果（经管理员 API，先 flag 后模块）：`v04.hash_color`+`hash-color`、`v04.lucky_wheel`+`lucky-wheel`、`v04.hash_flip`+`hash-flip`、`v04.achievements`、`v04.cosmetics` 均 `enabled=true`；`v04.rewards` 保持关闭（`requiresApproval=true`，未批准未启用，等创始人单独确认后再批）；3 个 `v05.*` 保持关闭。模块 `parity`/`high-low`/`lucky-number` 保持启用。
- 冒烟：管理员 token 调 `/api/admin/features`、`/api/admin/games`、`/api/admin/achievements`、`/api/admin/cosmetics`、`/api/admin/rewards` 均 200；未登录 `/api/achievements`、`/api/cosmetics`、`/api/rewards` 均 401；`/api/admin/features` 9 行、`/api/admin/games` 6 行符合预期。
- ⚠️ 隧道遗留：cloudflared pid 2581 进程仍在，但日志自 `2026-12-29T06:58:30Z` 起持续 `Unauthorized: Tunnel not found`（最后一次 Registered 为 `06:45:04Z`），经 `--resolve verbal-pollution-ripe-tri.trycloudflare.com:443:104.16.231.132` 访问 `/`、`/admin/`、`/api/status`、`/api/features` 均 530（Cloudflare "Origin DNS error"）。属上线前已存在的隧道失效（quick tunnel 过期/被回收）；因本次禁止停 cloudflared 且不动 `.env`，未重启隧道，需按 V04_ROLLOUT §8 重启隧道并同步更新 `.env`/bot 菜单按钮后复验公网入口。

## 2026-12-29 · M4-A02 V0.4 页面隔离验收（4010）

- 在隔离环境（4010 + `artifacts/tmp-pglite-v04b` + `/tmp/v04-web-dist` / `/tmp/v04-admin-dist` 临时构建）完成 V0.4 页面验收，**未改线上 dist、未开启线上 flag、未触碰 4000/.pglite**。
- 新增 `scripts/v04-acceptance-browser.ts`：真实 Chrome headless 78 项检查全过（flag 关闭态零业务请求/无导航入口、成就领取刷新 HP/XP、装饰白名单 SVG/未拥有限制、好友脱敏、非现金声明、二次确认取消零 POST、同 key 幂等重试、兑换记录、后台三页与 viewer 只读零写、深色 390×844 无溢出）；9 张截图与日志见 `docs/evidence/m4-a02/`。
- 独立复跑：全量 `pnpm test` 36 文件 426 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0；禁词扫描 `grep -rnE ... apps/web/src apps/admin/src` 0 命中；线上 dist 时间戳与 9 个 flag 保持未变。
- 未做：Telegram 真机抽检（A08 仍阻塞）、生产 PostgreSQL 并发复验、线上前端重建与开关开启（仍等通知）。

## 2026-12-29 · Agent 02 M4-F03/F04 前端第二批交付（未部署）

- M4-F03：新增 Mini App 成就页 `/achievements`（受 `v04.achievements` 控制；flag 关无导航入口且零业务请求），名称 `nameKey` 走 i18n、缺 key 回退 `name`，展示进度/阈值、HP/XP 奖励与未解锁/可领取/已领取状态；领取 `POST /api/achievements/:code/claim` 防双击，成功用响应 `points` 刷新顶部 HP/XP、广播 points 变更并重取成就列表刷新徽章，覆盖 5 类错误码文案。个人中心新增 `CosmeticsSection`（受 `v04.cosmetics` 控制，flag 关不渲染不发请求）：展示当前佩戴并支持从已拥有内置装饰中佩戴/卸下（`PATCH /api/me/cosmetics`，`null` 卸下），未拥有不可提交，`CosmeticIcon` 仅渲染 `COSMETIC_ASSET_KEYS` 白名单内联 SVG、不请求外部 URL。好友列表展示 `/api/invites` 返回的脱敏 `cosmetics` 键，不含 `telegramId`。中英 i18n 新增 `achievements` / `cosmetics` / `rewards` 对齐。
- M4-F04：新增 Mini App `/rewards` 与 `/rewards/history`（受 `v04.rewards` 控制；flag 关无入口零请求），显式标注「平台内非现金虚拟权益，不可交易/不可退换现金」，兑换前二次确认防双击，请求体严格 `{ idempotencyKey }`，网络重试复用同一 key 并按 `replayed` 处理，映射库存不足/限购/HP 不足/审批/关闭等错误；记录页分页加载更多。
- 后台新增成就管理、装饰管理、权益管理三页与导航路由：列表不受业务 flag 门禁；资产键仅白名单下拉；写操作（启停/创建/发放）仅 `super_admin`/`operator` 可见并经二次确认，`viewer` 只读零写请求；权益页含兑换记录筛选与分页；错误码沿用管理端映射。
- 真实实跑：定向 `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/web/achievements.test.tsx tests/web/cosmetics.test.tsx tests/web/rewards.test.tsx tests/admin/v04.test.tsx` 4 文件 43 passed；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 35 文件 421 passed / 0 failed / 0 skipped；`pnpm_config_verify_deps_before_run=false pnpm typecheck` 退出 0；证据见 `docs/evidence/m4-f03-f04/`。
- 未改 apps/api、database、packages/shared-types 后端逻辑与迁移 0000–0011；未装依赖/改 lockfile/.env/dist；未触碰线上 4000/bot/cloudflared/运行库；未部署、未 push。M4-A02 独立验收未做。

## 2026-12-29 · Agent 01 M4-B05/B06/B07 后端交付（未部署）

- M4-B05 成就：迁移 `0009_v04_achievements.sql`（`achievement_definitions` / `user_achievements` + 7 条种子）；`GET /api/achievements` 只读聚合真实事实（挑战数、邀请数、等级、HP 累计、Asia/Phnom_Penh 连续天数、去重游戏数），`POST /api/achievements/:code/claim` 事务行锁 + 账本幂等（`ach:<code>:HP/XP`）+ 徽章发放 + `achievement_unlocked` 通知；管理端 `GET/PATCH /api/admin/achievements` 含 RBAC 拒绝审计。受 `v04.achievements` 控制。
- M4-B06 装饰：迁移 `0010_v04_cosmetics.sql`（`cosmetic_items` / `user_cosmetics` + `users` 三个可空佩戴列 + 14 条内置白名单种子）；`GET /api/cosmetics`（别名 `/api/profile/cosmetics`）、`PATCH /api/me/cosmetics`（兼容 `avatar/frame/badge` 与旧 `avatarCode/frameCode/badgeCode`，拒绝外部 URL/未拥有）、管理端创建/启停/发放与审计；`/api/me` 与 `/api/invites` 返回脱敏佩戴键（flag 关全 null，不含 telegramId）。受 `v04.cosmetics` 控制。
- M4-B07 内部权益：迁移 `0011_v04_rewards.sql`（`reward_items` / 只追加 `reward_redemptions` + 4 条种子，DB CHECK 锁定 `cosmetic/title/event_pass`）；`GET /api/rewards`、`POST /api/rewards/:code/redeem`（幂等/限购/库存条件扣减/扣 HP 不动 XP/`reward_redeemed` 通知）、`GET /api/rewards/history`、管理端 CRUD 与兑换记录分页；`title/event_pass` 仅在兑换记录留凭据。受 `v04.rewards` 控制且必须批准。
- 真实实跑：定向 `pnpm_config_verify_deps_before_run=false pnpm vitest run tests/achievements-api.test.ts tests/cosmetics-api.test.ts tests/rewards-api.test.ts` 3 文件 30 passed（10+8+12）；全量 31 文件 378 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0；证据见 `docs/evidence/m4-b05-b07/`。
- 新增 shared-types DTO/错误码/16 条路径、web 与 admin 错误码字典、`lib/admin-write.ts` 管理写守卫与 `reward_redemptions_immutable` 错误映射；`tests/features-api.test.ts` 迁移数更新为 12 并重复执行 0009–0011。
- 未改 0000–0008、未装依赖/改 lockfile/.env/dist、未触碰 4000/bot/cloudflared/运行库；未部署、未 push。前端 M4-F03/F04 与独立验收未做。

## 2026-12-29 · Agent 02 M4-F01/F02 前端交付（未部署）

- M4-F01：新增 `FeatureFlagsProvider` + `useFeatureFlags()`，登录后读 `GET /api/features`；加载中、失败、缺失 key、未知 key 一律关闭，失败可重试；登出/换用户/401 重新登录都会清空旧 flags 并重取，未登录不发该请求。Provider 挂在登录门禁内，管理接口仍只走管理员 token。
- M4-F02：大厅三个新入口同时受 feature flag 与 `/api/games` 模块 `enabled` 控制——flag 关不渲染入口且不发该游戏业务请求，模块关显示不可用；新游戏页复用「承诺 → 挑战 → 结果 → 验证 → 分享」流程，选项按 code 映射（hash-color 4 色 / lucky-wheel 8 扇区 / hash-flip 正反），沿用 `commitmentHash` 与幂等 key 重试。
- 后台新增「功能开关」页：读取 `GET /api/admin/features` 真实列表（key、说明、开关、需批准、批准人、批准时间、更新时间，未批准明确标注）；operator/viewer 只读且不渲染写控件、不发写请求；super_admin 启用前二次确认（取消不请求、请求中防重复）、需批准项先 `POST .../approve` 再单独确认 PATCH 启用，成功后以 `{ feature }` 更新行，失败提示错误并重取列表。
- 中英 key 对齐（web `games` 新增 3 款玩法 + 14 个选项 key；admin 新增功能开关键）；`apps/web/src` 与 `apps/admin/src` 禁词扫描 0 命中。
- 测试新增 `tests/web/features.test.tsx`（12）、`tests/web/games-v04.test.tsx`（8）、`tests/admin/features.test.tsx`（11）；全量与 typecheck 实跑数字见提交说明。
- 未改 apps/api、database、packages 后端逻辑；未部署、未 push；未触碰 4000 线上服务、.env、.pglite；构建验证前备份 dist、验证后已还原并清理临时备份。

## 2026-12-29 · A08 已启动，前置条件阻塞

- 完成设备与测试配置预检：无可用 adb/devicectl 通道，USB 清单未识别移动设备；未发现独立测试 bot/M3 HTTPS 配置。真机执行 0 项，A08 标为 BLOCKED。
- 已备双端 T01–T12 验收表、完成条件和脱敏证据模板（A08_TELEGRAM_ACCEPTANCE）；待明确用户手动执行或真机接入方式及测试入口。
- 未用桌面或浏览器替代真机，未改线上服务、bot、隧道、配置、数据库或 dist。

## 2026-12-29 · A07 PostgreSQL 执行验证通过

- 按用户指令由 Agent 02 执行，使用已有 PostgreSQL 17.11 镜像、专用 55437/tmpfs 测试库与 4010 API；未触及线上数据/服务。
- 独立套件 17/17、153 次用例断言通过；默认回归 199/199、typecheck 通过。覆盖并发、幂等、回滚、日界/日限、权限审计、分页及全库账本对账。
- 新增可复跑脚本与隔离配置；自动清理容器，4010 关闭，两端 dist 未变化，无后端改动。A07 执行 PASS，待 Agent 03 复核；A08/A09 仍待办，详见 A07_POSTGRES_ACCEPTANCE。

## 2026-12-29 · 排定下一轮 M3 独立验收

- 已将 PostgreSQL 独立实例验证、Telegram iOS/Android 真机验收及汇总发布建议列为 A07–A09（TODO），按顺序执行，Agent 03 主验，Agent 01/02 分别协助。
- 已写明测试环境/设备前置条件、范围及真实证据要求；尚未执行，不包含线上迁移或部署授权。详见 TASKS 与 M3_ACCEPTANCE。

## 2026-12-29 · Agent 02 M3 前端交付

- 完成积分/等级/账本、新手/每日任务与签到；首页/我的入口、旧路由跳转、游戏结果任务引导。数字均取接口。
- 后台完成概览、账本过滤分页、积分调整确认及任务启停；viewer 只读，沿用后端审计接口。
- 全量 199/199（16 文件，原 179 保留，两个旧占位断言更新），新增 20 项；typecheck/build 通过，中英与全 src 禁词检查通过。
- 独立 4010 真实浏览器：签到 +2 HP/+10 XP、账本两条、后台 +3 HP 后 5 HP/10 XP、停用签到；390×844 无横向溢出。截图 artifacts/m3-front，浏览器宿主不可用后用 Playwright。
- 两端 dist 备份恢复，自己的临时 API 停止；未动 4000/bot/隧道/.env/线上库；无后端改动/新依赖，未部署/push/改版本号。
- Telegram 真机、生产 PostgreSQL 留给 Agent 03；构建仍有 >500 kB 提醒。交接详见 M3_ACCEPTANCE。

## 2026-12-29 04:35 · v0.2.0 M2 上线

- 创始人批准后完成 M2 上线：停止旧 API 并备份数据库，启动新版 API（自动迁移），公网 `/`、`/admin/`、`/api/status` 均 200，Mini App 已为 M2 版本（游戏大厅 + 哈希单双/哈希大小/幸运数字）。
- 版本号 0.1.0 → 0.2.0：根与 `apps/api`、`apps/bot`、`apps/web`、`apps/admin`、`database`、`packages/shared-types` 的 `package.json`；`APP_VERSION='0.2.0'`、`CURRENT_STAGE='M2 / V0.2'`；相关测试断言同步。
- 全量测试 165/165 通过（12 文件，0 失败），`pnpm typecheck` 通过。
- 文档：TASKS R05→DONE，CHANGELOG 置顶 0.2.0，DECISIONS 新增 D-29，PROJECT_MASTER 版本与阶段更新。未 push。

## 2026-12-29 · Agent 03 M2 前端独立验收

独立回归 165/165，12 文件，类型/构建通过；补 viewer 游戏写拒绝审计和承诺过期前端回归。结论有条件通过；分页并发一致性、verify false 集成与真机覆盖边界见 M2_ACCEPTANCE.md。构建产物已恢复，未部署。

## 2026-12-29 04:28 · Agent 02 M2 前端交付

- 提交 29aa567：大厅、三款共享挑战、真实成绩卡/历史/验证、后台模块启停与记录；底部四导航保留，旧 games 占位入口跳转。
- 提交 5d4a9d9：新增 16 项测试；原 148 项保留（仅更新过时的 games 占位断言）。全量 165 passed / 0 failed / 0 skipped，12 文件；typecheck/build 退出 0。
- 4010 + artifacts/tmp-pglite-m2-front 独立验证：三款真实挑战/校验、后台启停确认/英文切换；390×844 深色与 1440×900 后台无溢出、无框架遮罩、页面错误 0。
- 两端 dist 构建前备份、构建后恢复；最终新产物保留 /tmp/hash-play-m2-build。仅重启自己的 4010 以登记新资源，结束后已停止；未动 4000、bot、隧道、.env 或既有 .pglite。
- 无后端源码改动、新依赖或付费调用；未 push。主包 510.31 kB 仍有 Vite >500 kB 提醒，构建成功；游戏路由独立 chunk 6.96 kB。
- 交付与 Agent 03 检查清单见 M2_ACCEPTANCE。真实 Telegram 客户端二次验收与正式部署未执行。

## 2026-12-29 04:12 · 创始人确认使用 Cloudflare 免费入口发布

- 创始人明确“就是这个”，授权沿用当前免费隧道入口提供访问；未新增托管平台或费用。
- 复核公网 `/`、`/admin/`、`/api/health`、`/api/status` 均 HTTP 200；健康正常、PGlite healthy=true、机器人 connected=true / live。
- 保留现有运行实例与数据，未重启 API/bot/隧道；当前未提交的游戏开发改动属于其他并行工作，不构建、不部署、不纳入本次提交。
- 这是现有 V0.1 免费临时入口的发布确认；域名重启会变、本机须持续运行。正式域名/PostgreSQL/Token 轮换与生产加固未执行，仍保留待办。

## 2026-12-29 04:04–04:08 · Agent 03 上线前验收批次

- 只读复核既有 API/bot/隧道：3 真实用户、1 绑定；health ok，telegram live；归档脱敏 JSON 与日志 SHA256。未动运行进程或配置。
- `pnpm test` 8 文件 / 129 passed / 0 failed / 0 skipped（11.55s）；`pnpm typecheck` 通过。
- 实际秘密值扫描 33 文件与可达 git 历史无命中；.env 0600 且忽略；运行实例 dev auth 404；独立 production 强制开启开关仍 404。
- 许可证清点 328 条，含 MPL-2.0 两条；生产 audit 漏洞各级 0。
- 独立合成 PGlite 实际备份/恢复、随机端口 health 200，约 4.4M；未做真实用户库及整套停机回滚，R04 保留 TODO。
- 三路径各 20 次，0 错误；p95 分别 1.771 / 1.597 / 3.090ms。
- 提交验收与上线申请，等待创始人批准正式域名/HTTPS、生产 PostgreSQL、发布及 Token 重置。

## 2026-12-29 03:13 · Agent 02 前端批次完成（F01–F10 全部 DONE / PASS）
**完成**
- 两次提交收尾：`8f12ed5`（apps/web/index.html 内联 SVG favicon）、`c792d4a`（scripts/screenshots.mjs 真实 Chrome 截图脚本）
- 构建前端：`pnpm build` 成功，产出 `apps/web/dist` 与 `apps/admin/dist`
- 同源托管实测：Fastify 托管的 `/`（Mini App）与 `/admin/`（管理后台）HTML 及各自引用的 assets 全部 200，验证后已停掉 API 并确认 4000 端口释放
- 前端测试与类型检查全绿；`docs/TASKS.md` F01–F10 状态改为 DONE / PASS 并写入本次证据
- 文档更新：TASKS（F 状态 + 测试计数）、PROGRESS、CHANGELOG（0.1.0 前端条目）、DECISIONS（D-17 ~ D-20）、根 README（前端命令与真实测试数）

**实测证据**
- `pnpm build` → web：`dist/index.html 1.28 kB`、`dist/assets/index-B-kQojTh.css 44.95 kB`、`dist/assets/index-Be3MEdyS.js 503.39 kB`（2433 modules）；admin：`dist/index.html 0.53 kB`、`dist/assets/index-CFKV3En0.css 36.53 kB`、`dist/assets/index-Ca13gDBI.js 423.49 kB`（2394 modules）
- `HASH_PLAY_DEV_AUTH=1 PGLITE_DIR=artifacts/tmp-pglite pnpm start:api` → 日志 `HASH PLAY API ready`（database=pglite、devAuth=true）；`GET /api/health` 200
- `curl /` → 200（1285 bytes），引用 `/assets/index-Be3MEdyS.js`、`/assets/index-B-kQojTh.css` + 内联 SVG favicon；`curl /admin/` → 200（530 bytes），引用 `/admin/assets/index-Ca13gDBI.js`、`/admin/assets/index-CFKV3En0.css`
- 4 个 assets 全部 200：web js 503394 bytes / css 44956 bytes；admin js 423490 bytes / css 36534 bytes
- dev 登录探测（D-18）：`HASH_PLAY_DEV_AUTH=1` 实测 `POST /api/auth/dev`（空 body）→ 400（路由存在，dev 登录已开启），`GET /api/auth/dev` → 404；dev 登录卡片由前端 `probeDevAuth()` 决定
- 停止 API 后 `lsof -i :4000` 无输出，端口已释放
- `pnpm test` → Test Files 8 passed (8)，Tests 129 passed (129)，0 failed，Duration 34.05s；写 `artifacts/vitest-results.json` 与 `artifacts/test-summary.md`
- `pnpm typecheck` → 退出码 0，database / shared-types / apps/api / apps/bot / apps/admin / apps/web 全部 Done，0 条 `error TS`
- `docs/TASKS.md` 解析自检（`summarizeTasksFile`）：total 57、done 55、todo 2、blocked 0 —— 状态列格式未被破坏

**未完成 / 阻塞**
- 真机 Telegram 联调未做（`TELEGRAM_LIVE=1` 仍需隧道地址 + BotFather 设置 Mini App 地址，见 TASKS.md B20 / R01 / R02）
- 生产 PostgreSQL、正式域名与公网 HTTPS 验收：仍未做，需创始人批准（R03 / R04 / R05）

## 2026-12-29 02:10 · Agent 01 后端批次完成
**完成**
- workspace 骨架、shared-types、Drizzle schema + 迁移 SQL（含反作弊触发器）
- Fastify API 全部 V0.1 接口 + 同源静态托管（/、/admin、/api/*）
- grammY 机器人 @hashtoy_bot（无 token/TELEGRAM_LIVE=0 时优雅退出）
- 67 项自动化测试全绿（`pnpm test`），typecheck 全通过（`pnpm typecheck`）
- deploy/：docker-compose.yml、Caddyfile、.env.example、tunnel.sh、backup.sh、rollback.sh
- docs 15 份 + README.md
- 本地 `.env` 已生成（BOT_TOKEN 为 @hashtoy_bot，已 chmod 600、被 gitignore）；`BOT_USERNAME` 默认值统一改为 `hashtoy_bot`，原 @ycycc998_BOT 作废

**实测证据**
- `pnpm test` → Test Files 5 passed (5)，Tests 67 passed (67)，0 failed
- `pnpm typecheck` → database / shared-types / apps/api / apps/bot 全部 Done
- 实跑 `pnpm start:api` → `GET http://127.0.0.1:4000/api/status` 200（database.healthy=true, engine=pglite, telegram.connected=false, mode=standby）；`/api/health` 200；`/api/me` 无 token 401
- 实跑 `pnpm start:bot`（TELEGRAM_LIVE=0）→ 打印 `[bot] not started (TELEGRAM_LIVE_NOT_ENABLED)...` 后正常退出

**未完成 / 阻塞**
- 前端 apps/web、apps/admin：Agent 02 负责（10 项 TODO，见 TASKS.md）
- 真实 Telegram 联调（TELEGRAM_LIVE=1）：等待前端构建 + 隧道 + BotFather 设置 Mini App 地址
- 生产 PostgreSQL 与 Docker：本机 Docker 暂停，且需创始人批准

## 2026-12-29 02:05 · 决策变更
- 创始人批准 Cloudflare 免费隧道内测（cloudflared 2026.12.2），单域名同源；部署文档与脚本按此规划（见 DECISIONS.md D-08）。
- 创始人提供新机器人 @hashtoy_bot（id 9272022162）的 token 到本机 `.env`；代码默认 `BOT_USERNAME` 改为 `hashtoy_bot`。

## 2026-12-29 01:16 · M0 → M1
- 创始人确认 M0 只读审计通过，正式批准 M1（V0.1）开发；M0 结论为有条件 GO（Bot Token、Docker、公网 HTTPS 三项待定）。

## 2026-12-29 01:00 前 · M0
- 只读审计、范围与红线确认（见 PRODUCT_PRD.md）。本仓库此前为空仓库，无代码。

## 2026-12-29 · Agent 01 · M2 第一批后端

- 完成无 IO game-engine、单双/大小/幸运数字、5 张新表和增量迁移；事前承诺 → 原子揭示/轮换；历史/规则只追加。
- 新增用户大厅、承诺、play、历史、验证；后台真实统计/模块启停/历史分页/规则版本追加及审计；同用户行锁处理并发与幂等。
- 确认 auth 原有 `inviteBinding.rejected / INVITE_ALREADY_BOUND`，补 signed start_param 回归与前端交接说明。仅补齐现有前端错误码字典；游戏 UI/邀请 toast 由 Agent 02 后续接。
- 全量 165 passed / 0 failed / 0 skipped，12 文件；类型检查通过。首次全量曾因缺新错误码文案失败，已修复并全绿重跑；首次新测试类型辅助函数已修复。
- pnpm 依赖预检会尝试重建 node_modules，使用两个 CLI 配置参数跳过（详见 M2_ACCEPTANCE）；无新增第三方依赖，lockfile 已更新。
- 未触碰 `.env`、运行中 `.pglite` 或 4000 API/机器人/隧道；没有启动临时 API、没有 push、没有生产迁移/部署。

## 2026-12-29 · Agent 01 · M3 第一批后端

- 新增纯 TS 无 IO 包 `packages/point-engine`（等级阈值 L1–L10、余额非负、XP 只增、来源常量、`Asia/Phnom_Penh` 周期键与领取校验）。
- 新增 Drizzle schema 与幂等迁移 `database/migrations/0002_points.sql`（`point_accounts`、`point_ledger` 只追加触发器、`task_definitions` 含 5 条种子、`user_task_progress`）。
- 新增用户接口（`/api/points/me`、`/api/points/history`、`/api/tasks`、`/api/tasks/:code/claim`）与管理接口（`/api/admin/points/overview`、`/api/admin/points/ledger`、`/api/admin/points/adjust`、`/api/admin/tasks`、`/api/admin/tasks/:code`）；补齐 8 个错误码及中英文/管理端字典。
- 联动挑战完成（`play` 事务内推进任务并按日限 5 次发放固定 `game_complete` +1 HP/+2 XP）、邀请绑定与昵称设置；无提现/兑换/转赠/返佣接口。
- 验证：offline 更新 lockfile（0 下载，无新增第三方依赖）；`typecheck` 全 workspace 零错误；全量测试 179 passed / 0 failed（14 文件，既有 165 + 新增 14）；4010 + `artifacts/tmp-pglite-m3` 独立冒烟通过并清理。
- 未触碰 4000 API、`.pglite`、`.env`、`dist`、`@hashtoy_bot`、隧道；未 push、未部署、未迁移运行库。详情见 `docs/M3_ACCEPTANCE.md`。

## 2026-12-29 · Agent 01 M4 B01–B04 第一批后端

- 完成六个默认关闭 flags、super_admin 审批/更新、403 持久审计与用户精简视图；通知枚举/数据库约束扩为八种。
- 新增无依赖 achievement-engine（12 项单测）；扩展三款游戏及 0004 种子，事务内检查 flag，沿用跨六款每日五次固定积分。
- 全量 236/236（18 文件，原 199 保留，新增 37），typecheck 通过；4010 + artifacts/tmp-pglite-v04 实际 HTTP 冒烟 11 断言通过，临时 API/库已关闭。证据见 M4_V04_ACCEPTANCE 与 evidence/m4-b01-b04。
- 无新第三方依赖；前端仅补错误码及 GameCode 类型扩展所需名称字典，页面由 Agent 02 接手。不改 .env/.pglite/dist，不重启线上 API/Bot/隧道；未部署、未 push、未改版本号。M3 A08/A09 与 M4 后续业务/独立验收仍未完成。

## 2026-12-30 · Agent 01 · M4-B15 团队挑战 / 哈希闯关 / 探索宝箱后端（未部署）

- 迁移 `0015_v10_team_stages_chest.sql`（幂等）：团队/成员/挑战定义/进度/领取表、关卡定义/进度/只追加挑战记录表、宝箱池/承诺/只追加抽取记录表；`team_members_user_uq` 单人单队唯一索引、`user_stage_plays_immutable` / `user_chest_openings_immutable` 只追加触发器、`chest_pools_loot_guard` 概率表严格 100% 校验触发器；种子 2 项团队挑战、5 关闯关、2 个宝箱池、3 个默认关闭 flag（`v10.team_challenge` / `v10.hash_stages` / `v10.explore_chest`）。
- API：用户端 `POST/GET /api/teams*`（建队/加入/离开/我的团队队视角/挑战领取）、`GET /api/stages` + `POST /api/stages/:no/play|claim` + `GET /api/stages/plays/:id/verify`、`GET /api/chests` + `GET /api/chests/commitment` + `POST /api/chests/:code/open`；管理端 `GET/PATCH /api/admin/team-challenges*`、`/api/admin/stages*`、`/api/admin/chests*`（写审计，viewer 403 审计）。全部接口受对应 flag 门禁，默认关闭 403。
- 奖励仅固定平台内 HP/XP（团队/闯关/宝箱 HP·XP 幂等账本）与内置装饰（宝箱 cosmetic → `user_cosmetics`）；无付费开箱入口/字段、无投注/赔率/奖池/充值/提现/可交易字段；后台不能指定单次结果。
- 新增 11 个错误码（TEAM_*、STAGE_*、CHEST_*）并同步 web zh/en 与 admin 字典、admin 开关页 3 个名称；既有契约测试计数同步（flags 19、迁移 16）。
- 验证：定向 3 文件 21 passed；全量 `pnpm_config_verify_deps_before_run=false pnpm test` 55 文件 582 passed / 0 failed / 0 skipped；`pnpm typecheck` 退出 0；4010 + `artifacts/tmp-pglite-v10b15` 独立 HTTP 冒烟 23/23 通过并已停止临时进程。未触碰线上 4000、`.env`、`.pglite`、`dist`、bot 与隧道，未开启线上开关，未 push。

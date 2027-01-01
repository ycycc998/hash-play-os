# V1.1 上线申请书（呈创始人审批）

2027-01-01 · Agent 03（测试与交付工程师）提交 · 基线 `main @ 704da6c`（`58381cf` + 1 行测试稳定性最小修复） · 当前状态：**V1.1 开发完成并通过独立验收（未部署）；线上内测站仍为 V1.0 / schema 0020；上线与开启任何 `v11.*` 开关待您书面批准**

## 一、V1.1（M5）做了什么

在 V1.0 之上，V1.1 只用**完全免费**的赛季循环、真实数据榜单与 7 日连签，把既有玩法/积分/装饰/社交串成长期留存闭环：

- **免费赛季**（`v11.seasons`）：7 条固定任务模板（进度只读派生自真实事实表，不存冗余计数器）；14 天/赛季；后台草稿/校验/发布/结束（上限：任务 1–10、单任务 1–20 HP / 1–40 XP、时长 3–60 天、唯一 active 409）；赛季页 `/season`（倒计时、进度、领取防双击、空态/历史只读）。**单赛季全部奖励合计 ≤ 25 HP / 50 XP**，幂等键 + 用户行锁并发只发 1 次。
- **7 日连签**（`v11.streak`）：复用既有 `daily_signin/claim` 同事务推进；第 7 日（及每 7 日）额外 **+3 HP / +6 XP** 仅一次；断签重置、`longestStreak` 只增不减；首页 `Flame` 连签胶囊 + 7 日底部 Sheet。
- **真实榜单 + 隐私**（`v11.leaderboard`）：好友/团队周榜（UTC+7 周一 00:00）；分数仅统计真实入账 `XP`（`admin_adjust` 不计入）；Top50 + 我的真实排名；同分按最早入账、再 userId 升序；**默认 opt-in 关闭**（未开启者不出现在他人结果、本人始终可见自己）；响应零 `telegramId`/`username`；榜单无任何奖励；隐私开关即时生效；`/leaderboard` 页面与隐私引导开关。
- **今日精选**（`v11.featured`）：按 UTC+7 日期确定性轮换 `sha256("featured:<date>")`；当日首次完成精选玩法后置 +1 HP / +2 XP（每日 1 次，并发仅 1 次）；不改 `game-engine`、roll/命中/复算与既有结算日限；大厅与首页精选卡（无可用玩法整卡不渲染）。
- **收藏 / 通知偏好 / 工厂模板**（`v11.collection`、`v11.notify_prefs`、`v11.seasons`；`v10.factory` 下可选 `range_split_multi`）：收藏只读聚合（零交易/赠送入口）；通知 4 类偏好（`task/social/season` 可关、`system` 固定开启不可关，创建站内通知前过滤）；工厂新增白名单模板 `range_split_multi`（`.strict()` 校验、默认停用、仅 super_admin 发布）。
- **运维与质量**：`/api/dsh/status` 追加只读聚合 `v11.seasonsActive / seasonClaims24h / streakActiveUsers24h / leaderboardOptInCount`（零 PII/密钥）+ 慢查询日志（仅逻辑查询名/耗时）；`scripts/quality-gate.mjs` 一键质量门禁；`docs/evidence/m5-a0*/` 独立验收证据。
- **红线**：无真实资金/充值/提现/投注/赔率/返现/可交易奖励；无付费赛季/通行证；无广告/第三方 SDK；无假数据/机器人（空态为 0/空列表）；全部新能力默认关闭，关闭时后端 `403 FEATURE_DISABLED`、前端不渲染入口且不发业务请求。

## 二、测试与验收数字（独立复核，可复查）

| 项 | 结果 |
| --- | --- |
| 全量自动化测试 `pnpm test` | **88 文件 845 passed / 0 failed / 0 skipped**（修复前 171.90s；最小修复 `704da6c` 后 108.44s，均退出 0） |
| 类型检查 `pnpm typecheck` | 退出 0（全部 workspace + 根 `tsc --noEmit`） |
| 前端构建（隔离 `/tmp`） | web / admin 均成功；线上 `apps/*/dist` 未被覆盖（门禁哈希校验一致） |
| **M5-A01** 共用基础（PGlite + PostgreSQL 17.12 双库） | **PASS**：双库迁移 `0000..0022`（23 文件，含 `0021`）幂等 **18/18 × 2**；6 个 `v11.*` 默认 false；只追加触发器/CHECK/索引/默认值全通过；隔离 HTTP **45/45**（401/403、隐私默认 false、通知默认开且 system 不可关） |
| **M5-A02** 赛季 + 连签 | **PASS**：真实 HTTP **83/83**（并发领取 1×200/7×409；全 7 任务 **25 HP / 50 XP**；第 7 日额外 **3 HP / 6 XP** 仅一次、14 日 6 HP/12 XP；断签/跨日/跨周期/窗口边界；账本对账误差 0；flag 关既有签到不变）；Chrome 390×844 浅/深色 `/season` + 连签 Sheet，溢出 0/console error 0/禁词 0/对比度 ≥4.5 |
| **M5-A03** 榜单 + 今日精选 | **PASS**：真实 HTTP **47/47**（榜单与独立 SQL 对账误差 0、`admin_adjust` 不计、未 opt-in 不可见、并列规则、未知 scope 400、零敏感字段、隐私即时生效、Top50+me.rank；精选确定性/跨日/并发 1 次/无玩法 null/不改既有结算）；Chrome 390×844 浅/深色 `/leaderboard` + 精选卡 |
| **M5-A04** M5.3 | **PASS**：真实 HTTP **68/68**（viewer 零写 403+审计、operator 审计、唯一 active 409、上限/`.strict()` 17/17 400、工厂模板 16/16 400、收藏只读对账、通知分类过滤与 system 固定放行、XSS 纯文本）；Chrome 390×844 浅/深色 + 后台 1440 无溢出（全量浏览器 **166/166**） |
| **M5-A05** 全量交付 | **PASS**：全量回归（845/845）+ 双库 + 隔离 HTTP + Chrome（166/166）+ 禁词/隐私扫描 + DSH 复核 **10/10** + 质量门禁 **6/6** + 交付文档与上线申请书 |
| 禁词/隐私扫描 | web/admin 中文 10 禁词 **0 命中**；api 仅 `team-challenges.ts:45` 内部黑名单常量行；M5 响应零 `telegramId/username/serverSeed`；英文可见文案 0 命中（内部 key 名观察项 R-26） |
| 质量门禁 `node scripts/quality-gate.mjs` | 修复前 3 次 5/6（暴露 `NotificationPrefsSection` 加载态 testid 竞态，独立最小修复 `704da6c`）→ **修复后 6/6 PASS（138.2s，退出 0）**：typecheck / test（845 passed）/ build（线上 dist 未变）/ banned / migrate（23 迁移幂等）/ browser（116 断言）；剩余极端负载日程性观察见 R-27 |
| 独立验收报告 | `docs/M5_ACCEPTANCE.md`；证据 `docs/evidence/m5-a01/`～`m5-a05/` |

详细证据：`docs/M5_ACCEPTANCE.md`、`docs/evidence/m5-a01/`、`docs/evidence/m5-a02/`、`docs/evidence/m5-a03/`、`docs/evidence/m5-a04/`、`docs/evidence/m5-a05/`。

## 三、怎么开启（需批准后由 ALMA 按受控流程执行）

1. **备份**：按既有 OPS 流程备份线上 PGlite 与 `apps/{web,admin}/dist`（参考 `.runtime/backups/`），记录当前 commit 与 `git status`。
2. **部署代码**：干净工作区构建 web/admin（`VITE_*` 配置沿用现状），仅替换静态资源并重启 API；**不改 `.env`、不重签 bot、不动隧道**。
3. **迁移**：API 启动自动执行 `0021_v11_retention.sql`（只追加 6 张新表 + 索引 + 6 个 `v11.*` flag 默认 false + 示例赛季 draft）与 `0022_v11_factory_template.sql`（仅放宽工厂模板枚举）；**不修改任何既有表语义与数据**，可重复执行（已双库验证幂等）。若需手动执行：`pnpm --filter @hash-play/database migrate`（先停 API/备份，避免 PGlite 锁冲突）。
4. **逐项开启 6 个开关**（默认全部 `enabled=false`，`requires_approval=false`；通过后台功能开关页或 `PATCH /api/admin/features/:key` → `{"enabled":true}`），建议顺序与核对：
   - `v11.seasons` → `/season` 与后台 `/admin/seasons` 出现（需先在后台把示例赛季 `v11_s1_free` 调整为当前窗口并「发布」，或新建 14 天赛季）；
   - `v11.streak` → 首页连签胶囊与 7 日 Sheet 出现；
   - `v11.leaderboard` → `/leaderboard`、首页/「我的」入口与 `/api/me/privacy`；
   - `v11.featured` → 首页/大厅今日精选卡片；
   - `v11.collection` → 「我的」收藏入口与 `/collection`；
   - `v11.notify_prefs` → 「我的 → 通知设置」分类开关（`system` 固定开启）。
   - 可选：`v10.factory` 已在 V1.0 内测站开启；`range_split_multi` 作为后台工厂新模板无需额外开关，发布模块仍默认停用且不进大厅。
5. **发布后核对**：`/api/status`（schema 应为 `0021_v11_retention.sql` 或最新 `0022_v11_factory_template.sql`、flags 29、`v11.*` 按批准结果）、匿名接口仍 401、公网 `/api/health` 200、`/api/dsh/status`（若 `v10.dsh_status` 开启）出现 `v11` 四键、日志无 error/5xx。

> 未批准前不部署、不迁移线上库、不开启任何 `v11.*`（本次验收全部在隔离 4010 + 临时库完成，线上 4000 保持 V1.0 / schema 0020）。

## 四、已知风险（详见 `docs/RISKS.md`）

1. **V1.0 既有发布门禁仍未关闭**：Telegram 真机端到端验收缺失（**R-23，高·阻塞正式上线**）、Bot Token 曾在聊天暴露需重置（**R-04，高**）、无正式域名/托管/监控/生产 PostgreSQL（**R-13/R-17/R-18，高**）、回滚脚本限制（**R-19，中**）、PG17 高吞吐分接口延迟观察（**R-21，低**）、文档口径（**R-24，低**）。
2. **生产 flag 默认值（R-25，中）**：内测站 V1.0 的 23 个 flag 当前全开；V1.1 新增 6 个 `v11.*` 在迁移中**默认 false**，正式环境请保持默认关闭并按批准清单逐项开启，避免默认开放新功能。
3. **M5 观察项（低，不阻塞）**：R-26 英文内部标识符 `streak.bonus`/`streak-bonus-note` 含内部词（可见文案为「额外/extra」，0 命中）；R-27 `v11-notify-prefs` 竞态已由 `704da6c` 最小修复（1 行 testid，无用户可见变化），剩余既有前端限时查询（`web-app.test.tsx` 1s findBy、`static-hosting` 30s hook）仅在极端 CPU 争用下可能偶发超时（正常负载 845/845 通过，未改测试）；R-28 榜单 60s 短缓存下昵称变更最多延迟 60s（隐私开关即时清空缓存）。
4. **数值保守**：赛季 ≤25 HP/50 XP、连签额外每 7 日 ≤3 HP/6 XP、精选 ≤1 HP/2 XP/日，M5 新增合计 ≤45 HP/90 XP/人/14 天（约 3.2 HP/天，与现有每日任务同量级）；无排名奖励、无装饰奖励、无付费解锁、无任何资金/交易语义。

## 五、请创始人逐项批准

| # | 事项 | 说明 |
| --- | --- | --- |
| 1 | **是否将 V1.1 部署到内测站** | 在 V1.0 门禁（R-23/R-04 等）未关闭前，可先部署到内测站验证、保持 `v11.*` 全关（等价 V1.0 行为），也可批准按第三节逐项开启做小范围内测 |
| 2 | **是否开启 6 个 `v11.*` 开关及开启顺序** | 建议先开 `v11.seasons` + `v11.streak`（并在后台发布一个 14 天免费赛季），观察后按需开启 `leaderboard` / `featured` / `collection` / `notify_prefs`；任一开关可单独关闭回退 |
| 3 | **M5-OPS02 发布前置是否执行** | 承接 V1.0 门禁：Telegram 真机端到端（R-23）、Bot Token 重置（R-04）、生产 flag 默认值逐项确认（R-25）、补做 M4-A03、文档口径（R-24）、生产 PostgreSQL/域名（R-13/R-18）——均需另行书面批准，未批准不执行 |
| 4 | **是否接受已知观察项** | R-26/R-27/R-28 均为低风险非阻塞；如需处理，可按最小建议单独提交（R-28 一行清缓存、R-26 重命名内部 key、R-27 放宽测试限时） |

## 六、回滚方案

- **一键行为回退（推荐，无需回滚数据库）**：关闭全部 6 个 `v11.*` flag（后台功能开关页或 `PATCH /api/admin/features/:key {"enabled":false}`）→ 所有 M5 用户端与管理端接口立即返回 `403 FEATURE_DISABLED`（`/api/admin/seasons` 同样 403），前端入口隐藏且不发业务请求，今日精选/赛季/连签/榜单/收藏/通知偏好全部停止生效；**既有 V1.0 功能与数据保持原样**（`daily_signin` 响应不再包含 `streak` 字段、不写 `user_streaks`；`games/play` 不再发后置 `featured_bonus`；既有结算日限与复算不受影响）。
- **前端回退**：恢复上一版 `apps/web/dist`、`apps/admin/dist` 备份并重启静态托管即可（与关闭开关可同时执行）。
- **数据库安全**：迁移 `0021_v11_retention.sql` 只新增表（`seasons`、`season_tasks`、`user_season_claims`、`user_streaks`、`user_privacy_settings`、`user_notification_prefs`）、索引与 6 个默认关闭的 flag 种子，**不修改/不删除任何既有表或数据**；`0022_v11_factory_template.sql` 仅放宽工厂模板 CHECK 枚举（兼容旧值）；`v11_s1_free` 示例赛季为 `draft`（用户不可见）。关闭开关后新表不再被写入/读取，可选择保留（默认，零副作用）或按备份恢复窗口回滚（需在维护窗口停 API 后按 OPS-F09/OPS 备份流程恢复并验证）。
- **开关级回滚**：任一功能异常可单独关闭对应 `v11.*`（如仅关 `v11.leaderboard` 即隐藏榜单并停止隐私接口，不影响赛季/连签）。

## 七、结论与未做事项

- **结论**：V1.1（M5）开发完成、独立验收 **A01–A05 全部 PASS**，全量 845 tests / typecheck / 构建 / 质量门禁 6/6 通过（含独立最小修复 `704da6c`）；**未部署**，线上内测站保持 V1.0（schema 0020、23/23 flags），未开启任何 `v11.*`，未执行 M5-OPS02。正式上线与开关开启请创始人按第五节书面批准。
- **未做**：M5-OPS02 受控部署/发布前置（需批准）；Telegram 真机端到端（R-23 仍 BLOCKED）；正式域名/生产 PostgreSQL/Bot Token 重置（需批准）；M4-B20/B21/F11/A05 商业化（需批准 + 法务审核，不进入 M5）。

> 本申请不代表已上线；当前结论为「V1.1 独立验收通过，待创始人批准部署与开关策略」。

---

## 八、创始人审批记录

- **2027-01-02 01:07（Asia/Phnom_Penh）**：创始人在对话中书面回复「批准上线」。
- **批准范围**：第五节第 1、2 项 —— 将 V1.1（M5）部署到内测站 `https://www.hashtoy.shop`（本机 `127.0.0.1:4000`），并按默认顺序开启 6 个 `v11.*` 开关（`v11.streak`、`v11.seasons`、`v11.leaderboard`、`v11.featured`、`v11.collection`、`v11.notify_prefs`），发布免费赛季 S1 供真机自测；接受已知观察项 R-26 / R-27 / R-28。未批准时默认关闭的原则不变，任一开关可单独关闭回退。
- **执行与复核（2027-01-01 22:41–22:54 已按 `docs/V11_ROLLOUT.md` 完成部署，2027-01-02 01:10 复核）**：
  - 备份：`.runtime/backups/pglite-pre-v11-20270101-2241.tar.gz` + 同时间戳 `.info`；`.runtime/backups/pglite-pre-v11-ver-20270101-2252.tar.gz`（版本号收尾重建前）。
  - 迁移：`0021_v11_retention.sql` + `0022_v11_factory_template.sql` 已随 API 启动应用，`/api/status` → `schemaVersion=0022_v11_factory_template.sql`。
  - 开关：`/api/admin/features` **29/29 `enabled=true`**，其中 6 个 `v11.*` 全部开启（原有 23 个未动）。
  - 赛季：`v11_s1_free`（免费赛季 S1）状态 `active`，窗口 2027-01-01 00:00 → 2027-01-15 00:00（UTC+7），7 条任务，合计 25 HP / 50 XP。
  - 版本：`/api/status` → `version=1.1.0`、`stage=M5 / V1.1`、`featureFlagsEnabled=29`；web 产物 `assets/index-DSdK6soJ.js` / `assets/index-BDKuxAJd.css`、admin `assets/index-DBhOTfCl.js` / `assets/index-Cf5a--I7.css`。
  - 公网/本地核验：`/api/health` 200；`/api/seasons/current`、`/api/streak`、`/api/leaderboard?scope=friends`、`/api/featured/today`、`/api/collection`、`/api/me/notification-prefs` 未登录均 401（路由存在）；`/season`、`/leaderboard`、`/collection`、`/admin/seasons` 带 HTML Accept 200；bot（@hashtoy_bot 长轮询）与 cloudflared 命名隧道未停未改；当前 API 进程（PID 16172）无 5xx、无 error 日志。
- **本次批准不包含（仍需另行书面批准）**：正式域名/对外长期开放（R-13/R-17/R-18）、生产 PostgreSQL、Bot Token 重置（R-04）、Telegram 真机端到端门禁（R-23，BLOCKED 待设备通道）、商业化/付费模型（M4-B20/F11/A05）、M5-OPS02 的 V1.0 门禁项、M4-B21 第三方接入部署与 `v10.third_party` 开启（迁移 `0023` 未对运行库应用，开关默认关闭）。
- **真机自测**：按 `docs/V11_FOUNDER_CHECKLIST.md` 在 @hashtoy_bot 小程序逐节核对（每次后台开关变动后需完全关闭重开小程序）。

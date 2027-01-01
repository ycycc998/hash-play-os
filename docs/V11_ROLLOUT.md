# V11_ROLLOUT · V1.1 内测部署与开关手册

> **性质：内测环境操作，不是正式上线。** 本手册把内测站 `https://www.hashtoy.shop`（本机 `127.0.0.1:4000` + PGlite `.pglite` + `@hashtoy_bot` + 已运行的 cloudflared 命名隧道）从 V1.0（schema `0020`）升级到 main 上已合并的 M5 / V1.1「免费赛季 · 真实榜单 · 连签留存」，并按顺序打开 6 个 `v11.*` 功能开关，供创始人真机自测。
> 正式域名/生产库/对外发布仍需创始人单独批准（见 [RISKS.md](RISKS.md)）。

执行前先读：[DEPLOYMENT.md](DEPLOYMENT.md)、[ROLLBACK.md](ROLLBACK.md)。创始人自测用：[V11_FOUNDER_CHECKLIST.md](V11_FOUNDER_CHECKLIST.md)。

写手册时的现场快照（2027-01-01，Asia/Phnom_Penh）：

| 项 | 值 |
| --- | --- |
| 写手册时 main HEAD | `58381cf`（`docs(m5): 补入 M5-B12 / M5-OPS01 任务清单、进度与变更记录`） |
| 线上/本地正在跑的版本 | V1.0（`/api/status`：version `1.0.0`、stage `M4 / V1.0`、`schemaVersion: 0020_v10_game_factory.sql`、`featureFlagsEnabled: 23`、`tests: 845/845`） |
| 进程 | API 监听 `127.0.0.1:4000`；bot `@hashtoy_bot` 长轮询；cloudflared 命名隧道（`pgrep -fl cloudflared` 可见）公网 `https://www.hashtoy.shop` |
| 本次要补的迁移 | `0021_v11_retention.sql`（V1.1 核心表 + 6 个 `v11.*` 开关种子 + 种子赛季）与 `0022_v11_factory_template.sql`（M5-B11，仅放宽工厂模板枚举约束） |
| 本次新增开关 | 6 个 `v11.*`，种子全部 `enabled=false`、`requires_approval=false`；原有 23 个开关保持开启不动 |
| 迁移后最新 schemaVersion | `0022_v11_factory_template.sql`（见 §5.1 说明；`0021` 的核心表已随其一并应用） |

部署当天以现场 `git rev-parse HEAD` 为准。

---

## 0. 总流程

1. 部署前检查（§1）→ 2. 停 API（§2）→ 3. 备份 `.pglite`（§3）→ 4. 重新构建 web/admin 前端（§4）→ 5. 起 API（自动迁移 `0021` + `0022`）并验证（§5）→ 6. 按顺序开 `v11.*` 开关（§6）→ 7. 确认/发布赛季（§7）→ 8. 创始人按 [V11_FOUNDER_CHECKLIST.md](V11_FOUNDER_CHECKLIST.md) 真机自测。

任何一步不对：直接跳到 §8 回滚。

下文命令默认在仓库根目录执行：

```bash
cd /Users/herry/Documents/Alma/2026-12-29/chat-my7lbv6b/hash-play-os
```

---

## 1. 部署前检查清单

- [ ] **① 工作区干净，记录当前代码 hash（回滚要用）**
  ```bash
  git status --short          # 期望：无输出（干净）
  git log --oneline -1
  git rev-parse HEAD | tee .runtime/pre-v11-head.txt
  ```
  - 期望 HEAD 为 `58381cf`（或更新的已合并提交）。若 `git status` 有输出：**先确认是不是另一个 chat 正在写文件**，有未提交改动就错开窗口，不要 stash/覆盖别人的改动。
- [ ] **② 确认迁移目录内容（磁盘上的 `.sql` 都会被 API 启动时应用，不看是否已 git commit）**
  ```bash
  ls database/migrations
  git status --short database/migrations
  ```
  - 期望：`0000` 一直到 `0022_v11_factory_template.sql`，且 `git status` 对迁移目录无输出。
  - 如果出现未提交的 `0023+`：先不要重启 API，等另一方收尾/协调窗口后再部署。
- [ ] **③ 确认 4000 端口进程（PGlite 是单进程文件锁，同一时刻只能有一个进程打开 `.pglite`）**
  ```bash
  lsof -nP -iTCP:4000 -sTCP:LISTEN
  ```
  - 记下 PID。**不要相信 `.runtime/api.pid` 里的旧数字**，一律以 `lsof` 为准。
- [ ] **④ 确认 cloudflared 在跑（公网可达）**
  ```bash
  pgrep -fl cloudflared
  curl -s --max-time 8 -o /dev/null -w '%{http_code}\n' https://www.hashtoy.shop/api/health   # 期望 200
  ```
  - 期望：cloudflared 进程存在，公网 health 200。**不要停、不要重启隧道**；本机命名隧道不是 `deploy/tunnel.sh` 管理的 trycloudflare 临时隧道。
- [ ] **⑤ 确认 bot 在跑（部署期间不用停 bot；bot 不碰 PGlite）**
  ```bash
  pgrep -fl "@hash-play/bot"
  tail -n 5 .runtime/bot.log      # 期望能看到 [bot] connected as @hashtoy_bot
  ```
- [ ] **⑥ 确认部署前状态**
  ```bash
  curl -s http://127.0.0.1:4000/api/health
  curl -s http://127.0.0.1:4000/api/status | jq '{schemaVersion,featureFlagsEnabled,tests:.tests.total,passed:.tests.passed,version,stage}'
  ```
  - 期望：health `status: ok`；`schemaVersion` 为 `0020_v10_game_factory.sql`、`featureFlagsEnabled` 23、tests `845/845`；`/api/seasons/current` 当前为 `404`（V1.0 还没有这个路由）。

---

## 2. 停 API（必须先停 API，再备份/迁移/构建）

PGlite 同一时刻只能被一个进程打开；备份应在库正常关闭后做（运行中直接打包不能证明一致性）。

```bash
PID=$(lsof -nP -tiTCP:4000 -sTCP:LISTEN | head -1)
echo "API PID=$PID"
kill "$PID"
# 等端口释放（PGlite 文件锁随进程退出释放）
for i in $(seq 1 20); do lsof -nP -iTCP:4000 -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 0.5; done
lsof -nP -iTCP:4000 -sTCP:LISTEN || echo "4000 已释放 ✅"
```

- **只用端口定位 PID，不要用 `pkill -f "tsx src/index.ts"`**：bot 也是同一命令行起的，会被一起杀掉。
- bot 和 cloudflared 留着不停；API 停的这几分钟公网会 502，属于正常维护窗口，尽量避开有人使用时操作、缩短窗口。

---

## 3. 备份 `.pglite` 到 `.runtime/backups`

```bash
STAMP=$(date +%Y%m%d-%H%M)
mkdir -p .runtime/backups
echo "pre-v11 $STAMP $(git rev-parse HEAD)" > ".runtime/backups/pglite-pre-v11-$STAMP.info"
tar -czf ".runtime/backups/pglite-pre-v11-$STAMP.tar.gz" -C . .pglite
ls -lh ".runtime/backups/pglite-pre-v11-$STAMP.tar.gz" ".runtime/backups/pglite-pre-v11-$STAMP.info"
tar -tzf ".runtime/backups/pglite-pre-v11-$STAMP.tar.gz" | head -3   # 顶层目录名应为 .pglite/
echo "STAMP=$STAMP"   # 记下来，回滚要用
```

- 命名对应 `pglite-pre-v11-<HHMM>`（额外带日期前缀 `YYYYMMDD-` 防重名）。
- tar 顶层目录名是 `.pglite`，回滚时 `tar -xzf <包> -C .` 才能对上。

---

## 4. 重新构建 web / admin 前端（API 停着时做）

M5 新增了 `/season`、`/leaderboard`、`/collection`、今日精选卡片、连签胶囊、通知设置等页面与组件，必须重建 `apps/web/dist` 与 `apps/admin/dist`（含后台赛季管理页 `/admin/seasons`）。Fastify 在**启动时**枚举静态文件路由，所以必须**先构建、后起 API**。

```bash
pnpm_config_verify_deps_before_run=false pnpm build     # web:build + admin:build
```

- 输出 >500 kB 的提示是 warning，不是失败。
- pnpm 11 的依赖预检会尝试装依赖/联网报错，所以每条 pnpm 命令前都带 `pnpm_config_verify_deps_before_run=false`（本手册全部命令已带）。
- 不要为了绕过预检去联网装新依赖。

---

## 5. 起 API（启动时自动应用迁移 `0021` + `0022`）并验证

```bash
nohup pnpm_config_verify_deps_before_run=false pnpm start:api >> .runtime/api.log 2>&1 &
echo $! > .runtime/api.pid        # 这是 pnpm 的 PID；判断是否在跑仍以 lsof 4000 为准
sleep 3
tail -n 30 .runtime/api.log       # 期望看到 Server listening at http://127.0.0.1:4000 与 HASH PLAY API ready
lsof -nP -iTCP:4000 -sTCP:LISTEN
```

API 启动时会按文件名顺序自动应用 `database/migrations/` 里尚未执行的全部 `.sql`（本次是 `0021_v11_retention.sql`、`0022_v11_factory_template.sql`），幂等、可重复执行。

### 5.1 基础验证

```bash
curl -s http://127.0.0.1:4000/api/health | jq .
# 期望：status=ok、database=ok

curl -s http://127.0.0.1:4000/api/status \
  | jq '{schemaVersion,featureFlagsEnabled,tests:.tests.total,passed:.tests.passed,version,stage,telegram:.telegram.connected,database:.database.healthy}'
# 期望：tests 845 / passed 845、featureFlagsEnabled 仍为 23、telegram=true、database=true
# version 仍是 1.0.0、stage 仍是 M4 / V1.0（本次未 bump，不要用它判断升级成功）

curl -s http://127.0.0.1:4000/api/status | jq -r .schemaVersion
# 期望：0022_v11_factory_template.sql
```

> **关于 schemaVersion 的口径（重要）**：`/api/status` 的 `schemaVersion` 取 `_migrations` 中**文件名排序最后一条**。
> 当前 main 的迁移目录在 `0021_v11_retention.sql` 之后还有一个 `0022_v11_factory_template.sql`（M5-B11，仅放宽游戏工厂模板枚举），所以两者都应用后应显示 **`0022_v11_factory_template.sql`**。
> - 若显示 `0020_v10_game_factory.sql` → 两个新迁移都没应用（检查迁移目录与启动日志）。
> - 若显示 `0021_v11_retention.sql` → 0021 已应用但 0022 没应用（检查 `database/migrations/` 是否缺 `0022`）。
> - 只要不是 `0020`，就说明 V1.1 迁移已进库；再用下面「29 个开关 / 6 个 v11 开关」二次确认。

**新路由已存在验证（未登录应 401，而不是 404）**：

```bash
curl -s -o /dev/null -w 'seasons/current=%{http_code}\n' http://127.0.0.1:4000/api/seasons/current
curl -s -o /dev/null -w 'streak=%{http_code}\n'          http://127.0.0.1:4000/api/streak
curl -s -o /dev/null -w 'leaderboard=%{http_code}\n'     'http://127.0.0.1:4000/api/leaderboard?scope=friends'
curl -s -o /dev/null -w 'featured=%{http_code}\n'        http://127.0.0.1:4000/api/featured/today
curl -s -o /dev/null -w 'collection=%{http_code}\n'      http://127.0.0.1:4000/api/collection
curl -s -o /dev/null -w 'notify-prefs=%{http_code}\n'    http://127.0.0.1:4000/api/me/notification-prefs
```

- 期望全部为 `401`（鉴权先于 flag 守卫；部署前 `/api/seasons/current` 是 404）。
- 静态页验证：`/`（200）、`/admin/`（200）。

**公网验证**：

```bash
for p in / /admin/ /api/status; do
  curl -s --max-time 10 -o /dev/null -w "https://www.hashtoy.shop$p -> %{http_code}\n" "https://www.hashtoy.shop$p"
done
curl -s --max-time 10 -o /dev/null -w 'public /api/seasons/current -> %{http_code}\n' https://www.hashtoy.shop/api/seasons/current
```

- 期望：`/` 200、`/admin/` 200、`/api/status` 200；`/api/seasons/current` 未登录 **401**（说明路由已存在；部署前是 404）。
- 期望日志无 error：`tail -n 200 .runtime/api.log | grep -c '"level":50\|"level":60'` 应为 0（或有旧日志时可看新增行无错误）。

### 5.2 管理员核对（可选，用 /admin 页面也行）

```bash
set -a; . ./.env; set +a       # 读 ADMIN_USERNAME / ADMIN_PASSWORD；只留在当前 shell，别回显
TOKEN=$(curl -s http://127.0.0.1:4000/api/admin/login \
  -H 'Content-Type: application/json' \
  -d "{\"username\":\"$ADMIN_USERNAME\",\"password\":\"$ADMIN_PASSWORD\"}" | jq -r .token)
test -n "$TOKEN" && test "$TOKEN" != null && echo "管理员登录 OK"

# 总开关数应为 29（原 23 + 新增 6 个 v11.*），新增 6 个全部 enabled=false、requiresApproval=false
curl -s http://127.0.0.1:4000/api/admin/features -H "Authorization: Bearer $TOKEN" \
  | jq '{total:(.items|length), v11:[.items[]|select(.key|startswith("v11."))|{key,enabled,requiresApproval}]}'

# 种子赛季应已存在（草稿）：v11_s1_free / 免费赛季 S1 / 7 个任务
curl -s "http://127.0.0.1:4000/api/admin/seasons" -H "Authorization: Bearer $TOKEN" \
  | jq '.items[] | {code,name,status,startsAt,endsAt,tasks:(.tasks|length)}'
unset TOKEN
```

---

## 6. 开关开启顺序

前置：

- 浏览器打开 `https://www.hashtoy.shop/admin`，用**超级管理员（super_admin）**账号登录（左侧菜单有「功能开关」；只有 super_admin 能改开关，viewer/operator 只读）。
- 6 个 `v11.*` 开关种子均为 `requires_approval=false`，**不需要先「批准」**，直接点「启用」→ 弹窗「确认启用功能开关？」→ 点「确认启用」→ 该行变「已启用」、提示「开关状态已更新。」。
- 开关服务端即时生效，但小程序只在进入时读取一次：**每次开关后，把 Mini App 完全关闭再重新打开**再验证。
- 按下面顺序开，开一个验一个：

| 顺序 | 开关（功能开关页显示名 / key） | 开完在小程序里应看到什么 |
| --- | --- | --- |
| 1 | 七日连签（V1.1）`v11.streak` | **首页**：积分卡下方出现连签胶囊「已连续签到 N 天 / 今日可签到 · 第 X 天 / 共 7 天」。点开弹出「7 日连签」日历：7 格三态（已领 / 今日可领 / 未到），第 7 格标「额外 +3 HP · +6 XP」，底部「今日签到」按钮（领取走既有每日签到，基础 +2 HP / +10 XP，第 7 天额外 +3 HP / +6 XP）。 |
| 2 | 免费赛季（V1.1）`v11.seasons` | **我的 → 更多功能**出现「免费赛季」；**首页快捷入口区**出现「免费赛季」卡片；打开 `/season` 可见赛季页（若还没发布赛季，显示「暂无进行中的赛季」）。**管理后台**刷新后左侧出现「赛季管理」（`/admin/seasons`）。下一步见 §7。 |
| 3 | 真实榜单与隐私（V1.1）`v11.leaderboard` | **我的**出现「真实榜单」；**首页快捷入口区**出现「真实榜单」卡片（带「每周」徽章）；打开 `/leaderboard` 是榜单页：顶部「我的排名」，下方双 tab「好友榜 / 团队榜」。默认未开启展示 → 看到隐私引导卡「展示设置」+ 开关「允许展示在榜单中」；打开后自己才出现在榜单中。**注意见下方 opt-in 说明。** |
| 4 | 今日精选（V1.1）`v11.featured` | **游戏大厅**游戏列表上方出现一张「今日精选」卡片（今日玩法名 +「今日首次完成 +1 HP · +2 XP」）；**首页快捷入口区**同样出现。点卡片进对应玩法页，当日首次完成后卡片显示「今日已完成」勾。当天没有可玩玩法时整卡不渲染（正常）。 |
| 5 | 收藏聚合（V1.1）`v11.collection` | **我的 → 更多功能**出现「我的收藏」；打开 `/collection`：成就（已解锁 x/y）、装饰（已拥有 x/y）、闯关（已通关 x/y）、赛季（已领赛季任务 N）四组 + 收集度进度条，只读。 |
| 6 | 通知偏好（V1.1）`v11.notify_prefs` | **我的** → 设置卡片里既有「好友加入通知」总开关下方出现「通知设置」区块，4 个分类开关：任务与奖励 / 好友、对战与团队 / 赛季与精选 / 系统、客服与安全（系统类置灰不可关，提示「系统类通知固定开启，无法关闭」）。 |

> **关于 `v11.leaderboard` 的榜单是 opt-in 的（重要，不是 bug）：**
> - 用户**默认不出现在榜单里**（`user_privacy_settings.leaderboard_opt_in` 默认 `false`），要自己在榜单页把「允许展示在榜单中」开关打开，别人才能在好友/团队榜看到你；本人始终能看到自己的名次和本周 XP。
> - 首次开启后榜单**只有自己**（好友榜/团队榜 `共 1 人参与`，并显示「邀请好友 / 去团队挑战」引导）——这是正常现象，不是 bug。只有好友/队友也绑定关系并各自开启展示后，榜单才会出现多人。
> - 榜单只统计本周真实获得的 XP（不含管理员调整），**不发放任何奖励**。

---

## 7. 赛季种子数据与发布（**上线后必做，否则 `/season` 是空态**）

### 7.1 0021 迁移里的真实种子（来自 `database/migrations/0021_v11_retention.sql`）

- **赛季**：`code = v11_s1_free`，`name = 免费赛季 S1`，`starts_at = 2027-01-04 00:00:00 +07（UTC+7，金边时间）`，`ends_at = 2027-01-18 00:00:00 +07`（14 天），初始状态 **`draft`（草稿）**。
- **7 条赛季任务**（合计 +25 HP / +50 XP，全部固定奖励、无付费、无排名奖励）：

| 任务编码 `code` | 指标 `metric` | 目标 | 奖励 | 前端名称 |
| --- | --- | --- | --- | --- |
| `s_play_5` | `game_rounds` | 5 | +3 HP / +6 XP | 完成 5 次免费挑战 |
| `s_play_15` | `game_rounds` | 15 | +5 HP / +10 XP | 完成 15 次免费挑战 |
| `s_signin_3` | `daily_signin` | 3 | +2 HP / +4 XP | 累计 3 天每日签到 |
| `s_puzzle_1` | `puzzle_solved` | 1 | +3 HP / +6 XP | 解开 1 道每日哈希解谜 |
| `s_duel_1` | `duel_revealed` | 1 | +3 HP / +6 XP | 完成 1 局好友对战揭示 |
| `s_explore_1` | `explore_activity` | 1 | +3 HP / +6 XP | 参与 1 次团队/闯关/宝箱 |
| `s_play_25` | `game_rounds` | 25 | +6 HP / +12 XP | 累计完成 25 次免费挑战 |

- **同一时间只允许 1 个进行中（active）赛季**；`draft` 对小程序用户不可见（用户端只看 `active` 或最近的 `ended`）。

### 7.2 当天测试的关键：先改开始时间，再发布

种子赛季是**草稿**，必须后台发布；而且它的开始时间是 **2027-01-04 00:00（UTC+7）**——在 1 月 4 日 00:00 之前发布，用户端赛季页会显示「未开始」+「距开始 …」且全部只读，**领不了奖励**。如果创始人明天（1/2）就要测领取，请按下面做：

1. 打开 `https://www.hashtoy.shop/admin` → 左侧「**赛季管理**」→ 列表里找到 `免费赛季 S1`（`v11_s1_free`），状态「草稿」。
2. 点该行「**编辑**」→ 把「开始时间（UTC+7）」改成今天或更早（例如 `2027-01-02 00:00`；「结束时间」保持 `2027-01-18 00:00`，窗口 16 天，符合 3–60 天规则）→ 点「**保存修改**」。
3. 回到列表，点该行「**发布**」→ 弹窗「确认发布该赛季？」→ 点「**确认发布**」→ 状态变「进行中」，提示「已发布赛季：免费赛季 S1（v11_s1_free）」。
4. 验证：小程序完全关闭重开 → 「我的 → 免费赛季」或首页「免费赛季」卡片 → 赛季页顶部显示「进行中」「免费」、起止时间（UTC+7）、倒计时「距结束 X 天 HH:MM:SS」、7 条任务与奖励；「我的积分」显示当前 HP/XP。

> 说明：只有 `draft` 状态的赛季可以编辑；发布后（`active`）不能再改起止时间，也不能重复发布（`409 SEASON_INVALID_STATE`）。发布时若已有其他进行中赛季会报错 `409 SEASON_OVERLAP`，需先把旧的「结束赛季」。

### 7.3 如果种子赛季已过期 / 已结束 / 想新建一个

- **已过期但仍是草稿**：直接按 §7.2 第 2 步编辑起止时间（开始 ≤ 现在，结束 > 现在，时长 3–60 天）再发布。
- **已是「进行中」但时间不对/已过 `ends_at`**：
  1. 「赛季管理」列表该行点「**结束赛季**」→ 弹窗「确认结束该赛季？」→「**确认结束**」（结束后用户端只读，不能领取）。
  2. 在页面顶部「**新建赛季草稿**」表单填写：赛季名称（如 `免费赛季 S2`）、赛季编码可留空（自动生成 `v11_xxxxxxxx`）或自填（小写字母/数字/下划线，如 `v11_s2_free`）、开始时间（UTC+7，填今天或稍早）、结束时间（UTC+7，今天 + 3~60 天）、至少 1 条任务（可仿照 §7.1 表格填 7 条：任务编码、指标、目标 1–100、HP 奖励 1–20、XP 奖励 1–40、排序可选）→ 点「**创建草稿**」。
  3. 列表刷新后新赛季为「草稿」→ 点「**发布**」→「**确认发布**」变「进行中」→ 小程序重开后 `/season` 可见。
- 用命令行核对当前可见赛季（管理员 token，见 §5.2）：
  ```bash
  curl -s "http://127.0.0.1:4000/api/admin/seasons?status=active" -H "Authorization: Bearer $TOKEN" \
    | jq '.items[] | {code,name,status,startsAt,endsAt,tasks:(.tasks|length),stats}'
  ```

---

## 8. 回滚方案

按代价从轻到重，先试 A。

### A. 关掉全部 `v11.*` 开关（最轻，不重启 API、不丢数据）

后台「功能开关」把 6 个 `v11.*`（`v11.streak`、`v11.seasons`、`v11.leaderboard`、`v11.featured`、`v11.collection`、`v11.notify_prefs`）逐个点「停用」→ 确认。小程序完全关闭重开后立即回到 V1.0 行为：

- 前端：连签胶囊、赛季/榜单/收藏入口、今日精选卡片、通知设置分类开关全部不渲染、不发请求；直连 `/season` 等页面显示「该功能暂未开放」。
- 后端：全部 `v11.*` 接口返回 `403 FEATURE_DISABLED`；既有 V1.0 接口行为不变。
- **不需要删表**：`0021_v11_retention.sql` 只新增表（`seasons`、`season_tasks`、`user_season_claims`、`user_streaks`、`user_privacy_settings`、`user_notification_prefs`）、一条 `point_ledger` 索引、6 个默认关闭开关与种子赛季；`0022_v11_factory_template.sql` 只放宽 `game_factory_drafts` 的模板枚举 CHECK 约束。旧表语义与旧数据不受影响，已产生的 V1.1 数据保留在库里。

### B. 恢复备份 `.pglite` + 回滚代码 hash（最彻底；**会丢弃部署后产生的所有新数据**）

> 只有 A 解决不了（例如库损坏）才用。确认可接受丢弃备份点之后的数据再做。

```bash
# 1) 停 API（按端口找 PID，别用 pkill）
PID=$(lsof -nP -tiTCP:4000 -sTCP:LISTEN | head -1); echo "$PID"; kill "$PID"
for i in $(seq 1 20); do lsof -nP -iTCP:4000 -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 0.5; done

# 2) 现场库挪到一边留证据，不要直接 rm
mv .pglite ".pglite.pre-v11-rollback-$(date +%Y%m%d-%H%M)"

# 3) 解包 §3 的备份（顶层目录名必须是 .pglite）
tar -xzf ".runtime/backups/pglite-pre-v11-<你的STAMP>.tar.gz" -C .

# 4) 代码切回部署前 hash（§1 ① 记录在 .runtime/pre-v11-head.txt）
git switch --detach "$(cat .runtime/pre-v11-head.txt)"
ls database/migrations     # 确认只剩部署前范围的迁移

# 5) 重建旧代码的前端（新 dist 已被覆盖，Fastify 启动时注册静态路由）
pnpm_config_verify_deps_before_run=false pnpm build

# 6) 起 API
nohup pnpm_config_verify_deps_before_run=false pnpm start:api >> .runtime/api.log 2>&1 &
echo $! > .runtime/api.pid
sleep 3
tail -n 20 .runtime/api.log
```

- 如果只想恢复数据库、保留新代码：跳过第 4、5 步；新代码启动时会自动把 `0021`/`0022` 再迁移一次（幂等），库回到 0020 备份点数据但 schema 仍会前进到 0022。
- 回滚完想回到 main 继续开发：`git switch main`。
- 不要用 `deploy/rollback.sh`：它会停隧道、用 `pkill -f "tsx src/index.ts"` 误杀 bot 且不拉起 bot。

### C. 回滚后验证

- [ ] `curl -s http://127.0.0.1:4000/api/health` → `status: ok`
- [ ] 方案 B：`/api/status` 的 `schemaVersion` 回到 `0020_v10_game_factory.sql`；方案 A：仍为 `0022_v11_factory_template.sql` 但 `v11.*` 全部 `enabled=false`
- [ ] 小程序：首页、游戏大厅、任务、我的 正常；V1.1 入口消失
- [ ] bot：`tail -n 20 .runtime/bot.log` 仍为长轮询、无报错
- [ ] 公网 `https://www.hashtoy.shop/api/health` 200

---

## 9. 已知坑与注意事项

1. **pnpm 11 预检**：每条 pnpm 命令前必须带 `pnpm_config_verify_deps_before_run=false`，否则可能触发自动安装并在非交互环境报 `NO_TTY` / 联网报 `ENOTFOUND`。不要为绕过预检去联网装新依赖。
2. **PGlite 单进程文件锁**：同一时刻只能有一个进程打开 `.pglite`。停 API 之后才能备份 `.pglite`；API 在跑时不要同时跑迁移 CLI、查库脚本或第二个 API。不要直接跑根目录的 `pnpm db:migrate`（会落到错误的 `database/.pglite` 空库）；本次靠 API 启动自动迁移即可。
3. **重建前端后必须重启 API**：Fastify 启动时枚举静态文件路由；只 build 不重启，小程序拿到的还是旧前端（看不到 `/season`、`/leaderboard`、`/collection` 等新页面）。
4. **不要用 `pkill -f "tsx src/index.ts"` 停 API**：bot 也是同一命令行；用 `lsof -nP -tiTCP:4000 -sTCP:LISTEN` 按端口定位 PID。
5. **不要动 `.env`、bot、cloudflared**：本次不需要改任何环境变量，也不需要重启 bot 或隧道；公网地址 `https://www.hashtoy.shop` 不变。`deploy/tunnel.sh` 管理的是 trycloudflare 临时隧道（`.runtime/cloudflared.pid` / `.runtime/cloudflared.url`），不是当前命名隧道，别用它来启停；确认隧道只需 `pgrep -fl cloudflared` + 公网健康检查。
6. **迁移器按磁盘文件全量应用**：API 启动时把 `database/migrations/*.sql` 按文件名排序全部应用（不看是否已 git commit）。部署前确保目录里没有别人未提交的 `0023+`（§1 ②）。
7. **`/api/status` 的 `version` / `stage` 不会变**（仍 `1.0.0` / `M4 / V1.0`）；判断升级看 `schemaVersion`（应为 `0022_v11_factory_template.sql`，不是 `0020`；若只到 `0021_v11_retention.sql` 说明 0022 漏了）、`/api/admin/features` 总数 29 且 6 个 `v11.*` 默认关闭、`/api/seasons/current` 未登录 401、以及小程序真实页面。
8. **`v11.leaderboard` 默认隐藏（opt-in）**：用户要自己在榜单页打开「允许展示在榜单中」才会被别人看到；首次开启后榜单只有自己，正常现象不是 bug。
9. **种子赛季是草稿且 2027-01-04 00:00（UTC+7）才开始**：不发布 `/season` 是空态；1/4 前发布会显示「未开始」不可领取——要当天测领取，先编辑草稿把开始时间改到今天就现在，再发布（§7.2）。
10. **开关改动后小程序要完全关闭重开**才会重新读取开关。
11. **维护窗口**：API 停的那几分钟公网 502 属正常；尽量避开有人使用时操作，做完立刻按 §5 验证。
12. **内测收尾**：终端 `unset TOKEN`，别留管理员密码；不要新增对外入口或改隧道配置。

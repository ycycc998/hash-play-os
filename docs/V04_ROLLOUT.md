# V04_ROLLOUT · V0.4 内测环境发布与切换手册

> 状态更新（2026-12-29 16:53）：线上库已应用 `0000`–`0011`（含 `0009`–`0011` 三个 V0.4 第二批迁移；9 个 flag 仍全部关闭，前端 dist 未重建）。默认重启 API 不再需要 `MIGRATIONS_MAX=0008`；只有恢复到 `pre-v04b` 备份（`0000`–`0008`）时才需同时把代码回滚到 `0b95f62` 并使用该上限。详见 `V05_GROWTH_ACCEPTANCE.md` §5.5/§5.6。

> **性质：内测环境操作，不是正式上线。** 本手册只把本机内测环境（`127.0.0.1:4000` + PGlite `.pglite` + `@hashtoy_bot` 长轮询 + cloudflared 临时隧道）从 v0.2.0 切到 main 上已提交的 M3 + M4 第一批（迁移 `0002`–`0004`）及 V0.5 增长后端（迁移 `0005`–`0008`）。
> 正式域名、生产 PostgreSQL、进程托管、Token 轮换、正式对外发布仍需创始人单独批准（见 [RISKS.md](RISKS.md) R-17 / R-18，对应 [TASKS.md](TASKS.md) 的 R03 / R04），**本手册任何一步都不等于正式上线**。

执行前先读：[DEPLOYMENT.md](DEPLOYMENT.md)、[ROLLBACK.md](ROLLBACK.md)。创始人自测用：[TEST_CHECKLIST_FOUNDER.md](TEST_CHECKLIST_FOUNDER.md)。

写手册时的环境快照（2026-12-29，Asia/Phnom_Penh）：

| 项 | 值 |
| --- | --- |
| 正在跑的内测版本 | v0.2.0（`/api/status`：version `0.2.0`，stage `M2 / V0.2`，telegram connected，数据库 pglite） |
| 进程 | API 监听 `127.0.0.1:4000`；bot `@hashtoy_bot` 长轮询；cloudflared 临时隧道 `verbal-pollution-ripe-tri.trycloudflare.com` |
| 线上库已应用的迁移 | `0000_init.sql`、`0001_games.sql`（v0.2.0 时期） |
| 本次要补的迁移 | `0002_points.sql` ~ `0008_v05_growth_funnel.sql`，共 7 个 |
| v0.2.0 回滚目标提交 | `8ad5698`（`chore(release): v0.2.0 M2 上线收尾`） |
| 写手册时 main HEAD | `bb7d274`（部署当天以现场 `git rev-parse HEAD` 为准） |

> ⚠️ 写手册时工作区里还有另一个 chat 正在做 **V0.4 第二批（成就/装饰/兑换，迁移 `0009`–`0011` 及若干代码文件尚未提交）**。注意 §1 第 ① 条：**只要这些未提交的 `0009+` 还在 `database/migrations/` 目录里，重启 API 就会把它们一起迁进内测库。**

---

## 0. 总流程

1. 部署前检查（§1）→ 2. 停 API（§2）→ 3. 备份 `.pglite` 到 `.runtime/backups`（§3）→ 4. 迁移（§4，可选重建前端）→ 5. 起 API 并验证（§5）→ 6. 按顺序开功能开关（§6）→ 7. 创始人按 [TEST_CHECKLIST_FOUNDER.md](TEST_CHECKLIST_FOUNDER.md) 真机自测。

任何一步不对：直接跳到 §7 回滚。

下文命令默认已经在仓库根目录执行：

```bash
cd /Users/herry/Documents/Alma/2026-12-29/chat-my7lbv6b/hash-play-os
```

---

## 1. 部署前检查清单

- [ ] **① 迁移目录必须只有 `0000`–`0008`（本批已提交的范围）**
  ```bash
  ls database/migrations
  git status --short database/migrations
  ```
  - 期望：只有 `0000_init.sql` → `0008_v05_growth_funnel.sql` 共 9 个文件，`git status` 对它们没有输出。
  - **如果看到 `0009_v04_achievements.sql`、`0010_*`、`0011_*` 等未提交文件：先不要重启 API。** API 启动时会把 `database/migrations` 目录里**磁盘上存在的所有 `.sql`** 按文件名顺序应用（不区分是否已 `git commit`）。处理方式：等另一批收尾/提交后再部署，或与那个 chat 协调好部署窗口后再继续；**不要擅自移动或删除别人正在写的文件**。
  - **只上 growth 范围（`0002`–`0008`）的过渡方案**：迁移器支持 `MIGRATIONS_MAX=0008`（4 位版本号上限，API 启动与 `db:migrate` 均自动读取），超过该版本的 `0009`–`0011` 不会应用也不会写入 `_migrations`，之后去掉限制再正常补齐即可。已在副本演练验证（见 `V05_GROWTH_ACCEPTANCE.md` §5.2）。**注意：限制生效期间每次启动 API 都必须带同一环境变量，否则会立即补迁 `0009`–`0011`。**
  - 如果执行当天 HEAD 已前进并包含更多已验收迁移，以现场 `git log --oneline -1` 和验收记录为准，不要照抄旧快照。
- [ ] **② 记录当前代码版本（回滚要用）**
  ```bash
  git log --oneline -1
  git rev-parse HEAD | tee .runtime/pre-v04-head.txt
  ```
  写手册时 HEAD 是 `bb7d274`；v0.2.0 回滚目标是 `8ad5698`。
- [ ] **③ 确认 4000 端口进程**（PGlite 是单进程文件锁，同一时刻只能有一个进程开着 `.pglite`）
  ```bash
  lsof -nP -iTCP:4000 -sTCP:LISTEN
  ```
  记下 PID。**不要相信 `.runtime/api.pid` 里的旧数字**，一律以 `lsof` 为准。
- [ ] **④ 确认 cloudflared 隧道在跑**
  ```bash
  deploy/tunnel.sh status
  deploy/tunnel.sh url
  ```
  期望：`running ... -> http://127.0.0.1:4000` + 当前 https 地址。记下当前地址（重启隧道后域名会变，见 §8）。
- [ ] **⑤ 确认 bot 在跑**
  ```bash
  pgrep -fl "@hash-play/bot"
  tail -n 5 .runtime/bot.log
  ```
  期望：进程存在，日志有 `[bot] connected as @hashtoy_bot` 之类的长轮询信息。bot 不碰 PGlite，**部署期间不用停 bot**。
- [ ] **⑥ 确认部署前大盘正常**
  ```bash
  curl -s http://127.0.0.1:4000/api/health
  curl -s http://127.0.0.1:4000/api/status | jq '{version,stage,telegram,database}'
  ```
  期望：health `status: ok`；status 显示 `version: 0.2.0`、`telegram.connected: true`、`database.healthy: true`。

---

## 2. 停 API（必须先停 API，再备份/迁移）

PGlite 同一时刻只能被一个进程打开；备份 tar 也应在库正常关闭后做，运行中直接 tar 不能证明一致性（见 [ROLLBACK.md](ROLLBACK.md)）。

```bash
PID=$(lsof -nP -tiTCP:4000 -sTCP:LISTEN | head -1)
echo "API PID=$PID"
kill "$PID"
# 等端口释放（PGlite 文件锁随进程退出释放）
for i in $(seq 1 20); do lsof -nP -iTCP:4000 -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 0.5; done
lsof -nP -iTCP:4000 -sTCP:LISTEN || echo "4000 已释放 ✅"
```

- 只用端口定位 PID。**不要用 `pkill -f "tsx src/index.ts"`**：bot 也是 `tsx src/index.ts` 起的，`deploy/rollback.sh` 里就有这条 pkill，会连 bot 一起杀且不负责拉回来。
- bot 和 cloudflared 留着不停；API 停的这几分钟公网会 502，属于正常维护窗口，避开有人使用时操作。

---

## 3. 备份 `.pglite` 到 `.runtime/backups`

```bash
STAMP=$(date +%Y%m%d-%H%M%S)
mkdir -p .runtime/backups
echo "pre-v04 $STAMP $(git rev-parse HEAD)" > ".runtime/backups/pglite-pre-v04-$STAMP.info"
tar -czf ".runtime/backups/pglite-pre-v04-$STAMP.tar.gz" -C . .pglite
ls -lh ".runtime/backups/pglite-pre-v04-$STAMP.tar.gz"
tar -tzf ".runtime/backups/pglite-pre-v04-$STAMP.tar.gz" | head -3   # 顶层目录名应为 .pglite/
echo "STAMP=$STAMP"
```

- 记下 `$STAMP`（回滚要用）。tar 顶层目录名是 `.pglite`，恢复时 `tar -xzf <包> -C .` 才能对上。
- 也可以停 API 后跑 `deploy/backup.sh`（会写到 `backups/<时间戳>/pglite.tar.gz`，并附带 `git-commit.txt` 与含密钥的 `env.backup`）；用它的路径替换上面命令即可。

---

## 4. 迁移

### 4.1 迁移顺序

按文件名排序执行；已应用的记录在 `_migrations` 表里，会自动跳过，**重复执行是幂等的**：

```
0000_init.sql
0001_games.sql
0002_points.sql              ← M3 积分/账本/任务/等级
0003_feature_flags.sql       ← M4 功能开关表 + 6 个 v04 种子（默认关闭）+ 通知类型放宽
0004_v04_games.sql           ← M4 三款新游戏模块（enabled=false）+ 规则 v1
0005_v05_growth.sql          ← V0.5 归因列 + v05.growth_attribution 开关
0006_v05_growth_events.sql   ← events 索引
0007_v05_growth_rewards.sql  ← growth_rewards 表 + v05.growth_rewards 开关
0008_v05_growth_funnel.sql   ← v05.growth_funnel 开关
```

线上库（v0.2.0）已有 `0000`–`0001`，本次会补 `0002`–`0008` 共 7 个。

### 4.2 执行方式

**方式 A（推荐）：起 API，让它自动迁移。** API 启动时会执行 `migrateHandle`，从仓库根读取 `.env` 并把 `PGLITE_DIR=.pglite` 解析到仓库根 `.pglite`。可直接跳到 §5；起完用 §5.2 的 `/api/admin/features`（9 个开关）与 `/api/admin/games`（6 款）确认迁移已进库。

**方式 B（可选）：起 API 前先单独跑一次迁移看输出。**

> ⚠️ **不要直接跑根目录的 `pnpm db:migrate`。** 根脚本会切到 `database/` 目录执行 CLI，而 CLI 的 `process.loadEnvFile('.env')` 读的是 `database/.env`（不存在），`PGLITE_DIR` 默认相对路径 `.pglite` 会解析成 `database/.pglite`——结果是在旁边**新建一个空库并迁移一空遍**，线上 `.pglite` 没动。不改代码，用绝对路径绕开：

```bash
# 仍在仓库根执行；给 CLI 一个绝对路径的 PGLITE_DIR
PGLITE_DIR="$PWD/.pglite" pnpm_config_verify_deps_before_run=false \
  pnpm --filter @hash-play/database exec tsx src/cli.ts
```

- 期望输出：`[db:migrate] applied: 0002_points.sql, ... 0008_v05_growth_funnel.sql (driver=pglite)`；再跑一次应为 `[db:migrate] up to date (driver=pglite)`。
- 执行前确认 API 是停着的（§2）；执行后确认没有多出 `database/.pglite` 目录（有的话说明路径没对上，删掉该误建目录即可，不要动根 `.pglite`）。

### 4.3 pnpm 11 的 `verify-deps-before-run` 预检

pnpm 11 跑脚本前会做依赖预检；仓库新增过 workspace 包（`@hash-play/point-engine` 等），可能触发自动安装，在非交互模式报 NO_TTY 或去连 registry 报 ENOTFOUND。两种处理任选：

- 每条 pnpm 命令前加进程级环境变量：`pnpm_config_verify_deps_before_run=false pnpm <命令>`（本手册命令均已带上）；或
- 先执行一次 `pnpm install --frozen-lockfile`（仅在 lockfile 已覆盖当前依赖时可用）。

不要为了绕过预检去联网装新依赖。

### 4.4 前端构建（按需）

Fastify 在**启动时**枚举静态文件路由，所以每次重新构建前端后都要重启 API。若不确定现有 `apps/web/dist` / `apps/admin/dist` 是否已包含 M3 与 M4 第一批页面，就在停 API 期间重建一次再起：

```bash
pnpm_config_verify_deps_before_run=false pnpm build     # web:build + admin:build
```

（构建输出 >500 kB 是 warning，不是失败。）

---

## 5. 起 API 并验证

```bash
# 若 0009–0011 尚未上线，必须带 MIGRATIONS_MAX=0008，否则启动时会自动补迁 0009–0011
nohup env MIGRATIONS_MAX=0008 pnpm_config_verify_deps_before_run=false pnpm start:api >> .runtime/api.log 2>&1 &
echo $! > .runtime/api.pid        # 这是 pnpm 的 PID；判断是否在跑仍以 lsof 4000 为准
sleep 3
tail -n 30 .runtime/api.log
lsof -nP -iTCP:4000 -sTCP:LISTEN
```

### 5.1 基础验证

```bash
curl -s http://127.0.0.1:4000/api/health | jq .
# 期望：{"status":"ok",...,"database":"ok"}

curl -s http://127.0.0.1:4000/api/status | jq '{version,stage,tests,telegram,database}'
# 期望：telegram.connected=true、mode=live、database.healthy=true、engine=pglite
# 注意：这次没 bump 版本号，version 仍是 "0.2.0"、stage 仍是 "M2 / V0.2"；
#       不要用 /api/status 判断升级是否成功，看下面几项和 5.2。

curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:4000/api/features     # 应 401（未登录）
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:4000/                 # 应 200（Mini App）
curl -s -o /dev/null -w '%{http_code}\n' -H 'Accept: text/html' http://127.0.0.1:4000/admin   # 应 200（管理后台）
```

### 5.2 管理后台验证（管理员 token）

```bash
set -a; . ./.env; set +a       # 读 ADMIN_USERNAME / ADMIN_PASSWORD；只留在当前 shell，别回显
TOKEN=$(curl -s http://127.0.0.1:4000/api/admin/login \
  -H 'Content-Type: application/json' \
  -d "{\"username\":\"$ADMIN_USERNAME\",\"password\":\"$ADMIN_PASSWORD\"}" | jq -r .token)
test -n "$TOKEN" && test "$TOKEN" != null && echo "管理员登录 OK"
```

**功能开关 `/api/admin/features`**——期望全部 `enabled=false`、`approvedAt=null`：

```bash
curl -s http://127.0.0.1:4000/api/admin/features -H "Authorization: Bearer $TOKEN" \
  | jq '.items[] | {key,enabled,requiresApproval,approvedAt}'
```

- **6 个 V0.4 开关**：`v04.hash_color`、`v04.lucky_wheel`、`v04.hash_flip`、`v04.achievements`、`v04.cosmetics`、`v04.rewards`（`requiresApproval=true`）。
- 另有 **3 个 V0.5 增长开关**（`0005`/`0007`/`0008` 带出）：`v05.growth_attribution`、`v05.growth_rewards`、`v05.growth_funnel`。
- 合计 **9 行全部 `enabled=false`**。M4 验收里的“6 个 flag”是只迁到 `0004` 时的口径；多出 3 个 v05 属正常，本次都不要开。

**游戏模块 `/api/admin/games`**——期望 **6 款**：

```bash
curl -s http://127.0.0.1:4000/api/admin/games -H "Authorization: Bearer $TOKEN" \
  | jq '.items[] | {code,enabled,sortOrder}'
```

- 老三款：`parity`、`high-low`、`lucky-number` → `enabled: true`
- 新三款：`hash-color`、`lucky-wheel`、`hash-flip` → `enabled: false`
- 用户侧 `GET /api/games` 需要用户 token，未登录会 401；用小程序「游戏大厅」看应只出现老三款。

验证完可 `unset TOKEN`。

---

## 6. 新功能开关开启顺序

前置：浏览器打开 `https://<当前隧道域名>/admin`，用**超级管理员（super_admin）**账号登录（左侧菜单有「功能开关」「游戏管理」）。

原则：

- **开启：先开功能开关，再启用游戏模块**（或 `v04.achievements` / `v04.cosmetics` / `v04.rewards` 只开功能开关）。
- **回退：先关功能开关，再停用游戏模块。**
- 原因：大厅列表按 flag 过滤，flag 关时新游戏根本不出现；flag 开但模块未启用时大厅显示该游戏为「暂未开放」不可点。接口层 play 也是先查 flag（403 `FEATURE_DISABLED`）再查模块（403 `GAME_DISABLED`），两把锁都开才可玩。
- 开关改动即时生效，但小程序只在进入时读取一次：**每次开关后要把 Mini App 完全关掉再重新打开**验证。

### 6.1 三款新游戏（逐个开，开一个验一个）

对 `v04.hash_color`（哈希猜色 / 模块 `hash-color`）、`v04.lucky_wheel`（幸运转盘 / `lucky-wheel`）、`v04.hash_flip`（哈希翻牌 / `hash-flip`）各执行一遍：

| 步 | 操作 | 应该看到 |
| --- | --- | --- |
| 1 | 后台「功能开关」→ 找到对应行 → 点「启用」 | 弹窗「确认启用功能开关？」「即将启用「…」（`v04.…`）。生效状态：启用。」 |
| 2 | 点「确认启用」 | 该行状态变「已启用」，提示「开关状态已更新。」 |
| 3 | 后台「游戏管理」→ 找到对应模块 → 点「启用」→ 确认 | 模块显示「已启用」 |
| 4 | 按下面命令 + 小程序验证 | 大厅出现该游戏，可完整玩一局 |

每开一款的验证：

```bash
# 功能开关该行 enabled=true
curl -s http://127.0.0.1:4000/api/admin/features -H "Authorization: Bearer $TOKEN" \
  | jq --arg k v04.hash_color '.items[] | select(.key==$k) | {key,enabled}'

# 对应模块 enabled=true
curl -s http://127.0.0.1:4000/api/admin/games -H "Authorization: Bearer $TOKEN" \
  | jq --arg c hash-color '.items[] | select(.code==$c) | {code,enabled}'
```

- 小程序：完全关闭再打开 → 首页「游戏大厅」→ 应出现对应新游戏（哈希猜色 / 幸运转盘 / 哈希翻牌）→ 进入后应有「本轮承诺哈希」、选项、「开始挑战」；提交后看到 Roll、结果、「验证」「再来一次」。老三款仍正常。
- 只开 flag 没开模块：大厅能看到但显示「暂未开放」、按钮灰掉——预期，去「游戏管理」启用模块。
- 只开模块没开 flag：大厅里看不到——预期，去「功能开关」打开 flag。
- **单款回退**：后台「功能开关」该行点「停用」（立即生效）→ 小程序重开，大厅里该游戏消失、直连 URL 也进不去 → 再到「游戏管理」把对应模块「停用」。

### 6.2 `v04.achievements`（成就）与 `v04.cosmetics`（装饰）

- 这两个没有对应游戏模块，只有功能开关本身。
- **这一版前端还没有成就页/装饰页（第二批 0009+ 仍在开发），建议保持关闭，不要开。** 即使打开，小程序也看不到任何入口或变化，只会让开关离开“已验证的默认态”。
- 若后续交付并验收后需要开（按发布方当时文档）：后台「功能开关」→ 对应行「启用」→ 确认 → 验证：
  ```bash
  curl -s http://127.0.0.1:4000/api/features -H "Authorization: Bearer <用户 token>" | jq '.items'
  # 或管理员接口看该 key enabled=true
  ```
  回退：该行「停用」。

### 6.3 `v04.rewards`（平台内部虚拟权益，`requires_approval=true`）

- 该行固定显示「需批准」。只有 `super_admin` 有操作按钮；`operator` / `viewer` 只读。
- **流程：必须先「批准」再「启用」，两步分开，批准不会自动启用：**
  1. 「功能开关」→ 该行点「批准」→ 弹窗「确认记录批准？」→ 点「确认批准」→ 提示「已记录批准；开关仍为关闭状态，请另行确认启用。」，状态仍为「已关闭」，批准人/批准时间出现。
  2. 再点「启用」→ 确认弹窗额外提示该开关对应平台内部非现金虚拟权益 → 点「确认启用」→ 状态「已启用」。
  3. 未批准直接启用会被后端拒绝（403 `FEATURE_APPROVAL_REQUIRED`），UI 也不会给出启用按钮。
  4. 验证：
     ```bash
     curl -s http://127.0.0.1:4000/api/admin/features -H "Authorization: Bearer $TOKEN" \
       | jq '.items[] | select(.key=="v04.rewards") | {key,enabled,requiresApproval,approvedBy,approvedAt}'
     ```
- **但：这一版前端没有兑换商城/权益页，开了用户也看不到入口。建议本次保持关闭**；批准动作只写平台内部审批记录，不代表已完成法律或平台政策审核。待前端与第二批后端交付、并完成所需审核后再按上面流程操作。
- 回退：该行「停用」（批准记录保留）。

### 6.4 当前状态一键核对

```bash
curl -s http://127.0.0.1:4000/api/admin/features -H "Authorization: Bearer $TOKEN" \
  | jq -r '.items[] | "\(.key)\t\(.enabled)\t\(.requiresApproval)"'
curl -s http://127.0.0.1:4000/api/admin/games -H "Authorization: Bearer $TOKEN" \
  | jq -r '.items[] | "\(.code)\t\(.enabled)"'
unset TOKEN
```

---

## 7. 回滚方案

按代价从轻到重，先试 A。

### A. 只关功能（最轻，不重启）

后台「功能开关」把本次开过的 v04 开关逐个「停用」→「游戏管理」把对应模块逐个「停用」。小程序重开后立即回到原可见范围；积分、任务、开关配置等数据都保留。

### B. 代码回滚到 v0.2.0（`8ad5698`），库不恢复

```bash
# 0) 确认工作区没有别人未提交的改动（有就错开窗口，不要 stash/覆盖别人的工作）
git status --short

# 1) 停 API（按端口找 PID，别用 pkill）
PID=$(lsof -nP -tiTCP:4000 -sTCP:LISTEN | head -1); echo "$PID"; kill "$PID"
for i in $(seq 1 20); do lsof -nP -iTCP:4000 -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 0.5; done

# 2) 切回 v0.2.0（建议新分支或 detached，避免停在旧提交上继续开发）
git switch --detach 8ad5698
ls database/migrations     # 此时应只有 0000_init.sql、0001_games.sql；确认没有未提交的 0009+ 残留

# 3) 依赖 & 重建 v0.2.0 前端（Fastify 启动时注册静态路由，必须先构建再起 API）
pnpm_config_verify_deps_before_run=false pnpm install --frozen-lockfile
pnpm_config_verify_deps_before_run=false pnpm build

# 4) 起 API
nohup pnpm_config_verify_deps_before_run=false pnpm start:api >> .runtime/api.log 2>&1 &
sleep 3; curl -s http://127.0.0.1:4000/api/health; curl -s http://127.0.0.1:4000/api/status | jq '{version,stage}'
```

**为什么回滚代码不需要删表（兼容性）：**

- `0002`–`0008` 对旧库只做加法/放宽：
  - 新增表：`point_accounts`、`point_ledger`（只追加触发器）、`task_definitions`（5 条种子）、`user_task_progress`、`feature_flags`、`growth_rewards` 等；
  - 旧表 `invite_bindings` 只加了一个可空列 `share_channel`（0005），`events` 加了一个索引（0006）；
  - `0003` 把 `notifications.type` 的 CHECK 约束**放宽**为 8 种允许类型（旧类型仍包含在内）；
  - `game_modules` / `game_rule_versions` 追加 3 款新游戏（`enabled=false`）及规则快照。
- v0.2.0 的代码不认识这些新表/新列，留着不影响它的查询和写入（新列可空、CHECK 更宽、旧数据全部合法）。**回滚代码不需要 `DROP TABLE`，也不要去删表或手工改约束。**
- 唯一可见差异：`GET /api/games` 在 v0.2.0 下会多返回 3 款新游戏（`enabled=false`），而 v0.2.0 前端不认识它们。如果小程序大厅出现异常显示，直接采用方案 C 连数据一起恢复到备份点（备份点在 v0.2.0 时期只有 3 款）。

### C. 代码 + 数据一起回滚到部署前（最保险）

> ⚠️ 会丢弃部署后产生的所有数据（新用户、积分、任务领取、开关改动）。确认可接受再做。

```bash
# 1) 停 API（按端口找 PID）
PID=$(lsof -nP -tiTCP:4000 -sTCP:LISTEN | head -1); kill "$PID"
for i in $(seq 1 20); do lsof -nP -iTCP:4000 -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 0.5; done

# 2) 旧库挪到一边，不要直接 rm（留证据）
mv .pglite ".pglite.broken-$(date +%Y%m%d-%H%M%S)"

# 3) 解包 §3 的备份（顶层目录名必须是 .pglite）
tar -xzf ".runtime/backups/pglite-pre-v04-<你的STAMP>.tar.gz" -C .

# 4) 代码切回 v0.2.0 并重建前端（同方案 B 的 2~4 步）
git switch --detach 8ad5698
ls database/migrations
pnpm_config_verify_deps_before_run=false pnpm install --frozen-lockfile
pnpm_config_verify_deps_before_run=false pnpm build
nohup pnpm_config_verify_deps_before_run=false pnpm start:api >> .runtime/api.log 2>&1 &
```

- **不建议直接用 `deploy/rollback.sh`**：它固定 4000 端口、用 `pkill -f "tsx src/index.ts"`（会把 bot 一起杀掉且不重启 bot），且不处理未提交迁移残留（见 [ROLLBACK.md](ROLLBACK.md) 的限制说明）。若确实用了它，事后要手动把 bot 起回来（§8 第 1 条的重启 bot 命令）。
- 内测库是 PGlite（`.env` 无 `DATABASE_URL`），走的是解包 `pglite.tar.gz` 分支。

### D. 回滚后验证

- [ ] `curl -s http://127.0.0.1:4000/api/health` → `status: ok`
- [ ] `curl -s http://127.0.0.1:4000/api/status | jq '{version,stage,telegram}'` → `0.2.0` / `M2 / V0.2` / `connected`
- [ ] `curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:4000/api/features` → `404`（v0.2.0 没有该接口，可快速确认代码回滚成功）
- [ ] 管理员 token 查 `/api/admin/games` → 方案 C 为 3 款；方案 B 为 6 款但新三款 `enabled=false`
- [ ] 小程序：首页、邀请、游戏大厅（老三款）、「我的」正常
- [ ] bot：`tail -n 20 .runtime/bot.log` 仍为长轮询、无报错
- [ ] 若重启过隧道：按 §8 第 1 条更新 `.env`、重启 API/bot、重设菜单按钮

---

## 8. 已知坑与注意事项

1. **`trycloudflare` 临时域名每次重启都会变。** 只要重启过隧道（`deploy/tunnel.sh stop/start`、机器重启、隧道掉线重启），域名就换新，必须全套更新：
   ```bash
   deploy/tunnel.sh url                      # 拿新地址（同时写入 .runtime/cloudflared.url）
   # 1) 改 .env：WEBAPP_URL=https://<新域名>；CORS_ORIGINS 里如有旧域名一并替换
   # 2) 重启 API（让 WEBAPP_URL 生效）
   PID=$(lsof -nP -tiTCP:4000 -sTCP:LISTEN | head -1); kill "$PID"; sleep 2
   nohup pnpm_config_verify_deps_before_run=false pnpm start:api >> .runtime/api.log 2>&1 &
   # 3) 重启 bot（bot 启动时读 .env 的 WEBAPP_URL 生成内联按钮；不重启会继续指向旧域名）
   pkill -f "@hash-play/bot"; sleep 1
   nohup pnpm_config_verify_deps_before_run=false pnpm start:bot >> .runtime/bot.log 2>&1 &
   tail -n 5 .runtime/bot.log                # 等 [bot] connected as @hashtoy_bot
   # 4) 用 Bot API 重设菜单按钮（Mini App 入口指到新域名）
   set -a; . ./.env; set +a
   curl -s "https://api.telegram.org/bot${BOT_TOKEN}/setChatMenuButton" \
     -H 'Content-Type: application/json' \
     -d "{\"menu_button\":{\"type\":\"web_app\",\"text\":\"打开 HASH PLAY\",\"web_app\":{\"url\":\"${WEBAPP_URL}/\"}}}" \
     | jq '{ok, description}'
   curl -s "https://api.telegram.org/bot${BOT_TOKEN}/getChatMenuButton" \
     | jq '{ok, url: .result.web_app.url}'
   # 5) 验证新入口
   curl -s "${WEBAPP_URL}/api/health"
   node deploy/check-live.mjs "${WEBAPP_URL}"
   ```
   `BOT_TOKEN` 只在 shell 变量里用，别贴进聊天或日志。另外 BotFather 里 Main Mini App 的地址也需同步改新域名：`/mybots` → @hashtoy_bot → Bot Settings → Configure Mini App / Menu Button（由创始人在 Telegram 里操作）。
   **隧道协议诊断（2026-12-29）**：本机网络到 Cloudflare 边缘的 QUIC(UDP 443) 不稳定，cloudflared 日志反复出现 `Failed to dial a quic connection ... timeout` / `Register tunnel error`，进程仍在但 trycloudflare 域名在 Cloudflare 侧失效、公网 530；`deploy/tunnel.sh` 现默认 `--protocol http2`（TCP 443），HTTP/2 下 `Registered tunnel connection ... protocol=http2` 稳定且日志 0 ERR；如回退 QUIC 可用 `TUNNEL_PROTOCOL=quic deploy/tunnel.sh start`。重启隧道后务必用 `curl --resolve <域名>:443:104.16.231.132 https://<域名>/api/health` 复验（本机 DNS 有污染）。
2. **本机 DNS 对 `*.trycloudflare.com` 的污染。** 本机解析可能返回错误 IP，看起来像服务挂了。用 1.1.1.1 只读核对：
   ```bash
   dig +short @1.1.1.1 <域名>
   # 需要绕过本机 DNS 验证时：curl -s --resolve <域名>:443:<上面查到的IP> https://<域名>/api/health
   ```
   DNS 失败 ≠ 服务故障；本机服务看 `curl -s http://127.0.0.1:4000/api/health`。
3. **Bot Token 建议上线前（真机测试前）重置。** 交接确认 token 曾在聊天暴露（RISKS R-04）。到 BotFather `/revoke` 重新生成，写入 `.env` 的 `BOT_TOKEN`，再按上面第 1 条第 3 步重启 bot 并确认日志 connected；不要从旧备份的 `env.backup` 换回旧 token。
4. **PGlite 单进程文件锁。** 同一时刻只能有一个进程开 `.pglite`：API 在跑时不要再跑迁移 CLI、查库脚本或第二个 API 实例，否则锁冲突。迁移、tar 备份前一定先停 API（§2）。
5. **不要用 `pkill -f "tsx src/index.ts"` 停 API。** bot 也是这个命令行；用 `lsof -nP -tiTCP:4000 -sTCP:LISTEN` 找 PID。
6. **API 启动时会迁移 `database/migrations` 目录里所有 `.sql`（按磁盘文件，不看 git 是否提交）。** 未提交的 `0009+` 留在目录里会被一起迁移（§1 ①）。
7. **重新构建前端后必须重启 API**（Fastify 启动时注册静态文件路由）。
8. **`.runtime/api.pid` 可能是过期的**（写手册时内容为旧 PID）。判断进程一律以 `lsof -nP -iTCP:4000 -sTCP:LISTEN` 为准。
9. **`/api/status` 的 `version` / `stage` 这次不会变**（仍 `0.2.0` / `M2 / V0.2`，本批未 bump 版本号）。判断升级成功看：`/api/admin/features` 有 9 个开关、`/api/admin/games` 有 6 款、`/api/features` 未登录 401，以及小程序真实页面。
10. **内测收尾**：`unset TOKEN`；终端别留管理员密码；内测结束执行 `deploy/tunnel.sh stop`，不要留下指向本机的公网入口。正式上线前另按 [DEPLOYMENT.md](DEPLOYMENT.md) §3 与 R03/R04 申请批准。

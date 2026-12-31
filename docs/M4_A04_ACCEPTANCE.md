# M4-A04 · V1.0 扩展玩法 / 客服 / 风控独立验收报告

- 验收角色：Agent 03（测试与交付工程师），独立重跑，不采信开发自报数字。
- 日期：2027-01-01（Asia/Phnom_Penh）
- 基线：`main` @ `b329a87`（工作区干净；含 M4-B13–B19/B22/B16 与 M4-F07/F08/F10/F12）
- 结论：**PASS**（所有验收项通过；未发现阻塞级功能缺陷，未改代码）

## 1. 隔离与红线

| 项 | 做法 |
| --- | --- |
| 运行环境 | 独立进程监听 `127.0.0.1:4010`；独立 PGlite 目录 `artifacts/tmp-pglite-a04`；临时构建目录 `/tmp/hash-a04-web`、`/tmp/hash-a04-admin` |
| 配置来源 | 验收脚本用显式合成 env + `loadConfig(env)` 启动 `createApp`，**不调用 `loadLocalEnv()`，不读取项目 `.env`**；`BOT_TOKEN`/管理员密码/用户资料均为隔离合成值 |
| 线上保护 | 未触碰线上 `4000`、`.pglite`、`apps/*/dist`、`.env`、bot、隧道；未对 `.pglite` 跑迁移；未改动任何线上 flag；只对隔离库开启所需 flag/宝箱池 |
| 清理 | 验收结束后关闭临时 4010 服务并删除临时 PGlite 目录；结束时确认 4010 无监听、线上 4000 `/api/health` 仍 200 |
| 独立复算 | 验收脚本使用 Node `crypto` 独立实现 SHA-256 / HMAC-SHA256 / 解谜前缀暴力求解 / 宝箱累计概率抽样，**不调用 `packages/game-engine` 的复算函数** |

## 2. 逐项验收结论

| # | 验收标准 | 结论 | 证据 / 命令与数字 |
| --- | --- | --- | --- |
| 1 | 全量自动化测试通过 | **PASS** | `pnpm_config_verify_deps_before_run=false pnpm test` → **71 文件 700 passed / 0 failed / 0 skipped**（85.99s）；`artifacts/vitest-results.json`（gitignored） |
| 2 | 类型检查通过 | **PASS** | `pnpm_config_verify_deps_before_run=false pnpm typecheck` → 退出码 **0**（database、achievement-engine、game-engine、point-engine、shared-types、api、bot、web、admin 全部 Done） |
| 3 | 新玩法独立 HTTP 验收：承诺-揭示可复算一致、并发仅 1 人成功、概率和 100%、冷却/日限并发仅 1 次、`STAGE_LOCKED`、跨用户 404/403、flag 关闭 403 | **PASS** | 独立脚本 `artifacts/m4-a04/http-checks.ts`（tsx，真实 HTTP）：**9/9 检查组 PASS**；原始结果 `docs/evidence/m4-a04/http-results.json`、日志 `docs/evidence/m4-a04/http-run.log` |
| 4 | 客服中心 / 风控审计：跨用户越权、关闭工单 409、告警处置写审计、viewer 只读、纯文本 XSS | **PASS** | 同上 A04-SUPPORT / A04-RISK 组全部通过 + 真实 Chrome XSS 断言通过（见 §4） |
| 5 | 禁词扫描：`提现/兑换现金/充值/下注/赔率/奖金/返佣` 在 web/admin/api `src` 0 命中 | **PASS（附注）** | `docs/evidence/m4-a04/banned-words-scan.txt`：web/admin 0 命中；api src 仅 `team-challenges.ts:45` 敏感词**黑名单定义**一行含 5 词（非用户可见文案/接口字段）。详见 §5 |
| 6 | 真实 Chrome headless 390×844 浅/深色关键页无横向溢出、console error 0 | **PASS** | 独立脚本 `artifacts/m4-a04/browser-check.ts`：**3/3 检查、41 断言 PASS**；7 路由 × 浅/深色溢出 delta 均 0、页面 JS error 0、意外失败请求 0；`docs/evidence/m4-a04/browser-results.json`、`browser-run.log` |
| 7 | 关键截图 2–4 张存 `docs/evidence/m4-a04/` | **PASS** | 4 张：`games-light-390.png`、`hash-racing-dark-390.png`、`duel-light-390.png`、`chest-dark-390.png`（已肉眼核验内容正确） |

> 未通过项：**无（0 FAIL）**。

## 3. 新玩法 / 客服 / 风控独立 HTTP 结果明细

隔离实例：`artifacts/m4-a04/http-checks.ts` 启动 4010 + 全新 `artifacts/tmp-pglite-a04`，自动迁移 `0000–0020`，先验证所有 V1.0 用户/管理端接口在 flag 默认关闭时 403 `FEATURE_DISABLED`，再在隔离库开启 flag 逐项验证。并发请求使用 `Promise.all` 真实 HTTP 并发。

### A04-FLAGS（默认关闭与鉴权）
- 管理员开关列表 23 个；`v10.games.racing / puzzle / duel / team_challenge / hash_stages / explore_chest / support / risk / dsh_status / factory` 默认 `enabled=false`。
- 23 个用户/管理端端点 flag 关闭均 `403 FEATURE_DISABLED`（错误结构含 `requestId`）。
- 无 token / 用户 token 访问管理端 / 管理员 token 访问用户端均 `401`。

### A04-RACING（哈希赛车）
- 双层门禁：flag 关 → `403 FEATURE_DISABLED`；flag 开 + `hash-racing` 模块关 → `403 GAME_DISABLED`（承诺不被消费）；开启模块后可玩。
- 承诺-揭示：`SHA256(serverSeed) === serverSeedHash === 承诺哈希`；独立复算 `roll`、冠军赛道（`roll % 5`）、5 赛道 × 12 帧轨迹与 `/api/games/racing/rounds/:id/trace` 返回的 `ranking/tracks/frames` **逐帧完全一致**；`verify` 与 `trace` 的 `valid=true`。
- 幂等：同 key 重试返回同一 `round.id`，`history?game=hash-racing` 仍仅 1 局；同 key 换 option → `409 IDEMPOTENCY_CONFLICT`。
- 越权：他人访问 trace/verify → `404 NOT_FOUND`；非法 UUID → 400；响应无 `bet/odds/payout/stake/wager/jackpot/deposit/withdraw` 字段。

### A04-PUZZLE（每日哈希解谜）
- `GET /api/puzzles/today`：`Cache-Control: no-store`，响应无 `answer/answerHash/answer_hash/solution`；按 `sha256(periodKey + ":" + n)` 前缀独立暴力求解得到答案，响应不含答案明文。
- 错答用户：5 次错答逐次 200 计次（`attemptsUsed 1→5`），第 6 次 `409 PUZZLE_ATTEMPTS_EXHAUSTED`，积分不变。
- 并发正确：8 并发提交 → **恰好 1 次 200**（`granted {hp:3, xp:8}`）、**7 次 409 `PUZZLE_ALREADY_SOLVED`**；积分净增 **+3 HP / +8 XP** 仅一次；重复提交 409；错答用户与正确用户状态互不影响。
- 输入校验：非法答案/多余字段 400；未知题目 404；管理端出题响应无答案/哈希；viewer 出题 403 并写 `admin.puzzle.write_denied` 审计。

### A04-DUEL（好友对战）
- 建房 `201`，8 位房间码，响应无 `serverSeed/creatorSeed/opponentSeed`；自战 `400 DUEL_SELF_NOT_ALLOWED`。
- 并发加入：8 个不同用户并发加入同一房间 → **1 次 200，7 次 409 `DUEL_FULL`**。
- 揭示：返回三 seed；`SHA256(serverSeed)===serverSeedHash`；双方 roll / 胜负与独立 HMAC 复算完全一致；`verification.valid=true`。
- 奖励：双方固定 **+1 HP / +2 XP**（与输赢无关），无任何扣除/转移；重复揭示幂等不重复发奖；响应无赌注类字段。
- 越权/状态：非参与者查看 `404 DUEL_NOT_FOUND`；非创建者取消 `403 FORBIDDEN`；取消后加入/揭示 `409 DUEL_INVALID_STATE`；同对手当日第 4 局加入 `409 DUEL_INVALID_STATE`。

### A04-TEAM（团队挑战）
- 队名：敏感词（提现/返佣）→ 400，超长 33 字 → 400，纯空白 → 400。
- 并发加入（`maxMembers=2`）：8 个用户抢 1 空位 → **1 次 200，7 次 409 `TEAM_FULL`**。
- 单人限 1 队：队员再建队/加入他队 `409 TEAM_ALREADY_IN_TEAM`；重复加入同队 `409 TEAM_ALREADY_JOINED`；`/api/teams/me` 响应无 `telegramId`。
- 进度与领取：未达标领取 `400 TASK_NOT_COMPLETED`；非队员领取 `404 TEAM_NOT_FOUND`；2 名成员各完成 5 局 parity 后进度为 10；**6 并发领取 → 1 次 200、5 次 409 `TASK_ALREADY_CLAIMED`**；发放 **+5 HP / +10 XP** 仅一次；另一成员亦可各领一次。
- 离队/散队：队员离队成功；队长离队后 `disbanded=true`，再按队码加入 `404 TEAM_NOT_FOUND`；viewer 改挑战 `403 ADMIN_FORBIDDEN` 并写审计。

### A04-STAGES（哈希闯关）
- 5 个种子关；关卡 1 解锁、关卡 2 锁定；未通关关卡 1 时挑战关卡 2 → `403 STAGE_LOCKED`；未知关卡 404。
- 承诺-揭示：`SHA256(serverSeed)===serverSeedHash`；独立 HMAC 复算 roll / parity 结果 / hit 一致；`/verify` 全部 `true`；跨用户 verify `404 NOT_FOUND`；非法 UUID 400。
- 幂等：同 key 同参数重试 `replayed=true` 同 `play.id`；同 key 换 `clientSeed` → `409 IDEMPOTENCY_CONFLICT`。
- 日限并发：5 并发挑战关卡 1 → **3 次 200、2 次 409 `STAGE_DAILY_LIMIT_REACHED`**；顺序第 4 次亦 409。
- 通关与领取：多次候选直至命中（独立复算命中条件 `roll%2===0`）；领取 `200 granted {hp:2, xp:5}`，积分 +2/+5；4 并发重复领取全部 `409 TASK_ALREADY_CLAIMED` 且不重复发奖；关卡 2 解锁并可挑战 200；viewer 改配置 403 并写审计。

### A04-CHEST（探索宝箱）
- 种子池默认 `enabled=false`，种子概率表合计各 100%；配置错误：概率和 99 / 101 → `400 VALIDATION_ERROR`；带 `price` 付费字段 → 400；**直接写库绕过服务层也被 DB 触发器 `chest_loot_table_invalid` 拒绝**。
- 公开概率表：启用后 `GET /api/chests` 两池合计严格 100%，`Cache-Control: no-store`，无付费字段。
- 承诺-揭示：无承诺直接开 → `409 COMMITMENT_REQUIRED`；开箱返回 `serverSeed/serverSeedHash/clientSeed/nonce=0/roll`，独立复算 `SHA256(serverSeed)` 与 `HMAC(serverSeed, clientSeed:0)` 一致；按公开概率表累计 `probability*100` 独立抽样得到的档位与 `opening.lootCode/reward.*` 完全一致；承诺轮换 `nextCommitment != old`。
- 幂等/承诺：同 key 重试 `replayed=true` 同 opening 不重复发奖；同 key 换 clientSeed / 换池 → `409 IDEMPOTENCY_CONFLICT`；过期承诺 → `409 COMMITMENT_MISMATCH` 且不消耗承诺（按规格冷却先于承诺校验，使用未冷却的 `explore_frame` 验证）。
- 并发：`cooldownSeconds=3600` 下 6 并发 → **1 次 200、5 次 409 `CHEST_COOLDOWN`**；`cooldownSeconds=0, dailyLimit=1` 下 6 并发 → **1 次 200、5 次 409 `CHEST_DAILY_LIMIT_REACHED`**。
- 装饰掉落：将 `explore_frame` 配置为 100% `frame_silver` 后新用户开箱，独立复算 roll 一致，`reward.kind=cosmetic / amount=0 / granted=true`，积分不变，`user_cosmetics` 已写入。

### A04-SUPPORT（客服中心）
- `GET /api/support/faq` 4 条；无 token 401；用户/管理员 token 不混用（401）。
- XSS：`<script>alert("a04xss")</script><img src=x onerror=alert(1)>` 作为工单正文原样存为纯文本，响应 JSON 中原样返回 JSON 字符串（未做 HTML 解析/剥离）；strict 拒绝多余字段 400。
- 跨用户：他人读取/追加/评价均 `404 TICKET_NOT_FOUND`；列表仅本人；非法 UUID 400。
- 多轮与审计：后台回复写入 `senderType=admin` 消息并置 `replied`；用户通知表出现 `support_reply`（`data.ticketId` 匹配）；审计 `admin.support.replied` 存在且 **meta 不含回复正文**；用户追问重开 `open`；评价 1–5 可更新。
- 关闭工单：用户追加与后台回复均 `409 TICKET_CLOSED`；关闭后仍可评价。
- viewer 只读：`GET /api/admin/support/tickets` 200（含 `userDisplayName`，无 `telegramId/telegram_id`）；回复/PATCH 均 `403 ADMIN_FORBIDDEN` 并写 `admin.support.write_denied` 审计（actorId=viewer）。

### A04-RISK（风控审计）
- 4 条种子规则 `action=alert_only`；viewer 可读规则/告警；viewer 改规则/扫描/处置均 403 并写 `admin.risk.write_denied`；operator 改规则 403 并写审计；super_admin 改规则 200 并写 `admin.risk.rule_updated`。
- 真实事实触发告警：
  - 高频邀请：alice 邀请码绑定 10 个新用户 → `high_frequency_invite` 告警（severity high，evidence `eventType=invite_bound, count>=10`）。
  - 解谜异常：bob 今日错答 5 次 + 另一题错答 5 次 → `puzzle_abuse` 告警（evidence `failedAttempts>=10`）。
  - 后台越权写拒绝：viewer 多次写被拒 ≥5 次 → `admin_write_denied_burst` 告警（evidence `denials>=5`；由 `GET /api/admin/risk/alerts` 读取前惰性扫描提前生成，符合 API_SPEC）。
- 显式 `POST /api/admin/risk/scan` 返回 `scannedRules=4, createdAlerts=2`（上述 2 条新告警），并写 `admin.risk.scanned` 审计；重复扫描 `createdAlerts=0`（同规则同对象时间窗去重）。
- 处置：operator 确认告警（带 note）→ 200，`status=confirmed`、`handledBy/handledAt` 写入；审计 `admin.risk.alert_updated` 含 note 且 **不复制 evidence**；非法 UUID 400、未知告警 `404 RISK_ALERT_NOT_FOUND`。
- 无多余隐私指纹：告警 evidence 无 `ip/127.0.0.1/telegramId/passwordHash`。
- 默认仅告警不自动封禁：触发告警的 alice/bob 仍可正常访问 `/api/me`（200）。

## 4. 真实 Chrome headless 浏览器验收（隔离环境）

- 构建：`pnpm --filter web exec vite build --outDir /tmp/hash-a04-web --emptyOutDir`、`pnpm --filter admin exec vite build --outDir /tmp/hash-a04-admin --emptyOutDir`（输入/输出均不触碰线上 `dist`）。
- 运行：`pnpm_config_verify_deps_before_run=false pnpm exec tsx artifacts/m4-a04/browser-check.ts`；Chrome `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` headless，视口 390×844，浅/深色两套 context。
- 隔离库开启 `v10.games.racing/puzzle/duel/team_challenge/hash_stages/explore_chest/support` 与 `hash-racing` 模块、启用 `explore_basic/explore_frame`（仅隔离库）；浏览器注入合成 Telegram `initData`（拦截自托管 `/telegram-web-app.js` 以保留测试 initData）。
- 结果（`docs/evidence/m4-a04/browser-results.json`）：
  - 路由：`/games`（游戏大厅）、`/games/hash-racing`（赛车）、`/puzzles`（解谜）、`/duel`（对战）、`/team`（团队）、`/stages`（闯关）、`/chest`（宝箱），浅/深色均加载就绪、横向溢出 delta 全部 **0**。
  - console error：真实 JS error **0**；`Failed to load resource` 过滤后均 0；意外失败请求 0（仅允许 `favicon.ico`、`404 /api/auth/dev`、`403 /api/events`）；`alert` 弹窗 0。
  - XSS 浏览器断言：`/support` 渲染含 `<script>window.__a04xss=1</script><img src=x onerror="window.__a04xss=2">` 的工单后，`window.__a04xss` 为 `undefined`、`img[src="x"]` 数量 0、无注入 script 执行、载荷以纯文本显示；console error 0。
- 截图（4 张，`docs/evidence/m4-a04/`）：`games-light-390.png`、`hash-racing-dark-390.png`、`duel-light-390.png`、`chest-dark-390.png`（客服 XSS 页截图存 gitignored `artifacts/m4-a04/support-xss-light-390.png`）。

## 5. 禁词扫描

原始输出见 `docs/evidence/m4-a04/banned-words-scan.txt`。

| 扫描范围 | 核心 7 词 `提现|兑换现金|充值|下注|赔率|奖金|返佣` | 扩展 16 词（+投注/押注/赌注/返利/抽成/变现/卡券/钱包/现金） | 英文 `withdraw|deposit|betting|odds|payout|wager|jackpot|commission|rebate|recharge|topup|cashout` |
| --- | --- | --- | --- |
| `apps/web/src` | **0 命中** | 仅 5 处合规否定表述「非现金 / 不可退换现金」 | 0 命中 |
| `apps/admin/src` | **0 命中** | 仅 5 处合规否定表述「非现金 / 不可退换现金」 | 0 命中 |
| `apps/api/src` | 5 词命中于同一行 `services/team-challenges.ts:45`：`SENSITIVE_TEAM_WORDS` **敏感词黑名单常量**（用于拒绝队名含这些词）；另有注释含「赌注」（`schemas.ts:187`）、「现金」（`chests.ts:83`、`rewards.ts:61`） | 同上 | 0 命中 |

结论：用户可见文案/接口字段 0 禁词；`apps/api/src` 字面命中仅为拒绝词黑名单定义与注释，非业务文案。若验收要求三目录字面 grep 严格 0，则需将黑名单改为 Unicode 转义（非功能缺陷，本批次未改代码）。

## 6. 缺陷与备注

- 新增缺陷：**无**（本批次未修改任何产品代码、测试或迁移）。
- 测试脚本自校记录（非产品缺陷）：初版验收脚本曾因三处测试假设不符规格而报错，核对 API_SPEC 后修正脚本：① 宝箱校验顺序为冷却→日限→承诺（改用未冷却池验证 `COMMITMENT_MISMATCH`）；② `GET /api/admin/risk/alerts` 读取前惰性扫描会提前生成 `admin_write_denied_burst`（显式 scan 新告警为 2 条）；③ JSON 响应中引号转义（改为比较解析后的字符串而非 raw text）。修正后全部通过。
- 观察项：`apps/api/src` 禁词字面扫描见 §5；`/api/dsh/status` 的 `stage` 已校准为 `M4 / V1.0`（见 M4-A06 报告与 `docs/RISKS.md` R-22）。
- 复跑脚本位于 gitignored `artifacts/m4-a04/`（`http-checks.ts`、`browser-check.ts`）；本次提交仅包含本报告、验收文档与 `docs/evidence/m4-a04/` 证据。

# DECISIONS · 关键决策记录

> 格式：编号 · 日期 · 决定 · 理由 · 影响。日期均为 2026-12-29（Asia/Phnom_Penh），除非另注。

| 编号 | 决定 | 理由 | 影响 |
| --- | --- | --- | --- |
| D-01 | 模块化单体 + pnpm workspace（apps/api、apps/bot、database、packages/shared-types） | 小团队交付快、部署简单；禁止微服务/K8s/MQ 等过度设计 | 一个 API 进程同时托管 API 与前端静态文件 |
| D-02 | 本地/测试用 PGlite，生产用 PostgreSQL 17，同一份迁移 SQL | 本机 Docker 暂停、不能共用别的项目数据库；PGlite 与 PG 方言一致 | `connectDb` 由 `DATABASE_URL` 决定驱动；测试零外部依赖 |
| D-03 | 用户会话用不透明随机 token（库中只存 SHA-256），不用 JWT | 需要可立即吊销（登出、封禁） | `sessions` 表；`Authorization: Bearer` |
| D-04 | 管理员独立账号表 + 独立会话 + scrypt 密码（Node 内置） | 不引入 argon2 原生编译依赖；与用户体系隔离 | RBAC `super_admin/operator/viewer`，viewer 只读 |
| D-05 | 邀请反作弊「服务层 + 数据库触发器」双保险 | 服务层给用户友好错误码；触发器防绕过（脚本/未来代码路径） | 首绑不可改、自邀、循环、绑定表只追加在库层强制 |
| D-06 | 无效/不存在的 ref 静默忽略（`ignored`），不报错 | 分享链接被截断、旧码等不应阻断注册 | 响应 `inviteBinding.status = ignored`，`reason = INVITE_NOT_FOUND` |
| D-07 | 好友动态只写站内通知，机器人绝不发私信 | 隐私与反骚扰；尊重 `notify_opt_in` | `notifications` 表；bot 只响应 /start、/help |
| D-08 | 内测期用 Cloudflare 免费隧道，**单域名 + 同源** | 无需服务器/域名费用、无需开放本机端口；同源免跨域、Cookie/CORS 简单 | Fastify 托管 `apps/web/dist`（/）与 `apps/admin/dist`（/admin）；隧道 → `http://127.0.0.1:4000`；`TRUST_PROXY=1`；见 DEPLOYMENT.md |
| D-09 | 机器人改用 **@hashtoy_bot**（id 9272022162） | 创始人提供的新机器人；原任务里的 @ycycc998_BOT 作废 | 代码默认 `BOT_USERNAME=hashtoy_bot`，链接形如 `https://t.me/hashtoy_bot?startapp=<CODE>`；`.env` 已写入 token（不入 git） |
| D-10 | 邀请码格式 8 位 `[A-Z0-9]`（去 I/O/0/1），链接用 Telegram `?startapp=<CODE>` | `startapp` 直接把参数带进 Mini App initData 的 `start_param`，无需 `?start=` 私聊 | 前端无需拼 ref 参数；`/start` 也支持 `ref_<CODE>` 形式 |
| D-11 | 管理后台只返回掩码 telegram_id（`12****89`） | 最小可见原则，运营看板不需要完整 tg id | 列表/详情均无 telegramId 字段 |
| D-12 | 后端只返回错误码，不返回多语言文案 | i18next 只在前端；避免后端文案与语言漂移 | `message` 仅作英文调试，前端按 `code` 映射 |
| D-13 | `/api/status` 解析 `docs/TASKS.md` 与 `artifacts/vitest-results.json`，文件缺失时如实返回 0 / `available:false` | DSH 只读监控需要真实进度；不伪造数字 | 未跑测试、未发布时显示 0 / null |
| D-14 | 静态托管目录不存在时自动跳过 | 前端尚未构建时 API 与测试仍可独立运行 | 未构建时 `/` 返回 JSON 404 |
| D-15 | dev 登录仅 `HASH_PLAY_DEV_AUTH=1` 且非 production 才注册路由 | 测试/演示需要；生产绝不能存在后门 | 关闭时 `/api/auth/dev` 直接 404（路由不存在） |
| D-16 | 早期计划里的 Caddy 保留给「正式域名」阶段，内测不用 | 隧道已提供 HTTPS；少一个组件 | `deploy/Caddyfile` 仅作为正式域名时 `reverse_proxy api:4000` 配置 |
| D-17 | 前端测试不做独立测试工程：在仓库根 `vitest.config.ts` 里配 `@web` / `@admin` 别名，需要 DOM 的用例（`tests/web/web-app.test.tsx`、`tests/admin/admin-app.test.tsx`）用文件级 `// @vitest-environment jsdom`，全局环境仍是 `node`，依赖 jsdom + `@testing-library/react` + `@testing-library/jest-dom/vitest`（`tests/setup.ts`） | 一套 `pnpm test` 跑完后端与前端，避免前端各自再装一套 vitest、避免 jsdom 拖慢后端集成测试；`pool: 'forks'` + 串行文件保证 PGlite 用例互不干扰 | 新增前端用例只需放 `tests/web` 或 `tests/admin` 并显式声明 jsdom；`pnpm test` 输出 179 项 / 14 文件 |
| D-18 | 登录页是否显示「开发登录」卡片，靠前端探测 `POST /api/auth/dev`（空 body 返回 400 视为已开启，404 视为未开启） | 不想新增一个「dev 登录是否开启」的公开接口，也不想把 dev 开关暴露给用户；空 body 触发 zod 校验错误码正好可区分「路由存在」与「路由不存在」 | `apps/web/src/lib/devAuth.ts` 的 `probeDevAuth()` 只返回布尔值；生产环境该路由 404，卡片永不出现；签名由 Vite dev 插件 `/__dev/sign` 代签，构建产物中不存在 |
| D-19 | 好友用户名与通知里的好友用户名在前端做掩码（如 `alice` → `a***e`），后端仍返回原值 | 好友列表是展示场景，没必要让用户名完整暴露在界面上（截图、录屏、投屏都可能外泄）；后端保留原值以便搜索与对账 | `apps/web/src/lib/utils.ts` 的 `maskUsername()` 统一处理；`tests/web/web-app.test.tsx` 断言页面不出现完整用户名 |
| D-20 | 管理后台 `viewer` 角色只读：详情页禁用封禁/解封按钮并显示只读提示，前端不做任何写请求 | 后端已按 RBAC 拒绝写操作，但让只读角色看到可点的按钮会误导运营；前端显式只读可避免无意义的 403 往返 | `apps/admin/src/lib/utils.ts` 的 `canWrite(role)` 只放行 `super_admin` / `operator`；`tests/admin/admin-app.test.tsx` 断言 viewer 不弹确认框、不发 `PATCH` |
| D-21 | M2 使用 SHA-256 承诺 + HMAC-SHA256 前 8 hex 取模 10000，seed 为 UTF-8 hex 字符串 | 按指定 v1 实现，可用 Node/Web Crypto 独立复算；取模有极小数学偏差，非完全均匀，不宣称无偏 | 三款只判定 hit，无金额/奖励字段；规则变化须新算法实现与版本审查 |
| D-22 | 强制先 GET 承诺，play 原子揭示并生成下一承诺；待用 seed 单独存表 | 比同时返回本轮 hash+seed 更能证明事前承诺；用户跨游戏共用待用 seed，nonce 分游戏 | 可选 commitmentHash 检查过期；客户端应保存 hash 并提交；无单独 reveal 路由，所有成功 round 立即 revealed |
| D-23 | 锁 users 行串行化同用户 play/get commitment，模块共享行锁同步启停 | PostgreSQL/PGlite 均支持，无进程锁/队列；幂等 key 按用户唯一 | 历史只追加；旧轮重试可在模块禁用时返回；nextCommitment 返回当前值，不属于不变 round |
| D-24 | 新规则版本仅追加已实现规则的同义快照，不自动激活 | 不接受任意脚本、概率或用户定制规则，避免后台控制结果 | 当前规则 v1；改变判定函数须代码审查/迁移，本批不做规则激活功能 |
| D-25 | pending seed 明文保存在受控数据库，不新增加密密钥 | 当前无需改 .env；少依赖；API 和日志不泄露 pending seed | 无法防御数据库读取泄露，要求存储/备份加密；新迁移未触碰现有运行库 |

| D-26 | M2 前端重试保留完整请求体和 idempotencyKey，网络/5xx/不确定响应期间锁定选项 | 避免同一次用户意图产生多个轮次；同步 ref 锁防同一渲染内双击 | 成功清空；明确 4xx 可重新发起；承诺不匹配必须重新读取再由用户点击 |
| D-27 | 验证页只展示服务端 boolean，下一轮显式重新 GET commitment | 遵循本批交付契约，不实现额外算法；不缓存登录会话内旧承诺 | 验证访问仍限当前用户；真实成绩文本分享附邀请链接，不提供跨用户轮次查询 |
| D-28 | 新构建只在 4010 隔离实例验收，结束恢复两端既有 dist | 旧 4000 尚无 M2 接口，且静态资源在 API 启动时登记，直接覆盖新文件会不匹配 | 发布时需成套构建/迁移并重启目标 API；本批不执行部署，临时实例结束即停 |

| D-29 | v0.2.0（M2）发版：版本号 0.1.0 → 0.2.0，`APP_VERSION='0.2.0'`、`CURRENT_STAGE='M2 / V0.2'` | M2 为新增功能的次版本升级；版本/阶段由 shared-types 单一常量提供，/api/status 与 Me 页共用，避免前后端漂移 | 仅改 7 个 package.json、shared-types 常量与引用它们的测试断言；无新增依赖或接口变更 |
| D-30 | M3 周期键与「今日」统计统一采用 `Asia/Phnom_Penh`（UTC+7，无夏令时）；新手/成就任务使用 `lifetime` | 与仓库进度/变更日志时区一致，避免用户跨日体验与后台口径不一致 | `point-engine` 纯函数计算 `YYYY-MM-DD` 与当日 UTC 起点；`GET /api/tasks` 返回 `periodKey` 与 `timezone` |
| D-31 | 挑战完成（`play`）采用「混合模式」：自动发放与输赢无关的固定 `game_complete`（+1 HP/+2 XP，日限 5 次，按 `roundId` 幂等）；任务奖励（`newbie_first_game`、`daily_play_3`）仅推进进度、由用户手动领取 | 兼顾即时反馈与任务页互动留存；全部在同一 `play` 事务与用户行锁内完成，幂等重试不重复计数或发奖 | 每日签到也并入任务 `daily_signin`，不另设 `/api/signin` 接口；红线内无任何投注/输赢挂钩逻辑 |
| D-32 | 账本采用只追加触发器 + `(user_id, idempotency_key)` 唯一约束，XP 严格只增不减 | 与 `game_rounds` 防篡改做法一致；避免并发重试双发或误操作把 XP 扣负、HP 扣负 | `point_ledger` 禁止 UPDATE/DELETE；管理端 `adjust` 与任务 `claim` 必须先锁 `users` 行再写账本与账户 |
| D-33 | 历史已满足条件的用户在读取 `/api/tasks` 或领取时对齐真实业务表事实（`users.invited_by`、`users.nickname`、`game_rounds`） | M1/M2 已产生真实用户，迁移上线后不应让其新手任务卡在 0；只读合并避免 GET 写库 | 严格源自真实表行，不伪造进度或积分 |

| D-34 | M3 前端不从规则推算 play 奖励，结果页只引导任务中心 | PlayGameResponse 无奖励字段，日限/幂等由后端决定 | 领取提示仅取 granted；积分/进度/账本均取接口；满级按 nextLevelXp=null |
| D-35 | HP 说明使用“免费、平台内部非现金娱乐、不可交易或换取真实货币” | 保留语义并满足前端禁词检查，清除历史说明中的禁词 | 无资金类入口；XP 只增；后台确认展示用户/币种/变动/原因，重试保留幂等 key |

| D-36 | M4 B01–B04 按创始人本次派工先开发并隔离验证；不视为完成 M3 A08/A09 或授权部署 | M4 草案前置仍未全部收口，当前授权是后端第一批 | flags 与新模块默认关闭；运行版/版本号不变 |
| D-37 | 本批 flag 使用 v04.hash_color/lucky_wheel/hash_flip/achievements/cosmetics/rewards，用户 GET 返回 items | 本次明确任务优先于 M4_SPEC 草案；避免总开关和别名歧义 | 六个种子仅 rewards requires_approval=true；草案 rollout/approval_note 留待需求确定 |
| D-38 | 仅 super_admin 可通过独立 approve 记录批准；批准不自动启用；角色及审批拒绝均持久审计 | 防止 PATCH 注入批准字段或异常回滚丢失拒绝证据 | 敏感能力先审后开；用户视图只给有效 enabled |
| D-39 | 新游戏 flag 在路由与事务内检查，关闭后 play 重试也拒绝，历史/verify 保持可读 | 新能力关闭态强隔离，flag 行共享锁同步管理写入 | 旧三款原幂等行为不变；跨六款共享每日五次固定积分 |
| D-40 | 0004 仅交付新游戏种子；后续 B05–B07 使用后续迁移序号 | 本批未授权实现后续业务，避免后续修改已应用迁移造成漂移 | 成就纯引擎无 IO，B05 负责真实聚合、事务与幂等发放 |

| D-41 | 成就进度 `GET /api/achievements` 每次从真实事实表只读聚合（不写 `user_achievements`）；`POST .../claim` 在 `users` 行锁事务内写 `point_ledger`（幂等键 `ach:<code>:HP` / `:XP`）、幂等发徽章并尊重 `notify_opt_in` 写 `achievement_unlocked` 通知 | 与 D-33 一致，避免读取副作用与伪造进度；行锁+唯一键保证并发领取仅一次成功；`hp` 指正向 HP 账本累计而非当前余额（种子文案为「累计获得 100 HP」） | 阈值/奖励以 0009 种子为准；未解锁 400、重复领 409；`puzzleSolvedCount` 无解谜表时恒为 0；徽章发放不依赖 `v04.cosmetics` 是否开启，展示仍受该 flag 控制 |
| D-42 | 装饰资源只接受内置白名单键 `COSMETIC_ASSET_KEYS`（shared-types 定义），数据库校验 code/asset 格式但不存 URL；佩戴键存 `users.avatar_cosmetic/frame_cosmetic/badge_cosmetic`；展示层 `effectiveEquipped` 对禁用/类型不符/不存在回退 `null` 且不清除已选键 | 满足禁外部 URL（防 XSS/SSRF）与「禁用不影响已拥有者回退默认」验收；避免展示与存储耦合 | 用户端主路径 `GET /api/cosmetics`，保留 `GET /api/profile/cosmetics` 别名；`PATCH /api/me/cosmetics` 兼容 `avatar/frame/badge` 与旧字段名 `avatarCode/frameCode/badgeCode`；`/api/me` 与 `/api/invites` 附带 `cosmetics` 且不含 `telegramId`；`(type, asset_key)` 唯一，后台新建不能复用已有 key（409 `COSMETIC_ALREADY_EXISTS`） |
| D-43 | 内部权益 flag 沿用 `v04.rewards`（草案 `v04.rewards_redeem` 作废）且必须批准；`reward_items.grant_type` 由 zod + 数据库 CHECK 锁定 `cosmetic/title/event_pass`；库存用单列 `stock` 条件扣减；`title`/`event_pass` 仅在只追加 `reward_redemptions` 记录凭据，不新建表 | 与 D-37 开关命名一致；单列库存条件更新在并发下不超卖；只追加记录即可作为用户权益凭据，减少无用表 | 兑换事务锁 `users` 与 `reward_items` 行，写负向 HP 账本（幂等键 `reward_redeem:<key>:HP`），XP 不变、HP 不变负；同 key 同权益 `replayed:true` 且不重复扣，同 key 换权益 409 `IDEMPOTENCY_CONFLICT`；无现金/卡密/实物字段与路由 |
| D-44 | 成就/装饰/权益管理端读取列表不受业务 flag 门禁，写入仅 `super_admin`/`operator`，`viewer` 先持久化拒绝审计再 403；新增共享守卫 `lib/admin-write.ts` | 关闭态需要提前配置目录与开关；与 M3/M4-B01 的拒绝审计口径一致 | 拒绝审计 `admin.achievement.write_denied` / `admin.cosmetic.write_denied` / `admin.reward.write_denied`；成功审计 `admin.achievement.updated`、`admin.cosmetic.created/updated`、`admin.user.cosmetic_granted`、`admin.reward.created/updated` |
| D-45 | B05–B07 使用独立迁移 0009–0011，不回写 0000–0008；表/字段按实现落地为 `metric_key/threshold/badge_key`、`stock`、`users.avatar_cosmetic/...`；`features-api` 迁移计数改为 12 并把 0009–0011 纳入重复执行幂等验证 | 遵守 D-40 迁移只追加；实现字段与草案差异以 shared-types/DB 实际为准并记录在 API_SPEC | 本地仅用内存 PGlite 与 4010/artifacts 隔离目录验证，不迁移运行库；前端 F03/F04 与独立验收仍待后续 |
| D-46 | B08 迁移编号顺延为 `0012_v05_crm_ops.sql`（草案 0005 已被增长 G02 占用），一次建齐标签/备注、活动/参与、消息模板/派发、反馈工单/回复、日指标快照与 4 个 flag；`v05.crm/analytics/campaigns/feedback` 全部默认关闭、`requires_approval=false` | 避免回写已应用迁移；B11/B12 后续直接复用表与默认关闭 flag；商业化活动仍按任务口径另行审批 | 无敏感隐私/支付列；备注/反馈正文纯文本 1–2000；活动奖励仅固定 HP/XP/内置装饰 |
| D-47 | CRM 管理端接口统一受 `v05.crm` 门禁（与 V0.4 管理列表不受业务 flag 门禁不同，按本批任务显式约定）；`GET /api/admin/users` 仅当携带 `tag/level/minLevel/maxLevel` 且 flag 关闭时 403，无新参数的既有请求保持 200；列表/详情追加 `level/tags/notes` 为附加字段（flag 关时 `tags/notes=[]`） | 关闭态新能力隔离且不破坏既有后台页面与测试 | 写仅 super_admin/operator；viewer 先持久审计 `admin.crm.write_denied` 再 403；标签 `code` 由名称派生（非 ASCII 回退 `tag_<hex>`）；`PUT` 覆盖式；备注审计只记 `noteId/length` 不复制正文 |
| D-48 | `analytics/channels` 使用粗渠道 `invite_bindings.channel` + `unattributed`，`funnel` 仍看 `share_channel` 不合并；时间口径 UTC+7（`Asia/Phnom_Penh`）+ 固定 +7h SQL 偏移，复用 `resolveFunnelRange` 强制 ≤90 天；DAU = `events ∪ game_rounds ∪ users.last_seen_at` 去重；WAU = 截至 `to` 最近 7 个自然日去重；留存 D+1/D+7 以 `events ∪ game_rounds` 计算；HP 通胀比 = 全时段正向 HP 账本累计 / 区间活跃用户 | 全部指标可由库内原始 SQL 复算对账（测试逐项误差 0）；空库自然为 0/[]；不新建 events/快照依赖 | 活跃与留存口径在 API_SPEC 固定；`channels` 与 `overview` 共用 `computeRetention` |
| D-49 | 0012 不改既有 0000–0011；`features-api` 迁移计数改为 13、flag 列表纳入 4 个新 `v05.*`；新增错误码 `TAG_NOT_FOUND`/`TAG_ALREADY_EXISTS` 并同步 admin/web 中英文案与审计动作标签；CORS 允许 `PUT` | 迁移序号与开关列表是既有测试的显式断言；前后端错误码与 i18n 对齐测试要求同步 | 本地仅内存 PGlite 与 `artifacts/tmp-pglite-v05b`（4010）验证并已停临时进程；未触碰线上服务/库/开关/dist |
| D-50 | 消息自动化复用 `v05.campaigns` 开关（0012 仅种 4 个 `v05.*` flag，不新增迁移/flag）；模板筛选按迁移实际列 `audience_filter` 仅支持 `levelMin/levelMax`；派发写入 `notifications.type='campaign_notice'`，先以 `message_dispatches.idempotency_key` 唯一索引占位，单批上限 5000、每批 1000 插入；跳过无 `notify_opt_in` 与超上限用户，计数保存真实 `total/enqueuedCount/skippedCount` | 与迁移/任务口径一致且避免改已应用 0012；占位幂等键在并发下也只成功一次 | 重复 key 返回 409 `IDEMPOTENCY_CONFLICT` 且不重复写通知；不调用 Bot 私信；`viewer` 写审计 `admin.notification.write_denied` |
| D-51 | 活动参与在 `join` 时一次性记录参与并发放固定 HP/XP/内置装饰（无独立 claim 路由，奖励存在时写 `claimed_at`）；过期/未开始/未启用均 `403 CAMPAIGN_INACTIVE`；反馈正文与回复纯文本 1–2000，限频按库内近 1 小时计数 5 条/小时；后台回复自动置 `replied` 并写 `support_reply` 通知（支持类可豁免营销开关），审计不复制正文 | 与迁移 `campaign_participations.claimed_at`、M4-B11/B12 验收口径一致；库内计数在进程重启后仍生效 | 奖励仅固定 HP/XP/白名单内置装饰键，strict schema 拒绝现金/赔率字段；用户仅见本人反馈；管理端不含 `telegramId` |
| D-52 | 哈希赛车派生固定为 `deriveRacingTrace`：冠军 = `RACING_TRACKS[deriveRoll(serverSeed, clientSeed, nonce) % 5]`；5 条赛道 × 12 步，每步增益 = `HMAC_SHA256(serverSeed, clientSeed:nonce:racing:step:trackIndex)` 首字节 % 10；冠军末帧 +1000 保证严格第一，其余按 score 降序、trackIndex 升序稳定排名 | 复用既有 `hmac-sha256-first8-mod10000-v1` 承诺-揭示与 `evaluate('hash-racing')`，任何一方可离线逐帧复算；固定加成避免同分与概率偏差争议 | `trace` 仅本人 `hash-racing` 轮次可见；`verify`/`trace` 篡改样本返回 `valid=false`；无投注/赔率/奖池字段；跨游戏沿用 `game_complete` 每日 5 次 |
| D-53 | 每日解谜按 `Asia/Phnom_Penh` 日期惰性生成/读取；`puzzle_definitions` 只存 `answer_hash = sha256(period_key + ":" + answer)` 与公开 params，不存答案明文；`user_puzzle_attempts.submitted_answer` 同样只存该 64 位答案哈希（0013 约束放宽为 1–64）；答案仅提交时在内存归一比较；管理端出题可由 params 校验答案与哈希前缀一致，缺省 params 由答案哈希前 3 位派生 | 响应、审计、库内均不落答案明文，满足「响应绝不含答案」与防枚举；与既有账本/行锁模式一致 | 每题每人上限 5 次、用尽 `409 PUZZLE_ATTEMPTS_EXHAUSTED`、已解出 `409 PUZZLE_ALREADY_SOLVED`、非法答案 `400 VALIDATION_ERROR`、跨题 60 秒 20 次 `429 RATE_LIMITED`；正确固定 3 HP/8 XP，幂等键 `puzzle:<id>:HP|XP`，并发仅 1 次发奖；`viewer` 写先审计再 403 |
| D-54 | 0013 一次性落地 V1.0 第一批所需表/模块/规则/flag（不回写 0000–0012）；`features-api` 迁移计数同步为 14、flag 15 个、规则快照 7 条；新增错误码 `PUZZLE_NOT_FOUND`/`PUZZLE_ALREADY_SOLVED`/`PUZZLE_ATTEMPTS_EXHAUSTED` 并同步 web/admin 中英文案与 admin 功能开关名称；web 字典补 `games.hash-racing`、`games.options.track_1..5`、`puzzles.hash_prefix.prompt` 供 Agent 02 使用 | 迁移序号与 flag 列表是既有测试的显式断言，按新数量同步属于契约同步；前后端错误码与 i18n 对齐测试要求同步 | 仅隔离内存 PGlite 与 `artifacts/tmp-pglite-v10b13`（4010）验证并已停临时进程；未触碰线上 4000、`.env`、`.pglite`、`dist`、bot 与隧道，未开任何线上开关 |

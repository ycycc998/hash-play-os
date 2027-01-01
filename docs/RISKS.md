# RISKS · 风险清单（V0.1）

> 等级：高 = 不解决会阻塞上线或造成安全/合规问题；中 = 影响体验或运维；低 = 可接受/后续优化。

| # | 风险 | 等级 | 现状 | 缓解 / 对策 | 责任 |
| --- | --- | --- | --- | --- | --- |
| R-01 | Cloudflare 免费隧道域名每次重启都会变（`*.trycloudflare.com`） | 中 | 已跑通临时隧道；重启仍换域名 | 每次换地址需同步改 `WEBAPP_URL`、BotFather 的 Mini App 地址；正式上线切正式域名/命名隧道（见 DEPLOYMENT.md） | ALMA / 创始人 |
| R-02 | 免费隧道无 SLA、可能限速或中断 | 中 | — | 仅用于内测；不在内测期做正式推广；中断时重启 `deploy/tunnel.sh start` | ALMA |
| R-03 | Telegram 要求 Mini App 为 HTTPS 且需在 BotFather 配置；`?startapp=` 深链依赖 Main Mini App 设置 | 高 | 已配置（创始人交接确认 Enable Mini App） | 用隧道 https 地址配置 BotFather；未配置前链接只能走 `t.me/<bot>?startapp=` 失败 → 先验证 inline web_app 按钮 | 创始人 / ALMA |
| R-04 | Bot Token 泄露 | 高 | 当前本机扫描无泄漏，但交接确认 token 曾在聊天暴露；上线前必须重置 | 不入库、不写日志（日志 redact Authorization/Cookie）、不返回前端；如泄露立即 BotFather `/revoke` | 全体 |
| R-05 | dev 登录被误开在生产 | 高 | 生产强制关闭（代码层 `isProduction` 拒绝） | 启动日志打印 `devAuth` 状态；生产 `.env` 固定 `HASH_PLAY_DEV_AUTH=0`；测试覆盖 | Agent 01 |
| R-06 | 本机 PGlite 单文件数据丢失 | 中 | 本地 `.pglite` 目录 | 内测期定期 `deploy/backup.sh`；正式上线切 PostgreSQL + 定时备份 | ALMA |
| R-07 | 限流在代理后按代理 IP 计数（所有用户共享配额） | 中 | 通道走隧道时需 `TRUST_PROXY=1` | 已在 `.env` 设为 1；限流按 `request.ip` | Agent 01 |
| R-08 | 用户通过多个 Telegram 账号刷邀请 | 中 | 「同一 telegram_id 换号算同一人」已实现；无法阻止多账号 | V0.1 只做基础反作弊；后续风控（设备/IP/速率）放 M3 | 后续 |
| R-09 | 前端未完成导致无法端到端演示 | 中 | 已缓解：前端已构建，本地 `/` 与 `/admin` 及 assets 均 200（2026-12-29） | 已有 3 用户/1 手动绑定；补新号深链自动首绑与逐屏人工验收 | Agent 02 / ALMA |
| R-10 | 管理员初始密码强度不足 / 默认密码 | 中 | 代码无默认密码，必须 `.env` 提供 | `.env.example` 占位为 `change-me-...`；生产首次部署后建议更换；seed 不覆盖已有管理员 | 运维 |
| R-11 | 审计日志表无限增长 | 低 | V0.1 无清理 | 后续加保留策略（如 180 天）与归档 | 后续 |
| R-12 | 会话表不自动清理 | 低 | 已有 `pnpm sessions:cleanup`（过期 + 超保留期已吊销会话；未配置定时任务） | 过期会话不命中查询；上线后配置定时任务调用 CLI | 运维 |
| R-13 | 正式域名/公网暴露需要额外审批与加固 | 高 | 未开始 | 仅创始人批准后才做；启用 HSTS/Caddy、监控、备份演练 | ALMA |
| R-14 | 合规红线被后续版本突破（资金/投注） | 高 | 当前无任何资金相关代码 | PRD/ROADMAP 明令禁止；任何商业化需单独审批 | 创始人 / ALMA |

## Agent 03 本批次补充（2026-12-29）

| # | 风险 | 等级 | 现状 | 缓解 / 对策 | 责任 |
| --- | --- | --- | --- | --- | --- |
| R-15 | 本机 DNS 污染导致临时域名访问异常 | 中 | 交接已出现；本批次公网 curl 可达 | 异常时只读查询 1.1.1.1 核对解析；不得把 DNS 失败等同服务故障 | ALMA |
| R-16 | PGlite 单进程锁 / 热拷贝不一致 | 中 | 合成离线库恢复通过；真实库未演练 | 维护窗口正常关闭后备份；正式迁 PostgreSQL | ALMA |
| R-17 | API/bot/隧道随 session 存活，无正式进程托管 | 高（正式上线阻塞） | 当前仍为本机内测进程 | 批准后配置托管、监控及故障恢复；本批次未动进程 | ALMA / 创始人 |
| R-18 | 尚无正式域名与生产 PostgreSQL | 高（正式上线阻塞） | R03/R04 未完成 | 创始人批准资源与发布后实施 | 创始人 |
| R-19 | rollback.sh 固定端口、宽泛 pkill；Postgres 非 clean dump 不保证覆盖恢复 | 中 | 代码审阅发现运维限制，未执行整套回滚 | 发布前隔离环境演练、空库恢复核验；本批次仅离线合成库验证 | ALMA |
| R-20 | 第三方 MPL-2.0 组件许可义务 | 中 | lightningcss 两个构建包，未改源码 | 发布时整理许可证/NOTICE；见 LICENSE_AUDIT.md | 交付 |

本批次未发现新的可确认高危代码漏洞。已知聊天 Token 暴露仍阻塞正式上线；扫描未命中不消除外部泄漏。HTTP CSP 已在 M4-B22（2026-12-31）收口启用（同源脚本/object-src none/Telegram frame-ancestors）。

证据边界：当前日志唯一 `/api/invite/bind` 完成状态为 404；后台累计绑定 1 与创始人成功交接一致，但成功路径未由日志单独定位，后续补新号真机验收时记录完整请求关联。

## Agent 03 补充（2027-01-01 · M4-A04 / M4-A06 独立验收）

| # | 风险 | 等级 | 现状 | 缓解 / 对策 | 责任 |
| --- | --- | --- | --- | --- | --- |
| R-21 | PostgreSQL 17 持续高吞吐下 3 个多查询读接口分接口 P95 略高于 200ms | 低 | 隔离 PG17.12 100 并发 × 30s（整体 1,148 rps）压测：整体错误率 0%、整体 P95 167.2ms 达标；但 `/api/puzzles/today` 205.1ms、`/api/stages` 205.9ms、`/api/chests` 206.2ms 略高于 200ms（PGlite 同压测 13 接口均 ≤165ms） | 发布前在目标生产机复测持续负载；必要时减少这些接口的串行查询、扩大 PG 连接池或按实际流量调整持续并发；当前不阻塞 M4-A06（整体指标达标） | Agent 01 / 运维 |
| R-22 | `/api/dsh/status` 与 `/api/status` 的 `stage` 字段仍为 `M2 / V0.2` | 低 | **已校准（2027-01-01）**：`CURRENT_STAGE` 已更新为 `M4 / V1.0`（`/api/status` 与 `/api/dsh/status` 共用，Me 页同步），隔离重测 `stage="M4 / V1.0"` | 已修复并单独提交；后续发布标签变化时继续同步 `CURRENT_STAGE`/版本展示 | Agent 01 / ALMA |

## Agent 03 补充（2027-01-01 · M4-A07 完整交付验收 / M3-A09）

| # | 风险 | 等级 | 现状 | 缓解 / 对策 | 责任 |
| --- | --- | --- | --- | --- | --- |
| R-23 | Telegram iOS/Android 真机端到端验收缺失（M3-A08 与 M4-A07 真机部分） | 高（正式上线阻塞） | **BLOCKED**：本机无 `adb`/`xcrun devicectl`/USB 移动设备，无独立测试 bot 与独立 HTTPS 测试入口；真机用例执行 0 项（2027-01-01 复核仍 BLOCKED）。现有证据仅为自动化测试、隔离 Chrome 390×844（A04/OPS-F08 88 断言）与内测站运行记录 | 创始人/ALMA 提供可控真机与独立测试入口后，按 `docs/A08_TELEGRAM_ACCEPTANCE.md` T01–T24 清单执行并归档；未完成前不宣称真机通过、不扩大公开推广 | ALMA / 创始人 |
| R-24 | 版本号与文档口径不一致 | 低（已部分修复） | **版本号已校准（2027-01-01，创始人同意）**：`APP_VERSION='1.0.0'`、10 个 `package.json` 升至 `1.0.0`，`CURRENT_STAGE='M4 / V1.0'`，测试与 API_SPEC 示例同步；**已随 OPS-F09 受控部署上线（线上 `/api/status` 与公网 `version=1.0.0`，web 主包 `index-BFuk4Y-E.js`）**。遗留：PRODUCT_PRD/ARCHITECTURE/LICENSE_AUDIT 标题仍写 V0.1、许可快照未重生成 | 正式发布前重新生成 `pnpm licenses list` 快照并统一 PRD/ARCHITECTURE 标题 | Agent 01 / Agent 02 / ALMA |
| R-25 | 内测站 23/23 flag 全开与正式环境默认值未区分 | 中 | 2027-01-01 OPS-F08 起内测站全部 flag（含 `v10.risk` / `v10.support` / `v10.dsh_status` / `v10.factory` 与宝箱池）`enabled=true`；正式发布时若直接沿用会默认开放风控/工厂/DSH 等管理能力。V1.1 另新增 6 个 `v11.*` flag（迁移 `0021` 种子 **默认 `enabled=false`**，未部署、未开启） | 正式发布前由创始人对各 flag 与宝箱池逐项确认生产默认值；M5 的 6 个 `v11.*` 必须先保持默认关闭，按 `docs/V11_LAUNCH_APPLICATION.md` 由创始人批准后再开启；商业化类功能（M4-B20/B21/F11/A05）未开发且须书面批准 + 法务审核后方可开启 | 创始人 / ALMA |

## Agent 03 补充（2027-01-01 · M5-A01..A05 独立验收）

| # | 风险 | 等级 | 现状 | 缓解 / 对策 | 责任 |
| --- | --- | --- | --- | --- | --- |
| R-26 | 英文源码词边界扫描命中内部标识符 `streak.bonus` / `streak-bonus-note` | 低（非用户可见文案） | 2027-01-01 M5-A01..A05 验收：中文化 10 禁词在 `apps/web/src`、`apps/admin/src` 0 命中；英文用户可见文案/渲染文本 0 命中；但 i18n key 名 `streak.bonus`（zh/en locale）与 `data-testid="streak-bonus-note"` 含英文词 `bonus`（渲染值为「第 7 日额外…」/「Day 7 extra…」） | 若后续要求英文源码字面严格 0 命中，可将 key 重命名为 `streak.day7Extra` / testid 重命名为 `streak-day7-extra`（仅标识符调整，不改用户可见文案；不阻塞本次验收） | Agent 02 |
| R-27 | 高 CPU 争用下全量前端限时测试偶发超时 / 竞态 | 低 | 2027-01-01 M5-A05 质量门禁修复前 3 次实跑 `test` 步骤 5/6（run1 `tests/web/web-app.test.tsx:455` `findByAltText` 默认 1s 超时；run2/3 `tests/web/v11-notify-prefs.test.tsx:178` 竞态，另 run2 `tests/static-hosting.test.ts` 30s hook 超时；当时本机 load average 18–86，外部工作区并行 vitest/常驻进程）。**已最小修复（独立提交 `704da6c`）**：`NotificationPrefsSection` 加载骨架改用 `data-testid="notify-prefs-loading"`（1 行，无用户可见行为变化，未改测试）；修复后全量 `pnpm test` **88 文件 845 passed/0 failed/0 skipped**（108.44s）、质量门禁 **6/6 PASS**（138.2s）、独立浏览器验收 166/166 | 剩余仅极端 CPU 争用下可能偶发的既有测试时序：`web-app.test.tsx` 分享页 `findByAltText` 默认 1s、`static-hosting` beforeAll 30s hook；建议将此类等待超时显式调至 3s+ 或在 CI/验收时独占机器运行（本次未改测试，遵守不放宽测试断言红线；不影响功能与生产行为） | Agent 02 / ALMA |
| R-28 | 榜单 60s 进程内缓存导致昵称变更最多延迟 60s 反映 | 低 | M5-B05 设计为 60s 短缓存（隐私开关 PATCH 会清空缓存、即时生效，已实测）；验收中观察到昵称修改后同一 viewer 的已缓存榜单在 60s 内仍显示旧展示名 | 规格允许的短缓存行为；若希望昵称修改也即时生效，可在 `PATCH /api/me/settings` 更新昵称后调用 `clearLeaderboardCache()`（最小改动，未在本批实施） | Agent 01 |

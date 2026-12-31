# PROJECT_MASTER · HASH PLAY OS

## 一句话定位
HASH PLAY OS 是全球轻娱乐与用户增长平台。V0.1 只做「Telegram Mini App 注册 + 邀请增长」这一件事：来的人越多、邀请关系越真实，后面 M2 的小游戏才有用户基础。

## 当前阶段（2027-01-01 · M4-A07 / A09 后更新）
- 阶段：**M4 / V1.0**（M0 审计、M1 V0.1、M2 V0.2、M3 V0.3、M4 V0.4/V0.5 与 V1.0 功能均已开发并部署内测站 `https://www.hashtoy.shop`；M4-A04/A06 PASS，M4-A07 部分通过——非真机部分 PASS、Telegram 真机端到端 BLOCKED 无设备通道；M4-A05 TODO；M3 A09 汇总 DONE）
- 目标：V1.0 正式发布待创始人书面批准（见 `docs/V1_LAUNCH_APPLICATION.md`）；批准前维持内测站，不扩大公开推广
- 版本：代码 `APP_VERSION=1.0.0`（`CURRENT_STAGE=M4 / V1.0`；2027-01-01 经创始人同意由 `0.2.0` bump；10 个 `package.json` 同步）
- 说明：本文件下方「本批交付」「需要创始人批准的事项」为 V0.1 历史记录，V1.0 现状以 `ROADMAP.md`、`TASKS.md`、`M4_A07_ACCEPTANCE.md` 与 `V1_LAUNCH_APPLICATION.md` 为准。

## 角色分工
| 角色 | 负责 |
| --- | --- |
| 创始人（Herry） | 产品决策、审批（见下方审批红线） |
| ALMA | 总调度：拆任务、分派 Agent、汇总证据、对上汇报 |
| Agent 01（架构与后端） | workspace 骨架、数据库、API、机器人、测试、部署脚本、技术文档 |
| Agent 02（前端） | apps/web（Mini App）、apps/admin（运营后台），React + Vite + shadcn/ui |

## 产品红线（不可越线）
1. 严禁真实资金投注、充值、提现、可交易奖励。
2. 不展示任何虚假用户、虚假收益、虚假在线人数。
3. 未开放功能只显示「即将开放」，不做假入口。
4. 不碰其他项目（DSH、AIOS V5.3、ORCA、OmniRoute、n8n、AiToEarn）；新项目独立目录、独立数据库。
5. 生产环境不启用 dev 登录；密钥只从环境变量读取，不写进代码、日志、前端、git。

## 需要创始人批准的事项
M0→M1 已批。以下每项仍需单独批准：安装新软件、修改其他项目、使用付费模型/API、增加服务器费用、开放公网端口、配置正式域名、修改生产数据库、正式上线、启用商业化支付、重大架构变更。
**已批（本批）**：Cloudflare 免费隧道内测（cloudflared 2026.12.2），单域名同源，隧道指向 http://127.0.0.1:4000。
**待提供**：Bot Token 已写入本机 `.env`（@hashtoy_bot），原 @ycycc998_BOT 作废；仍待确认：正式域名/VPS 与 TELEGRAM_LIVE=1 上线时间。

## 本批交付（Agent 01）
- pnpm workspace：`apps/api`、`apps/bot`、`database`、`packages/shared-types`
- Fastify API（全部 V0.1 接口，见 API_SPEC.md）、grammY 机器人、Drizzle schema + 迁移 SQL、后端 67 项自动化测试全绿
- 同源静态托管：`/` → Mini App，`/admin` → 管理后台，`/api/*` → API
- `deploy/`：docker-compose.yml、Caddyfile、.env.example、tunnel.sh、backup.sh、rollback.sh
- 文档 15 份 + 根 README

## 本批交付（Agent 02 · 前端）
- `apps/web` Telegram Mini App（dev 7878、`base: '/'`）：登录（initData + dev 登录卡片）、首页、分享、好友、通知、我的、M2–M4「即将开放」占位、404
- `apps/admin` 运营管理后台（dev 7879、`base: '/admin/'`）：登录与独立会话、仪表盘、用户列表/详情、封禁解封（viewer 只读）、邀请渠道、审计日志
- 前端测试 79 项（`tests/web` 57 项 + `tests/admin` 22 项，根目录 jsdom + `@testing-library/react`）；仓库合计 179 项 / 14 文件全绿
- `scripts/screenshots.mjs`（`pnpm screenshots`）真实 Chrome 逐页截图与 console 校验
- 仍未做：真机 Telegram 联调（`TELEGRAM_LIVE=1` 需隧道地址 + BotFather 配置）、正式域名与生产 PostgreSQL

## 关键文档索引
| 想了解 | 看 |
| --- | --- |
| 产品范围 | PRODUCT_PRD.md |
| 版本路线 | ROADMAP.md |
| 任务与状态 | TASKS.md、PROGRESS.md |
| 技术结构 | ARCHITECTURE.md、DATABASE.md |
| 接口契约（Agent 02 必读） | API_SPEC.md |
| 决策与风险 | DECISIONS.md、RISKS.md |
| 验收 | ACCEPTANCE.md、CHANGELOG.md |
| 部署/回滚 | DEPLOYMENT.md、ROLLBACK.md |
| 依赖许可证 | LICENSE_AUDIT.md |

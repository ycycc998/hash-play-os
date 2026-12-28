# LICENSE_AUDIT · 依赖许可证审计（V0.1）

> 直接依赖（均装在项目内 `node_modules`，未做全局安装）。本批次已遍历依赖许可证，实际结果见下方；旧的“全部宽松”表述已撤销。
> 采集方式：读取各包 `package.json` 的 `version` 与 `license` 字段（本机实际安装版本）。

## 运行时依赖
| 包 | 版本 | 许可证 | 用途 | 位置 |
| --- | --- | --- | --- | --- |
| fastify | 5.12.10 | MIT | HTTP 框架 | apps/api |
| @fastify/cors | 11.4.3 | MIT | CORS 白名单 | apps/api |
| @fastify/helmet | 13.2.1 | MIT | 安全响应头 | apps/api |
| @fastify/rate-limit | 11.3.1 | MIT | 限流 | apps/api |
| @fastify/static | 11.0.0 | MIT | 同源静态托管 | apps/api |
| zod | 4.6.7 | MIT | 请求校验 | apps/api |
| qrcode | 1.5.4 | MIT | 邀请二维码 SVG/PNG | apps/api |
| grammy | 1.48.1 | MIT | Telegram Bot 框架 | apps/bot |
| drizzle-orm | 0.45.4 | Apache-2.0 | ORM / 查询构建 | database、apps/api、根 |
| pg | 8.23.1 | MIT | PostgreSQL 驱动 | database |
| @electric-sql/pglite | 0.6.4 | Apache-2.0 | 本地/测试嵌入式 PostgreSQL | database |

## 开发依赖
| 包 | 版本 | 许可证 | 用途 |
| --- | --- | --- | --- |
| typescript | 5.9.3 | Apache-2.0 | 类型检查 / 编译 |
| tsx | 4.23.16 | MIT | 运行 TS（dev/start/CLI） |
| vitest | 4.1.12 | MIT | 自动化测试 |
| @types/node | 24.19.5 | MIT | Node 类型 |
| @types/pg | 8.23.1 | MIT | pg 类型 |
| @types/qrcode | 1.5.6 | MIT | qrcode 类型 |

## 外部工具 / 镜像（非包管理器依赖）
| 工具 | 版本 | 许可证 | 用途 | 备注 |
| --- | --- | --- | --- | --- |
| cloudflared（Cloudflare Tunnel 客户端） | 2026.12.2 | Apache-2.0 | 内测期公网 HTTPS 隧道 | 已装于 `~/.local/bin/cloudflared`；免费、无账号快速隧道 |
| postgres:17-alpine（Docker 镜像） | 17 | PostgreSQL License | 生产数据库 | 仅写在 `deploy/docker-compose.yml`，本机未执行 |
| node:24-alpine / caddy:2-alpine（镜像） | 24 / 2 | MIT / Apache-2.0 | 正式部署阶段 | 仅模板，未执行 |

## Node 内置能力（零依赖）
- `node:crypto`：HMAC-SHA256、SHA-256、scrypt 密码哈希、`timingSafeEqual`、随机 token
- `node:fs` / `node:path`：静态文件与配置读取

## 判断与注意事项
- **无 GPL / AGPL / SSPL / 商业限制许可证**的直接依赖。
- `qrcode` 1.5.4 为 MIT；API 只用于生成邀请链接二维码，不涉及商标问题。
- `@electric-sql/pglite` 与 `drizzle-orm` 为 Apache-2.0，允许商业使用；保留版权声明。
- 未使用 .NET 生态（无 MAUI）；未引入付费 SDK、AI 框架、队列、CRM。
- 前端依赖已安装并纳入本批次完整清单（含 React、Vite、Radix、i18next、Tailwind 等），见归档 licenses-summary.json。
- 任何新依赖必须：许可证为宽松型、记录版本与用途、不引入付费服务。

## 2026-12-29 Agent 03 实跑

`pnpm licenses list --json` 成功，含开发/可选依赖 328 条包记录（不是去重版本实例数）。完整名称/版本归档 `evidence/acceptance-2026-12-29/licenses-summary.json`。

| 许可证 | 包记录数 |
| --- | --- |
| MIT | 285 |
| Apache-2.0 | 9 |
| BlueOak-1.0.0 | 7 |
| ISC | 17 |
| BSD-2-Clause | 2 |
| BSD-3-Clause | 5 |
| MPL-2.0 | 2 |
| 0BSD | 1 |

未出现 GPL / AGPL / SSPL / UNKNOWN。lightningcss 与 lightningcss-darwin-arm64 1.33.0 标注 MPL-2.0（文件级弱 copyleft），不能归为纯宽松许可；当前未修改其源码，作为 CSS 构建工具使用。对外分发相关组件时保留许可与声明，修改受覆盖文件时核对源码提供义务。BlueOak-1.0.0 共 7 条，需一并保留声明。正式打包前整理第三方 NOTICE/许可文件，当前为元数据清点，不替代法务意见。

`pnpm audit --prod --json`：221 项依赖（213 + 8 optional），各等级漏洞均 0，结果已归档 audit.json。初次沙箱执行许可命令因 store 索引不可读失败、audit 因网络受限失败；扩展权限后重跑成功，未安装或升级依赖。

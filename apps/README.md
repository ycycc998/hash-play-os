# apps

| 目录 | 说明 | 端口 / 路径 |
| --- | --- | --- |
| `apps/api` | Fastify 后端（Agent 01）：API + 同源静态托管 + SPA 回退 | `127.0.0.1:4000`；`/api/*` |
| `apps/bot` | grammY 机器人 @hashtoy_bot（Agent 01） | 长轮询，无端口 |
| `apps/web` | Telegram Mini App（Agent 02 创建）：React + Vite + shadcn/ui + i18next | dev `7878`；构建到 `apps/web/dist`，Vite `base: '/'`，对外路径 `/` |
| `apps/admin` | 运营后台（Agent 02 创建） | dev `7879`；构建到 `apps/admin/dist`，Vite `base: '/admin/'`，对外路径 `/admin` |

同源约定：前端所有请求走相对路径 `/api/...`（不需要配 CORS）；dev 阶段在各自 Vite 配置里 proxy `/api` → `http://127.0.0.1:4000`。
接口契约见 `docs/API_SPEC.md`，类型从 `packages/shared-types` 导入。
前端构建完成后需**重启 API**，Fastify 才会注册新的静态文件路由。

# apps

- `apps/api` —— Fastify 后端（Agent 01，已完成骨架）
- `apps/bot` —— grammY Telegram 机器人（Agent 01）
- `apps/web` —— Telegram Mini App 前端（Agent 02 创建，React + Vite + shadcn/ui，dev 端口 7878）
- `apps/admin` —— 运营后台前端（Agent 02 创建，dev 端口 7879）

前端只允许调用 `docs/API_SPEC.md` 中列出的 `/api/*` 接口，错误码见 `packages/shared-types/src/index.ts`。

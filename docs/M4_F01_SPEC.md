# M4-F01 · 功能开关前端规格

负责：Agent 02。依赖：M4-B01。目标：实现 Mini App 功能开关读取与后台开关管理；所有状态来自 API，不使用本地模拟值。

接口字段与权限以 [API_SPEC.md](API_SPEC.md) 为准。所有新 flag 当前默认关闭；切换会话后需重新读取用户态 flags。

## 用户态 `useFeatureFlags()`

- 登录后请求 `GET /api/features`，解析 `FeaturesResponse.items: [{ key, enabled }]`。该接口只返回 key 与有效 enabled，不包含审批细节。
- 加载期间、请求失败、未知 key 或响应中缺少 key，统一按关闭处理；失败可提供重试入口，不得据此展示受控业务入口。
- 登出、切换用户或用户 token 失效时清除内存中的旧 flags；新会话建立后重新读取，不能沿用前一用户状态。
- 用户 token 调用管理接口应得到 401；匿名调用 `/api/features` 应得到 401。收到 401 时沿用现有会话失效处理。

六个 key：

| key | 对应能力 | 初始状态 |
| --- | --- | --- |
| `v04.hash_color` | 哈希猜色 | 关闭 |
| `v04.lucky_wheel` | 幸运转盘 | 关闭 |
| `v04.hash_flip` | 哈希翻牌 | 关闭 |
| `v04.achievements` | 成就 | 关闭 |
| `v04.cosmetics` | 装饰 | 关闭 |
| `v04.rewards` | 平台内部虚拟权益 | 关闭，需批准 |

受控功能的入口只在其 flag 有效开启时渲染，关闭时不发该业务 API 请求。新游戏还要检查 `/api/games` 中对应模块的 `enabled`；flag 与模块任一关闭，游戏入口不可用。不要只依赖模块 enabled。

## 后台管理页

- `GET /api/admin/features` 对全部管理员开放读取；列表按接口真实数据显示 key、描述、开关状态、是否需批准、批准人、批准时间和更新时间。尚无批准记录时明确显示未批准。
- `operator` 与 `viewer` 可查看状态，但不显示可操作的开关/批准控件，也不发任何写请求。
- 只有 `super_admin` 显示写控件。普通开关更新使用 `PATCH /api/admin/features/:key`，请求严格为 `{ enabled: boolean }`。
- 启用前显示二次确认，至少包含功能名称和即将生效的状态；取消不发送请求。提交中禁用重复操作。停用可以直接更新，遵循现有后台交互规范。
- `requiresApproval=true` 且还没有批准记录时，不能通过 UI 直接开启；提供独立批准操作 `POST /api/admin/features/:key/approve`（空 body 或 `{}`）。批准与开启必须分步操作；批准成功后仍为关闭状态，需要再次确认并 PATCH 启用。
- rewards 的界面需清楚标识“需批准”。批准操作只是写入平台审批记录，不应表达为已完成法律或平台政策审核；只有授权人员完成所需审核后才操作批准。
- 成功后用服务端响应 `{ feature }` 更新行状态；失败不得乐观显示成功，可提示错误并重取列表。处理 `FEATURE_APPROVAL_REQUIRED`、`FEATURE_FLAG_NOT_FOUND`、`ADMIN_FORBIDDEN`；401 按管理员会话失效处理。
- 列表读取失败时显示明确错误与重试，不能回退成默认开启或静态假数据。

## 验收清单

- [ ] 用户端登录后读取 `items`；匿名未登录时不呈现为已开启。
- [ ] 网络加载、错误、缺 key 和未知 key 均按关闭；切换用户/登出后清理旧状态。
- [ ] 六个开关关闭时对应业务入口不渲染，且没有对应业务请求。
- [ ] 三款新游戏分别同时受 feature flag 和游戏模块开关控制。
- [ ] 管理员三角色均能读取真实列表；需批准状态与批准记录显示准确。
- [ ] operator/viewer 没有可点的写/批准控件，也不发送写请求。
- [ ] super_admin 启用前有二次确认；取消不请求；请求中防重复点击；成功状态以 API 响应为准。
- [ ] 未批准的 rewards 无法被 UI 直接开启；批准与开启是两个独立动作，批准不会自动启用。
- [ ] 开关更新/批准失败正确显示错误，不遗留乐观成功状态；成功后状态同步。
- [ ] 中英文 key 对齐；390×844 浅色/深色布局没有横向溢出。
- [ ] 前端测试覆盖关闭态零业务请求、角色控件与请求权限、确认取消、审批先后、错误恢复及会话切换。
- [ ] `pnpm test` 与 `pnpm typecheck` 全绿；隔离环境验收，不开启线上 flag。

## 交接契约与限制

- 成就目前仅交付纯引擎，尚无成就读取/领取接口；装饰与权益业务接口也未交付。页面不得提前请求这些业务 API。F01 只管理这些 flags。
- 本批错误码：`FEATURE_DISABLED`、`FEATURE_APPROVAL_REQUIRED`、`FEATURE_FLAG_NOT_FOUND`、`ADMIN_FORBIDDEN`。
- 后端与验收记录见 [M4_V04_ACCEPTANCE.md](M4_V04_ACCEPTANCE.md)；接口完整 schema 见 [API_SPEC.md](API_SPEC.md)。

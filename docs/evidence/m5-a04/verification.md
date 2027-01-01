# M5-A04 M5.3（收藏 / 通知偏好 / 后台运营 / 模板校验）独立验收证据

- 日期：2027-01-01（Asia/Phnom_Penh）；角色：Agent 03（独立复核）。
- 结论：**PASS**（真实 HTTP 68/68；真实 Chrome 浏览器视图 73/73；禁词扫描见 `banned-scan.txt`）。
- 隔离方式：独立 4010 + `artifacts/tmp-pglite-m5a04`（HTTP）/`artifacts/tmp-pglite-m5a-browser`（浏览器），`/tmp/hash-m5a-{web,admin}-dist`；显式合成 env，不读取 `.env`，未触碰线上 4000 / `.pglite` / `dist` / 线上开关。

## 1. RBAC / 审计 / 越权（`artifacts/m5-a/a04-http.ts` → `http-results.json`）

- viewer：`GET /api/admin/seasons` 200 只读；创建/编辑/发布/结束均 `403 ADMIN_FORBIDDEN`，每次持久化 `admin.season.write_denied` 审计（actorId=viewer，`meta.role=viewer`，≥4 条）；未产生任何赛季数据。
- operator：创建草稿 201、编辑草稿 200、发布 active 200、结束 ended 200；分别写 `admin.season.created/updated/published/ended` 审计；`created` 审计 meta 仅结构化字段（无 telegramId/username/nickname 等 PII）；重复发布 / 编辑 active / 重复结束均 `409 SEASON_INVALID_STATE`。
- 唯一 active：已存在 active 时发布另一赛季 `409 SEASON_OVERLAP`，DB 中 active 始终 ≤1（部分唯一索引兜底）。
- 上限校验 17/17 全部 `400 VALIDATION_ERROR`：任务数 0/11、target 0/101、rewardHp 0/21、rewardXp 0/41、时长 2 天/61 天、`ends<=starts`、非法 metric、ISO 缺时区、顶层/任务多余字段（`.strict()`）、重复任务 code、携带 `points/ledger` 字段；PATCH 空 body 400；未知 id 404 `SEASON_NOT_FOUND`。
- 后台赛季管理全程 `point_ledger` 行数不变（不能改用户积分/单局结果/账本）；探测 `POST /api/admin/seasons/:id/points` → 404（无此端点）。
- 工厂（M5-B11 `range_split_multi`）：viewer 创建 403 + `admin.factory.write_denied` 审计；operator 创建 201 / 校验 200 / 发布 403 + 审计（仅 super_admin 可发布）；super_admin 发布 200 且模块 `enabled=false`、不进大厅白名单；16/16 非法参数全部 `400 FACTORY_CONFIG_INVALID`（权重/概率/赔率/押注/payout/script/区间重叠/空隙/未从 0 开始/未覆盖 10000/start=end/不可达选项/未声明选项/options 仅 1/ranges 仅 1/脚本标签）；响应无权重/概率/赔率/押注/脚本字段与禁词。

## 2. 收藏只读聚合

- `GET /api/collection` 200；四组计数与独立 SQL 对账误差 0：`achievements {unlocked:1, total:7}`、`cosmetics {owned:1, total:14}`、`stages {cleared:0, total:5}`、`seasons {claimedTaskCount:1}`。
- 空数据用户：`unlockedCount=0 / ownedCount=0 / clearedCount=0 / claimedTaskCount=0`，items 仅目录且全 `false`（不编造）。
- 只读：`POST/PATCH/DELETE /api/collection` 均 404；连续 GET 前后 achievements/cosmetics/ledger/claims 行数不变；响应无 trade/gift/transfer/price/cost/currency 字段与交易/赠送/兑换文案；递归零敏感字段（无 telegramId/username/userId/nickname）。
- 响应结构完整（cosmetics item 含 `code/type/nameKey/assetKey/owned`）。

## 3. 通知分类偏好过滤

- flag 关：即使预置 `social_enabled=false`，`friend_joined` 仍按 V1.0 行为创建（既有行为不变）。
- 系统类固定开启：`PATCH {systemEnabled:false}` → `400 VALIDATION_ERROR`；DB CHECK 兜底（A01 验证）。
- social：关闭后新好友绑定 0 条 `friend_joined`；重新开启后创建 1 条；既有总开关 `notify_opt_in=false` 时即使 social 开启也不创建（语义不变）。
- task：关闭后领取成就 `achievement_unlocked` 通知 0 条；默认开启时 1 条。
- system：task/social/season 全关 + `notify_opt_in=false` 时，管理员回复客服工单仍创建 `support_reply` 通知 1 条，`systemEnabled` 恒 true。
- 偏好更新写 `notification_prefs_updated` 审计，meta 无敏感 PII。

## 4. XSS / 纯文本

- 赛季名称 `<img src=x onerror=alert(1)>`：创建 201 原样返回字面值、后台列表原样返回（JSON 纯文本，不剥离/不解析）；昵称同载荷 PATCH 200 原样保存，榜单 `displayName` 原样返回字面值；M5 响应无中文禁词且保留字面 `<img`。
- 浏览器：后台 `/admin/seasons` 渲染含 `<img src=x onerror=window.__m5xss=9>` 的赛季名 → `window.__m5xss===undefined`、`img[src="x"]` 0、文本字面展示；榜单页昵称载荷同样纯文本转义（新观众未缓存读取）→ 无脚本执行、无 img、无 alert 弹窗。

## 5. 真实 Chrome 浏览器（`browser-results.json`，全量 `../m5-a02/browser-all.json` 166/166）

- Web 390×844 浅/深色：`/collection`（浅色中文、深色英文）四组计数与 API 实时值一致、只读说明、无交易/赠送/领取入口；`/me` 通知设置 4 个分类开关、系统类置灰 + 「无法关闭/System notifications always stay on...」说明；点击 task 开关 → PATCH 持久化 `taskEnabled=false` 且 `systemEnabled=true`；溢出 0、console error 0、中英文禁词 0、对比度 ≥4.5。
- 后台 1440：`/admin/seasons` 浅色与深色 context 均展示真实赛季与统计（`参与 1 人 · 领取 1 次`、`+3 HP · +6 XP`）；`/admin/factory` 渲染创建表单；两路由 1440 宽无横向溢出（delta=0）、无中文禁词、console error 0、意外失败请求 0。（说明：admin 当前无深色主题，深色 context 渲染与浅色一致，截图仅保留 1440 浅色。）
- 截图：`web-collection-390-light.png`、`web-collection-390-dark.png`、`web-me-notify-390-light.png`、`web-me-notify-390-dark.png`、`admin-seasons-1440-light.png`、`admin-factory-1440-light.png`。

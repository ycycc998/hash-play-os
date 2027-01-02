# M4-F11 广告声明中英双份 · 独立复核（缺陷 5）

2027-01-02 · Agent 03（测试与交付）· 对象 `e3b4b16..797fe90` · 未改业务代码。

## 结论

**PASS。** 门禁、旧数据兼容、按界面语言展示、纯文本、RBAC 与红线实测成立。另有 1 项低级缺陷（R1）、1 项与任务单措辞不一致（c，符合 D-90）。

**过程事项**：要求是复核通过后才 push，目前未 push（`main` 领先 `origin/main`）；但复核进行中，`797fe90` 已于 13:42 由另一方部署到内测站（`be42e77`，`PROGRESS.md`）。即本次改动上内测早于本复核结论。

## 实跑（`git archive 797fe90` 独立副本，`pnpm install --offline --frozen-lockfile`）

证据目录 `docs/evidence/m4-f11-ads-disclaimer-recheck/`。

| 项 | 结果 |
| --- | --- |
| `pnpm test` | 105 文件 / **1034 passed / 0 failed / 0 skipped**（`test.txt`） |
| `pnpm typecheck` | 退出 0 |
| web 构建 | 主入口 `index-CXB2AGCW.js` **462,010 bytes**，无 >500 kB 告警（`build.txt`） |
| admin 构建 | 主入口 358.31 kB，无告警 |
| 4010 黑盒 + Chrome（独立脚本） | **73 PASS / 0 FAIL**（`blackbox.txt`、`browser-script.ts.txt`） |
| 开发方验收脚本（交接注明「改后未运行」） | PASS（`dev-acceptance-script.txt`） |

交接的 1036 含工作区未提交的 `tests/web/ads-slot.test.tsx`；按已提交内容是 1034，与交接第二行一致。该文件本复核未改、未纳入。

## 逐项

| 项 | 判定 | 证据与数字 |
| --- | --- | --- |
| 1 diff 范围 | PASS | 27 个文件，全部属于广告声明：shared-types、api ads 服务与路由、admin AdsPage/文案/错误码文案、web AdsSlot/错误码文案、测试、文档、广告验收脚本。无迁移，无其他业务改动 |
| a 启用门禁 | PASS | 3 个广告位 × 全缺/仅中/仅英，9 次均 400 `AD_DISCLAIMER_REQUIRED` 且保持停用、配置未写；启用中用 `config` 整体替换去掉任一份均 400、数据不变 |
| b 旧数据 | PASS | 仅 `disclaimer` 的配置：接口 `disclaimerEn:null`、库内不改写；zh 界面显示中文，en 界面整卡不渲染、0 次上报；改配额 400，停用与一键关停可用，补齐前不能再启用 |
| c 公共接口按语言下发 | **与任务单措辞不符（符合 D-90）** | 接口不看 `Accept-Language` 或用户语言，两种语言分字段同时下发（en/zh 请求头响应一致），由客户端选取。字段不串位，不含 `provider`/`enabled`/`updatedBy`。声明是公开文案，不涉及敏感信息；`API_SPEC.md` 如实描述 |
| d 按界面语言展示 | PASS | zh/en × 浅/深色 4 组：只见当前语言声明，另一种不在页面文本中；缺当前语言整卡不渲染 |
| e 纯文本与校验 | PASS（见 R1） | 中英各 9 类非法值（标签、链接、裸域名、t.me、Markdown、201 字、空白、数字、null）均 400；未知字段 400；绕过接口直写库的 `<img onerror>` 按文字显示、未执行 |
| f 后台与 RBAC | PASS | 两个输入框、回填、英文链接前端拦截、缺英文启用显示中文原因、补齐后启用成功；未登录 401，用户令牌被拒，operator/viewer 写 403、读 200 |
| g 红线 | PASS | 广告事件前后 `point_ledger` 行数不变；`adFree` 会员下发为空；卡内无 iframe/script/img/a；浏览器跨源请求 0 |
| 浏览器 390×844 | PASS | 4 组横向溢出 0、console error 0（开发登录探测 `/api/auth/dev` 的 404 单独计数，与本改动无关）；200 字无空格声明中英均不溢出。截图 `card-{zh,en}-{light,dark}.png`、`admin-rejected.png` |

## 反向验证（副本内，基线与还原后均 85/85）

| 改坏 | 结果 |
| --- | --- |
| M1 门禁不再要求英文 | 拦住（7 失败） |
| M2 公共接口英文位下发中文 | 拦住（3） |
| M3 前端缺当前语言回落中文 | 拦住（3） |
| M4 门禁按新旧 config 合并判定 | 拦住（1） |
| M5 门禁不做纯文本检查 | 拦住（1） |
| M6 接口不校验英文纯文本 | 拦住（8） |
| M7 后台编辑不回填英文 | 拦住（1） |
| M8 后台跳过英文前端校验 | 拦住（1） |
| M9 声明改为 HTML 注入渲染 | 拦住（3） |

9/9 拦住。脚本 `mutate.py.txt`，输出 `mutations.txt`。

## 缺陷

**R1（低）只含不可见字符的声明可以通过门禁。** `disclaimer` 或 `disclaimerEn` 只填 U+200B（零宽空格）、U+3164（韩文填充符）或 U+2800（盲文空格）时，`PATCH enabled:true` 返回 200 并启用，用户会看到没有可见声明的广告卡（接口实测；卡片空白一行由代码推断：`.trim()` 不剔除这些字符）。只有 `super_admin` 能写入。中文字段在本次改动前就接受此类值，不是本次引入，但「两份齐全才能启用」可因此绕过。建议：剔除 `Cf` 与 `Default_Ignorable_Code_Point` 后，要求至少含一个 `\p{L}` 或 `\p{N}`。本复核未改代码。

## 运行环境

复核开始时 4000 为 PID 50574，结束时为 41234：13:42 的发布所致（`be42e77`），本复核没有停过或重启过它。对 4000 只做了读取（进程信息、`/api/status`、首页）。内测站首页引用的主入口文件名与本复核从 `797fe90` 构建的一致（`live.txt`）。三个广告位停用一项取自发布记录，本复核未登录内测后台核对。4010 进程与 `artifacts/tmp-pglite-disc-recheck` 已清理。

## 未覆盖

Telegram 真机、独立 PostgreSQL；正式声明文案尚未撰写；不校验语种与中英含义是否一致（D-90 既定）。

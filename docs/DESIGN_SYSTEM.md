# DESIGN_SYSTEM · HASH PLAY 前端设计语言（2026 起，全版本沿用）

> 基线来源：Apple Human Interface Guidelines（2026）设计规范，经 GitHub 技能
> `github:Returndate/dsh-apple-design-skill#a1ec46d55d4870877e844eb2e5a7c8846ea80d2f`
> （`skills/apple-design/SKILL.md`）整理落地。仅作为设计参考；不复制 Liquid Glass 等不可测试材质。
> 适用范围：`apps/web` Mini App 与 `apps/admin` 后台。**后续版本新增页面/组件必须遵循本文件**，并在 PR 自检清单逐项确认。

## 1. 设计原则

1. **一个视图一个重点**：每屏一个主操作/主信息；信息密度过高时先删减，不缩小字号硬塞。
2. **内容优先、界面退后**：导航 chrome 保持克制，内容拥有版面；卡片只用一处主色 tint 标识可交互。
3. **排版承担层级**：字号/字重差（400/500/600）建立层级，不靠堆叠边框、色块与阴影；中文标题**不加额外字距**。
4. **表面层级而非阴影堆叠**：使用系统分组背景 → 卡片表面 → 次级填充（`--background` / `--card` / `--secondary`）与发丝分隔线；阴影仅用于浮层（Sheet/Toast）。
5. **近单色界面**：仅主操作/选中态使用强调色（Apple system blue）；其余控件保持中性色。
6. **动效是物理反馈**：按压/弹层/状态反馈使用短促 ease-out 与弹簧近似曲线，必须尊重 `prefers-reduced-motion`。
7. **可发现性**：可点击元素至少两种线索（语义元素 + 悬停/按压/焦点/箭头）；静态卡片不得假装可点击。
8. **红线不变**：仅免费娱乐；不得出现投注/赔率/奖金/下注/充值/提现/返现/返佣等词或入口；所有数据来自真实 API，空态显示 0；入口受 Feature Flag 控制（关闭时不渲染、不发业务请求）；i18n `zh`/`en` key 全量对齐；390×844 无横向溢出。

## 2. 结构 / 信息架构（IA）

- **底部 Tab Bar（固定 4 项，3–5 项上限）**：`首页 /`、`游戏 /games`、`好友 /friends`、`我的 /me`。
  - Tab 使用标准底部栏：半透明背景 + 毛玻璃、发丝上边线、安全区 `pb-safe`、每项 ≥44px 命中区域、选中仅图标胶囊与文字用主色。
- **顶部导航栏**：56px 粘性栏，品牌标识（左）+ 通知铃（右，44×44，未读红点）；页面标题由各页 `PageHeader` 大标题承担（28px/600），不把标题塞进顶栏。
- **次级功能不占 Tab**：
  - 分享/邀请：首页邀请卡片（二维码/复制/分享）与 `SharePage`；
  - 通知：顶栏铃铛 → `/notifications`；
  - 成就 `/achievements`、权益 `/rewards`、活动 `/campaigns`、反馈 `/feedback`、解谜 `/puzzles`、客服 `/support`：在「我的」分组列表按对应 flag 显隐（`flags.enabled(...)`）；
  - 游戏大厅内按「免费挑战列表 + V1.0 更多玩法入口」分组；入口仍受各 flag 控制。
- **后台导航**：侧栏按 flag 显隐；页面路由全部 `React.lazy` 懒加载（沿用 M4-F12）。
- 新增一级入口前先问：是否可以放入首页或「我的」的分组列表？只有核心日常闭环才进 Tab Bar。

## 3. 设计令牌（`apps/web/src/index.css`；admin 同步同一组值）

| 语义 | 浅色 | 深色 | 用途 |
| --- | --- | --- | --- |
| `--background` | `#f2f2f7` | `#000000` | 系统分组背景 |
| `--card` | `#ffffff` | `#1c1c1e` | 分组卡片/列表表面 |
| `--foreground` | `#1d1d1f` | `#f5f5f7` | 主文本（深色不用纯白） |
| `--muted-foreground` | `#6e6e73` | `#98989d` | 次级说明、占位 |
| `--primary` | `#0071e3` | `#0a84ff` | 唯一强调色（主操作/选中态/链接） |
| `--secondary` | `#e5e5ea` | `#2c2c2e` | 分段控件轨道、次级填充 |
| `--accent` / `--accent-foreground` | `#e8f2ff` / `#0058b0` | `#102a43` / `#8ecbff` | 图标底色/选中胶囊（低饱和） |
| `--destructive` | `#d70015` | `#ff453a` | 错误/危险操作 |
| `--success` / `--warning` | `#248a3d` / `#b25000` | `#30d158` / `#ff9f0a` | 状态提示（不作为装饰） |
| `--border` / `--input` | `rgba(60,60,67,.16)` / `.22` | `rgba(255,255,255,.12)` / `.18` | 发丝线、输入边框 |
| `--radius` | `1.25rem` | 同左 | `rounded-2xl` ≈ 26px，卡片默认 `rounded-[22px]` |

- 链接/按钮强调色只用一个蓝色系；不要新增彩虹渐变或大面积紫色渐变。
- 禁止把强调色用于静态装饰块（除图标底色的低饱和 `accent`）。

## 4. 排版

- 字体栈：`-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', 'Helvetica Neue', 'PingFang SC', 'Noto Sans SC', ...`（不内嵌 SF 字体文件；跨平台回退系统字体）。
- 字重：正文 400、辅助标题 500、标题/按钮 600；全局已将遗留 `font-bold` 归一为 600（避免 700/800 粗重中文）。
- 大标题：`PageHeader` 28px / 600 / 行高 1.15；区块标题 20px / 600；卡片标题 17px / 600；正文 13–15px；说明 12–13px `muted-foreground`。
- 数字/时间/哈希使用 `tabular-nums` / `font-mono`；中文标题不加 `tracking-*`。
- 输入框最小 16px，避免 iOS Safari 聚焦自动放大。

## 5. 组件规范

- **Button**：胶囊 `rounded-full`；主操作填充主色、次操作 outline/neutral、危险用 destructive；最小命中 44×44（`default/sm/icon/icon-sm` 均 44px 高）；悬停提亮/底色变化 + 按压 `scale(0.97)` + `focus-visible` 环；一屏 1–2 个主按钮。
- **Card**：`apple-grouped`（22px 圆角、发丝边、极小阴影）；列表分隔使用 `divide-y divide-border`；不做嵌套卡片套卡片。
- **列表行**：可点击行使用 `apple-press` + 右侧 chevron/箭头；静态信息行不加 hover/pointer。
- **首页入口卡片（`components/HomeEntryCard.tsx`）**：游戏大厅、外部链接等首页入口统一使用 `HomeLinkCard` / `HomeExternalCard`（同一 `CARD_CLASS`：22px 圆角、发丝边、`p-4`、44px 图标底色、17px/600 标题 + secondary Badge、13px 说明、右侧 `ChevronRight`、`apple-press` 按压与 hover/focus 反馈），禁止另写一套卡片样式。外部链接必须为 `<a target="_blank" rel="noopener noreferrer">`，点击通过 `lib/telegram.ts` 的 `openExternalLink`（Telegram 内 `openLink`，浏览器 `window.open`）打开。
- **Dialog / Sheet**：移动端为底部 Sheet（顶部圆角 28px、拖拽条、最大高 88dvh、底部安全区、遮挡区半透明模糊），≥ `sm` 居中卡片；必须提供关闭/Esc/取消路径；不叠两个 Sheet。破坏性操作（关闭工单、取消对战等）继续二次确认。
- **表单**：Label + Input/Textarea（14px 圆角），错误内联在字段/表单上方 `role="alert"`；提交时禁用按钮防双击。
- **Badge / 状态**：低饱和 pill；状态不能只靠颜色（同时有文字）。
- **Toast**：底部胶囊卡片（毛玻璃），距 Tab Bar 上方，3.2s 自动消失。
- **空态/错误/加载**：空态给出下一步；错误按错误码映射 i18n 文案并可重试；加载用 Skeleton 或轻量文案。

## 6. 动效故事板

1. 首屏：`PageHeader` + 首组卡片 `apple-reveal` 520ms `cubic-bezier(0.22,1,0.36,1)` 上浮淡入，延迟 50–290ms 分组级联。
2. 滚动：支持 `animation-timeline: view()` 的浏览器上，首页统计/入口区 `apple-scroll-reveal` 进入视口渐显（不支持时默认可见，无内容隐藏）。
3. 交互反馈：按钮悬停 `brightness(1.04–1.05)`，按压 `scale(0.97)`；可点击行 `apple-press`；过渡 200ms。
4. 弹层：Dialog 移动端底部 Sheet 340ms 上滑 + 遮罩淡入；关闭反向。
5. 状态反馈：Toast 300ms 进入；按钮 busy 态禁用/加载图标；表单错误 `role="alert"`。
6. 降级：`prefers-reduced-motion: reduce` 将所有动画/过渡压缩到 0.001ms 并强制 reveal 元素可见（不隐藏内容）。
7. 车队/游戏动画（赛车等）继续保留低端设备/reduced-motion 的静态进度条降级。

## 7. 文案与可访问性

- 标签用短名词；设置项只描述开启后的行为，一句话；错误说明动作与下一步；不使用内部术语。
- 所有图标按钮必须有 `aria-label`；焦点可见；触控目标 ≥44px；Tab Bar 当前项由 `aria-current` 表达。
- 语义标题层级：每页一个 `h1`（`PageHeader`），区块 `h2`，卡片 `h3`。
- 纯文本内容（聊天/工单/通知）继续不解析 HTML，防 XSS。

## 8. 新版本自检清单（提交 PR 前）

- [ ] 是否有可删除的多余元素？是否只有 1–2 个主操作/一屏？
- [ ] 是否只有一个强调色 tint？静态元素是否误用可点击线索？
- [ ] 所有按钮/图标命中 ≥44×44px，有 hover + active + focus 状态？
- [ ] 是否遵循 400/500/600 字重与中文无额外字距？
- [ ] 深色模式使用 `#000` + `#1c1c1e`，文字非纯白？
- [ ] 新增一级入口是否克制（Tab 仍 ≤5 项）？
- [ ] `prefers-reduced-motion` 下内容仍完整可见？
- [ ] 390×844 浅/深色无横向溢出；i18n zh/en key 对齐；禁词 0 命中；数据来自真实 API、空态为 0？
- [ ] 受 Flag 控制的新入口在 flag 关闭时不渲染且不发业务请求？
- [ ] 既有测试全绿 + `pnpm typecheck` + web/admin 构建通过（输出 `/tmp` 或仅部署流程）。

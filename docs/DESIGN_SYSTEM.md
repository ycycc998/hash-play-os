# DESIGN_SYSTEM · HASH PLAY 前端设计语言 v2「Aurora」（2026 起，全版本沿用）

> 基线来源：Apple Human Interface Guidelines（2026）的版面/层级/动效纪律，叠加一层有辨识度的品牌色彩系统（indigo → violet → deep teal 渐变 + 语义色 + 完整深浅色中性表面）。仅作为设计参考；不复制 Liquid Glass 等不可测试材质。
> 适用范围：`apps/web` Mini App 与 `apps/admin` 后台。**后续版本新增页面/组件必须遵循本文件**，并在 PR 自检清单逐项确认。
> v2 变更（2027-01-01）：从「近单色 Apple HIG」升级为「有品牌色 / 有渐变 / 有动效节奏」的完整设计系统——见 §3 色彩、§4 排版、§6 动效。

## 1. 设计原则

1. **一个视图一个重点**：每屏一个主操作/主信息；信息密度过高时先删减，不缩小字号硬塞。
2. **色彩有层次但不吵闹**：品牌渐变只给「成长卡 / 主 CTA / 图标块 / 选中态 / 奖章」，其余表面保持中性；语义色只用于状态与数据正负，不做装饰。
3. **排版承担层级**：30px 大标题 / 20px 区块标题 / 17px 卡片标题 / 15px 正文 / 13px 辅助 / 11–12px 微标签；字重 400/500/600/700；中文标题**不加字距**，数字一律 `tabular-nums`。
4. **表面层级而非阴影堆叠**：系统分组背景 → 卡片表面 → 次级填充（`--background` / `--card` / `--secondary` / `--surface-2`）与发丝分隔线；阴影仅作卡片微弱托底与浮层（Sheet/Toast）。
5. **渐变是记忆点**：每个游戏/入口有自己的渐变图标块与顶部色条（`GAME_META` / `HomeEntryCard` tone），但渐变绝不铺满整页。
6. **动效是物理反馈**：页面切场 150–250ms ease-out、列表 45ms 级联上浮、按压 scale 0.97（100–120ms）、数字滚动 280ms、进度环 700ms；只用 `transform` / `opacity`，必须尊重 `prefers-reduced-motion`。
7. **可发现性**：可点击元素至少两种线索（语义元素 + 悬停/按压/焦点/箭头）；静态卡片不得假装可点击。
8. **红线不变**：仅免费娱乐；不得出现投注/赔率/奖金/下注/充值/提现/返现/返佣等词或入口；所有数据来自真实 API，空态显示 0；入口受 Feature Flag 控制（关闭时不渲染、不发业务请求）；i18n `zh`/`en` key 全量对齐；390×844 无横向溢出。

## 2. 结构 / 信息架构（IA）

- **底部 Tab Dock（固定 4 项，3–5 项上限）**：`首页 /`、`游戏 /games`、`好友 /friends`、`我的 /me`。
  - 毛玻璃条（`glass-bar`：半透明背景 + `backdrop-blur(22px) saturate(160%)`）+ 发丝上边线 + 安全区 `pb-safe`；每项 ≥44px 命中区域（实际 `min-h-[54px]`）。
  - 选中态为**滑动胶囊**（`translateX(index * 100%)`，300ms `cubic-bezier(0.22,1,0.36,1)`）+ `--accent` 底色 + 顶部 3px 品牌渐变短线；图标/文字用 `--primary`，未选中 `--muted-foreground`。
- **顶部导航栏**：56px 粘性毛玻璃栏，品牌标识（金块 = 品牌渐变 + 白色 `#`）+ 通知铃（44×44，未读红点）；页面标题由各页 `PageHeader` 大标题承担（30px/700 + 渐变短横线），不把标题塞进顶栏。
- **环境背景（`ambient-bg`）**：整个应用列背后一层柔和的径向品牌光晕（indigo / cyan / pink，浅深色分别调低透明度），单层绘制、无动画，避免整页平灰。
- **次级功能不占 Tab**：
  - 分享/邀请：首页邀请卡片（二维码/复制/分享）与 `SharePage`；
  - 通知：顶栏铃铛 → `/notifications`；
  - 成就 `/achievements`、权益 `/rewards`、活动 `/campaigns`、反馈 `/feedback`、解谜 `/puzzles`、客服 `/support`：在「我的」分组列表按对应 flag 显隐（`flags.enabled(...)`）；
  - 游戏大厅内按「游戏卡片列表 + V1.0 更多玩法入口」分组；入口仍受各 flag 控制。
- **后台导航**：侧栏按 flag 显隐；页面路由全部 `React.lazy` 懒加载（沿用 M4-F12）。
- 新增一级入口前先问：是否可以放入首页或「我的」的分组列表？只有核心日常闭环才进 Tab Bar。

## 3. 色彩系统（`apps/web/src/index.css`；admin 同步同一组值）

### 3.1 中性表面（浅色 / 深色完整）

| 语义 | 浅色 | 深色 | 用途 |
| --- | --- | --- | --- |
| `--background` | `#f4f5fb` | `#070812` | 页面背景（冷调淡紫灰 / 深墨蓝黑，非纯黑） |
| `--card` | `#ffffff` | `#12141f` | 分组卡片/列表表面 |
| `--secondary` | `#eceef6` | `#1c1f30` | 次级填充、分段控件轨道、进度条底 |
| `--surface-2` | `rgba(24,27,56,.045)` | `rgba(255,255,255,.05)` | 卡片内嵌小块（ID、哈希、标签底） |
| `--foreground` | `#12142b` | `#f2f4ff` | 主文本（对比度 16.6:1 / 18.2:1） |
| `--muted-foreground` | `#5a607a` | `#a4a9c4` | 辅助说明、占位（对比度 ≥5.3:1 / ≥7.0:1） |
| `--border` | `rgba(24,27,56,.10)` | `rgba(255,255,255,.09)` | 发丝线、卡片描边 |
| `--input` | `rgba(24,27,56,.16)` | `rgba(255,255,255,.16)` | 输入框边框 |
| `--glass-bg` | `rgba(255,255,255,.76)` | `rgba(14,16,28,.72)` | 顶栏 / Tab / Toast 毛玻璃底 |

### 3.2 品牌色与渐变（工具类 `bg-grad-*` / `text-grad-brand` / `hero-card`）

| 令牌 | 浅色 | 深色 | 用途 |
| --- | --- | --- | --- |
| `--primary` / `--primary-foreground` | `#4f46e5` / `#ffffff` | `#818cf8` / `#0b0d1a` | 链接、选中文字、开关、默认徽章 |
| `--accent` / `--accent-foreground` | `#eef0ff` / `#3f38c9` | `#1e2145` / `#c7ccff` | 选中胶囊、图标底、轻提示 |
| `--grad-brand`（`bg-grad-brand` / `hero-card`） | `linear-gradient(135deg,#4f46e5 0%,#5b21b6 48%,#0e7490 100%)` | `linear-gradient(135deg,#3b34c9 0%,#5b21b6 48%,#0b6477 100%)` | 首页成长卡、个人页头部、品牌块（白字对比度 ≥5.3:1） |
| `--grad-primary`（`bg-grad-primary`） | `linear-gradient(135deg,#4f46e5,#6d28d9)` | `linear-gradient(135deg,#4f46e5,#7c3aed)` | 主按钮 CTA、Switch 选中、语言分段选中（白字 ≥5.7:1） |
| `--grad-cool` | `#6366f1 → #0e7490` | `#4f46e5 → #0e7490` | 图标块（条目 / 任务 / 统计） |
| `--grad-warm` | `#7c3aed → #db2777` | `#6d28d9 → #be185d` | 图标块（对战 / 活动 / 解谜 / 权益） |
| `--grad-gold` | `#d97706 → #ea580c` | `#b45309 → #c2410c` | 图标块（积分 / 宝箱 / 成就 / 签到） |
| `--grad-success` | `#059669 → #0e7490` | `#047857 → #0f766e` | 闯关已通关序章块 / 有效绑定 |
| `--grad-bar` / `--grad-text` | `#6366f1→#8b5cf6→#22d3ee` / `#4f46e5→#0e7490` | 对应提亮版 | 进度条填充 / 渐变文字（邀请码、Roll、品牌字） |
| `--grad-soft`（`bg-grad-soft`） | indigo 14% → cyan 12% | 同色低透明 | 轻提示条 / 邀请横幅底 |

- **文字可读规则**：任何承载白色文字的渐变，其每个色标对 `#fff` 对比度必须 ≥4.5:1（亮青 `#06b6d4` 仅可作装饰光晕，不得垫在文字下）。`text-grad-brand` 使用独立的 `--grad-text`（浅色 `#4f46e5→#0e7490`，深色 `#a5b4fc→#67e8f9`），保证在卡片上 ≥4.5:1。
- 新增渐变前先复用上表；不在页面背景大面积铺渐变（仅 `ambient-bg` 和 `hero-card`）。

### 3.3 语义色

| 语义 | 浅色 | 深色 | 用途 |
| --- | --- | --- | --- |
| `--success` | `#15803d` | `#34d399` | 成功、已开放、正向积分 |
| `--warning` | `#b45309` | `#fbbf24` | 警告、冷却中、「热门」角标 |
| `--destructive` | `#dc2626` | `#f87171` | 错误、危险操作、负向积分 |
| `--info` | `#0369a1` | `#38bdf8` | 信息类徽章 |

Badge 变体：`default`（主色）、`secondary`、`outline`、`accent`、`destructive`（12% 底 + 语义文字）、`success`、`warning`、`info`；状态不能只靠颜色（同时有文字）。

## 4. 排版

- 字体栈：`-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', 'Helvetica Neue', 'PingFang SC', 'Noto Sans SC', ...`（不内嵌 SF 字体文件；跨平台回退系统字体）。
- 字号阶梯：
  - 大标题 `PageHeader`：**30px / 700 / 行高 1.12** + 8×4px 品牌渐变短横线；
  - 区块标题 h2：**20px / 600 / 行高 1.25**；卡片标题：**17px / 600**；
  - 正文：**15–16px / 400**（页面默认 16px / 行高 1.5）；强调正文 15px / 600；
  - 辅助说明：**13px / 400** `muted-foreground`；微标签/徽章：**11–12px / 500–600**；
  - 大数字（HP/XP/统计值）：**26–34px / 700 `tabular-nums`**；Roll 结果 38px。
- 字重：400 正文、500 辅助标题/标签、600 标题与按钮、700 大标题与关键数字（`font-bold` 统一 700，`font-semibold` 600）。
- 数字/时间/哈希使用 `tabular-nums` / `font-mono`；**中文不加 `tracking-*`**；英文品牌字 `HASH PLAY` 固定 `tracking-[0.06em]`。
- 留白节奏：间距只用 4 / 8 / 12 / 16 / 24 的倍数（`gap-2/3/4/5/6`、`p-3.5/4/5`、`space-y-5/6`）；卡片内边距 `p-4`（16px）；页面左右 `px-4`；底部为 Tab 留白 `pb-32` + 安全区。
- 输入框最小 16px，避免 iOS Safari 聚焦自动放大。

## 5. 组件规范

- **Button**（`ui/button.tsx`）：胶囊 `rounded-full`；`default` = `bg-grad-primary` 渐变 + 白字 + 紫色投影，`destructive` = 红→玫红渐变，`outline` = 卡片底 + 发丝边（hover 描边变主色 25%），`secondary`/`ghost` 中性；最小命中 44×44；`active:scale-[0.97]` + 悬停提亮 + `focus-visible` 环；一屏 1–2 个主按钮。
- **Card**（`ui/card.tsx`）：`rounded-[22px]`、发丝边、`--shadow-card`（1px 贴边 + 大范围柔和投影）；列表分隔用 `divide-y divide-border`；不做嵌套卡片套卡片。`.apple-grouped` 与 Card 同观感，供非 React 组件场景复用。
- **首页成长卡（`PointsPage.tsx` → `PointsBalance`）**：`hero-card` 渐变底 `rounded-[26px] p-5` + 两团装饰光晕（cyan/pink 径向渐变）+ 等级胶囊（`points.level` 文本 + 白底 `L{n}`）+ `AnimatedNumber` 大号 HP/XP + 右侧 `ProgressRing`（SVG 渐变圆环，中心显示 `progressPercent%`）+ 顶部进度条（原生 `<progress>` 保留 `role=progressbar` 与 `value`）+ 下一级说明。`data-testid="growth-card"`。
- **首页快捷入口（`PointsSummary`）**：2 列 `apple-grouped` 磁贴，每块 40px 渐变图标块（积分 = gold，任务 = cool）+ 14px/600 标题 + 圆形箭头底（hover 变 `bg-grad-primary` 白箭头）。
- **首页入口卡片（`components/HomeEntryCard.tsx`）**：游戏大厅、外部链接等统一使用 `HomeLinkCard` / `HomeExternalCard`（同一 `CARD_CLASS`：`rounded-[22px]`、`border bg-card p-4`、`shadow-[var(--shadow-card)]`、`apple-press`、hover 描边主色 20%），48px 渐变图标块（`tone`：游戏大厅 `brand`，外链 `cool`），17px/600 标题 + `accent` Badge，13px 说明，右侧 32px 圆形箭头（hover 渐变底）。禁止另写一套卡片样式。外部链接必须为 `<a target="_blank" rel="noopener noreferrer">`，点击通过 `lib/telegram.ts` 的 `openExternalLink`（Telegram 内 `openLink`，浏览器 `window.open`）打开。
- **游戏大厅卡片（`GamesPage.tsx`）**：每款游戏有独立 `GAME_META`（Lucide 图标 + 渐变色块 + 可选 `new`/`hot` 角标），卡片顶部 4px 渐变条、48px 图标块、标题 + 状态 Badge（`success` 已开放 / `outline` 暂未开放）+ 角标（`warning` 热门 / `accent` 新）、规则说明、tag/规则版本胶囊、底部状态点 + 主按钮（禁用态保留 `opacity-50`）；入场 `stagger-item`（45ms 递增）。V1.0 更多玩法入口为同构分组行（图标块 + 标题 + 新/热门徽章 + 圆形箭头）。
- **分段控件**：`bg-secondary/80` 轨道 + 绝对定位滑块（`translateX` 300ms）承载选中态；`NavLink` 仅负责文字颜色。
- **列表/分组行**：`apple-grouped divide-y divide-border overflow-hidden` 容器 + 行内 40px 渐变图标块、15px/600 标题、12.5px 说明、右侧箭头；可点击行使用 `apple-press`；静态信息行不加 hover/pointer。积分明细、任务、好友、通知、「我的-更多功能」统一此结构。
- **Dialog / Sheet**：移动端为底部 Sheet（顶部圆角 28px、拖拽条、最大高 88dvh、底部安全区、遮罩 `#0b0d1a/45` + 模糊 6px），进入用弹簧近似 `cubic-bezier(0.32,1.12,0.36,1)` 360ms；≥ `sm` 居中卡片；必须提供关闭/Esc/取消路径；不叠两个 Sheet。破坏性操作（关闭工单、取消对战等）继续二次确认。
- **表单**：Label + Input/Textarea（14px 圆角、聚焦主色描边 3px 光晕），错误内联在字段/表单上方 `role="alert"`；提交时禁用按钮防双击。
- **Badge / 状态**：低饱和 pill；状态不能只靠颜色（同时有文字）。
- **Toast**：底部毛玻璃胶囊（`glass-bar` + `shadow-float`），距 Tab Bar 上方，3.2s 自动消失；成功/信息带图标圆片，错误为红→玫红渐变底。
- **空态/错误/加载**：空态给出下一步（渐变浅底图标块）；错误按错误码映射 i18n 文案并可重试；加载用 `skeleton-pulse`（透明度呼吸）或轻量文案。
- **头像**：`Avatar` 默认首字为 `bg-grad-cool` 渐变 + 白色描边；首页/好友/我的外圈用过渐变环（`bg-grad-brand` / `bg-grad-cool` p-[2px]）。

## 6. 动效故事板

原则：**只用 `transform` / `opacity`**；不引入动画库（纯 CSS + 少量 rAF）；移动端 60fps；尊重 `prefers-reduced-motion`。

1. **页面切场**：根容器 `.page-enter` / `animate-fade-in` = `fade-in` 220ms `cubic-bezier(0.22,1,0.36,1)`（`translateY(6px)` + 淡入）。
2. **首屏级联**：`HomePage` 使用 `apple-reveal` + `apple-reveal-1..5`（420ms，45ms 步进）；列表/卡片用 `.stagger-item` + 内联 `--i` 索引（380ms，45ms 步进，上限约 8 项）。滚动区继续用 `apple-scroll-reveal`（支持 `animation-timeline: view()` 时启用，不支持则默认可见）。
3. **按压反馈**：`apple-press` / Button `active:scale-[0.97]`，120–160ms；按钮悬停提亮 `brightness(1.1)`/描边变化。
4. **数字变化**：`ui/animated-number.tsx` 在数值变化时 280ms ease-out 补间（rAF），首帧直接显示真实值、不造假数据；`jsdom`/reduced-motion 直接显示终值。
5. **进度**：圆环 `ProgressRing` 通过 `stroke-dashoffset` 700ms ease-out 过渡；原生 `<progress>` 填充为渐变（`--grad-bar`）。
6. **Tab 选中指示**：滑动胶囊 `translateX` 300ms `cubic-bezier(0.22,1,0.36,1)`；游戏大厅分段控件滑块 300ms 同曲线。
7. **弹层/Toast**：Sheet 上滑 360ms 弹簧近似；Toast 320ms `cubic-bezier(0.22,1.25,0.36,1)` 弹入；遮罩 220ms 淡入。
8. **降级**：`prefers-reduced-motion: reduce` 把全局动画/过渡压到 0.001ms，强制 `.apple-reveal` / `.apple-scroll-reveal` / `.stagger-item` / `.page-enter` 可见且无位移；`AnimatedNumber` 与赛车轨迹直接落到终值（`prefersReducedMotion` + 低端核心数判定）。
9. 车队/游戏动画（赛车等）继续保留低端设备/reduced-motion 的静态进度条降级。

## 7. 文案与可访问性

- 标签用短名词；设置项只描述开启后的行为，一句话；错误说明动作与下一步；不使用内部术语。
- 所有图标按钮必须有 `aria-label`；焦点可见；触控目标 ≥44px；Tab Bar 当前项由 `aria-current` 表达。
- 语义标题层级：每页一个 `h1`（`PageHeader` / 游戏大厅页头），区块 `h2`，卡片 `h3`。
- 纯文本内容（聊天/工单/通知）继续不解析 HTML，防 XSS。
- 装饰性光晕、渐变条、图标一律 `aria-hidden="true"`；渐变文字仍保留真实文本节点（可被读屏/测试读取）。

## 8. 新版本自检清单（提交 PR 前）

- [ ] 是否有可删除的多余元素？是否只有 1–2 个主操作/一屏？
- [ ] 渐变是否只用于成长卡/主 CTA/图标块/选中态/奖章？语义色是否只表达状态与正负？
- [ ] 任何白字渐变的所有色标对比度 ≥4.5:1？正文/辅助文案在浅色与深色下均 ≥4.5:1？（`scripts/design-v2-acceptance-browser.ts` 自动校验）
- [ ] 所有按钮/图标命中 ≥44×44px，有 hover + active + focus 状态？
- [ ] 是否遵循 400/500/600/700 字重阶梯、中文无额外字距、数字 `tabular-nums`？
- [ ] 留白是否来自 4/8/12/16/24 的倍数？
- [ ] 深色模式使用 `#070812` 背景 + `#12141f` 卡片，文字非纯白？
- [ ] 新增一级入口是否克制（Tab 仍 ≤5 项）？
- [ ] `prefers-reduced-motion` 下内容仍完整可见、数字/进度直接落终值？
- [ ] 动效是否只用 `transform`/`opacity`，未引入动画库依赖？
- [ ] 390×844 浅/深色无横向溢出；i18n zh/en key 对齐；禁词 0 命中；数据来自真实 API、空态为 0？
- [ ] 受 Flag 控制的新入口在 flag 关闭时不渲染且不发业务请求？
- [ ] 既有测试全绿 + `pnpm typecheck` + web/admin 构建通过（输出 `/tmp` 或仅部署流程）。

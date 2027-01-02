# M4-F12 T1 观察项 O1 / O2 收尾 · 独立复核（Agent 03）

日期：2027-01-02（Asia/Phnom_Penh）。对象：`e0b7656`（测试）、`eeb5c75`（证据）、`20e728a`（文档）。

## 结论

**PASS**，无缺陷。未改业务代码，未部署、未 push。

## 1. diff（`89b4668..20e728a`）

只动 `tests/web/` 两个文件和 `docs/`，无业务代码、依赖、迁移改动。两个 T1 用例从 `web-app.test.tsx` 移到 `web-app-i18n-fallback.test.tsx`。

新文件：

- 每个用例 `vi.resetModules`、`createInstance()` 换新 i18next 实例、以 zh-CN 启动后重新 import。探针实测两个用例拿到两个不同实例；去掉 `resetModules` 则是同一个。
- 断言是实质的：两按钮 `aria-pressed`、`<html lang>`、`i18n.language`；点「中文」查提示与 `PATCH` 体 `zh`；点 English 查 loader 第 2 次调用、英文文案、`PATCH` 体 `en`。原有断言没有减少。

## 2. 实跑

`git archive 20e728a` 的临时副本（克隆 `node_modules`），带 `pnpm_config_verify_deps_before_run=false`。

| 项目 | 结果 |
| --- | --- |
| 全量 `pnpm test`（1 轮） | 99 文件 / 943 passed / 0 failed / 0 skipped，exit 0 |
| `pnpm typecheck` | exit 0 |
| 新文件连跑 10 次 | 每次 2 passed，exit 0 |
| 新文件乱序（`--sequence.shuffle`）5 次 | 每次 2 passed，exit 0 |

## 3. 变异反向验证（对象：新文件）

| 变异 | 结果 | 报错 |
| --- | --- | --- |
| M1 `inFlight` 不 delete | 1 失败 / 1 通过 | loader 应调用 2 次，实际 1 次 |
| M2 只在成功时 delete | 1 失败 / 1 通过 | 同上 |
| M3 `reloadResources` 换成 `loadLanguages` | 1 失败 / 1 通过 | 同上 |
| M4 选中态改回读 `user.languageCode` | 2 失败 | `aria-pressed` 应为 true |
| M5 点当前显示语言时不存偏好 | 1 失败 / 1 通过 | 找不到「设置已保存」 |
| M6 改测试：去掉 `resetModules` | 2 通过 | 见下 |

M1–M5 全部抓到；还原后与 HEAD 逐字节一致，三个相关文件 36/36。

M6 不变红是预期：业务代码正确时失败请求会从缓存清掉，没有残留可串。重置的作用在代码改坏时体现：M1 加 M6，报错退化为“应调用 1 次，实际 0 次”，即原 O1 的现象。

## 4. 对方证据核对

- 原样重跑其 `mutate.py.txt`，输出与提交的 `mutations.txt` 除耗时外逐行一致。报告第 O1 节的对比表与之相符。
- `test.txt`（99 / 943，exit 0）、`repeat.txt`（10 次）、`typecheck.txt`（exit=0）与本次实跑结果一致。

## 5. 观察项与范围

- `web-app.test.tsx` 里原有的「语言包加载失败时…可重试」用例仍共享模块状态，缓存被改坏时报错可能不直接（对方报告已写明）。不需处理。
- 未做浏览器走查、真机、构建（业务代码无改动）。未启动服务、未建库。
- 线上：4000 监听 PID 与 `.env`、两个 `dist`、`.pglite` 的文件清单指纹复核前后一致。临时副本已删除。

证据：[evidence/m4-f12-t1-obs-recheck/](evidence/m4-f12-t1-obs-recheck/)。

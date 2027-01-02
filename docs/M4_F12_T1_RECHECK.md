# M4-F12 T1 单测独立复核（Agent 03）

日期：2027-01-02（Asia/Phnom_Penh）。对象：`28cd0f1`（测试）、`3ff5fa5`（文档），报告 `M4_F12_T1_COVERAGE.md`，前序 `M4_F12_D_RECHECK.md` 第 5 节 T1。

## 结论

**PASS**。未发现缺陷（无 D 项），观察项 O1–O3。T1 缺口已补上。

## 1. diff 核对

- `28cd0f1`：只改 `tests/web/web-app.test.tsx`（+67）。
- `3ff5fa5`：只改 `docs/`（报告、PROGRESS、证据 4 个文件）。
- `git diff e92d37e 3ff5fa5 -- apps packages database scripts` 为空，业务代码未动。

## 2. 用例断言

起点由 `renderFallbackMePage` 建立并断言：服务端偏好 `en`、`en` 首次加载失败（loader 1 次）、`中文` 按下、`English` 未按下、`<html lang>=zh-CN`、`i18n.language=zh`。

| 用例 | 关键断言 |
| --- | --- |
| 点「中文」 | 出现「设置已保存」；PATCH 体 `{languageCode:'zh'}`；选中态仍为中文；loader 仍为 1 次 |
| 点 English | 出现 `Settings`；loader 2 次；PATCH 体 `{languageCode:'en'}`；选中态为 English；`<html lang>=en` |

断言覆盖了要求的全部行为，不是只看渲染成功。

## 3. 实跑

在临时副本（`git archive HEAD` + 克隆全部 `node_modules`，无指回原仓库的链接）里跑，避免改写仓库的 `artifacts/`。

| 命令 | 结果 |
| --- | --- |
| `pnpm_config_verify_deps_before_run=false pnpm test`（1 轮） | 98 文件 / 943 passed / 0 failed / 0 skipped |
| `pnpm_config_verify_deps_before_run=false pnpm typecheck` | 退出 0 |
| `vitest run tests/web/web-app.test.tsx tests/web/i18n-load.test.ts` | 36 passed |
| `vitest run tests/web/web-app.test.tsx -t T1`（连续 10 次） | 每次 2 passed |

943 与对方报告一致，逐文件用例数与其 `test.txt` 一致。

## 4. 反向验证

自写脚本 [mutate.py.txt](evidence/m4-f12-t1-recheck/mutate.py.txt)，跑 `web-app` 与 `i18n-load`。表中「T1-中」「T1-En」即两个新用例。

| 变异 | 失败 / 通过 | 失败用例 |
| --- | --- | --- |
| M1 `currentLanguage` 改回读 `user.languageCode`（前序抓不到的项） | 2 / 34 | T1-中、T1-En |
| M2 仅 `aria-pressed` 读 `user.languageCode` | 2 / 34 | T1-中、T1-En |
| M3 点「中文」不存偏好（守卫只比界面语言） | 1 / 35 | T1-中 |
| M4 点「中文」只切界面、跳过 PATCH | 1 / 35 | T1-中 |
| M5 点 English 不重试（守卫只比已存偏好） | 1 / 35 | T1-En |
| M6 语言包请求结果一直缓存 | 4 / 32 | T1-中、T1-En、「语言包加载失败时不保存偏好…再次点击可重试」、i18n-load「加载失败保持中文，下一次切换重新请求并成功」 |
| M7 PATCH 发当前界面语言 | 3 / 33 | T1-En、「切换语言调用 PATCH…」、「语言包加载失败时不保存偏好…」 |
| 还原后 | 0 / 36 | — |

- M6b（只缓存失败结果，即精确的“不能重试”）：单跑 T1-En 时 1 失败（找不到 `Settings`）；web-app 全文件 3 失败（[记录](evidence/m4-f12-t1-recheck/m6b.txt)）。
- 对照：换回 `28cd0f1^` 的旧测试文件后，M1、M3 均 34/34 通过，说明缺口原本存在、现由新用例补上。

## 5. 对方证据核对

`docs/evidence/m4-f12-t1/` 下 `test.txt`、`typecheck.txt`、`mutations.txt`、`mutate.py.txt` 均存在。在临时副本里原样运行其 `mutate.py.txt`，输出与 `mutations.txt` 一致（忽略耗时）：M1–M4 失败数 2、2、1、1，还原后 36 通过。`test.txt` 为 943 passed，`typecheck.txt` 各包 Done。

## 6. 观察项

- **O1**：`loadLanguage` 的 `inFlight` 是模块级状态，用例之间不重置。仅在缓存逻辑被改坏时，T1 会因前一用例或导入时的残留而报「loader 0 次」，仍会变红，但报错指向不直接。正确代码下单跑、连跑均稳定。
- **O2**：对方 `typecheck.txt` 没有记录退出码。本次记录为 0。
- **O3**：对方批次未更新 `TASKS.md`，本次一并补上。

## 7. 未复核范围

浏览器走查、真机、非 Chrome 内核、慢网、独立 PostgreSQL、构建体积（业务代码无改动，本次不需要）。全量只跑 1 轮。未启动服务、未建库、未部署、未 push；4000 端口监听进程复核前后同为 PID 31019。

证据：[evidence/m4-f12-t1-recheck/](evidence/m4-f12-t1-recheck/)。

# M4-F12 T1 观察项 O1 / O2 收尾（Agent 02）

日期：2027-01-02（Asia/Phnom_Penh）。来源：`M4_F12_T1_RECHECK.md` 第 6 节。只改测试与文档；业务代码、依赖、flag、迁移均未动，复核报告未改。

提交：测试 `e0b7656`，证据 `eeb5c75`，本报告与 TASKS / PROGRESS 为其后的文档提交。

## O1：`inFlight` 跨用例残留（已修，纯测试侧）

- 原因：jsdom 浏览器语言是 en-US，`web-app.test.tsx` 导入时就发起一次 en 加载，之后各用例共用同一个模块级 `inFlight`。
- 做法：两个 T1 用例移到 `tests/web/web-app-i18n-fallback.test.tsx`。每个用例 `vi.resetModules`、换全新 i18next 实例、以 zh-CN 浏览器启动后重新 import `App`。单独成文件是为了不让 react-i18next 的全局实例串到别的用例。没有给 i18n 模块加重置函数。
- 起点与原断言保持一致（偏好 en、loader 1 次、中文按下、`zh-CN`）。不再需要删除 / 还原 en 语言包。
- 「点 English」用例先断言 loader 调用 2 次，再找英文文案。

### 变异前后对比

变异 A：只缓存失败结果（成功才 `inFlight.delete`）。变异 B：`inFlight` 完全不 delete。改的是临时副本里的 `apps/web/src/i18n/index.ts`，已还原并与 HEAD 比对一致。

| 范围（A、B 两种变异） | 改造前（`89b4668` 的测试） | 改造后 |
| --- | --- | --- |
| `-t T1` | A：1 失败，`expected "en" to be called 1 times, but got 0 times`；B：2 失败，同类报错 | A、B：1 失败（点 English） |
| 只跑「点 English」 | A：找不到文本 `Settings`；B：`called 1 times, but got 0 times` | A、B：`点 English 后应重新请求 en 语言包…: expected "en" to be called 2 times, but got 1 times` |
| T1 所在整个文件 | 3 失败 / 27 通过 | 1 失败 / 1 通过 |

改造后「点中文」用例在这两个变异下是绿的：它断言的行为不依赖重试。改造前它变红是残留状态造成的。`web-app.test.tsx` 里原有的「语言包加载失败时…可重试」用例未改，仍与同文件其它用例共享状态。

完整输出：[mutations.txt](evidence/m4-f12-t1-obs/mutations.txt)，脚本 [mutate.py.txt](evidence/m4-f12-t1-obs/mutate.py.txt)。

## O2：typecheck 退出码（已补）

在仓库 HEAD `e0b7656` 重跑 `pnpm typecheck`，**exit=0**，见 [typecheck.txt](evidence/m4-f12-t1-obs/typecheck.txt)。

## 实跑

均带 `pnpm_config_verify_deps_before_run=false`。

| 项目 | 结果 |
| --- | --- |
| 新文件单跑，连续 10 次 | 每次 2 passed，exit 0（[repeat.txt](evidence/m4-f12-t1-obs/repeat.txt)） |
| 全量 `pnpm test`（1 轮） | 99 文件 / 943 passed / 0 failed / 0 skipped，exit 0（[test.txt](evidence/m4-f12-t1-obs/test.txt)） |
| `pnpm typecheck` | exit 0 |

文件数由 98 变 99 是因为拆出了新文件，用例数不变。全量、10 次连跑和变异在 `git archive` 出的临时副本里执行（克隆 `node_modules`），避免改写仓库的 `artifacts/`。

未做浏览器走查（业务代码无改动）。未部署、未 push，4000 端口监听进程仍是 PID 31019。

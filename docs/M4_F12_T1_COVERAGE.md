# M4-F12 T1 单测补齐（Agent 02）

日期：2027-01-02（Asia/Phnom_Penh）。对应 `M4_F12_D_RECHECK.md` 第 5 节 T1。只改测试与文档，未改业务代码，未发现新的业务缺陷。

## 新增用例

`tests/web/web-app.test.tsx` →「我的页（F06）」→「已存偏好 en、语言包加载失败回退中文（T1）」：

1. `回退状态下选中态是中文，点「中文」把偏好存为 zh`
2. `回退状态下点 English 重新请求语言包并切到英文`

两个用例的起点：服务端 `languageCode` 为 `en`，`en` 语言包首次加载失败；断言界面、`i18n.language`、`<html lang>` 和按钮选中态都是中文。

`i18n-load.test.ts` 未加用例：缺口在页面行为，加载层的失败与重试已有覆盖。

## 反向验证

在临时副本（`git archive` + `node_modules` 克隆，用完已删）里逐项改坏 `MePage.tsx`，跑 `web-app` 与 `i18n-load` 两个文件。输出见 [mutations.txt](evidence/m4-f12-t1/mutations.txt)，脚本见 [mutate.py.txt](evidence/m4-f12-t1/mutate.py.txt)。

| 改坏 | 结果 |
| --- | --- |
| M1 `currentLanguage` 改回读 `user.languageCode`（复核里未抓到的那项） | 2 失败 / 34 通过 |
| M2 仅按钮选中态读 `user.languageCode` | 2 失败 / 34 通过 |
| M3 点「中文」不改存偏好（只比界面语言） | 1 失败 / 35 通过 |
| M4 点 English 不重试（只比已存偏好） | 1 失败 / 35 通过 |
| 还原后 | 36 通过 |

## 实跑

| 项 | 结果 |
| --- | --- |
| `pnpm test`（1 轮） | 98 文件 / 943 passed / 0 failed / 0 skipped（较前次 941 增 2）（[记录](evidence/m4-f12-t1/test.txt)） |
| `pnpm typecheck` | 退出 0（[记录](evidence/m4-f12-t1/typecheck.txt)） |

未启动 4010 或任何服务，未建临时库。未做浏览器走查（业务代码无改动）。尚未经独立复核。未部署、未 push。

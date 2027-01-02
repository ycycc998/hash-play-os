# M4-F11 广告位声明中英双份（复核缺陷 5）

2027-01-02 · Agent 02（开发者）· 状态：开发自测完成，待独立复核；未部署、未 push。
决定见 `DECISIONS.md` D-90，接口见 `API_SPEC.md`「M4-B20 广告管理骨架」。

## 改动

提交：`e3b4b16`（代码）、`89d4cc1`（测试）。

- `shared-types`：`AdPlacementConfig.disclaimerEn`、公共接口 `disclaimerEn`、`missingAdDisclaimers`、错误码 `AD_DISCLAIMER_REQUIRED`。
- API：两份声明同一套 zod 与纯文本规则；启用门禁在事务内按更新后的结果判定，库里已有的不合规值也挡住。
- `AdsSlot`：按界面语言取声明，缺则不渲染、不观察曝光。
- 后台 `/admin/ads`：中文、英文两个输入框，分别报错；启用被拒时显示中文原因。
- 无数据库迁移。

## 现有测试的改动

新门禁与按语言展示使部分旧夹具不再成立，只做了最小同步，没有删断言：

- `v10-ads.test.ts`、`v10-ads-redlines.test.ts`：启用广告位处补两份声明。
- `web/ads-slot.test.tsx`：夹具默认值加 `disclaimerEn`（1 行）。该文件另有他人未提交的改动，未纳入提交、内容未变。
- `admin/ads.test.tsx`：中文输入框标签改名。
- `scripts/m4-f11-ads-acceptance-browser.ts`：同步标签并填英文（**改后未运行**）。

## 实跑

证据目录 `docs/evidence/m4-f11-ads-disclaimer-i18n/`。

| 项 | 结果 |
| --- | --- |
| 全量测试，工作区（含他人未提交改动） | 105 文件 / 1036 passed / 0 failed / 0 skipped |
| 全量测试，`git archive 89d4cc1` 副本 | 105 文件 / 1034 passed / 0 failed / 0 skipped |
| `pnpm typecheck`（两处） | 退出 0 |
| web 构建（输出到临时目录） | 主入口 462,010 bytes，无 >500 kB 告警 |
| admin 构建（同上） | 主入口 358.31 kB，无告警 |

## 反向验证

脚本 `mutate.py.txt`（在仓库根运行，跑完写回原文件），输出 `mutations.txt`。基线与还原后均 38/38。

| 改坏 | 失败数 |
| --- | --- |
| 撤掉启用门禁 | 8 |
| 门禁只查中文 | 7 |
| 门禁只看本次请求的 `enabled` | 2 |
| 公共接口英文下发中文 | 2 |
| 前端总读中文 | 6 |
| 前端缺语言时回退中文 | 4 |
| 英文不做纯文本校验 | 8 |
| 后台不提交英文 | 1 |

## 未做

- 独立复核、真实浏览器走查、Telegram 真机、独立 PostgreSQL。
- 没有撰写任何正式声明文案，广告位保持停用。
- 不校验填写内容的语种和中英是否一致。

## 部署须知

1. 无迁移。API 从工作区源码运行，**下次重启就会带上本次门禁**。
2. 顺序：先重启 API，再一起发布 web 与 admin 的 `dist`。
   - 新后台配旧 API：带 `disclaimerEn` 的保存会 400。
   - 旧后台配新 API：保存配置是整体替换，会把已存的英文声明丢掉（启用中则被 400 拒绝）。
   - 旧前端：不认识 `disclaimerEn`，英文界面仍显示中文声明。
3. 启用任何广告位前：两端已发布，且后台两份声明都已填写。启用仍需创始人另行批准（D-88）。
4. 英文文案注意过滤误伤：英文冒号后须加空格（`Note: x`），句点后须加空格（`end. No`），`Node.js` 这类写法会被拒。

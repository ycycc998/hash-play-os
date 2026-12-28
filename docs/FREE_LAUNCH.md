# 免费入口上线与巡检

创始人已于 2026-12-29 确认使用现有 Cloudflare 免费隧道提供访问。

- 网页：https://verbal-pollution-ripe-tri.trycloudflare.com/
- Telegram：https://t.me/hashtoy_bot ，点击菜单进入 Mini App；真实 Telegram 登录需在 Telegram 内完成。
- 管理后台：同域 `/admin/`，管理员凭据不在文档中公开。

## 本次收尾结果

2026-12-29 04:15（UTC+7），`node deploy/check-live.mjs` 返回退出码 0：13 项检查全部通过。首页、后台、四个同源 JS/CSS、health/status 共 8 次 HTTP 请求均为 200；资源 MIME 正确；数据库健康、机器人 connected=true / live。原始脱敏结果见 [巡检 JSON](evidence/acceptance-2026-12-29/free-launch-check.json)。

这证明当前入口和资源可达，不替代逐屏浏览器交互、新用户邀请首绑或真实库恢复验收。本批次没有重新构建、重启或部署其他并行开发中的游戏功能。

## 以后怎样检查

在项目根目录执行：

```bash
node deploy/check-live.mjs
```

脚本默认读取 `.runtime/cloudflared.url`；也可传入完整 HTTPS 站点根地址。它不读取 `.env`、不登录、不修改数据库、不启停任何服务。失败时退出码 1，输出失败项目；不会自动恢复、重启隧道或切换地址。它只检查当前运行状态，不能证明运行进程对应仓库最新提交。

## 使用边界

这台电脑及 API/bot/隧道进程须保持运行。临时隧道地址重启后可能变化；变更时需要同步 Telegram 菜单/Mini App 和运行配置。DNS 异常先核对解析，不能据此直接认定服务宕机。

Token 轮换、真实库维护窗口恢复、正式 PostgreSQL、稳定域名和长期进程托管仍是待办，详见 RISKS.md / LAUNCH_APPLICATION.md。不要为检查入口直接运行 rollback.sh，它会停止现有服务。

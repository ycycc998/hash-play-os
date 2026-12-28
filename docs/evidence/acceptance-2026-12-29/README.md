# 验收证据 · 2026-12-29

本目录为脱敏归档。原始运行日志、个人身份字段、登录响应、.env 均未提交。source-sha256.json 是采集时指纹，运行日志继续追加后会变化。

实跑命令：

```bash
curl -fsS http://127.0.0.1:4000/api/health
curl -fsS http://127.0.0.1:4000/api/status
curl -sSI http://127.0.0.1:4000/
curl -X POST -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:4000/api/auth/dev
deploy/tunnel.sh status
pnpm test
pnpm typecheck
pnpm licenses list --json
pnpm audit --prod --json
pnpm exec tsx artifacts/acceptance/drill.ts
git check-ignore .env
git log --all -p -- .env
```

管理员登录/dashboard/users 与 Telegram getChatMenuButton 经 Python urllib 读取 .env 到内存，只输出汇总与公开菜单配置。性能使用 curl -w `%{http_code} %{time_total}`，每路径顺序 20 次；p50 取排序第 10 项，p95 第 19 项。

演练源码见 drill.ts.txt，原执行位置 artifacts/acceptance/drill.ts；复跑需放回该位置并换全新独立输出目录。原备份脚本逐字副本采用独立 ROOT，不读取真实 .env；合成库正常关闭后才打包。真实库及完整停机回滚未做。

public-check.json 为公网三路径和菜单复核结果。telegram-log-excerpt.json 保留请求/完成状态，去掉 IP/主机等身份字段。注意唯一可见 invite/bind 返回 404，绑定成功依据为创始人交接及后台 boundInvites=1，不能归因该 404 请求。后台累计值与操作来源应分开理解。

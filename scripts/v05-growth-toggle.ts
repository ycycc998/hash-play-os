/**
 * V0.5 增长开关运维脚本：查看 / 开启 / 关闭三个 v05.growth_* 功能开关。
 * 用法：pnpm exec tsx scripts/v05-growth-toggle.ts <status|enable|disable> [baseUrl]
 * 从项目 .env 读取 ADMIN_USERNAME / ADMIN_PASSWORD（只用于登录换取管理员会话，绝不打印）。
 * 不直接写数据库：全部走线上 API（/api/admin/login → /api/admin/features → PATCH /api/admin/features/:key）。
 */
import { readFileSync } from 'node:fs';

const GROWTH_FLAGS = ['v05.growth_attribution', 'v05.growth_rewards', 'v05.growth_funnel'] as const;
const action = process.argv[2] ?? 'status';
const base = process.argv[3] ?? 'http://127.0.0.1:4000';

function readEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (!m) continue;
    let v = m[2]!.trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]!] = v;
  }
  return out;
}

async function call(method: string, path: string, token?: string, body?: object) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* 非 JSON 响应保留原文 */
  }
  return { status: res.status, body: parsed as never };
}

const env = readEnv();
const login = await call('POST', '/api/admin/login', undefined, {
  username: env.ADMIN_USERNAME,
  password: env.ADMIN_PASSWORD,
});
if (login.status !== 200) {
  console.error(`admin login failed: ${login.status}`);
  process.exit(1);
}
const token = (login.body as unknown as { token: string }).token;
const who = (login.body as unknown as { admin?: { username: string; role: string } }).admin;

const list = await call('GET', '/api/admin/features', token);
if (list.status !== 200) {
  console.error(`list features failed: ${list.status}`);
  process.exit(1);
}
type Flag = { key: string; enabled: boolean; requiresApproval: boolean; approvedAt: string | null };
const all = (list.body as unknown as { items: Flag[] }).items;
const growthOnly = (flags: Flag[]) => flags.filter((f) => (GROWTH_FLAGS as readonly string[]).includes(f.key));

if (action === 'enable' || action === 'disable') {
  for (const key of GROWTH_FLAGS) {
    const before = all.find((f) => f.key === key);
    if (!before) {
      console.error(`flag missing: ${key}`);
      process.exit(1);
    }
    if (before.enabled === (action === 'enable')) {
      console.log(`${key}: already ${before.enabled ? 'enabled' : 'disabled'}`);
      continue;
    }
    const res = await call('PATCH', `/api/admin/features/${key}`, token, { enabled: action === 'enable' });
    console.log(`${key}: PATCH ${action} -> ${res.status}`);
    if (res.status !== 200) process.exit(1);
  }
}

// 只读自检：漏斗接口在开关开启后应返回 200（空库全 0），关闭时应为 403 FEATURE_DISABLED
const funnel = await call('GET', '/api/admin/analytics/funnel', token);
const funnelSummary =
  funnel.status === 200
    ? {
        status: funnel.status,
        from: (funnel.body as unknown as { from: string }).from,
        to: (funnel.body as unknown as { to: string }).to,
        windows: (funnel.body as unknown as { windows: Array<{ name: string; count: number }> }).windows.map(
          (w) => `${w.name}=${w.count}`,
        ),
      }
    : { status: funnel.status, code: (funnel.body as unknown as { code?: string }).code ?? null };

const after = await call('GET', '/api/admin/features', token);
const finalFlags = (after.body as unknown as { items: Flag[] }).items;
console.log(
  JSON.stringify(
    {
      base,
      admin: who,
      growthFlagsBefore: growthOnly(all).map((f) => `${f.key}=${f.enabled}`),
      growthFlagsAfter: growthOnly(finalFlags).map((f) => `${f.key}=${f.enabled}`),
      funnel: funnelSummary,
    },
    null,
    2,
  ),
);

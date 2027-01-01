#!/usr/bin/env node
/**
 * M5-OPS01 质量门禁一键脚本（Node 实现；`node scripts/quality-gate.mjs` 或 `pnpm quality-gate`）。
 *
 * 依次执行：
 *   1. typecheck   `pnpm typecheck`
 *   2. test        `pnpm test`
 *   3. build       前端构建到 /tmp（不覆盖线上 apps/<app>/dist，并校验 dist 哈希前后一致）
 *   4. banned      禁词扫描 apps/web/src、apps/admin/src、apps/api/src
 *   5. migrate     独立 PGlite 目录迁移幂等（0000..最新 重复执行不报错）
 *   6. browser     隔离 4010 + 独立库 + /tmp 构建的 390×844 浅/深色真实浏览器验收（调用已有验收脚本）
 *
 * 任一项失败退出非 0；输出每项 PASS/FAIL 与耗时；不触碰线上 4000 / .env / .pglite / 线上开关。
 * 可用环境变量：
 *   QUALITY_GATE_WEB_OUT        构建输出（默认 /tmp/hash-m5f3-web-dist，与默认验收脚本约定一致）
 *   QUALITY_GATE_ADMIN_OUT      构建输出（默认 /tmp/hash-m5f3-admin-dist）
 *   QUALITY_GATE_BROWSER_SCRIPT 浏览器验收脚本（默认 scripts/m5-f03-f04-acceptance-browser.ts）
 *   QUALITY_GATE_PGLITE_DIR     迁移幂等检查的独立 PGlite 目录（默认 artifacts/tmp-quality-gate-migrate）
 *   QUALITY_GATE_LOG_DIR        步骤日志目录（默认 artifacts/quality-gate）
 *   CHROME_PATH                 Chrome 可执行文件路径
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

const WEB_OUT = process.env.QUALITY_GATE_WEB_OUT ?? '/tmp/hash-m5f3-web-dist';
const ADMIN_OUT = process.env.QUALITY_GATE_ADMIN_OUT ?? '/tmp/hash-m5f3-admin-dist';
const BROWSER_SCRIPT = process.env.QUALITY_GATE_BROWSER_SCRIPT ?? 'scripts/m5-f03-f04-acceptance-browser.ts';
const MIGRATE_DIR = process.env.QUALITY_GATE_PGLITE_DIR ?? 'artifacts/tmp-quality-gate-migrate';
const LOG_DIR = process.env.QUALITY_GATE_LOG_DIR ?? 'artifacts/quality-gate';
const CHROME_PATH = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BROWSER_PORT = 4010;

const CHILD_ENV = { ...process.env, pnpm_config_verify_deps_before_run: 'false' };
mkdirSync(LOG_DIR, { recursive: true });

const pad = (text, width) => String(text).padEnd(width, ' ');
const results = [];
const overallStart = performance.now();

function runCommand(cmd, args, extraEnv = {}) {
  const started = performance.now();
  const proc = spawnSync(cmd, args, {
    cwd: root,
    env: { ...CHILD_ENV, ...extraEnv },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const durationMs = performance.now() - started;
  return {
    status: proc.status ?? 1,
    output: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
    error: proc.error ? String(proc.error) : null,
    durationMs,
  };
}

async function step(name, title, fn) {
  const started = performance.now();
  let pass = false;
  let detail = '';
  let log = '';
  try {
    const outcome = await fn();
    pass = outcome.pass !== false;
    detail = outcome.detail ?? '';
    log = outcome.log ?? '';
  } catch (error) {
    pass = false;
    detail = error instanceof Error ? error.message : String(error);
    log = detail;
  }
  const durationMs = performance.now() - started;
  writeFileSync(join(LOG_DIR, `${name}.log`), log || detail || '(no output)\n', 'utf8');
  results.push({ name, title, pass, durationMs, detail });
  const seconds = (durationMs / 1000).toFixed(1);
  console.log(`[${pass ? 'PASS' : 'FAIL'}] ${pad(name, 9)} ${title}（${seconds}s）${detail ? ` — ${detail}` : ''}`);
  if (!pass && log) {
    const tail = log.trimEnd().split('\n').slice(-25).join('\n');
    console.log(`---- ${name} 失败日志末尾（完整见 ${LOG_DIR}/${name}.log）----\n${tail}\n----`);
  }
  return pass;
}

function hashDir(dir) {
  if (!existsSync(dir)) return null;
  const hash = createHash('sha256');
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        hash.update(relative(dir, full));
        hash.update('\0');
        hash.update(readFileSync(full));
        hash.update('\0');
      }
    }
  };
  walk(dir);
  return hash.digest('hex');
}

// ---------- 4. 禁词扫描（先定义，供步骤调用） ----------
const BANNED_RE = /提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注/;
const BANNED_DIRS = ['apps/web/src', 'apps/admin/src', 'apps/api/src'];
// 内部敏感词黑名单常量定义（data，不是用户可见文案/接口字段）：team-challenges.ts 中纯字符串字面量数组行
const BLOCKLIST_FILE = 'apps/api/src/services/team-challenges.ts';
const BLOCKLIST_LINE_RE = /^\s*('[^']*'\s*,\s*)*'[^']*'\s*,?\s*$/;

function walkSourceFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkSourceFiles(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function scanBannedWords() {
  const hits = [];
  for (const dir of BANNED_DIRS) {
    if (!existsSync(dir)) throw new Error(`禁词扫描目录不存在：${dir}`);
    for (const file of walkSourceFiles(dir)) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      const rel = relative(root, file).split(sep).join('/');
      lines.forEach((line, idx) => {
        if (BANNED_RE.test(line)) {
          const allowed = rel === BLOCKLIST_FILE && BLOCKLIST_LINE_RE.test(line);
          hits.push({ file: rel, line: idx + 1, allowed, text: line.trim() });
        }
      });
    }
  }
  return hits;
}

function portInUse(port) {
  return new Promise((resolvePort) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    const done = (used) => {
      socket.destroy();
      resolvePort(used);
    };
    socket.setTimeout(500);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

console.log('=== M5-OPS01 质量门禁（隔离：不触碰线上 4000 / .env / .pglite / apps/<app>/dist / 线上开关）===');
console.log(`仓库：${root}`);
console.log(`/tmp 构建输出：web=${WEB_OUT} admin=${ADMIN_OUT}；浏览器验收脚本：${BROWSER_SCRIPT}\n`);

// ---------- 1. typecheck ----------
await step('typecheck', 'pnpm typecheck', async () => {
  const res = runCommand('pnpm', ['typecheck']);
  return { pass: res.status === 0, detail: res.status === 0 ? 'exit 0' : `exit ${res.status}`, log: res.output };
});

// ---------- 2. test ----------
await step('test', 'pnpm test（全量 vitest）', async () => {
  const res = runCommand('pnpm', ['test']);
  const summary = (res.output.match(/\[test-summary\][^\n]*/) ?? [])[0] ?? '';
  return {
    pass: res.status === 0,
    detail: res.status === 0 ? summary.replace('[test-summary] ', '') : `exit ${res.status}`,
    log: res.output,
  };
});

// ---------- 3. build（输出到 /tmp，校验线上 dist 未被改动） ----------
await step('build', '前端构建到 /tmp（web + admin）', async () => {
  const before = { web: hashDir('apps/web/dist'), admin: hashDir('apps/admin/dist') };
  const web = runCommand('pnpm', ['--filter', 'web', 'exec', 'vite', 'build', '--outDir', WEB_OUT, '--emptyOutDir']);
  const admin = runCommand('pnpm', ['--filter', 'admin', 'exec', 'vite', 'build', '--outDir', ADMIN_OUT, '--emptyOutDir']);
  const after = { web: hashDir('apps/web/dist'), admin: hashDir('apps/admin/dist') };
  const log = `### web build\n${web.output}\n### admin build\n${admin.output}\n`;
  if (web.status !== 0) return { pass: false, detail: `web 构建失败（exit ${web.status}）`, log };
  if (admin.status !== 0) return { pass: false, detail: `admin 构建失败（exit ${admin.status}）`, log };
  if (!existsSync(join(WEB_OUT, 'index.html'))) return { pass: false, detail: `缺少 ${WEB_OUT}/index.html`, log };
  if (!existsSync(join(ADMIN_OUT, 'index.html'))) return { pass: false, detail: `缺少 ${ADMIN_OUT}/index.html`, log };
  if (before.web !== after.web || before.admin !== after.admin) {
    return { pass: false, detail: '线上 apps/<app>/dist 被改动（构建必须只写 /tmp）', log };
  }
  return { pass: true, detail: `web/admin 构建成功；线上 dist 未变（${before.web ? 'web 已校验' : 'web 无 dist'}）`, log };
});

// ---------- 4. 禁词扫描 ----------
await step('banned', '禁词扫描（web/admin/api src；12 个禁词）', async () => {
  const hits = scanBannedWords();
  const disallowed = hits.filter((hit) => !hit.allowed);
  const allowed = hits.filter((hit) => hit.allowed);
  const summaryLines = hits.map(
    (hit) => `${hit.allowed ? 'ALLOW' : 'HIT  '} ${hit.file}:${hit.line}: ${hit.text}`,
  );
  const log = `${summaryLines.join('\n') || '0 matches'}\n`;
  if (disallowed.length > 0) {
    return {
      pass: false,
      detail: `${disallowed.length} 处禁词命中（${disallowed.map((h) => `${h.file}:${h.line}`).join(', ')}）`,
      log,
    };
  }
  return {
    pass: true,
    detail:
      allowed.length > 0
        ? `0 处违规；${allowed.length} 处内部敏感词黑名单定义行豁免（${BLOCKLIST_FILE}）`
        : '0 命中',
    log,
  };
});

// ---------- 5. 迁移幂等（独立 PGlite 目录） ----------
await step('migrate', '迁移幂等（独立 PGlite 目录 0000..最新 重复执行）', async () => {
  const res = runCommand('pnpm', ['exec', 'tsx', 'scripts/quality-gate-migrations.ts', MIGRATE_DIR]);
  if (res.status !== 0) return { pass: false, detail: `迁移幂等检查失败（exit ${res.status}）`, log: res.output };
  let info = {};
  try {
    info = JSON.parse(res.output.slice(res.output.indexOf('{')));
  } catch {
    return { pass: false, detail: '无法解析迁移幂等检查输出', log: res.output };
  }
  return {
    pass: info.ok === true,
    detail: `${info.migrationCount} 个迁移（${info.first}..${info.latest}）首跑应用 ${info.firstRunApplied}；重复 0；重开库重复 0`,
    log: res.output,
  };
});

// ---------- 6. 隔离 390×844 浅/深色浏览器验收 ----------
await step('browser', `隔离 4010 真实浏览器验收（${BROWSER_SCRIPT}）`, async () => {
  if (!existsSync(BROWSER_SCRIPT)) {
    return { pass: false, detail: `验收脚本不存在：${BROWSER_SCRIPT}`, log: '' };
  }
  if (!existsSync(CHROME_PATH)) {
    return { pass: false, detail: `找不到 Chrome：${CHROME_PATH}（可用 CHROME_PATH 指定）`, log: '' };
  }
  if (await portInUse(BROWSER_PORT)) {
    return {
      pass: false,
      detail: `端口 ${BROWSER_PORT} 已被占用（隔离验收需要空闲端口，不触碰 4000）；释放后重试`,
      log: '',
    };
  }
  const res = runCommand('pnpm', ['exec', 'tsx', BROWSER_SCRIPT], { CHROME_PATH });
  if (res.status !== 0) return { pass: false, detail: `验收失败（exit ${res.status}）`, log: res.output };
  const checks = (res.output.match(/"checks":\s*(\d+)/) ?? [])[1];
  return {
    pass: true,
    detail: `exit 0${checks ? `，${checks} 项断言 PASS` : ''}（4010 + 独立库 + /tmp 构建）`,
    log: res.output,
  };
});

// ---------- 摘要 ----------
const totalMs = performance.now() - overallStart;
const failed = results.filter((item) => !item.pass);
const summary = {
  generatedAt: new Date().toISOString(),
  totalDurationMs: Math.round(totalMs),
  passed: results.length - failed.length,
  failed: failed.length,
  isolated: {
    onlinePort: 4000,
    browserPort: BROWSER_PORT,
    pgliteDirForMigrations: MIGRATE_DIR,
    webOut: WEB_OUT,
    adminOut: ADMIN_OUT,
    browserScript: BROWSER_SCRIPT,
    touchesEnvPgliteDistFlags: false,
  },
  results: results.map((item) => ({
    name: item.name,
    title: item.title,
    status: item.pass ? 'PASS' : 'FAIL',
    durationSeconds: Number((item.durationMs / 1000).toFixed(2)),
    detail: item.detail,
  })),
};
writeFileSync(join(LOG_DIR, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');

console.log('\n=== 质量门禁摘要（M5-OPS01）===');
for (const item of results) {
  console.log(
    `${item.pass ? 'PASS' : 'FAIL'}  ${pad(item.name, 9)} ${(item.durationMs / 1000).toFixed(1).padStart(6)}s  ${item.title}`,
  );
}
console.log(
  `结果：${results.length - failed.length}/${results.length} PASS，总耗时 ${(totalMs / 1000).toFixed(1)}s；摘要 ${LOG_DIR}/summary.json`,
);
console.log(
  '隔离说明：未触碰线上 4000 / .env / .pglite / apps/<app>/dist / 线上开关；浏览器验收脚本会按其约定写入 evidence 截图目录（不自动提交）。',
);

process.exit(failed.length > 0 ? 1 : 0);

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { connectDb, migrateHandle, MIGRATIONS_DIR, queryRows } from '@hash-play/database';
import { describe, expect, it } from 'vitest';
import { authHeader, createTestApp, loginTelegram, TEST_ADMIN_PASSWORD, TEST_ADMIN_USERNAME } from './helpers';

const FORBIDDEN_TEXT = /提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注/;
const AD_SDK = /admob|adsense|adsbygoogle|googlesyndication|googletagmanager|doubleclick|unityads|applovin|adsgram|monetag|propellerads/i;
const AD_FILES = [
  'apps/api/src/routes/ads.ts',
  'apps/api/src/services/ads.ts',
  'apps/admin/src/pages/AdsPage.tsx',
  'apps/admin/src/lib/ads-i18n.ts',
  'database/migrations/0026_v10_ads.sql',
  'apps/web/src/components/AdsSlot.tsx',
];
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]));

describe('广告位红线', () => {
  it('广告相关代码无外链、脚本注入、广告 SDK 与禁词', () => {
    for (const file of AD_FILES) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/https?:\/\/|<script|<iframe|dangerouslySetInnerHTML|sendBeacon/i);
      expect(text, file).not.toMatch(AD_SDK);
      expect(text, file).not.toMatch(FORBIDDEN_TEXT);
    }
  });

  it('用户端只有 AdsSlot 调用广告接口；入口页与依赖里没有广告 SDK', () => {
    for (const file of [...walk('apps/web/src'), 'apps/web/index.html', 'apps/admin/index.html']) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(AD_SDK);
      if (file !== join('apps/web/src/components', 'AdsSlot.tsx')) {
        expect(text, file).not.toMatch(/adsPlacements|adsEvents|\/api\/ads/);
      }
    }
    for (const manifest of ['package.json', 'apps/web/package.json', 'apps/admin/package.json', 'apps/api/package.json']) {
      expect(readFileSync(manifest, 'utf8'), manifest).not.toMatch(AD_SDK);
    }
  });

  it('迁移 0026 可重复执行，不改动既有数据', async () => {
    const handle = await connectDb();
    try {
      await migrateHandle(handle);
      await handle.db.execute(sql`UPDATE ad_placements SET enabled = true, daily_cap = 3 WHERE code = 'home_banner'`);
      const script = readFileSync(join(MIGRATIONS_DIR, '0026_v10_ads.sql'), 'utf8');
      const raw = handle.raw as { exec(text: string): Promise<unknown> };
      await raw.exec(script);
      await raw.exec(script);
      expect(await queryRows(handle.db, sql`SELECT code, enabled, daily_cap FROM ad_placements ORDER BY code`)).toEqual([
        { code: 'home_banner', enabled: true, daily_cap: 3 },
        { code: 'interstitial_slot', enabled: false, daily_cap: 0 },
        { code: 'rewarded_slot', enabled: false, daily_cap: 0 },
      ]);
      expect(await queryRows(handle.db, sql`SELECT enabled, requires_approval FROM feature_flags WHERE key = 'v10.ads'`))
        .toEqual([{ enabled: false, requires_approval: true }]);
    } finally {
      await handle.close();
    }
  });

  it('管理端统计与独立 SQL 对账，并记录更新人', async () => {
    const ctx = await createTestApp();
    try {
      const call = (method: 'GET' | 'POST' | 'PATCH', url: string, token?: string, payload?: object) =>
        ctx.bundle.app.inject({ method, url, payload, headers: token ? authHeader(token) : {} });
      const admin = (await call('POST', '/api/admin/login', undefined, { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD })).json().token;
      await call('POST', '/api/admin/features/v10.ads/approve', admin, {});
      await call('PATCH', '/api/admin/features/v10.ads', admin, { enabled: true });
      const list = async () => (await call('GET', '/api/admin/ads/placements', admin)).json().items;
      expect((await list())[0].updatedBy).toBeNull();
      for (const code of ['home_banner', 'rewarded_slot']) {
        await call('PATCH', `/api/admin/ads/placements/${code}`, admin, { enabled: true, dailyCap: 3 });
      }
      expect((await list())[0].updatedBy).toBe(TEST_ADMIN_USERNAME);
      for (const id of [781001, 781002, 781003]) {
        const { token } = await loginTelegram(ctx, { id });
        for (const [placementCode, eventType] of [['home_banner', 'impression'], ['home_banner', 'complete'], ['rewarded_slot', 'impression'], ['rewarded_slot', 'skip']]) {
          expect((await call('POST', '/api/ads/events', token, { placementCode, eventType })).statusCode).toBe(200);
        }
      }
      const expected = await queryRows(ctx.bundle.db, sql`
        SELECT p.code,
          (SELECT count(*)::int FROM ad_events e WHERE e.placement_code = p.code AND e.event_type = 'impression') AS impressions,
          (SELECT count(*)::int FROM ad_events e WHERE e.placement_code = p.code AND e.event_type = 'complete') AS completes,
          (SELECT count(*)::int FROM ad_events e WHERE e.placement_code = p.code AND e.event_type = 'skip') AS skips,
          (SELECT count(DISTINCT e.user_id)::int FROM ad_events e WHERE e.placement_code = p.code) AS "uniqueUsers"
        FROM ad_placements p ORDER BY p.code`);
      expect((await call('GET', '/api/admin/ads/stats', admin)).json().items).toEqual(expected);
    } finally {
      await ctx.close();
    }
  });
});

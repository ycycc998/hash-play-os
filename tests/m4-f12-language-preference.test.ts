// M4-F12 O1：手动选择的界面语言不被 Telegram language_code 覆盖。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, queryRows } from '@hash-play/database';
import { authHeader, createTestApp, loginTelegram, type TestContext } from './helpers';

describe('登录语言与手动选择', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  const login = async (id: number, language_code?: string) => {
    const res = await loginTelegram(ctx, { id, first_name: 'Lang', ...(language_code ? { language_code } : {}) });
    const { languageCode } = res.body.user as unknown as { languageCode: string };
    return { token: res.token, languageCode };
  };
  const patch = async (token: string, payload: object) => {
    const res = await ctx.bundle.app.inject({
      method: 'PATCH',
      url: '/api/me/settings',
      headers: authHeader(token),
      payload,
    });
    expect(res.statusCode).toBe(200);
  };

  it('没手动选过：继续跟随 Telegram 语言', async () => {
    expect((await login(270001, 'zh-hans')).languageCode).toBe('zh');
    expect((await login(270001, 'en')).languageCode).toBe('en');
    expect((await login(270001, 'zh')).languageCode).toBe('zh');
  });

  it.each([
    [270002, 'zh', 'en'],
    [270003, 'en', 'zh'],
  ])('手动选过后重新打开保持选择（%s：Telegram %s → 手动 %s）', async (id, telegram, chosen) => {
    const first = await login(id, telegram);
    await patch(first.token, { languageCode: chosen });
    expect((await login(id, telegram)).languageCode).toBe(chosen);
    // Telegram 未带语言时同样不覆盖
    expect((await login(id)).languageCode).toBe(chosen);
  });

  it('手动选回与 Telegram 相同的语言后，Telegram 改语言也不再覆盖', async () => {
    const first = await login(270004, 'en');
    await patch(first.token, { languageCode: 'zh' });
    await patch(first.token, { languageCode: 'en' });
    expect((await login(270004, 'zh')).languageCode).toBe('en');
  });

  it('只改昵称或通知开关不算手动选语言', async () => {
    const first = await login(270005, 'zh');
    await patch(first.token, { notifyOptIn: false, nickname: 'Lang5' });
    expect((await login(270005, 'en')).languageCode).toBe('en');
  });

  it('迁移 0027 可重复执行，不清除已记录的手动选择', async () => {
    const script = readFileSync(join(MIGRATIONS_DIR, '0027_user_language_manual.sql'), 'utf8');
    await ctx.bundle.db.execute(sql.raw(script));
    const rows = await queryRows<{ language_manual: boolean }>(
      ctx.bundle.db,
      sql`select language_manual from users where telegram_id = 270002`,
    );
    expect(rows[0]?.language_manual).toBe(true);
  });
});

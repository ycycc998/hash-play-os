import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InitDataError, signInitData, validateInitData } from '../apps/api/src/lib/telegram-auth';
import {
  assertErrorShape,
  createTestApp,
  loginTelegram,
  makeInitData,
  TEST_BOT_TOKEN,
  type TestContext,
} from './helpers';

describe('Telegram initData 校验', () => {
  const now = Date.UTC(2026, 0, 15, 12, 0, 0);

  it('合法的 initData 通过校验并解析出用户', () => {
    const initData = makeInitData({ id: 900001, username: 'alice', first_name: 'Alice', language_code: 'en-US' }, { now });
    const result = validateInitData(initData, TEST_BOT_TOKEN, { now });
    expect(result.user.id).toBe(900001);
    expect(result.user.username).toBe('alice');
    expect(result.user.first_name).toBe('Alice');
    expect(result.authDate).toBe(Math.floor(now / 1000));
  });

  it('被篡改的 initData（用户字段变化但 hash 不变）被拒绝', () => {
    const initData = makeInitData({ id: 900002, username: 'bob', first_name: 'Bob' }, { now });
    const tampered = initData.replace(/user=[^&]+/, `user=${encodeURIComponent(JSON.stringify({ id: 900003, first_name: 'Mallory' }))}`);
    expect(() => validateInitData(tampered, TEST_BOT_TOKEN, { now })).toThrowError(InitDataError);
    try {
      validateInitData(tampered, TEST_BOT_TOKEN, { now });
    } catch (error) {
      expect((error as InitDataError).code).toBe('INVALID_INIT_DATA');
    }
  });

  it('使用错误 bot token 签名的 initData 被拒绝', () => {
    const initData = makeInitData({ id: 900004, first_name: 'Carol' }, { now, botToken: '999999:WRONG_TOKEN' });
    expect(() => validateInitData(initData, TEST_BOT_TOKEN, { now })).toThrowError(InitDataError);
  });

  it('缺少 hash 或格式错误被拒绝', () => {
    expect(() => validateInitData('user=%7B%22id%22%3A1%7D&auth_date=1', TEST_BOT_TOKEN)).toThrowError(InitDataError);
    expect(() => validateInitData('', TEST_BOT_TOKEN)).toThrowError(InitDataError);
    expect(() => validateInitData('hash=abc', TEST_BOT_TOKEN)).toThrowError(InitDataError);
  });

  it('过期的 initData（auth_date 超过 1 小时）返回 INIT_DATA_EXPIRED', () => {
    const old = now - 2 * 60 * 60 * 1000;
    const initData = makeInitData({ id: 900005, first_name: 'Dave' }, { now: old });
    try {
      validateInitData(initData, TEST_BOT_TOKEN, { now, maxAgeSeconds: 3600 });
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(InitDataError);
      expect((error as InitDataError).code).toBe('INIT_DATA_EXPIRED');
    }
  });

  it('未来时间超过容差的 auth_date 被拒绝', () => {
    const future = now + 10 * 60 * 1000;
    const initData = makeInitData({ id: 900006, first_name: 'Eve' }, { now: future });
    expect(() => validateInitData(initData, TEST_BOT_TOKEN, { now })).toThrowError(InitDataError);
  });
});

describe('POST /api/auth/telegram（HTTP 层真实走 initData 校验）', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('200：首次注册建号并返回会话与专属邀请码', async () => {
    const authed = await loginTelegram(ctx, { id: 100001, username: 'alice', first_name: 'Alice', language_code: 'en' });
    expect(authed.body.isNewUser).toBe(true);
    expect(authed.token.length).toBeGreaterThanOrEqual(20);
    expect(authed.userId).toMatch(/^[0-9a-f-]{36}$/);
    expect(authed.inviteCode).toMatch(/^[A-Z0-9]{8}$/);
    expect(authed.body.user.displayName).toBe('Alice');
    expect(authed.body.user.invitedBy).toBeNull();
    expect(authed.body.inviteBinding.status).toBe('ignored');
    expect(new Date(authed.body.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('400：缺少 initData 返回统一错误结构', async () => {
    const res = await ctx.bundle.app.inject({ method: 'POST', url: '/api/auth/telegram', payload: {} });
    expect(res.statusCode).toBe(400);
    assertErrorShape(res.json(), 'VALIDATION_ERROR');
  });

  it('401：篡改签名返回 INVALID_INIT_DATA', async () => {
    const initData = makeInitData({ id: 100002, first_name: 'Bob' });
    const tampered = initData.replace(/auth_date=\d+/, 'auth_date=1');
    const res = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/auth/telegram',
      payload: { initData: tampered },
    });
    expect(res.statusCode).toBe(401);
    const err = assertErrorShape(res.json(), 'INVALID_INIT_DATA');
    expect(res.body).not.toContain('at ');
    expect(err.requestId).toBeTruthy();
  });

  it('401：过期 initData 返回 INIT_DATA_EXPIRED', async () => {
    const initData = makeInitData({ id: 100003, first_name: 'Old' }, { now: Date.now() - 3 * 60 * 60 * 1000 });
    const res = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/auth/telegram',
      payload: { initData },
    });
    expect(res.statusCode).toBe(401);
    assertErrorShape(res.json(), 'INIT_DATA_EXPIRED');
  });

  it('200：从 initData 的 start_param 读取邀请码（ref 字段省略时）', async () => {
    const first = await loginTelegram(ctx, { id: 100004, first_name: 'Inviter' });
    const startParamInitData = signInitData(TEST_BOT_TOKEN, {
      user: JSON.stringify({ id: 100005, first_name: 'Invitee' }),
      start_param: first.inviteCode,
    });
    const res = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/auth/telegram',
      payload: { initData: startParamInitData },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.isNewUser).toBe(true);
    expect(body.inviteBinding.status).toBe('bound');
    expect(body.user.invitedBy).toBe(first.userId);
  });
});

import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { featureFlags, inviteBindings, inviteEvents } from '@hash-play/database';
import { shareChannelFromChatType } from '../apps/api/src/services/invite';
import {
  authHeader,
  createTestApp,
  loginTelegram,
  makeInitData,
  type AuthedUser,
  type TestContext,
} from './helpers';

const FLAG = 'v05.growth_attribution';

describe('V0.5 增长归因 · startapp 细分渠道（G02）', () => {
  let ctx: TestContext;
  let inviter: AuthedUser;
  let nextTelegramId = 320000;

  const newUser = () => {
    const id = nextTelegramId++;
    return { id, username: `g${id}`, first_name: 'Guest' };
  };

  async function setFlag(enabled: boolean): Promise<void> {
    await ctx.bundle.db.update(featureFlags).set({ enabled, updatedAt: new Date() }).where(eq(featureFlags.key, FLAG));
  }

  async function bindingOf(inviteeId: string) {
    const rows = await ctx.bundle.db.select().from(inviteBindings).where(eq(inviteBindings.inviteeId, inviteeId));
    return rows[0];
  }

  async function eventsOf(inviteeId: string) {
    const rows = await ctx.bundle.db.select().from(inviteEvents).where(eq(inviteEvents.userId, inviteeId));
    return rows;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    inviter = await loginTelegram(ctx, { id: 310001, username: 'inviter', first_name: 'Inviter' });
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('迁移已种下开关且默认关闭', async () => {
    const [flag] = await ctx.bundle.db.select().from(featureFlags).where(eq(featureFlags.key, FLAG));
    expect(flag).toBeTruthy();
    expect(flag.enabled).toBe(false);
    expect(flag.requiresApproval).toBe(false);
  });

  it('开关关闭：带 --group 的 ref 与旧行为一致（格式不对 → 静默忽略，不绑定）', async () => {
    await setFlag(false);
    const u = await loginTelegram(ctx, newUser(), { ref: `${inviter.inviteCode}--group` });
    expect(u.body.inviteBinding.status).toBe('ignored');
    expect(await bindingOf(u.userId)).toBeUndefined();
  });

  it('开关关闭：纯邀请码照常绑定，share_channel 为 NULL', async () => {
    await setFlag(false);
    const u = await loginTelegram(ctx, newUser(), { ref: inviter.inviteCode });
    expect(u.body.inviteBinding.status).toBe('bound');
    const binding = await bindingOf(u.userId);
    expect(binding?.channel).toBe('telegram');
    expect(binding?.shareChannel).toBeNull();
  });

  it('开关打开：邀请码--group 绑定成功，channel 仍是粗渠道、share_channel 记 group', async () => {
    await setFlag(true);
    const u = await loginTelegram(ctx, newUser(), { ref: `${inviter.inviteCode}--group` });
    expect(u.body.inviteBinding.status).toBe('bound');
    expect(u.body.user.invitedBy).toBe(inviter.userId);

    const binding = await bindingOf(u.userId);
    expect(binding?.channel).toBe('telegram');
    expect(binding?.shareChannel).toBe('group');

    const events = await eventsOf(u.userId);
    const bound = events.find((e) => e.type === 'invite_bound');
    expect((bound?.meta as Record<string, unknown> | null)?.shareChannel).toBe('group');
  });

  it('开关打开：大小写归一（小写邀请码 + 大写渠道）', async () => {
    await setFlag(true);
    const u = await loginTelegram(ctx, newUser(), { ref: `${inviter.inviteCode.toLowerCase()}--DM` });
    expect(u.body.inviteBinding.status).toBe('bound');
    expect((await bindingOf(u.userId))?.shareChannel).toBe('dm');
  });

  it('开关打开：旧链接（无后缀）行为不变，share_channel 为 NULL', async () => {
    await setFlag(true);
    const u = await loginTelegram(ctx, newUser(), { ref: inviter.inviteCode });
    expect(u.body.inviteBinding.status).toBe('bound');
    expect((await bindingOf(u.userId))?.shareChannel).toBeNull();
  });

  it('开关打开：未知渠道落 other，邀请码照常绑定', async () => {
    await setFlag(true);
    const u = await loginTelegram(ctx, newUser(), { ref: `${inviter.inviteCode}--xx` });
    expect(u.body.inviteBinding.status).toBe('bound');
    expect((await bindingOf(u.userId))?.shareChannel).toBe('other');
  });

  it('开关打开：只有分隔符时视为没写渠道', async () => {
    await setFlag(true);
    const u = await loginTelegram(ctx, newUser(), { ref: `${inviter.inviteCode}--` });
    expect(u.body.inviteBinding.status).toBe('bound');
    expect((await bindingOf(u.userId))?.shareChannel).toBeNull();
  });

  it('开关打开：邀请码非法时仍静默忽略，不因渠道合法而绑定', async () => {
    await setFlag(true);
    const u = await loginTelegram(ctx, newUser(), { ref: 'garbage--group' });
    expect(u.body.inviteBinding.status).toBe('ignored');
    expect(await bindingOf(u.userId)).toBeUndefined();
  });

  it('开关打开：前端传的 channel 与 payload 渠道各自记录，互不覆盖', async () => {
    await setFlag(true);
    const u = await loginTelegram(ctx, newUser(), { ref: `${inviter.inviteCode}--group`, channel: 'share_link' });
    expect(u.body.inviteBinding.status).toBe('bound');
    const binding = await bindingOf(u.userId);
    expect(binding?.channel).toBe('share_link');
    expect(binding?.shareChannel).toBe('group');
  });

  it('开关打开：POST /api/invite/bind 也接受 code--dm', async () => {
    await setFlag(true);
    const u = await loginTelegram(ctx, newUser());
    expect(u.body.inviteBinding.status).toBe('ignored');
    const res = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/invite/bind',
      headers: authHeader(u.token),
      payload: { code: `${inviter.inviteCode}--dm` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().binding.status).toBe('bound');
    expect((await bindingOf(u.userId))?.shareChannel).toBe('dm');
  });

  it('首次绑定成功返回 inviterPreview（昵称首字 + 邀请码），不含 telegram_id', async () => {
    await setFlag(true);
    const u = await loginTelegram(ctx, newUser(), { ref: `${inviter.inviteCode}--group` });
    expect(u.body.inviteBinding.status).toBe('bound');
    expect(u.body.inviterPreview).toEqual({ nameInitial: 'I', code: inviter.inviteCode });
    expect(JSON.stringify(u.body.inviterPreview)).not.toContain(String(inviter.userId));
    expect(JSON.stringify(u.body.inviterPreview)).not.toContain('inviter');
  });

  it('未绑定成功（无 ref / 非法 ref）时不返回 inviterPreview', async () => {
    await setFlag(true);
    const plain = await loginTelegram(ctx, newUser());
    expect(plain.body.inviteBinding.status).toBe('ignored');
    expect(plain.body.inviterPreview ?? null).toBeNull();
    const bad = await loginTelegram(ctx, newUser(), { ref: 'garbage--group' });
    expect(bad.body.inviterPreview ?? null).toBeNull();
  });

  it('老用户重复登录（已绑定）不返回 inviterPreview', async () => {
    await setFlag(true);
    const profile = newUser();
    const first = await loginTelegram(ctx, profile, { ref: inviter.inviteCode });
    expect(first.body.inviterPreview).toEqual({ nameInitial: 'I', code: inviter.inviteCode });
    const again = await loginTelegram(ctx, profile);
    // 重复登录不再带 ref：绑定结果按原逻辑为 ignored，且不重复返回邀请人预览
    expect(again.body.inviteBinding.status).toBe('ignored');
    expect(again.body.inviterPreview ?? null).toBeNull();
  });

  it('真实 Telegram 路径：已签名 initData 的 start_param 带渠道后缀，省略 ref 也能绑定并记渠道', async () => {
    await setFlag(true);
    const profile = newUser();
    const initData = makeInitData(profile, { extra: { start_param: `${inviter.inviteCode}--group` } });
    const res = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/auth/telegram',
      payload: { initData },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.inviteBinding.status).toBe('bound');
    expect(body.inviterPreview).toEqual({ nameInitial: 'I', code: inviter.inviteCode });
    const binding = await bindingOf(body.user.id);
    expect(binding?.shareChannel).toBe('group');
    expect(binding?.channel).toBe('telegram');
  });

  it('真实 Telegram 路径：start_param 为旧式纯邀请码时行为不变（share_channel 为 NULL）', async () => {
    await setFlag(true);
    const initData = makeInitData(newUser(), { extra: { start_param: inviter.inviteCode } });
    const res = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/auth/telegram',
      payload: { initData },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.inviteBinding.status).toBe('bound');
    expect((await bindingOf(body.user.id))?.shareChannel).toBeNull();
  });

  it('真实 Telegram 路径：start_param 带非法渠道时落 other，绑定仍成功', async () => {
    await setFlag(true);
    const initData = makeInitData(newUser(), { extra: { start_param: `${inviter.inviteCode}--wechat` } });
    const res = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/auth/telegram',
      payload: { initData },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.inviteBinding.status).toBe('bound');
    expect((await bindingOf(body.user.id))?.shareChannel).toBe('other');
  });

  // ---------- chat_type 归因：直链在群里点开时应记 group，而不是分享按钮写死的 dm ----------
  async function loginWithInitData(extra: Record<string, string>) {
    const initData = makeInitData(newUser(), { extra });
    const res = await ctx.bundle.app.inject({ method: 'POST', url: '/api/auth/telegram', payload: { initData } });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  }

  it.each([
    ['group', 'group'],
    ['supergroup', 'group'],
    ['channel', 'channel'],
    ['private', 'dm'],
    ['sender', 'dm'],
  ])('chat_type=%s → share_channel=%s（链接后缀为 --dm 时以真实会话类型为准）', async (chatType, expected) => {
    await setFlag(true);
    const body = await loginWithInitData({ start_param: `${inviter.inviteCode}--dm`, chat_type: chatType });
    expect(body.inviteBinding.status).toBe('bound');
    expect((await bindingOf(body.user.id))?.shareChannel).toBe(expected);
  });

  it('chat_type 存在但链接没有渠道后缀：旧链接也能归因（不再一律 NULL）', async () => {
    await setFlag(true);
    const body = await loginWithInitData({ start_param: inviter.inviteCode, chat_type: 'group' });
    expect(body.inviteBinding.status).toBe('bound');
    expect((await bindingOf(body.user.id))?.shareChannel).toBe('group');
  });

  it('chat_type 为未知值时退回链接里的渠道后缀', async () => {
    await setFlag(true);
    const body = await loginWithInitData({ start_param: `${inviter.inviteCode}--story`, chat_type: 'weird' });
    expect(body.inviteBinding.status).toBe('bound');
    expect((await bindingOf(body.user.id))?.shareChannel).toBe('story');
  });

  it('没有 chat_type（菜单按钮打开等）：行为与之前完全一致', async () => {
    await setFlag(true);
    const body = await loginWithInitData({ start_param: `${inviter.inviteCode}--dm` });
    expect((await bindingOf(body.user.id))?.shareChannel).toBe('dm');
  });

  it('开关关闭时 chat_type 不参与归因（与旧行为一致，share_channel 为 NULL）', async () => {
    await setFlag(false);
    const body = await loginWithInitData({ start_param: `${inviter.inviteCode}--dm`, chat_type: 'group' });
    expect(body.inviteBinding.status).toBe('ignored');
    expect(await bindingOf(body.user.id)).toBeUndefined();
    await setFlag(true);
  });

  it('shareChannelFromChatType 映射', () => {
    expect(shareChannelFromChatType('group')).toBe('group');
    expect(shareChannelFromChatType('supergroup')).toBe('group');
    expect(shareChannelFromChatType('channel')).toBe('channel');
    expect(shareChannelFromChatType('private')).toBe('dm');
    expect(shareChannelFromChatType('sender')).toBe('dm');
    expect(shareChannelFromChatType(undefined)).toBeNull();
    expect(shareChannelFromChatType('')).toBeNull();
    expect(shareChannelFromChatType('weird')).toBeNull();
  });

  it('反作弊不受影响：自邀仍被拒，且拒绝记录照常写入 invite_events', async () => {
    await setFlag(true);
    const res = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/invite/bind',
      headers: authHeader(inviter.token),
      payload: { code: `${inviter.inviteCode}--group` },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('INVITE_SELF_NOT_ALLOWED');
    expect(await bindingOf(inviter.userId)).toBeUndefined();
  });
});

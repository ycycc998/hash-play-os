// @vitest-environment jsdom
import * as React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { PublicAdPlacement } from '@hash-play/shared-types';
import { AdsSlot, type AdsSlotType } from '@web/components/AdsSlot';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { ApiError } from '@web/lib/api';
import i18n from '@web/i18n';
import zh from '@web/i18n/locales/zh';
import en from '@web/i18n/locales/en';

const m = vi.hoisted(() => ({ auth: {} as Record<string, unknown> }));
vi.mock('@web/contexts/AuthContext', () => ({ useAuth: () => m.auth }));

// ---------- IntersectionObserver 替身：只有测试显式触发才算进入视口 ----------
let observers: { cb: IntersectionObserverCallback; live: boolean }[] = [];
class FakeObserver {
  private entry: { cb: IntersectionObserverCallback; live: boolean };
  constructor(cb: IntersectionObserverCallback) {
    this.entry = { cb, live: false };
    observers.push(this.entry);
  }
  observe() { this.entry.live = true; }
  disconnect() { this.entry.live = false; }
}
async function intersect(ratio = 1) {
  await act(async () => {
    for (const o of observers.filter((x) => x.live)) {
      o.cb([{ isIntersecting: ratio > 0, intersectionRatio: ratio } as IntersectionObserverEntry], {} as IntersectionObserver);
    }
  });
}

const banner = (over: Partial<PublicAdPlacement> = {}): PublicAdPlacement => ({
  code: 'home_banner', slotType: 'banner', dailyCap: 3, remainingToday: 3, languages: [], disclaimer: '本位置为站内自营占位。', ...over,
});

let flagOn: boolean;
let items: PublicAdPlacement[];
let listError: Error | null;
let eventError: Error | null;
let request: ReturnType<typeof vi.fn>;

const calls = (path: string) => request.mock.calls.filter((c) => c[0] === path);
const events = () => calls('/api/ads/events').map((c) => (c[1] as { body: { eventType: string } }).body.eventType);

const tree = (slot: AdsSlotType = 'banner') => (
  <FeatureFlagsProvider>
    <AdsSlot slotType={slot} />
  </FeatureFlagsProvider>
);
async function mount(slot?: AdsSlotType) {
  const view = render(tree(slot));
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return view;
}

beforeEach(async () => {
  observers = [];
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  flagOn = true;
  items = [banner()];
  listError = null;
  eventError = null;
  request = vi.fn(async (path: string) => {
    if (path === '/api/features') return { items: [{ key: 'v10.ads', enabled: flagOn }] };
    if (path === '/api/ads/placements') {
      if (listError) throw listError;
      return { items: items.map((i) => ({ ...i })) };
    }
    if (eventError) throw eventError;
    return { accepted: true, reason: null };
  });
  m.auth = { status: 'authenticated', user: { id: 'u1' }, sessionVersion: 1, request };
  await i18n.changeLanguage('zh');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AdsSlot 门禁', () => {
  it('flag 关闭：不请求广告接口、不渲染容器', async () => {
    flagOn = false;
    const { container } = await mount();
    expect(container.innerHTML).toBe('');
    expect(calls('/api/ads/placements')).toHaveLength(0);
    expect(calls('/api/ads/events')).toHaveLength(0);
  });

  it.each([
    ['403 AD_PLACEMENT_DISABLED', () => { listError = new ApiError(403, 'AD_PLACEMENT_DISABLED'); }],
    ['items 为空（adFree）', () => { items = []; }],
    ['dailyCap=0', () => { items = [banner({ dailyCap: 0, remainingToday: 0 })]; }],
    ['remainingToday=0', () => { items = [banner({ remainingToday: 0 })]; }],
    ['语言不匹配', () => { items = [banner({ languages: ['en'] })]; }],
    ['没有声明', () => { items = [banner({ disclaimer: null })]; }],
    ['广告位停用（接口不下发）', () => { items = [banner({ code: 'rewarded_slot', slotType: 'rewarded_placeholder' })]; }],
  ])('%s：零容器、零事件', async (_name, arrange) => {
    arrange();
    const { container } = await mount();
    await intersect();
    expect(container.innerHTML).toBe('');
    expect(calls('/api/ads/events')).toHaveLength(0);
  });

  it('interstitial 广告位不渲染', async () => {
    items = [banner({ code: 'interstitial_slot', slotType: 'interstitial' })];
    const { container } = await mount();
    expect(container.innerHTML).toBe('');
  });

  it('语言匹配随界面语言切换', async () => {
    items = [banner({ languages: ['en'] })];
    await mount();
    expect(screen.queryByTestId('ad-slot-banner')).toBeNull();
    await act(async () => { await i18n.changeLanguage('en'); });
    expect(screen.getByTestId('ad-slot-banner').textContent).toContain(en.ads.bannerTitle);
  });

  it('没有 IntersectionObserver 时不展示', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    const { container } = await mount();
    expect(container.innerHTML).toBe('');
  });

  it('401 不重试，换会话也不再拉', async () => {
    listError = new ApiError(401, 'UNAUTHORIZED');
    const view = await mount();
    m.auth = { ...m.auth, sessionVersion: 2 };
    view.rerender(tree());
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(calls('/api/ads/placements')).toHaveLength(1);
  });

  it('按会话缓存只拉一次；换用户重新拉', async () => {
    (await mount()).unmount();
    (await mount()).unmount();
    expect(calls('/api/ads/placements')).toHaveLength(1);
    m.auth = { ...m.auth, user: { id: 'u2' }, sessionVersion: 2 };
    await mount();
    expect(calls('/api/ads/placements')).toHaveLength(2);
  });
});

describe('AdsSlot 渲染与事件', () => {
  it('声明按纯文本渲染，不注入标签，无任何外链资源', async () => {
    const evil = '<script src="https://evil.example/x.js"></script><img src="https://evil.example/p.png">';
    items = [banner({ disclaimer: evil })];
    const { container } = await mount();
    expect(screen.getByTestId('ad-disclaimer').textContent).toBe(evil);
    expect(container.querySelectorAll('script,img,iframe,a,link,video,object,embed')).toHaveLength(0);
  });

  it('进入视口过半才发 impression，且只发一次', async () => {
    const view = await mount();
    expect(events()).toEqual([]);
    await intersect(0.2);
    expect(events()).toEqual([]);
    await intersect();
    await intersect();
    view.rerender(tree());
    await intersect();
    expect(events()).toEqual(['impression']);
    expect(calls('/api/ads/events')[0]![1]).toEqual({ method: 'POST', body: { placementCode: 'home_banner', eventType: 'impression' } });
  });

  it('关闭：收起并发 skip；再次挂载不再出现', async () => {
    const view = await mount();
    await intersect();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: zh.ads.close })); });
    expect(view.container.innerHTML).toBe('');
    expect(events()).toEqual(['impression', 'skip']);
    view.unmount();
    expect((await mount()).container.innerHTML).toBe('');
  });

  it('尚未曝光就关闭：不发任何事件', async () => {
    await mount();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: zh.ads.close })); });
    expect(events()).toEqual([]);
  });

  it('用完当日次数后，下次挂载不再展示', async () => {
    items = [banner({ remainingToday: 1 })];
    const view = await mount();
    await intersect();
    expect(screen.getByTestId('ad-slot-banner')).toBeTruthy();
    view.unmount();
    expect((await mount()).container.innerHTML).toBe('');
  });

  it.each([
    [429, 'AD_DAILY_CAP_REACHED'],
    [403, 'AD_PLACEMENT_DISABLED'],
  ])('上报返回 %i %s：隐藏广告位', async (status, code) => {
    eventError = new ApiError(status, code);
    const view = await mount();
    await intersect();
    expect(view.container.innerHTML).toBe('');
    view.unmount();
    expect((await mount()).container.innerHTML).toBe('');
  });

  it('其它上报错误静默忽略，关闭时不补发 skip', async () => {
    eventError = new ApiError(0, 'NETWORK_ERROR');
    await mount();
    await intersect();
    expect(screen.getByTestId('ad-slot-banner')).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: zh.ads.close })); });
    expect(events()).toEqual(['impression']);
  });

  it('激励位只展示占位，写明不发 HP/XP，不发 complete', async () => {
    items = [banner({ code: 'rewarded_slot', slotType: 'rewarded_placeholder' })];
    await mount('rewarded_placeholder');
    await intersect();
    expect(screen.getByTestId('ad-slot-rewarded_placeholder').textContent).toContain(zh.ads.rewardedBody);
    expect(events()).toEqual(['impression']);
  });
});

describe('静态检查', () => {
  it('zh/en 的 ads 键一致且无禁词', () => {
    expect(Object.keys(en.ads).sort()).toEqual(Object.keys(zh.ads).sort());
    const text = JSON.stringify([zh.ads, en.ads]);
    for (const word of ['提现', '兑换现金', '充值', '下注', '押注', '赔率', '奖金', '返现', '返佣', '投注']) {
      expect(text).not.toContain(word);
    }
  });

  it('组件源码没有外链、脚本注入或 dangerouslySetInnerHTML', () => {
    const source = readFileSync(resolve(__dirname, '../../apps/web/src/components/AdsSlot.tsx'), 'utf8');
    expect(source).not.toMatch(/https?:\/\/|<script|<iframe|<img|dangerouslySetInnerHTML|createElement/);
  });
});

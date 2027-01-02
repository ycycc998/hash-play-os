// @vitest-environment jsdom
// M4-F11 缺陷 5：按界面语言选择广告声明，缺当前语言的声明不展示
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import type { PublicAdPlacement } from '@hash-play/shared-types';
import { AdsSlot } from '@web/components/AdsSlot';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import i18n from '@web/i18n';

const m = vi.hoisted(() => ({ auth: {} as Record<string, unknown> }));
vi.mock('@web/contexts/AuthContext', () => ({ useAuth: () => m.auth }));

const zh = '本位置为站内推广。';
const en = 'This is an in-house promotion.';
let item: PublicAdPlacement;
let observed: number;

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const switchTo = (lang: string) => act(async () => { await i18n.changeLanguage(lang); });
async function mount(lang: string, over: Partial<PublicAdPlacement> = {}) {
  item = { ...item, ...over };
  await switchTo(lang);
  const view = render(<FeatureFlagsProvider><AdsSlot slotType="banner" /></FeatureFlagsProvider>);
  await flush();
  return view;
}
const shown = () => screen.queryByTestId('ad-disclaimer')?.textContent ?? null;

beforeEach(() => {
  observed = 0;
  item = { code: 'home_banner', slotType: 'banner', dailyCap: 3, remainingToday: 3, languages: [], disclaimer: zh, disclaimerEn: en };
  vi.stubGlobal('IntersectionObserver', class { observe() { observed += 1; } disconnect() {} });
  const request = vi.fn(async (path: string) =>
    path === '/api/features' ? { items: [{ key: 'v10.ads', enabled: true }] } : { items: [item] });
  m.auth = { status: 'authenticated', user: { id: 'u1' }, sessionVersion: 1, request };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AdsSlot 声明语言', () => {
  it.each([['zh', zh], ['en', en]])('%s 界面只显示对应语言的声明', async (lang, text) => {
    await mount(lang);
    expect(shown()).toBe(text);
  });

  it('切换语言时声明跟着换', async () => {
    await mount('zh');
    await switchTo('en');
    expect(shown()).toBe(en);
    await switchTo('zh');
    expect(shown()).toBe(zh);
  });

  it.each<[string, string, Partial<PublicAdPlacement>]>([
    ['en', '英文为 null', { disclaimerEn: null }],
    ['en', '英文只有空白', { disclaimerEn: '  ' }],
    ['en', '旧接口没有 disclaimerEn 字段', { disclaimerEn: undefined }],
    ['zh', '中文为 null', { disclaimer: null }],
  ])('%s 界面、%s：零容器、不观察曝光', async (lang, _name, over) => {
    const { container } = await mount(lang, over);
    expect(container.innerHTML).toBe('');
    expect(observed).toBe(0);
  });

  it('缺英文时切到英文收起卡片，切回中文恢复', async () => {
    await mount('zh', { disclaimerEn: null });
    expect(shown()).toBe(zh);
    await switchTo('en');
    expect(screen.queryByTestId('ad-slot-banner')).toBeNull();
    await switchTo('zh');
    expect(shown()).toBe(zh);
  });
});

// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { InviterBanner } from '@web/components/InviterBanner';
import { buildChannelInviteLink, shareChannelFromStartParam, trackClientEvent } from '@web/lib/growth';
import i18n from '@web/i18n';

const m = vi.hoisted(() => ({
  auth: { inviterPreview: null as null | { nameInitial: string; code: string } },
}));

vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({ inviterPreview: m.auth.inviterPreview }),
}));

const INVITE = { code: 'K7M2QX9A', link: 'https://t.me/hashtoy_bot?startapp=K7M2QX9A' };

describe('V0.5 增长（G05）· 前端分享与落地页', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('zh');
    m.auth.inviterPreview = null;
  });

  afterEach(() => {
    cleanup();
  });

  describe('buildChannelInviteLink', () => {
    it('带渠道时拼出 邀请码--渠道', () => {
      expect(buildChannelInviteLink(INVITE, 'dm')).toBe('https://t.me/hashtoy_bot?startapp=K7M2QX9A--dm');
      expect(buildChannelInviteLink(INVITE, 'group')).toBe('https://t.me/hashtoy_bot?startapp=K7M2QX9A--group');
    });

    it('不带渠道时原链接不变（向后兼容）', () => {
      expect(buildChannelInviteLink(INVITE, null)).toBe(INVITE.link);
      expect(buildChannelInviteLink(INVITE, undefined)).toBe(INVITE.link);
    });

    it('code 缺失时从 link 里兜底取邀请码', () => {
      expect(buildChannelInviteLink({ link: INVITE.link }, 'dm')).toBe(
        'https://t.me/hashtoy_bot?startapp=K7M2QX9A--dm',
      );
    });

    it('邀请码异常时退回原链接，不抛错', () => {
      const broken = { code: 'bad', link: 'https://t.me/hashtoy_bot?startapp=K7M2QX9A' };
      // code 非法但 link 里可解析 → 用 link 的码（兜底优先于抛错）
      expect(buildChannelInviteLink(broken, 'dm')).toBe('https://t.me/hashtoy_bot?startapp=K7M2QX9A--dm');
      const noCode = { code: null, link: 'https://t.me/hashtoy_bot' };
      expect(buildChannelInviteLink(noCode, 'dm')).toBe('https://t.me/hashtoy_bot');
    });
  });

  describe('shareChannelFromStartParam', () => {
    it('带渠道返回渠道，不带返回 null', () => {
      expect(shareChannelFromStartParam('K7M2QX9A--group')).toBe('group');
      expect(shareChannelFromStartParam('K7M2QX9A')).toBeNull();
    });

    it('非法邀请码一律 null（不把垃圾参数当渠道）', () => {
      expect(shareChannelFromStartParam('garbage--group')).toBeNull();
      expect(shareChannelFromStartParam('')).toBeNull();
    });

    it('未知渠道落 other', () => {
      expect(shareChannelFromStartParam('K7M2QX9A--wechat')).toBe('other');
    });
  });

  describe('trackClientEvent', () => {
    it('上报走 POST /api/events，带事件名与 payload', async () => {
      const request = vi.fn().mockResolvedValue({ accepted: true });
      trackClientEvent(request, 'share_click', { shareType: 'invite', channel: 'dm' });
      await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
      expect(request).toHaveBeenCalledWith('/api/events', {
        method: 'POST',
        body: { name: 'share_click', payload: { shareType: 'invite', channel: 'dm' } },
      });
    });

    it('失败（如开关关闭 403 / 网络错误）被吞掉，不抛未处理异常', async () => {
      const request = vi.fn().mockRejectedValue(new Error('FEATURE_DISABLED'));
      expect(() => trackClientEvent(request, 'landing_view', { hasRef: true, channel: 'group' })).not.toThrow();
      await waitFor(() => expect(request).toHaveBeenCalled());
    });
  });

  describe('InviterBanner', () => {
    const renderBanner = () =>
      render(
        <MemoryRouter>
          <InviterBanner />
        </MemoryRouter>,
      );

    it('没有 inviterPreview 时整块不渲染', () => {
      renderBanner();
      expect(screen.queryByTestId('inviter-banner')).toBeNull();
    });

    it('展示邀请人首字与邀请码 + 一个可点的开局按钮', () => {
      m.auth.inviterPreview = { nameInitial: '张', code: 'K7M2QX9A' };
      renderBanner();
      const banner = screen.getByTestId('inviter-banner');
      expect(banner).toHaveTextContent('张');
      expect(banner).toHaveTextContent('K7M2QX9A');
      expect(screen.getByRole('link', { name: /开始第一局/ })).toHaveAttribute('href', '/games');
      // 不暴露 telegram_id 之类的字段
      expect(banner.textContent).not.toMatch(/telegram/i);
    });

    it('关掉后本次会话不再出现', () => {
      m.auth.inviterPreview = { nameInitial: '张', code: 'K7M2QX9A' };
      renderBanner();
      fireEvent.click(screen.getByRole('button', { name: '关闭邀请提示' }));
      expect(screen.queryByTestId('inviter-banner')).toBeNull();
    });

    it('英文界面文案正常', async () => {
      await i18n.changeLanguage('en');
      m.auth.inviterPreview = { nameInitial: 'A', code: 'K7M2QX9A' };
      renderBanner();
      expect(screen.getByTestId('inviter-banner')).toHaveTextContent('A invited you to HASH PLAY');
    });
  });
});

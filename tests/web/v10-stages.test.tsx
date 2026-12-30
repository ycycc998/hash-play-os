// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type {
  StageItem,
  StagePlayItem,
  StageVerificationResponse,
} from '@hash-play/shared-types';
import { ToastProvider } from '@web/components/ui/toast';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { GamesPage } from '@web/pages/GamesPage';
import { StageChallengePage, StagesPage } from '@web/pages/StagesPage';
import { ApiError } from '@web/lib/api';
import i18n from '@web/i18n';
import zh from '@web/i18n/locales/zh';
import en from '@web/i18n/locales/en';

const m = vi.hoisted(() => ({
  request: vi.fn(),
  share: vi.fn(),
  auth: {} as Record<string, unknown>,
}));
vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({ ...m.auth, request: m.request }),
}));
vi.mock('@web/lib/telegram', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@web/lib/telegram')>()),
  openTelegramShare: m.share,
}));

const FLAG = 'v10.hash_stages';
const ALL_KEYS = [
  'v04.achievements',
  'v04.rewards',
  'v10.games.duel',
  'v10.team_challenge',
  'v10.hash_stages',
  'v10.explore_chest',
] as const;

function flagsOn(keys: string[]) {
  return { items: ALL_KEYS.map((key) => ({ key, enabled: keys.includes(key) })) };
}

const STAGE_CODES: Record<number, string> = {
  1: 'stage_01_parity_even',
  2: 'stage_02_high_low_high',
  3: 'stage_03_lucky_seven',
  4: 'stage_04_color_red',
  5: 'stage_05_flip_heads',
};

const RULES: Record<number, { evaluation: StageItem['rule']['evaluation']; options: string[]; target: string }> = {
  1: { evaluation: 'parity', options: ['even', 'odd'], target: 'even' },
  2: { evaluation: 'high-low', options: ['low', 'high'], target: 'high' },
  3: { evaluation: 'lucky-number', options: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'], target: '7' },
  4: { evaluation: 'hash-color', options: ['red', 'blue', 'green', 'yellow'], target: 'red' },
  5: { evaluation: 'hash-flip', options: ['heads', 'tails'], target: 'heads' },
};

function makeStage(stageNo: number, overrides: Partial<StageItem> = {}): StageItem {
  const code = STAGE_CODES[stageNo] ?? `stage_0${stageNo}`;
  const rule = RULES[stageNo] ?? RULES[1];
  return {
    stageNo,
    code,
    nameKey: `stages.${code}.name`,
    descriptionKey: `stages.${code}.description`,
    rulesVersion: 1,
    rule: {
      derivation: 'hmac-sha256-first8-mod10000-v1',
      ...rule,
      dailyPlayLimit: 3,
      summaryKey: `stages.${code}.rule`,
    },
    rewardHp: stageNo + 1,
    rewardXp: stageNo * 2 + 3,
    enabled: true,
    unlocked: stageNo === 1,
    cleared: false,
    clearedAt: null,
    claimed: false,
    claimedAt: null,
    playsToday: 0,
    dailyPlayLimit: 3,
    playsRemainingToday: 3,
    bestRoll: null,
    ...overrides,
  };
}

function makePlay(overrides: Partial<StagePlayItem> = {}): StagePlayItem {
  return {
    id: 'play-1',
    stageNo: 1,
    rulesVersion: 1,
    evaluation: 'parity',
    target: 'even',
    outcome: 'even',
    clientSeed: 'user-1',
    serverSeed: 'b'.repeat(64),
    serverSeedHash: 'a'.repeat(64),
    nonce: 3,
    roll: 2486,
    hit: true,
    createdAt: '2026-12-30T03:00:00.000Z',
    ...overrides,
  };
}

function makeVerify(overrides: Partial<StageVerificationResponse> = {}): StageVerificationResponse {
  return {
    play: makePlay(),
    computedRoll: 2486,
    hashMatches: true,
    rollMatches: true,
    outcomeMatches: true,
    hitMatches: true,
    valid: true,
    ...overrides,
  };
}

function makePoints() {
  return {
    hp: 20,
    xp: 50,
    level: 1,
    nextLevelXp: 100,
    progressPercent: 50,
    todayEarned: { hp: 2, xp: 5 },
  };
}

function mount(path: string) {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <FeatureFlagsProvider>
          <Routes>
            <Route path="/stages" element={<StagesPage />} />
            <Route path="/stages/:no" element={<StageChallengePage />} />
            <Route path="/games" element={<GamesPage />} />
          </Routes>
        </FeatureFlagsProvider>
      </MemoryRouter>
    </ToastProvider>,
  );
}

function businessCalls() {
  return m.request.mock.calls.filter((call) => call[0] !== '/api/features');
}

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  m.auth = { status: 'authenticated', user: { id: 'user-1' }, invite: null };
  m.request.mockImplementation(async (path: string) => {
    if (path === '/api/features') return flagsOn([FLAG]);
    if (path === '/api/stages') return { items: [makeStage(1)] };
    throw new Error(`Unexpected request ${path}`);
  });
});
afterEach(cleanup);

describe('V1.0 M4-F08 哈希闯关（v10.hash_stages）', () => {
  it('flag 关闭：列表页与挑战页均显示暂未开放且零业务请求', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([]);
      throw new Error(`Unexpected request ${path}`);
    });
    const view = mount('/stages');
    expect(await screen.findByText(/该功能暂未开放/)).toBeInTheDocument();
    expect(businessCalls()).toHaveLength(0);
    view.unmount();

    mount('/stages/1');
    expect(await screen.findByText(/该功能暂未开放/)).toBeInTheDocument();
    expect(businessCalls()).toHaveLength(0);
    expect(m.request.mock.calls.every((call) => call[0] === '/api/features')).toBe(true);
  });

  it('列表：展示顺序解锁/锁定态/每日限次/奖励，锁定关卡无进入按钮', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/stages') {
        return {
          items: [
            makeStage(1, { cleared: true, clearedAt: '2026-12-30T02:00:00.000Z', bestRoll: 42, playsToday: 1, playsRemainingToday: 2 }),
            makeStage(2, { unlocked: false, playsToday: 0, playsRemainingToday: 0 }),
            makeStage(3, { unlocked: false }),
          ],
        };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/stages');
    expect(await screen.findByTestId('stages-summary')).toHaveTextContent('已通关 1 / 3 关');
    const first = screen.getByTestId('stage-card-1');
    expect(within(first).getByText('第 1 关 · 偶数挑战')).toBeInTheDocument();
    expect(within(first).getByText(/每日限 3 次 · 今日已挑战 1 次 · 剩余 2 次/)).toBeInTheDocument();
    expect(within(first).getByText('+2 HP · +5 XP')).toBeInTheDocument();
    expect(within(first).getByText('最佳 Roll 42')).toBeInTheDocument();
    expect(within(first).getByTestId('stage-enter-1')).toHaveAttribute('href', '/stages/1');
    expect(within(first).getByRole('button', { name: /领取通关奖励/ })).toBeInTheDocument();

    const second = screen.getByTestId('stage-card-2');
    expect(within(second).getAllByText('未解锁').length).toBeGreaterThanOrEqual(1);
    expect(within(second).getByTestId('stage-locked-2')).toHaveTextContent('请先通关前置关卡');
    expect(within(second).queryByTestId('stage-enter-2')).not.toBeInTheDocument();
    expect(within(second).getByRole('button', { name: /未解锁/ })).toBeDisabled();
  });

  it('列表空态：显示 0 与空态文案', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/stages') return { items: [] };
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/stages');
    expect(await screen.findByTestId('stages-summary')).toHaveTextContent('已通关 0 / 0 关');
    expect(screen.getByText(/暂无可挑战关卡（0）/)).toBeInTheDocument();
  });

  it('列表领取通关奖励：POST /api/stages/:no/claim 后更新为已领取', async () => {
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/stages') return { items: [makeStage(1, { cleared: true })] };
      if (path === '/api/stages/1/claim' && options?.method === 'POST') {
        return {
          stage: makeStage(1, { cleared: true, claimed: true, claimedAt: '2026-12-30T04:00:00.000Z' }),
          points: makePoints(),
          granted: { hp: 2, xp: 5 },
        };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/stages');
    const card = await screen.findByTestId('stage-card-1');
    fireEvent.click(within(card).getByRole('button', { name: /领取通关奖励/ }));
    await waitFor(() =>
      expect(within(screen.getByTestId('stage-card-1')).queryByRole('button', { name: /领取通关奖励/ })).not.toBeInTheDocument(),
    );
    expect(within(screen.getByTestId('stage-card-1')).getByText('已领取')).toBeInTheDocument();
    expect(m.request).toHaveBeenCalledWith('/api/stages/1/claim', { method: 'POST' });
  });

  it('列表读取失败：FEATURE_DISABLED 文案与重试', async () => {
    let calls = 0;
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/stages') {
        if (++calls === 1) throw new ApiError(403, 'FEATURE_DISABLED');
        return { items: [makeStage(1)] };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/stages');
    await screen.findByRole('button', { name: '重试' });
    expect(screen.getByText('该功能暂未开放')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByTestId('stage-card-1')).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it('挑战流程：规则版本/选项来自 API → play → 结果 → verify → 领取 → 分享', async () => {
    const clearedStage = makeStage(1, {
      cleared: true,
      clearedAt: '2026-12-30T03:00:00.000Z',
      playsToday: 1,
      playsRemainingToday: 2,
      bestRoll: 2486,
    });
    let playBody: unknown;
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/stages') {
        return { items: [makeStage(1), makeStage(2, { unlocked: true })] };
      }
      if (path === '/api/stages/1/play' && options?.method === 'POST') {
        playBody = options.body;
        return { play: makePlay(), stage: clearedStage, replayed: false };
      }
      if (path === '/api/stages/plays/play-1/verify') return makeVerify();
      if (path === '/api/stages/1/claim' && options?.method === 'POST') {
        return {
          stage: { ...clearedStage, claimed: true },
          points: makePoints(),
          granted: { hp: 2, xp: 5 },
        };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/stages/1');
    const ruleCard = await screen.findByTestId('stage-rule-card');
    expect(within(ruleCard).getByText('规则版本 v1')).toBeInTheDocument();
    expect(within(ruleCard).getByTestId('stage-option-even')).toHaveAttribute('data-target', 'true');
    expect(within(ruleCard).getByTestId('stage-option-odd')).toHaveAttribute('data-target', 'false');
    expect(within(ruleCard).getByTestId('stage-target')).toHaveTextContent('偶');
    expect(within(ruleCard).getByText('+2 HP · +5 XP')).toBeInTheDocument();
    expect(screen.getByTestId('stage-play-button')).toBeEnabled();

    fireEvent.click(screen.getByTestId('stage-play-button'));
    expect(await screen.findByTestId('stage-result')).toBeInTheDocument();
    expect((playBody as { idempotencyKey: string }).idempotencyKey).toMatch(/^[\da-f-]{36}$/);
    expect(m.request).toHaveBeenCalledWith('/api/stages/1/play', {
      method: 'POST',
      body: playBody,
    });
    expect(screen.getByTestId('stage-roll')).toHaveTextContent('Roll 2486');
    expect(within(screen.getByTestId('stage-result')).getByText('命中目标，通关成功！')).toBeInTheDocument();
    expect(screen.getAllByText('a'.repeat(64)).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('b'.repeat(64))).toBeInTheDocument();

    await waitFor(() => expect(screen.getByTestId('stage-verify')).toHaveTextContent('验证通过'));
    expect(m.request).toHaveBeenCalledWith('/api/stages/plays/play-1/verify');
    const verify = screen.getByTestId('stage-verify');
    expect(within(verify).getByText(/哈希匹配 ✓/)).toBeInTheDocument();
    expect(within(verify).getByText(/重算 roll 一致 ✓/)).toBeInTheDocument();

    // 分享成绩
    fireEvent.click(screen.getByRole('button', { name: '分享成绩' }));
    expect(m.share).toHaveBeenCalledTimes(1);
    const shareUrl = String(m.share.mock.calls[0][0]);
    expect(shareUrl).toContain('https://t.me/share/url?');
    expect(decodeURIComponent(shareUrl)).toContain('Roll 2486');
    expect(decodeURIComponent(shareUrl)).toContain('第 1 关 · 偶数挑战');

    // 通关后领取固定 HP/XP
    const claimBtn = await screen.findByTestId('stage-claim');
    expect(claimBtn).toHaveTextContent('+2 HP · +5 XP');
    fireEvent.click(claimBtn);
    await waitFor(() => expect(screen.getByTestId('stage-claimed')).toBeInTheDocument());
    expect(m.request).toHaveBeenCalledWith('/api/stages/1/claim', { method: 'POST' });
    // 解锁下一关可前往
    expect(screen.getByRole('link', { name: '前往下一关' })).toHaveAttribute('href', '/stages/2');
  });

  it('未解锁关卡：挑战页置灰提示，play 返回 STAGE_LOCKED 时映射文案并回读', async () => {
    let stageCalls = 0;
    let mode: 'lockedPage' | 'lockedError' = 'lockedPage';
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/stages') {
        stageCalls += 1;
        return { items: [makeStage(1), makeStage(2, { unlocked: mode === 'lockedError' })] };
      }
      if (path === '/api/stages/2/play' && options?.method === 'POST') {
        throw new ApiError(403, 'STAGE_LOCKED');
      }
      throw new Error(`Unexpected request ${path}`);
    });
    const view = mount('/stages/2');
    expect(await screen.findByTestId('stage-locked')).toHaveTextContent('请先通关前置关卡');
    expect(screen.queryByTestId('stage-play-button')).not.toBeInTheDocument();
    view.unmount();

    mode = 'lockedError';
    stageCalls = 0;
    mount('/stages/2');
    await screen.findByTestId('stage-play-button');
    fireEvent.click(screen.getByTestId('stage-play-button'));
    expect(await screen.findByTestId('stage-error')).toHaveTextContent('请先通关前置关卡');
    await waitFor(() => expect(stageCalls).toBeGreaterThanOrEqual(2));
  });

  it('每日限次：剩余 0 时禁用挑战；服务端 STAGE_DAILY_LIMIT_REACHED 映射文案', async () => {
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/stages') {
        return { items: [makeStage(1, { playsToday: 3, playsRemainingToday: 0 })] };
      }
      if (path === '/api/stages/1/play' && options?.method === 'POST') {
        throw new ApiError(409, 'STAGE_DAILY_LIMIT_REACHED');
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/stages/1');
    await screen.findByTestId('stage-rule-card');
    expect(screen.getByTestId('stage-play-button')).toBeDisabled();
    expect(screen.getByTestId('stage-exhausted')).toHaveTextContent('今日挑战次数已用尽');
    expect(screen.getByText(/每日限 3 次 · 今日已挑战 3 次 · 剩余 0 次/)).toBeInTheDocument();
  });

  it('play 返回 STAGE_DAILY_LIMIT_REACHED：展示错误码文案并回读', async () => {
    let stageCalls = 0;
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/stages') {
        stageCalls += 1;
        return { items: [makeStage(1)] };
      }
      if (path === '/api/stages/1/play' && options?.method === 'POST') {
        throw new ApiError(409, 'STAGE_DAILY_LIMIT_REACHED');
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/stages/1');
    await screen.findByTestId('stage-rule-card');
    fireEvent.click(screen.getByTestId('stage-play-button'));
    expect(await screen.findByTestId('stage-error')).toHaveTextContent('该关卡今日挑战次数已用尽');
    await waitFor(() => expect(stageCalls).toBeGreaterThanOrEqual(2));
  });

  it('幂等重试：不确定失败后保留同一 idempotencyKey 重试', async () => {
    const bodies: unknown[] = [];
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/stages') return { items: [makeStage(1)] };
      if (path === '/api/stages/1/play' && options?.method === 'POST') {
        bodies.push(options.body);
        if (bodies.length === 1) throw new ApiError(0, 'NETWORK_ERROR');
        return { play: makePlay({ id: 'play-2' }), stage: makeStage(1, { cleared: true }), replayed: false };
      }
      if (path === '/api/stages/plays/play-2/verify') return makeVerify({ play: makePlay({ id: 'play-2' }) });
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/stages/1');
    await screen.findByTestId('stage-rule-card');
    fireEvent.click(screen.getByTestId('stage-play-button'));
    expect(await screen.findByTestId('stage-error')).toHaveTextContent('网络连接失败');
    expect(screen.getByTestId('stage-play-button')).toHaveTextContent('重试');
    fireEvent.click(screen.getByTestId('stage-play-button'));
    await screen.findByTestId('stage-result');
    expect(bodies).toHaveLength(2);
    expect((bodies[0] as { idempotencyKey: string }).idempotencyKey).toBe(
      (bodies[1] as { idempotencyKey: string }).idempotencyKey,
    );
  });

  it('未知关卡编号：显示未找到与返回列表链接', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/stages') return { items: [makeStage(1)] };
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/stages/9');
    expect(await screen.findByText('未找到该关卡')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '返回关卡列表' })).toHaveAttribute('href', '/stages');
  });

  it('游戏大厅入口按 v10.hash_stages 开关显隐', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/games') return { items: [] };
      throw new Error(`Unexpected request ${path}`);
    });
    const view = mount('/games');
    expect(await screen.findByTestId('entry-stages')).toHaveAttribute('href', '/stages');
    expect(screen.queryByTestId('entry-team')).not.toBeInTheDocument();
    view.unmount();

    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([]);
      if (path === '/api/games') return { items: [] };
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/games');
    await screen.findByRole('heading', { name: '游戏大厅' });
    expect(screen.queryByTestId('entry-stages')).not.toBeInTheDocument();
  });

  it('闯关文案中英 key 对齐且无禁词', () => {
    function keys(x: object, p = ''): string[] {
      return Object.entries(x).flatMap(([k, v]) =>
        typeof v === 'object' && v !== null ? keys(v, p + k + '.') : [p + k],
      );
    }
    expect(keys(zh.stages)).toEqual(keys(en.stages));
    expect(JSON.stringify(zh.stages)).not.toMatch(/投注|赔率|奖金|下注|押注|赌注|充值|提现|返现|返佣|转账/);
    expect(JSON.stringify(en.stages)).not.toMatch(
      /\b(odds|bet|betting|wager|stake|deposit|withdraw|prize|jackpot|purchase|buy)\b/i,
    );
  });
});

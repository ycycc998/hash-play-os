import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  API_PATHS,
  APP_VERSION,
  CURRENT_STAGE,
  type InviteBindResponse,
  type LanguageCode,
  type UserResponse,
} from '@hash-play/shared-types';
import {
  Award,
  BarChart3,
  Bell,
  CalendarRange,
  Check,
  ChevronRight,
  Coins,
  Gift,
  ListChecks,
  Loader2,
  LogOut,
  Megaphone,
  MessageSquare,
  Puzzle,
  Trophy,
} from 'lucide-react';
import { Avatar } from '@web/components/Avatar';
import { CosmeticsSection } from '@web/components/CosmeticsSection';
import { NotificationPrefsSection } from '@web/components/NotificationPrefsSection';
import { PageHeader } from '@web/components/PageHeader';
import { Badge } from '@web/components/ui/badge';
import { Button } from '@web/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@web/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@web/components/ui/dialog';
import { Input } from '@web/components/ui/input';
import { Label } from '@web/components/ui/label';
import { Switch } from '@web/components/ui/switch';
import { useToast } from '@web/components/ui/toast';
import { useAuth } from '@web/contexts/AuthContext';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import {
  loadLanguage,
  normalizeLanguage,
  SWITCH_TIMEOUT_MS,
  withTimeout,
} from '@web/i18n';
import { errorMessageKey } from '@web/lib/errors';
import { getTelegramUser } from '@web/lib/telegram';
import {
  cn,
  formatDate,
  formatDateTime,
  isValidNickname,
  normalizeInviteCodeInput,
  truncateMiddle,
} from '@web/lib/utils';

const LANGUAGE_OPTIONS: Array<{ value: LanguageCode; labelKey: string }> = [
  { value: 'zh', labelKey: 'me.languageZh' },
  { value: 'en', labelKey: 'me.languageEn' },
];

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium break-words">{children}</dd>
    </div>
  );
}

function MoreRow({
  to,
  icon,
  tone,
  title,
  desc,
  testId,
}: {
  to: string;
  icon: React.ReactNode;
  tone: string;
  title: string;
  desc: string;
  testId?: string;
}) {
  return (
    <Link
      to={to}
      data-testid={testId}
      className="apple-press group flex items-center gap-3 border-t border-border/60 px-4 py-3.5 hover:bg-secondary/40 focus-visible:bg-secondary/40 focus-visible:outline-none"
    >
      <span
        className={cn(
          'inline-flex size-10 shrink-0 items-center justify-center rounded-[13px] text-white shadow-[0_6px_14px_-8px_rgba(79,70,229,0.65)] ring-1 ring-white/25 ring-inset',
          tone,
        )}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-[15px] font-semibold">{title}</span>
        <span className="mt-0.5 block text-[12.5px] leading-relaxed text-muted-foreground">{desc}</span>
      </span>
      <ChevronRight
        className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5"
        aria-hidden="true"
      />
    </Link>
  );
}

export function MePage() {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const { user, request, updateUser, refreshMe, logout, saveLanguage, isSavingLanguage } = useAuth();
  const flags = useFeatureFlags();
  const achievementsEnabled = flags.enabled('v04.achievements');
  const rewardsEnabled = flags.enabled('v04.rewards');
  const campaignsEnabled = flags.enabled('v05.campaigns');
  const feedbackEnabled = flags.enabled('v05.feedback');
  const puzzlesEnabled = flags.enabled('v10.games.puzzle');
  const supportEnabled = flags.enabled('v10.support');
  const seasonsEnabled = flags.enabled('v11.seasons');
  const leaderboardEnabled = flags.enabled('v11.leaderboard');
  const collectionEnabled = flags.enabled('v11.collection');

  const [nickname, setNickname] = React.useState(user?.nickname ?? '');
  const [savingNickname, setSavingNickname] = React.useState(false);
  const [savingLanguage, setSavingLanguage] = React.useState(false);
  const [savingNotify, setSavingNotify] = React.useState(false);
  const [bindCode, setBindCode] = React.useState('');
  const [binding, setBinding] = React.useState(false);
  const [logoutOpen, setLogoutOpen] = React.useState(false);
  const [loggingOut, setLoggingOut] = React.useState(false);

  React.useEffect(() => {
    setNickname(user?.nickname ?? '');
  }, [user?.nickname]);

  // 登出或离开本页时递增：仍在等语言包的切换据此作废。
  const languageEpochRef = React.useRef(0);
  React.useEffect(
    () => () => {
      languageEpochRef.current += 1;
    },
    [],
  );

  if (!user) return null;

  // 按钮选中态跟随实际界面语言：语言包加载失败时不会显示成已切换。
  const currentLanguage: LanguageCode = normalizeLanguage(i18n.language);
  const photoUrl = getTelegramUser()?.photo_url ?? null;
  const nicknameChanged = nickname.trim() !== (user.nickname ?? '');

  const patchSettings = async (body: Record<string, unknown>): Promise<UserResponse> => {
    return request<UserResponse>(API_PATHS.meSettings, { method: 'PATCH', body });
  };

  const handleSaveNickname = async () => {
    const trimmed = nickname.trim();
    if (!trimmed) {
      toast(t('me.nicknameEmpty'), 'error');
      return;
    }
    if (trimmed.length > 32) {
      toast(t('me.nicknameTooLong'), 'error');
      return;
    }
    if (!isValidNickname(trimmed)) {
      toast(t('me.nicknameInvalid'), 'error');
      return;
    }
    setSavingNickname(true);
    try {
      const res = await patchSettings({ nickname: trimmed });
      updateUser(res.user);
      setNickname(res.user.nickname ?? '');
      toast(t('me.settingSaved'), 'success');
    } catch (error) {
      toast(t(errorMessageKey(error)), 'error');
    } finally {
      setSavingNickname(false);
    }
  };

  const handleClearNickname = async () => {
    setSavingNickname(true);
    try {
      const res = await patchSettings({ nickname: null });
      updateUser(res.user);
      setNickname('');
      toast(t('me.settingSaved'), 'success');
    } catch (error) {
      toast(t(errorMessageKey(error)), 'error');
    } finally {
      setSavingNickname(false);
    }
  };

  const handleLanguage = async (lang: LanguageCode) => {
    const saved = normalizeLanguage(user.languageCode);
    // 有未返回的保存时 saved 还是旧值，此时的点击是一次改选，不能当作无操作。
    const unchanged = lang === currentLanguage && lang === saved && !isSavingLanguage();
    if (unchanged || savingLanguage) return;
    setSavingLanguage(true);
    const epoch = languageEpochRef.current;
    try {
      // 先拿到语言包再保存偏好，失败时什么都不改，再点一次即重试。
      const loaded = await withTimeout(loadLanguage(lang), SWITCH_TIMEOUT_MS, false);
      // 等待期间已登出或离开本页（可能已改选别的语言）：放弃，不发请求也不提示。
      if (languageEpochRef.current !== epoch) return;
      if (!loaded) {
        toast(t('errors.NETWORK_ERROR'), 'error');
        return;
      }
      if (!(await saveLanguage(lang))) return;
      toast(t('me.settingSaved'), 'success');
    } catch (error) {
      toast(t(errorMessageKey(error)), 'error');
    } finally {
      setSavingLanguage(false);
    }
  };

  const handleNotify = async (value: boolean) => {
    if (savingNotify) return;
    setSavingNotify(true);
    try {
      const res = await patchSettings({ notifyOptIn: value });
      updateUser(res.user);
      toast(t('me.settingSaved'), 'success');
    } catch (error) {
      toast(t(errorMessageKey(error)), 'error');
    } finally {
      setSavingNotify(false);
    }
  };

  const handleBind = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = normalizeInviteCodeInput(bindCode);
    if (!code) {
      toast(t('me.bindInvalid'), 'error');
      return;
    }
    setBinding(true);
    try {
      const res = await request<InviteBindResponse>(API_PATHS.inviteBind, {
        method: 'POST',
        body: { code, channel: 'direct' },
      });
      updateUser(res.user);
      setBindCode('');
      toast(t('me.bindSuccess'), 'success');
      void refreshMe().catch(() => undefined);
    } catch (error) {
      toast(t(errorMessageKey(error)), 'error');
    } finally {
      setBinding(false);
    }
  };

  const handleLogout = async () => {
    // 登出请求返回前本页仍在、token 未清，这里先作废待定的语言切换。
    languageEpochRef.current += 1;
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
      setLogoutOpen(false);
    }
  };

  return (
    <div className="page-enter">
      <PageHeader title={t('me.title')} />

      <Card className="overflow-hidden">
        <div className="hero-card relative flex items-center gap-3.5 p-4">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-12 -right-10 size-36 rounded-full bg-[radial-gradient(circle,rgba(34,211,238,0.5),transparent_70%)]"
          />
          <span className="bg-grad-soft relative inline-flex shrink-0 rounded-full p-[2px] ring-1 ring-white/40 ring-inset">
            <Avatar
              name={user.displayName}
              photoUrl={photoUrl}
              className="size-14 border-2 border-card bg-secondary text-lg"
            />
          </span>
          <div className="relative min-w-0 flex-1">
            <div className="truncate text-[20px] leading-tight font-bold text-white">{user.displayName}</div>
            <div className="mt-1 truncate text-[12.5px] font-medium text-white/80">
              {user.username ? `@${user.username}` : t('me.noUsername')}
            </div>
          </div>
        </div>

        <CardContent className="pt-4">
          <dl className="space-y-2.5 rounded-[16px] border border-border/60 bg-[var(--surface-2)] p-3.5 text-[13px]">
            <InfoRow label={t('me.platformUserId')}>
              <span className="font-mono text-[11.5px] leading-snug break-all select-all">{user.id}</span>
            </InfoRow>
            <InfoRow label={t('me.inviteCode')}>
              <span className="font-mono tracking-widest select-all">{user.inviteCode}</span>
            </InfoRow>
            <InfoRow label={t('me.joinedAt')}>{formatDate(user.createdAt, i18n.language)}</InfoRow>
          </dl>
        </CardContent>
      </Card>

      <CosmeticsSection />

      <Card className="mt-4">
        <CardHeader>
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="h-4 w-1 rounded-full bg-grad-brand" />
            <CardTitle>{t('me.settingsSection')}</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="me-nickname">{t('me.nicknameLabel')}</Label>
            <Input
              id="me-nickname"
              name="nickname"
              autoComplete="off"
              maxLength={32}
              placeholder={t('me.nicknamePlaceholder')}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSaveNickname();
                }
              }}
            />
            <p className="text-[12px] leading-relaxed text-muted-foreground">{t('me.nicknameHint')}</p>
            <div className="flex flex-wrap gap-2 pt-0.5">
              <Button
                type="button"
                size="sm"
                disabled={savingNickname || !nicknameChanged}
                onClick={() => void handleSaveNickname()}
              >
                {savingNickname ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
                {t('me.saveNickname')}
              </Button>
              {user.nickname && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={savingNickname}
                  onClick={() => void handleClearNickname()}
                >
                  {t('me.clearNickname')}
                </Button>
              )}
            </div>
          </div>

          <div className="space-y-2 border-t border-border/60 pt-4">
            <Label>{t('me.languageLabel')}</Label>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label={t('me.languageLabel')}>
              {LANGUAGE_OPTIONS.map((option) => {
                const active = currentLanguage === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    disabled={savingLanguage}
                    onClick={() => void handleLanguage(option.value)}
                    className={
                      active
                        ? 'h-11 rounded-[14px] border border-transparent bg-grad-primary text-[13px] font-semibold text-white shadow-[0_8px_18px_-10px_rgba(79,70,229,0.8)] transition-[filter,transform] duration-150 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-[0.97] disabled:opacity-60'
                        : 'h-11 rounded-[14px] border border-border bg-card text-[13px] font-medium text-foreground transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60'
                    }
                  >
                    {t(option.labelKey)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 border-t border-border/60 pt-4">
            <div className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-[13px] bg-grad-cool text-white shadow-[0_6px_14px_-8px_rgba(79,70,229,0.65)] ring-1 ring-white/25 ring-inset">
                <Bell className="size-[18px]" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <Label htmlFor="me-notify" className="text-[14px] leading-snug">
                  {t('me.notifyLabel')}
                </Label>
                <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{t('me.notifyDesc')}</p>
              </div>
            </div>
            <Switch
              id="me-notify"
              checked={user.notifyOptIn}
              disabled={savingNotify}
              onCheckedChange={(checked) => void handleNotify(checked)}
            />
          </div>
          <NotificationPrefsSection />
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="h-4 w-1 rounded-full bg-grad-brand" />
            <CardTitle>{t('me.inviteSection')}</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          {user.invitedBy ? (
            <dl className="space-y-2.5 text-[13px]">
              <InfoRow label={t('me.boundTo')}>
                <span className="font-mono text-[12px]" title={user.invitedBy}>
                  {truncateMiddle(user.invitedBy, 8, 4)}
                </span>
              </InfoRow>
              <InfoRow label={t('me.boundAt')}>
                {formatDateTime(user.inviteBoundAt, i18n.language)}
              </InfoRow>
            </dl>
          ) : (
            <form className="space-y-2.5" onSubmit={(e) => void handleBind(e)} noValidate>
              <p className="text-[13px] text-muted-foreground">{t('me.noInviter')}</p>
              <Label htmlFor="me-bind-code">{t('me.bindLabel')}</Label>
              <div className="flex gap-2">
                <Input
                  id="me-bind-code"
                  name="inviteCode"
                  autoComplete="off"
                  maxLength={16}
                  placeholder={t('me.bindPlaceholder')}
                  className="font-mono tracking-wider uppercase"
                  value={bindCode}
                  onChange={(e) => setBindCode(e.target.value.toUpperCase())}
                />
                <Button type="submit" disabled={binding || !bindCode.trim()} className="shrink-0">
                  {binding && <Loader2 className="animate-spin" aria-hidden="true" />}
                  {t('me.bindButton')}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      <Card className="mt-4 overflow-hidden">
        <CardHeader className="pb-2">
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="h-4 w-1 rounded-full bg-grad-brand" />
            <CardTitle>{t('me.moreSection')}</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          <MoreRow
            to="/points"
            tone="bg-grad-gold"
            icon={<Coins className="size-[18px]" aria-hidden="true" />}
            title={t('me.points')}
            desc={t('me.pointsDesc')}
          />
          <MoreRow
            to="/tasks"
            tone="bg-grad-cool"
            icon={<ListChecks className="size-[18px]" aria-hidden="true" />}
            title={t('me.tasks')}
            desc={t('me.tasksDesc')}
          />
          {seasonsEnabled && (
            <MoreRow
              to="/season"
              testId="me-link-season"
              tone="bg-grad-warm"
              icon={<CalendarRange className="size-[18px]" aria-hidden="true" />}
              title={t('seasons.title')}
              desc={t('seasons.subtitle')}
            />
          )}
          {leaderboardEnabled && (
            <MoreRow
              to="/leaderboard"
              testId="me-link-leaderboard"
              tone="bg-grad-cool"
              icon={<BarChart3 className="size-[18px]" aria-hidden="true" />}
              title={t('leaderboard.title')}
              desc={t('leaderboard.subtitle')}
            />
          )}
          {collectionEnabled && (
            <MoreRow
              to="/collection"
              testId="me-link-collection"
              tone="bg-grad-gold"
              icon={<Award className="size-[18px]" aria-hidden="true" />}
              title={t('collection.title')}
              desc={t('collection.entryDesc')}
            />
          )}
          {campaignsEnabled && (
            <MoreRow
              to="/campaigns"
              testId="me-link-campaigns"
              tone="bg-grad-warm"
              icon={<Megaphone className="size-[18px]" aria-hidden="true" />}
              title={t('campaigns.title')}
              desc={t('campaigns.subtitle')}
            />
          )}
          {feedbackEnabled && (
            <MoreRow
              to="/feedback"
              testId="me-link-feedback"
              tone="bg-grad-cool"
              icon={<MessageSquare className="size-[18px]" aria-hidden="true" />}
              title={t('feedback.title')}
              desc={t('feedback.subtitle')}
            />
          )}
          {supportEnabled && (
            <MoreRow
              to="/support"
              testId="me-link-support"
              tone="bg-grad-brand"
              icon={<MessageSquare className="size-[18px]" aria-hidden="true" />}
              title={t('support.title')}
              desc={t('support.subtitle')}
            />
          )}
          {puzzlesEnabled && (
            <MoreRow
              to="/puzzles"
              testId="me-link-puzzles"
              tone="bg-grad-warm"
              icon={<Puzzle className="size-[18px]" aria-hidden="true" />}
              title={t('puzzles.title')}
              desc={t('puzzles.subtitle')}
            />
          )}
          {achievementsEnabled && (
            <MoreRow
              to="/achievements"
              tone="bg-grad-gold"
              icon={<Trophy className="size-[18px]" aria-hidden="true" />}
              title={t('achievements.title')}
              desc={t('achievements.subtitle')}
            />
          )}
          {rewardsEnabled && (
            <MoreRow
              to="/rewards"
              tone="bg-grad-warm"
              icon={<Gift className="size-[18px]" aria-hidden="true" />}
              title={t('rewards.title')}
              desc={t('rewards.subtitle')}
            />
          )}
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="h-4 w-1 rounded-full bg-grad-brand" />
            <CardTitle>{t('me.aboutSection')}</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <dl className="space-y-2 text-[13px]">
            <InfoRow label={t('me.version')}>
              <span className="font-mono">v{APP_VERSION}</span>
            </InfoRow>
            <InfoRow label={t('me.stage')}>
              <span className="font-mono">{CURRENT_STAGE}</span>
            </InfoRow>
          </dl>
          <p className="text-[12.5px] leading-relaxed text-muted-foreground">{t('me.aboutDesc')}</p>
        </CardContent>
      </Card>

      <Button
        type="button"
        variant="outline"
        className="mt-4 w-full border-destructive/25 text-destructive hover:bg-destructive/8 hover:text-destructive"
        onClick={() => setLogoutOpen(true)}
      >
        <LogOut aria-hidden="true" />
        {t('me.logout')}
      </Button>

      <Dialog open={logoutOpen} onOpenChange={setLogoutOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('me.logoutTitle')}</DialogTitle>
            <DialogDescription>{t('me.logoutDesc')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setLogoutOpen(false)} disabled={loggingOut}>
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleLogout()}
              disabled={loggingOut}
            >
              {loggingOut && <Loader2 className="animate-spin" aria-hidden="true" />}
              {t('me.logoutConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

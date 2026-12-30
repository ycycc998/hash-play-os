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
  Bell,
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
import { applyLanguage, normalizeLanguage } from '@web/i18n';
import { errorMessageKey } from '@web/lib/errors';
import { getTelegramUser } from '@web/lib/telegram';
import {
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

export function MePage() {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const { user, request, updateUser, refreshMe, logout } = useAuth();
  const flags = useFeatureFlags();
  const achievementsEnabled = flags.enabled('v04.achievements');
  const rewardsEnabled = flags.enabled('v04.rewards');
  const campaignsEnabled = flags.enabled('v05.campaigns');
  const feedbackEnabled = flags.enabled('v05.feedback');
  const puzzlesEnabled = flags.enabled('v10.games.puzzle');
  const supportEnabled = flags.enabled('v10.support');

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

  if (!user) return null;

  const currentLanguage: LanguageCode = normalizeLanguage(user.languageCode);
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
    if (lang === currentLanguage || savingLanguage) return;
    setSavingLanguage(true);
    try {
      const res = await patchSettings({ languageCode: lang });
      updateUser(res.user);
      applyLanguage(res.user.languageCode);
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
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
      setLogoutOpen(false);
    }
  };

  return (
    <div className="animate-fade-in">
      <PageHeader title={t('me.title')} />

      <Card>
        <CardContent className="pt-4">
          <div className="flex items-center gap-3">
            <Avatar name={user.displayName} photoUrl={photoUrl} className="size-12" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[16px] leading-tight font-bold">{user.displayName}</div>
              <div className="mt-0.5 truncate text-[12px] text-muted-foreground">
                {user.username ? `@${user.username}` : t('me.noUsername')}
              </div>
            </div>
          </div>

          <dl className="mt-4 space-y-2.5 rounded-xl bg-secondary/55 p-3.5 text-[13px]">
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
          <CardTitle>{t('me.settingsSection')}</CardTitle>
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
                        ? 'h-10 rounded-xl border border-primary bg-primary text-[13px] font-semibold text-primary-foreground transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60'
                        : 'h-10 rounded-xl border border-border bg-card text-[13px] font-medium text-foreground transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60'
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
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                <Bell className="size-4" aria-hidden="true" />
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
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>{t('me.inviteSection')}</CardTitle>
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
          <CardTitle>{t('me.moreSection')}</CardTitle>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          <Link
            to="/points"
            className="flex items-center gap-3 border-t border-border/60 px-4 py-3.5 transition-colors hover:bg-secondary/50 focus-visible:bg-secondary/50 focus-visible:outline-none"
          >
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
              <Coins className="size-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-[14px] font-semibold">
                {t('me.points')}
              </span>
              <span className="mt-0.5 block text-[12px] text-muted-foreground">{t('me.pointsDesc')}</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
          <Link
            to="/tasks"
            className="flex items-center gap-3 border-t border-border/60 px-4 py-3.5 transition-colors hover:bg-secondary/50 focus-visible:bg-secondary/50 focus-visible:outline-none"
          >
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
              <ListChecks className="size-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-[14px] font-semibold">
                {t('me.tasks')}
              </span>
              <span className="mt-0.5 block text-[12px] text-muted-foreground">{t('me.tasksDesc')}</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
          {campaignsEnabled && (
            <Link
              to="/campaigns"
              data-testid="me-link-campaigns"
              className="flex items-center gap-3 border-t border-border/60 px-4 py-3.5 transition-colors hover:bg-secondary/50 focus-visible:bg-secondary/50 focus-visible:outline-none"
            >
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                <Megaphone className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-[14px] font-semibold">
                  {t('campaigns.title')}
                </span>
                <span className="mt-0.5 block text-[12px] text-muted-foreground">
                  {t('campaigns.subtitle')}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          )}
          {feedbackEnabled && (
            <Link
              to="/feedback"
              data-testid="me-link-feedback"
              className="flex items-center gap-3 border-t border-border/60 px-4 py-3.5 transition-colors hover:bg-secondary/50 focus-visible:bg-secondary/50 focus-visible:outline-none"
            >
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                <MessageSquare className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-[14px] font-semibold">
                  {t('feedback.title')}
                </span>
                <span className="mt-0.5 block text-[12px] text-muted-foreground">
                  {t('feedback.subtitle')}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          )}
          {supportEnabled && (
            <Link
              to="/support"
              data-testid="me-link-support"
              className="flex items-center gap-3 border-t border-border/60 px-4 py-3.5 transition-colors hover:bg-secondary/50 focus-visible:bg-secondary/50 focus-visible:outline-none"
            >
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                <MessageSquare className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-[14px] font-semibold">
                  {t('support.title')}
                </span>
                <span className="mt-0.5 block text-[12px] text-muted-foreground">
                  {t('support.subtitle')}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          )}
          {puzzlesEnabled && (
            <Link
              to="/puzzles"
              data-testid="me-link-puzzles"
              className="flex items-center gap-3 border-t border-border/60 px-4 py-3.5 transition-colors hover:bg-secondary/50 focus-visible:bg-secondary/50 focus-visible:outline-none"
            >
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                <Puzzle className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-[14px] font-semibold">
                  {t('puzzles.title')}
                </span>
                <span className="mt-0.5 block text-[12px] text-muted-foreground">
                  {t('puzzles.subtitle')}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          )}
          {achievementsEnabled && (
            <Link
              to="/achievements"
              className="flex items-center gap-3 border-t border-border/60 px-4 py-3.5 transition-colors hover:bg-secondary/50 focus-visible:bg-secondary/50 focus-visible:outline-none"
            >
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                <Trophy className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-[14px] font-semibold">
                  {t('achievements.title')}
                </span>
                <span className="mt-0.5 block text-[12px] text-muted-foreground">
                  {t('achievements.subtitle')}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          )}
          {rewardsEnabled && (
            <Link
              to="/rewards"
              className="flex items-center gap-3 border-t border-border/60 px-4 py-3.5 transition-colors hover:bg-secondary/50 focus-visible:bg-secondary/50 focus-visible:outline-none"
            >
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                <Gift className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-[14px] font-semibold">
                  {t('rewards.title')}
                </span>
                <span className="mt-0.5 block text-[12px] text-muted-foreground">
                  {t('rewards.subtitle')}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          )}
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>{t('me.aboutSection')}</CardTitle>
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

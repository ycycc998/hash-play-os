import * as React from 'react';
import {
  AD_FLAG,
  AD_LANGUAGES,
  AD_LIMITS,
  AD_PROVIDERS,
  API_PATHS,
  isPlainTextAdDisclaimer,
  type AdLanguage,
  type AdminAdPlacementsResponse,
  type AdminAdStatsResponse,
  type AdPlacement,
  type AdProvider,
} from '@hash-play/shared-types';
import { Lock } from 'lucide-react';
import { ConfirmDialog } from '@admin/components/ConfirmDialog';
import { FeatureLoadingCard } from '@admin/components/FeatureGate';
import { PageHeader } from '@admin/components/PageHeader';
import { ErrorState } from '@admin/components/States';
import { Badge } from '@admin/components/ui/badge';
import { Button } from '@admin/components/ui/button';
import { Card, CardContent } from '@admin/components/ui/card';
import { Input } from '@admin/components/ui/input';
import { Label } from '@admin/components/ui/label';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { useAdminFeatureFlags } from '@admin/contexts/AdminFeatureFlagsContext';
import { adMessages } from '@admin/lib/ads-i18n';
import { isApiError } from '@admin/lib/api';
import { errorText } from '@admin/lib/errors';
import { canManageFeatures, formatDateTime } from '@admin/lib/utils';

const t = adMessages.zh;
const RANGES = [[1, t.days1], [7, t.days7], [30, t.days30]] as const;
const selectClass = 'h-11 rounded-xl border border-input bg-card px-3 text-[14px]';

function Placeholder() {
  return (
    <Card data-testid="ads-placeholder">
      <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
        <span className="inline-flex size-11 items-center justify-center rounded-2xl bg-warning/15 text-warning">
          <Lock className="size-5" aria-hidden="true" />
        </span>
        <h1 className="text-[16px] font-semibold">{t.placeholderTitle}</h1>
        <p className="max-w-md text-[13px] leading-relaxed text-muted-foreground">{t.placeholderBody}</p>
      </CardContent>
    </Card>
  );
}

export function AdsPage() {
  const flags = useAdminFeatureFlags();
  const enabled = flags.enabled(AD_FLAG);
  if (flags.loading && !enabled) return <FeatureLoadingCard />;
  if (!enabled) return <Placeholder />;
  return <AdsInner />;
}

interface Pending {
  title: string;
  description: string;
  path: string;
  method: 'POST' | 'PATCH';
  body: object;
  destructive?: boolean;
}

interface Editing {
  code: string;
  dailyCap: string;
  provider: AdProvider;
  languages: AdLanguage[];
  disclaimer: string;
  disclaimerEn: string;
}

const placementPath = (code: string) => API_PATHS.adminAdPlacement.replace(':code', code);

function AdsInner() {
  const { request, admin } = useAdminAuth();
  const writable = canManageFeatures(admin?.role);
  const [items, setItems] = React.useState<AdPlacement[] | null>(null);
  const [stats, setStats] = React.useState<AdminAdStatsResponse['items']>([]);
  const [days, setDays] = React.useState<number>(7);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState('');
  const [editing, setEditing] = React.useState<Editing | null>(null);
  const [pending, setPending] = React.useState<Pending | null>(null);
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const latest = React.useRef(0);

  const load = React.useCallback(async () => {
    const turn = ++latest.current;
    setLoadError(null);
    try {
      const [list, counted] = await Promise.all([
        request<AdminAdPlacementsResponse>(API_PATHS.adminAdPlacements),
        request<AdminAdStatsResponse>(`${API_PATHS.adminAdStats}?days=${days}`),
      ]);
      if (turn !== latest.current) return;
      setItems(list.items);
      setStats(counted.items);
    } catch (error) {
      if (turn !== latest.current || (isApiError(error) && error.status === 401)) return;
      setLoadError(isApiError(error) ? error.code : 'UNKNOWN');
    }
  }, [request, days]);
  React.useEffect(() => {
    void load();
  }, [load]);

  if (loadError === 'FEATURE_DISABLED' || loadError === 'FEATURE_APPROVAL_REQUIRED') return <Placeholder />;
  if (loadError) return <ErrorState code={loadError} onRetry={() => void load()} />;
  if (!items) return <FeatureLoadingCard />;

  const ask = (next: Pending) => {
    setActionError('');
    setPending(next);
  };
  const run = async () => {
    if (!pending || !writable || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await request(pending.path, { method: pending.method, body: pending.body });
      setEditing(null);
    } catch (error) {
      if (!(isApiError(error) && error.status === 401)) setActionError(errorText(error));
    } finally {
      setPending(null);
      busyRef.current = false;
      setBusy(false);
      await load();
    }
  };

  const submitEdit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const cap = Number(editing.dailyCap);
    const disclaimer = editing.disclaimer.trim();
    if (!/^\d+$/.test(editing.dailyCap) || cap > AD_LIMITS.maxDailyCap) return setActionError(t.invalidCap);
    const disclaimerEn = editing.disclaimerEn.trim();
    const invalid = (text: string) => text.length > AD_LIMITS.maxDisclaimerLength || !isPlainTextAdDisclaimer(text);
    if (invalid(disclaimer)) return setActionError(t.invalidDisclaimer);
    if (invalid(disclaimerEn)) return setActionError(t.invalidDisclaimerEn);
    ask({
      title: t.saveTitle,
      description: `${editing.code} · ${t.dailyCap} ${cap}`,
      path: placementPath(editing.code),
      method: 'PATCH',
      body: {
        dailyCap: cap,
        provider: editing.provider,
        config: {
          languages: editing.languages,
          ...(disclaimer ? { disclaimer } : {}),
          ...(disclaimerEn ? { disclaimerEn } : {}),
        },
      },
    });
  };

  const total = (key: 'impressions' | 'completes' | 'skips') => stats.reduce((sum, row) => sum + row[key], 0);

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title={t.title} description={t.description} />
      {!writable && <p className="text-[13px] text-muted-foreground" data-testid="ads-readonly">{t.readonly}</p>}
      {actionError && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[13px] text-destructive">{actionError}</p>}

      <Card>
        <CardContent className="space-y-3 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold">{t.statsTitle}</h2>
            <select aria-label={t.range} className={selectClass} value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {RANGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {(['impressions', 'completes', 'skips'] as const).map((key) => (
              <div key={key} data-testid={`ads-total-${key}`} className="rounded-xl bg-secondary px-3 py-3">
                <p className="text-[12px] text-muted-foreground">{t[key]}</p>
                <p className="text-[22px] font-semibold tabular-nums">{total(key)}</p>
              </div>
            ))}
          </div>
          {stats.map((row) => (
            <p key={row.code} data-testid={`ads-stats-${row.code}`} className="text-[13px] tabular-nums">
              {row.code} · {t.impressions} {row.impressions} · {t.completes} {row.completes} · {t.skips} {row.skips} · {t.users} {row.uniqueUsers}
            </p>
          ))}
          <p className="text-[12px] text-muted-foreground">{t.statsNote}</p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold">{t.listTitle}</h2>
            {writable && (
              <Button
                type="button" size="sm" variant="destructive"
                onClick={() => ask({ title: t.killTitle, description: t.killBody, path: API_PATHS.adminAdKillSwitch, method: 'POST', body: {}, destructive: true })}
              >
                {t.killSwitch}
              </Button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">{t.empty}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    {[t.placement, t.slotType, t.provider, t.dailyCap, t.languages, t.status, t.updated, ...(writable ? [t.actions] : [])].map((head) => (
                      <th key={head} className="px-2 py-2 font-medium">{head}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.code} data-testid={`ad-row-${item.code}`} className="border-b border-border/60">
                      <td className="px-2 py-2 font-mono">{item.code}</td>
                      <td className="px-2 py-2">{item.slotType}</td>
                      <td className="px-2 py-2">{item.provider}</td>
                      <td className="px-2 py-2 tabular-nums">{item.dailyCap}</td>
                      <td className="px-2 py-2">{item.config.languages?.join(', ') || t.allLanguages}</td>
                      <td className="px-2 py-2">
                        <Badge variant={item.enabled ? 'success' : 'secondary'}>{item.enabled ? t.enabled : t.disabled}</Badge>
                      </td>
                      <td className="px-2 py-2">{item.updatedBy ?? '—'} · {formatDateTime(item.updatedAt, 'zh')}</td>
                      {writable && (
                        <td className="px-2 py-2">
                          <span className="flex gap-2">
                            <Button
                              type="button" size="sm" variant="outline"
                              onClick={() => ask({
                                title: item.enabled ? t.disableTitle : t.enableTitle,
                                description: item.code,
                                path: placementPath(item.code),
                                method: 'PATCH',
                                body: { enabled: !item.enabled },
                              })}
                            >
                              {item.enabled ? t.disable : t.enable}
                            </Button>
                            <Button
                              type="button" size="sm" variant="outline"
                              onClick={() => {
                                setActionError('');
                                setEditing({
                                  code: item.code,
                                  dailyCap: String(item.dailyCap),
                                  provider: item.provider as AdProvider,
                                  languages: item.config.languages ?? [],
                                  disclaimer: item.config.disclaimer ?? '',
                                  disclaimerEn: item.config.disclaimerEn ?? '',
                                });
                              }}
                            >
                              {t.edit}
                            </Button>
                          </span>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {writable && editing && (
            <form data-testid="ads-edit" className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2" onSubmit={submitEdit} noValidate>
              <p className="font-mono text-[13px] sm:col-span-2">{editing.code}</p>
              <div className="space-y-1">
                <Label htmlFor="ad-cap">{t.dailyCap}</Label>
                <Input id="ad-cap" inputMode="numeric" value={editing.dailyCap} onChange={(e) => setEditing({ ...editing, dailyCap: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ad-provider">{t.provider}</Label>
                <select id="ad-provider" className={`${selectClass} w-full`} value={editing.provider} onChange={(e) => setEditing({ ...editing, provider: e.target.value as AdProvider })}>
                  {AD_PROVIDERS.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </div>
              <fieldset className="flex flex-wrap items-center gap-3 text-[13px] sm:col-span-2">
                <legend className="mb-1 text-muted-foreground">{t.languages}</legend>
                {AD_LANGUAGES.map((lang) => (
                  <label key={lang} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={editing.languages.includes(lang)}
                      onChange={(e) => setEditing({
                        ...editing,
                        languages: AD_LANGUAGES.filter((l) => (l === lang ? e.target.checked : editing.languages.includes(l))),
                      })}
                    />
                    {lang}
                  </label>
                ))}
              </fieldset>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="ad-disclaimer">{t.disclaimer}</Label>
                <Input id="ad-disclaimer" value={editing.disclaimer} onChange={(e) => setEditing({ ...editing, disclaimer: e.target.value })} />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="ad-disclaimer-en">{t.disclaimerEn}</Label>
                <Input id="ad-disclaimer-en" lang="en" value={editing.disclaimerEn} onChange={(e) => setEditing({ ...editing, disclaimerEn: e.target.value })} />
                <p className="text-[12px] text-muted-foreground">{t.disclaimerHint}</p>
              </div>
              <div className="flex gap-2 sm:col-span-2">
                <Button type="submit">{t.save}</Button>
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>{t.cancel}</Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      {pending && (
        <ConfirmDialog
          open
          onOpenChange={(open) => { if (!open) setPending(null); }}
          title={pending.title}
          description={pending.description}
          confirmLabel={t.confirm}
          destructive={pending.destructive}
          loading={busy}
          onConfirm={() => void run()}
        />
      )}
    </div>
  );
}

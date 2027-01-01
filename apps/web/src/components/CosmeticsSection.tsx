import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  API_PATHS,
  COSMETIC_TYPES,
  isCosmeticAssetKey,
  type CosmeticCatalogItem,
  type CosmeticItem,
  type CosmeticType,
  type CosmeticsResponse,
  type EquippedCosmetics,
  type UpdateCosmeticsRequest,
  type UpdateCosmeticsResponse,
} from '@hash-play/shared-types';
import { Loader2 } from 'lucide-react';
import { Badge } from '@web/components/ui/badge';
import { Button } from '@web/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@web/components/ui/card';
import { useToast } from '@web/components/ui/toast';
import { useAuth } from '@web/contexts/AuthContext';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import { isApiError } from '@web/lib/api';
import { errorMessageKey } from '@web/lib/errors';
import { cn } from '@web/lib/utils';
import { CosmeticIcon } from './CosmeticIcon';

const SLOT_LABEL_KEYS: Record<CosmeticType, string> = {
  avatar: 'cosmetics.slotAvatar',
  frame: 'cosmetics.slotFrame',
  badge: 'cosmetics.slotBadge',
};

export function CosmeticsSection() {
  const { t, i18n } = useTranslation();
  const { request } = useAuth();
  const flags = useFeatureFlags();
  const { toast } = useToast();
  const enabled = flags.enabled('v04.cosmetics');

  const [data, setData] = React.useState<CosmeticsResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [savingKey, setSavingKey] = React.useState<string | null>(null);
  const busyRef = React.useRef(false);
  const seqRef = React.useRef(0);

  const load = React.useCallback(async (): Promise<void> => {
    if (!enabled) return;
    const seq = ++seqRef.current;
    setLoading(true);
    setErrorCode(null);
    try {
      const res = await request<CosmeticsResponse>(API_PATHS.cosmetics);
      if (seq !== seqRef.current) return;
      setData(res);
    } catch (error) {
      if (seq !== seqRef.current) return;
      setData(null);
      setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [enabled, request]);

  React.useEffect(() => {
    if (!enabled) {
      setData(null);
      setErrorCode(null);
      return;
    }
    void load();
  }, [enabled, load]);

  if (!enabled) return null;

  const nameFor = (item: Pick<CosmeticItem, 'name' | 'nameKey'>) =>
    i18n.exists(item.nameKey) ? t(item.nameKey) : item.name;

  const itemByCode = new Map<string, CosmeticItem>();
  if (data) {
    for (const item of data.catalog) itemByCode.set(item.code, item);
    for (const item of data.owned) if (!itemByCode.has(item.code)) itemByCode.set(item.code, item);
  }
  const ownedSet = new Set<string>(data ? data.owned.map((item) => item.code) : []);
  // 服务端只下发当前可用的会员专属装饰，因此目录里的 memberOnly 项即可佩戴
  for (const item of data?.catalog ?? []) if (item.owned || item.memberOnly) ownedSet.add(item.code);

  const patchSlot = async (slot: CosmeticType, nextCode: string | null) => {
    if (!enabled || busyRef.current) return;
    if (nextCode !== null && !ownedSet.has(nextCode)) return;
    busyRef.current = true;
    setSavingKey(`${slot}:${nextCode ?? 'null'}`);
    try {
      const body: UpdateCosmeticsRequest = { [slot]: nextCode };
      const res = await request<UpdateCosmeticsResponse>(API_PATHS.meCosmetics, {
        method: 'PATCH',
        body,
      });
      setData((prev) => (prev ? { ...prev, equipped: res.equipped } : prev));
      toast(t('cosmetics.saveSuccess'), 'success');
    } catch (error) {
      toast(t(errorMessageKey(error)), 'error');
    } finally {
      busyRef.current = false;
      setSavingKey(null);
    }
  };

  const renderEquippedSlot = (slot: CosmeticType, equipped: EquippedCosmetics) => {
    const code = equipped[slot];
    const item = code ? itemByCode.get(code) : undefined;
    return (
      <div
        key={slot}
        data-testid={`cosmetic-equipped-${slot}`}
        className="flex items-center gap-2.5 rounded-xl bg-secondary/50 p-2.5"
      >
        {item && isCosmeticAssetKey(slot, item.assetKey) ? (
          <CosmeticIcon type={slot} assetKey={item.assetKey} title={nameFor(item)} className="size-9" />
        ) : (
          <span
            aria-hidden="true"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-dashed border-border text-[11px] text-muted-foreground"
          >
            —
          </span>
        )}
        <div className="min-w-0">
          <div className="text-[11.5px] text-muted-foreground">{t(SLOT_LABEL_KEYS[slot])}</div>
          <div className="truncate text-[13px] font-medium">
            {item ? nameFor(item) : t('cosmetics.noneEquipped')}
          </div>
        </div>
      </div>
    );
  };

  const renderSlotOptions = (slot: CosmeticType, equipped: EquippedCosmetics) => {
    const current = equipped[slot];
    const catalogItems = (data?.catalog ?? []).filter(
      (item): item is CosmeticCatalogItem =>
        item.type === slot && isCosmeticAssetKey(slot, item.assetKey),
    );
    return (
      <div key={slot} data-testid={`cosmetic-slot-${slot}`} className="space-y-2">
        <h4 className="text-[13px] font-semibold">{t(SLOT_LABEL_KEYS[slot])}</h4>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={current === null}
            disabled={busyRef.current || current === null}
            onClick={() => void patchSlot(slot, null)}
            className={cn(
              'inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[12.5px] font-medium transition-colors disabled:opacity-50',
              current === null
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card text-foreground hover:bg-secondary',
            )}
          >
            {t('cosmetics.unequip')}
          </button>
          {catalogItems.map((item) => {
            const owned = ownedSet.has(item.code);
            const active = current === item.code;
            const saving = savingKey === `${slot}:${item.code}`;
            return (
              <button
                key={item.code}
                type="button"
                data-testid={`cosmetic-option-${slot}-${item.code}`}
                aria-pressed={active}
                disabled={!owned || busyRef.current}
                onClick={() => {
                  if (!owned || active) return;
                  void patchSlot(slot, item.code);
                }}
                className={cn(
                  'inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-[12.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-55',
                  active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-foreground hover:bg-secondary',
                )}
              >
                <CosmeticIcon type={slot} assetKey={item.assetKey} title={nameFor(item)} className="size-5" />
                <span>{nameFor(item)}</span>
                {item.memberOnly && <span className="text-[11px] opacity-80">{t('cosmetics.memberOnly')}</span>}
                {saving && <Loader2 className="size-3 animate-spin" aria-hidden="true" />}
                {!owned && (
                  <span className="text-[11px] text-muted-foreground">{t('cosmetics.notOwned')}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <Card className="mt-4" data-testid="me-cosmetics">
      <CardHeader>
        <CardTitle>{t('cosmetics.sectionTitle')}</CardTitle>
        <p className="text-[12px] leading-relaxed text-muted-foreground">{t('cosmetics.sectionDesc')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading && !data && (
          <p role="status" className="text-[13px] text-muted-foreground">
            {t('cosmetics.loading')}
          </p>
        )}

        {!loading && errorCode && (
          <div className="space-y-2">
            <p role="alert" className="text-[13px] text-destructive">
              {t(errorMessageKey({ code: errorCode }))}
            </p>
            <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
              {t('cosmetics.retry')}
            </Button>
          </div>
        )}

        {data && (
          <>
            <div className="space-y-2">
              <h3 className="text-[13px] font-semibold">{t('cosmetics.equippedTitle')}</h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {COSMETIC_TYPES.map((slot) => renderEquippedSlot(slot, data.equipped))}
              </div>
            </div>

            {data.catalog.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">{t('cosmetics.emptyCatalog')}</p>
            ) : (
              <div className="space-y-4 border-t border-border/60 pt-4">
                {COSMETIC_TYPES.map((slot) => renderSlotOptions(slot, data.equipped))}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

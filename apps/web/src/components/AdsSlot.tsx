import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import {
  AD_DISCLAIMER_FIELDS,
  AD_FLAG,
  API_PATHS,
  ERROR_CODES,
  type AdEventType,
  type AdsPlacementsResponse,
  type PublicAdPlacement,
} from '@hash-play/shared-types';
import { Badge } from '@web/components/ui/badge';
import { useAuth } from '@web/contexts/AuthContext';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import { normalizeLanguage } from '@web/i18n';
import { isApiError } from '@web/lib/api';

/**
 * M4-F11 用户端站内自营广告占位。只渲染接口下发的纯文本声明与本地文案：
 * 不加载第三方广告 SDK / 脚本 / iframe / 图片，不发放 HP/XP，不做弹窗打断。
 * interstitial 广告位本期不渲染。
 */
export type AdsSlotType = 'banner' | 'rewarded_placeholder';
// 类型之外再做运行时白名单：类型被放宽时 interstitial 仍不渲染
const RENDERABLE: readonly string[] = ['banner', 'rewarded_placeholder'];

type Request = ReturnType<typeof useAuth>['request'];

interface AdsSession {
  items?: Promise<PublicAdPlacement[]>;
  /** 本会话内已关闭、达上限或被服务端拒绝的广告位 */
  hidden: Set<string>;
}

interface AdsCache {
  sessions: Map<string, AdsSession>;
  /** 拉取广告位时遇到 401 的用户：不再重试，避免「重登 → 再拉 → 401」循环 */
  unauthorized: Set<string>;
}

// 以 request 函数为键：同一个 AuthProvider 内共享，跨页面导航不重复拉取。
const caches = new WeakMap<Request, AdsCache>();

function cacheFor(request: Request): AdsCache {
  let cache = caches.get(request);
  if (!cache) {
    cache = { sessions: new Map(), unauthorized: new Set() };
    caches.set(request, cache);
  }
  return cache;
}

function loadPlacements(request: Request, session: AdsSession, userId: string): Promise<PublicAdPlacement[]> {
  const cache = cacheFor(request);
  if (cache.unauthorized.has(userId)) return Promise.resolve([]);
  session.items ??= request<AdsPlacementsResponse>(API_PATHS.adsPlacements).then(
    (res) => (Array.isArray(res?.items) ? res.items : []),
    (error: unknown) => {
      if (isApiError(error) && error.status === 401) cache.unauthorized.add(userId);
      // 开关/审批拒绝是确定结果；其它错误（网络、5xx）留给下次进入页面再试
      else if (!(isApiError(error) && error.code === ERROR_CODES.AD_PLACEMENT_DISABLED)) session.items = undefined;
      return [];
    },
  );
  return session.items;
}

export function AdsSlot({ slotType }: { slotType: AdsSlotType }) {
  const { request, user, sessionVersion = 0 } = useAuth();
  const flags = useFeatureFlags();
  const { i18n } = useTranslation();
  const userId = user?.id;
  // 没有 IntersectionObserver 就无法确认曝光，也就无法计入每日上限，因此不展示
  const on =
    RENDERABLE.includes(slotType) &&
    flags.enabled(AD_FLAG) &&
    !!userId &&
    typeof IntersectionObserver === 'function';
  const key = `${userId}:${sessionVersion}`;
  const [loaded, setLoaded] = React.useState<{ key: string; session: AdsSession; item: PublicAdPlacement }>();

  React.useEffect(() => {
    setLoaded(undefined);
    if (!on || !userId) return;
    let cancelled = false;
    const cache = cacheFor(request);
    let session = cache.sessions.get(key);
    if (!session) {
      session = { hidden: new Set() };
      cache.sessions.set(key, session);
    }
    const current = session;
    void loadPlacements(request, current, userId).then((items) => {
      if (cancelled) return;
      const item = items.find(
        (p) =>
          p.slotType === slotType &&
          !current.hidden.has(p.code) &&
          p.dailyCap > 0 &&
          p.remainingToday > 0 &&
          !!(p.disclaimer?.trim() || p.disclaimerEn?.trim()), // 一份声明都没有就不展示
      );
      if (item) setLoaded({ key, session: current, item });
    });
    return () => {
      cancelled = true;
    };
  }, [on, request, userId, key, slotType]);

  if (!on || !loaded || loaded.key !== key || loaded.item.slotType !== slotType) return null;
  const { item, session } = loaded;
  const lang = normalizeLanguage(i18n.language);
  if (item.languages.length > 0 && !item.languages.includes(lang)) return null;
  // 每张卡必须带当前界面语言的声明，缺了就不展示（不回退到另一种语言）
  const disclaimer = item[AD_DISCLAIMER_FIELDS[lang]]?.trim();
  if (!disclaimer) return null;
  return <AdCard key={`${key}:${item.code}`} item={item} disclaimer={disclaimer} session={session} request={request} />;
}

/** 卡片移除前，若焦点在卡内，移到页面主区域，避免落到 body */
function keepFocus(card: HTMLElement | null) {
  if (!card?.contains(document.activeElement)) return;
  const target = card.closest('main') ?? card.parentElement;
  if (!target) return;
  if (!target.hasAttribute('tabindex')) {
    target.setAttribute('tabindex', '-1');
    target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true });
  }
  target.focus({ preventScroll: true });
}

function AdCard({ item, disclaimer, session, request }: { item: PublicAdPlacement; disclaimer: string; session: AdsSession; request: Request }) {
  const { t } = useTranslation();
  const ref = React.useRef<HTMLElement>(null);
  const impression = React.useRef<Promise<boolean> | null>(null);
  const [hidden, setHidden] = React.useState(() => session.hidden.has(item.code));
  const titleId = React.useId();
  const title = t(item.slotType === 'rewarded_placeholder' ? 'ads.rewardedTitle' : 'ads.bannerTitle');

  const hide = React.useCallback(() => {
    keepFocus(ref.current);
    session.hidden.add(item.code);
    setHidden(true);
  }, [session, item.code]);

  /** 上报失败静默忽略；达上限或广告位已停用时收起卡片 */
  const report = React.useCallback(
    (eventType: AdEventType): Promise<boolean> =>
      request(API_PATHS.adsEvents, { method: 'POST', body: { placementCode: item.code, eventType } }).then(
        () => true,
        (error: unknown) => {
          if (
            isApiError(error) &&
            (error.code === ERROR_CODES.AD_DAILY_CAP_REACHED || error.code === ERROR_CODES.AD_PLACEMENT_DISABLED)
          ) {
            hide();
          }
          return false;
        },
      ),
    [request, item.code, hide],
  );

  React.useEffect(() => {
    const node = ref.current;
    if (!node || impression.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (impression.current || !entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.5)) return;
        observer.disconnect();
        impression.current = report('impression').then((ok) => {
          // 只影响之后的挂载，当前这张卡继续展示
          if (ok) item.remainingToday -= 1;
          return ok;
        });
      },
      // 扣掉顶栏与底部导航的遮挡区域
      { threshold: 0.5, rootMargin: '-56px 0px -72px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [report, item, hidden]);

  if (hidden) return null;

  const close = () => {
    hide();
    // skip 必须对应已记录的展示，并排在它之后发出
    void impression.current?.then((ok) => {
      if (ok) void report('skip');
    });
  };

  return (
    <section
      ref={ref}
      aria-labelledby={titleId}
      data-testid={`ad-slot-${item.slotType}`}
      className="apple-grouped min-w-0 p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <Badge variant="outline">{t('ads.label')}</Badge>
        <button
          type="button"
          onClick={close}
          aria-label={`${t('ads.close')} ${t('ads.label')} · ${title}`}
          className="apple-press -my-2 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      <div className="mt-2 rounded-[16px] border border-dashed border-border bg-[var(--surface-2)] px-3.5 py-3">
        <h2 id={titleId} className="text-[15px] leading-snug font-semibold">
          {title}
        </h2>
        <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
          {t(item.slotType === 'rewarded_placeholder' ? 'ads.rewardedBody' : 'ads.bannerBody')}
        </p>
      </div>
      <p data-testid="ad-disclaimer" className="mt-2.5 text-[12px] leading-relaxed break-words text-muted-foreground">
        {disclaimer}
      </p>
    </section>
  );
}

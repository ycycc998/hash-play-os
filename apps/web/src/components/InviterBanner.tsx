import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Gift, X } from 'lucide-react';
import { Button } from '@web/components/ui/button';
import { useAuth } from '@web/contexts/AuthContext';

/**
 * 落地页首屏邀请横幅（V0.5 增长 G05）：
 * 只在新用户首次绑定成功后出现（后端返回 inviterPreview），显示邀请人昵称首字 + 邀请码；
 * 不展示 telegram_id / username，关掉后本次会话不再出现。没有预览数据时整块不渲染。
 */
export function InviterBanner() {
  const { t } = useTranslation();
  const { inviterPreview } = useAuth();
  const [dismissed, setDismissed] = React.useState(false);

  if (!inviterPreview || dismissed) return null;

  return (
    <section
      data-testid="inviter-banner"
      className="apple-reveal relative overflow-hidden rounded-[22px] border border-primary/15 bg-grad-soft p-4"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 -right-8 size-28 rounded-full bg-[radial-gradient(circle,rgba(99,102,241,0.28),transparent_70%)]"
      />
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label={t('home.inviterBanner.dismiss')}
        className="absolute top-2 right-2 inline-flex size-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
      >
        <X className="size-4" aria-hidden="true" />
      </button>

      <div className="relative flex items-start gap-3">
        <span
          aria-hidden="true"
          className="bg-grad-warm inline-flex size-11 shrink-0 items-center justify-center rounded-full text-[16px] font-bold text-white shadow-[0_8px_18px_-8px_rgba(124,58,237,0.8)] ring-1 ring-white/30 ring-inset"
        >
          {inviterPreview.nameInitial || '?'}
        </span>
        <div className="min-w-0 pr-6">
          <p className="text-[15px] leading-snug font-semibold">
            {t('home.inviterBanner.title', { initial: inviterPreview.nameInitial || '?', code: inviterPreview.code })}
          </p>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
            {t('home.inviterBanner.desc')}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button asChild size="sm">
              <Link to="/games">
                <Gift aria-hidden="true" />
                {t('home.inviterBanner.cta')}
              </Link>
            </Button>
            <span className="rounded-full bg-card/70 px-2.5 py-1 text-[11.5px] font-medium text-muted-foreground">
              {t('home.inviterBanner.codeLabel', { code: inviterPreview.code })}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

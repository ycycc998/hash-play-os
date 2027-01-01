import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { Button } from '@web/components/ui/button';

export interface ThirdPartySession {
  /** 已含一次性票据的 iframe 地址；只存在内存中，关闭即丢弃 */
  src: string;
  title: string;
}

/** 跨域 iframe 通常不会触发 error 事件：超时未 load 即给出可关闭重试的提示。 */
export const FRAME_LOAD_TIMEOUT_MS = 12_000;

/** 全屏沙盒容器：不接收第三方消息，不向 iframe 传任何平台身份或会话信息。 */
export function ThirdPartyFrame({ session, onClose }: { session: ThirdPartySession; onClose: () => void }) {
  const { t } = useTranslation();
  const [loaded, setLoaded] = React.useState(false);
  const [slow, setSlow] = React.useState(false);

  React.useEffect(() => {
    if (loaded) return;
    const timer = window.setTimeout(() => setSlow(true), FRAME_LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [loaded]);

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/55" />
        <DialogPrimitive.Content
          data-testid="third-party-frame"
          onInteractOutside={(event) => event.preventDefault()}
          className="fixed inset-0 z-50 mx-auto flex h-dvh w-full max-w-[480px] flex-col bg-card text-card-foreground outline-none"
        >
          <div className="flex items-center gap-3 border-b border-border px-4 py-2">
            <DialogPrimitive.Title className="min-w-0 flex-1 truncate text-[16px] font-semibold">
              {session.title}
            </DialogPrimitive.Title>
            <Button variant="outline" size="sm" onClick={onClose}>
              <X aria-hidden="true" />
              {t('games.thirdParty.close')}
            </Button>
          </div>
          <iframe
            title={session.title}
            src={session.src}
            sandbox="allow-scripts allow-same-origin"
            referrerPolicy="no-referrer"
            allow=""
            onLoad={() => { setLoaded(true); setSlow(false); }}
            onError={() => setSlow(true)}
            className="min-h-0 w-full flex-1 border-0 bg-background"
          />
          <DialogPrimitive.Description
            role={slow ? 'alert' : undefined}
            className="border-t border-border px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] text-[12px] leading-relaxed text-muted-foreground"
          >
            {t(slow ? 'games.thirdParty.slow' : 'games.thirdParty.frameHint')}
          </DialogPrimitive.Description>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

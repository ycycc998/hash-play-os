import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { API_PATHS, APP_VERSION, type StatusResponse } from '@hash-play/shared-types';
import { AlertCircle, LogIn, RefreshCw, Send } from 'lucide-react';
import { BrandMark } from '@web/components/BrandMark';
import { DevLoginCard } from '@web/components/DevLoginCard';
import { Alert } from '@web/components/ui/alert';
import { Button } from '@web/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@web/components/ui/card';
import { useAuth } from '@web/contexts/AuthContext';
import { apiRequest } from '@web/lib/api';
import { errorCodeToI18nKey } from '@web/lib/errors';

const DEFAULT_BOT_USERNAME = 'hashtoy_bot';

/**
 * 登录/落地页：
 * - needsTelegram：浏览器直接打开、没有 initData → 提示「请在 Telegram 内打开」
 * - loggedOut：主动退出后 → 重新登录按钮
 * - invalidInitData：initData 失效/过期 → 提示重开小程序
 * 仅当探测到 /api/auth/dev 可用时才渲染开发登录卡片（不暴露开关细节）。
 */
export function LoginPage() {
  const { t } = useTranslation();
  const { status, pendingRef, devEnabled, devChecked, errorCode, signInWithTelegram } = useAuth();
  const [botUsername, setBotUsername] = React.useState(DEFAULT_BOT_USERNAME);

  React.useEffect(() => {
    let active = true;
    apiRequest<StatusResponse>(API_PATHS.status)
      .then((res) => {
        if (active && typeof res?.telegram?.botUsername === 'string' && res.telegram.botUsername) {
          setBotUsername(res.telegram.botUsername);
        }
      })
      .catch(() => {
        /* 状态接口不可用时使用默认机器人用户名 */
      });
    return () => {
      active = false;
    };
  }, []);

  // i18n 文案中已包含 @（如「从 @{{bot}} 重新打开」），这里只传机器人用户名
  const bot = botUsername;
  const isLoggedOut = status === 'loggedOut';
  const isInvalid = status === 'invalidInitData';
  const title = isLoggedOut ? t('auth.loggedOutTitle') : isInvalid ? t('auth.invalidTitle') : t('auth.openTitle');
  const description = isLoggedOut
    ? t('auth.loggedOutDesc')
    : isInvalid
      ? t('auth.invalidDesc')
      : t('auth.openDesc', { bot });

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col bg-background px-5 pt-10 pb-10">
      <div className="flex flex-col items-center text-center">
        <BrandMark size="lg" />
        <p className="mt-2 text-[13px] text-muted-foreground">{t('auth.brandTagline')}</p>
      </div>

      <Card className="mt-7">
        <CardHeader className="items-center px-5 pt-6 text-center">
          <div className="mb-1.5 inline-flex size-12 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
            {isLoggedOut ? (
              <LogIn className="size-5" aria-hidden="true" />
            ) : isInvalid ? (
              <AlertCircle className="size-5" aria-hidden="true" />
            ) : (
              <Send className="size-5" aria-hidden="true" />
            )}
          </div>
          <CardTitle className="text-lg">{title}</CardTitle>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{description}</p>
        </CardHeader>
        <CardContent className="space-y-4 px-5 pb-5">
          {!isLoggedOut && !isInvalid && (
            <ol className="space-y-2.5">
              {[t('auth.openStep1', { bot }), t('auth.openStep2'), t('auth.openStep3')].map((step, index) => (
                <li key={step} className="flex items-start gap-2.5 text-left text-[13px] leading-relaxed">
                  <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground">
                    {index + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          )}

          {isInvalid && (
            <Alert variant="warning">
              <div className="space-y-1">
                <p className="font-medium">{t(errorCodeToI18nKey(errorCode ?? 'INVALID_INIT_DATA'))}</p>
                <p>{t('auth.reopenHint', { bot })}</p>
              </div>
            </Alert>
          )}

          {pendingRef && (
            <Alert variant="info">
              <span>{t('auth.refDetected', { code: pendingRef })}</span>
            </Alert>
          )}

          {(isLoggedOut || isInvalid) && (
            <Button type="button" className="w-full" onClick={() => void signInWithTelegram()}>
              {isInvalid ? <RefreshCw aria-hidden="true" /> : <LogIn aria-hidden="true" />}
              {isInvalid ? t('auth.retry') : t('auth.relogin')}
            </Button>
          )}
        </CardContent>
      </Card>

      {devChecked && devEnabled && (
        <div className="mt-5">
          <DevLoginCard />
        </div>
      )}

      <p className="mt-auto pt-8 text-center text-[11px] text-muted-foreground/70">
        HASH PLAY · v{APP_VERSION}
      </p>
    </div>
  );
}

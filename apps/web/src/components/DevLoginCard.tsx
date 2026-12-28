import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Terminal } from 'lucide-react';
import { Button } from '@web/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@web/components/ui/card';
import { Input } from '@web/components/ui/input';
import { Label } from '@web/components/ui/label';
import { useToast } from '@web/components/ui/toast';
import { useAuth } from '@web/contexts/AuthContext';
import { isApiError } from '@web/lib/api';
import { requestDevSignature } from '@web/lib/devAuth';
import { errorMessageKey } from '@web/lib/errors';
import { normalizeInviteCodeInput } from '@web/lib/utils';

/**
 * 开发模式登录卡片：仅在 probeDevAuth() 确认 /api/auth/dev 存在时由上层渲染。
 * 签名由 DEV_AUTH_SECRET 计算；密钥绝不进入前端：
 * - `pnpm web:dev` 时通过 Vite dev server 的 /__dev/sign 代签；
 * - 其它本地场景（例如构建产物由 :4000 托管）用 `pnpm dev:sign <id>` 生成后粘贴。
 */
export function DevLoginCard() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { pendingRef, loginWithDev, reportBanned } = useAuth();

  const [telegramId, setTelegramId] = React.useState('');
  const [username, setUsername] = React.useState('');
  const [firstName, setFirstName] = React.useState('');
  const [refInput, setRefInput] = React.useState(pendingRef ?? '');
  const [timestamp, setTimestamp] = React.useState('');
  const [signature, setSignature] = React.useState('');
  const [manualMode, setManualMode] = React.useState(!import.meta.env.DEV);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (pendingRef) setRefInput((prev) => prev || pendingRef);
  }, [pendingRef]);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    const rawId = telegramId.trim();
    const id = Number(rawId);
    if (!/^\d+$/.test(rawId) || !Number.isSafeInteger(id) || id <= 0) {
      setError(t('auth.devIdInvalid'));
      return;
    }

    let ref: string | undefined;
    if (refInput.trim()) {
      const normalized = normalizeInviteCodeInput(refInput);
      if (!normalized) {
        setError(t('errors.INVITE_NOT_FOUND'));
        return;
      }
      ref = normalized;
    }

    setSubmitting(true);
    try {
      let ts = Number(timestamp.trim());
      let sig = signature.trim().toLowerCase();

      if (!manualMode && import.meta.env.DEV) {
        const signed = await requestDevSignature(id);
        if (!signed) {
          // dev server 代签不可用（例如静态托管在 :4000）：切换为手动粘贴签名
          setManualMode(true);
          setError(t('auth.devSignatureRequired'));
          return;
        }
        ts = signed.timestamp;
        sig = signed.signature;
      }

      if (!Number.isFinite(ts) || ts <= 0 || !/^[0-9a-f]{64}$/.test(sig)) {
        setError(t('auth.devSignatureRequired'));
        return;
      }

      await loginWithDev({
        telegramId: id,
        ...(username.trim() ? { username: username.trim() } : {}),
        ...(firstName.trim() ? { firstName: firstName.trim() } : {}),
        ...(ref ? { ref } : {}),
        timestamp: ts,
        signature: sig,
      });
    } catch (err) {
      if (isApiError(err) && err.code === 'USER_BANNED') {
        reportBanned();
        return;
      }
      setError(t(errorMessageKey(err)));
      if (isApiError(err) && err.code === 'INVALID_DEV_AUTH') {
        toast(t('auth.devSignatureInvalid'), 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="text-left" data-testid="dev-login-card">
      <CardHeader>
        <div className="mb-1 inline-flex size-9 items-center justify-center rounded-xl bg-accent text-accent-foreground">
          <Terminal className="size-4" aria-hidden="true" />
        </div>
        <CardTitle>{t('auth.devTitle')}</CardTitle>
        <CardDescription>{t('auth.devDesc')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-3.5" onSubmit={(e) => void onSubmit(e)} noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="dev-telegram-id">{t('auth.devTelegramId')}</Label>
            <Input
              id="dev-telegram-id"
              name="telegramId"
              inputMode="numeric"
              autoComplete="off"
              placeholder={t('auth.devTelegramIdPlaceholder')}
              value={telegramId}
              onChange={(e) => setTelegramId(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="dev-username">{t('auth.devUsername')}</Label>
              <Input
                id="dev-username"
                name="username"
                autoComplete="off"
                maxLength={64}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dev-first-name">{t('auth.devFirstName')}</Label>
              <Input
                id="dev-first-name"
                name="firstName"
                autoComplete="off"
                maxLength={64}
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dev-ref">{t('auth.devRef')}</Label>
            <Input
              id="dev-ref"
              name="ref"
              autoComplete="off"
              maxLength={16}
              className="font-mono tracking-wider uppercase"
              value={refInput}
              onChange={(e) => setRefInput(e.target.value.toUpperCase())}
            />
          </div>

          {manualMode && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="dev-timestamp">{t('auth.devTimestamp')}</Label>
                <Input
                  id="dev-timestamp"
                  name="timestamp"
                  inputMode="numeric"
                  autoComplete="off"
                  value={timestamp}
                  onChange={(e) => setTimestamp(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dev-signature">{t('auth.devSignature')}</Label>
                <Input
                  id="dev-signature"
                  name="signature"
                  autoComplete="off"
                  className="font-mono text-xs"
                  value={signature}
                  onChange={(e) => setSignature(e.target.value)}
                />
              </div>
              <p className="rounded-lg bg-secondary/70 px-3 py-2 font-mono text-[11px] leading-relaxed text-muted-foreground">
                {t('auth.devSignHint')}
              </p>
            </>
          )}

          {!manualMode && (
            <p className="rounded-lg bg-secondary/70 px-3 py-2 text-[12px] leading-relaxed text-muted-foreground">
              {t('auth.devAutoNote')}
            </p>
          )}

          {error && (
            <p role="alert" className="text-[13px] leading-relaxed text-destructive">
              {error}
            </p>
          )}

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting && <Loader2 className="animate-spin" aria-hidden="true" />}
            {submitting ? t('auth.devSubmitting') : t('auth.devSubmit')}
          </Button>
          <p className="text-center text-[11px] leading-relaxed text-muted-foreground/80">
            {t('auth.devFootNote')}
          </p>
        </form>
      </CardContent>
    </Card>
  );
}

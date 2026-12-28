import * as React from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, Loader2, LockKeyhole, LogIn, ShieldCheck } from 'lucide-react';
import { BrandMark } from '@admin/components/BrandMark';
import { Alert } from '@admin/components/ui/alert';
import { Button } from '@admin/components/ui/button';
import { Card, CardContent } from '@admin/components/ui/card';
import { Input } from '@admin/components/ui/input';
import { Label } from '@admin/components/ui/label';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { isApiError } from '@admin/lib/api';
import { errorMessage, errorText } from '@admin/lib/errors';

interface LocationState {
  from?: string;
}

export function LoginPage() {
  const { status, login } = useAdminAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as LocationState | null)?.from ?? '/';

  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);

  if (status === 'authenticated') {
    return <Navigate to={from} replace />;
  }

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorCode(null);
    setFormError(null);

    const name = username.trim();
    if (!name || !password) {
      setFormError('请输入管理员账号和密码');
      return;
    }
    if (name.length > 64 || password.length > 128) {
      setFormError('账号或密码长度超出限制');
      return;
    }

    setSubmitting(true);
    try {
      await login(name, password);
      navigate(from, { replace: true });
    } catch (error) {
      if (isApiError(error) && (error.code === 'ADMIN_INVALID_CREDENTIALS' || error.code === 'ADMIN_ACCOUNT_DISABLED')) {
        setErrorCode(error.code);
        setPassword('');
      } else if (isApiError(error) && error.status === 429) {
        setErrorCode('RATE_LIMITED');
      } else if (isApiError(error) && error.code === 'VALIDATION_ERROR') {
        setErrorCode('VALIDATION_ERROR');
      } else if (isApiError(error) && error.status === 401) {
        setErrorCode('ADMIN_INVALID_CREDENTIALS');
      } else {
        setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-10">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(900px_480px_at_15%_-10%,color-mix(in_srgb,var(--primary)_22%,transparent),transparent_65%),radial-gradient(700px_420px_at_100%_110%,color-mix(in_srgb,var(--brand-to)_18%,transparent),transparent_60%)]" />

      <div className="relative w-full max-w-[420px]">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandMark size="lg" />
          <p className="mt-2.5 text-[13px] text-muted-foreground">HASH PLAY 运营管理后台</p>
        </div>

        <Card className="shadow-xl shadow-primary/5">
          <CardContent className="p-6 sm:p-7">
            <div className="mb-5">
              <h1 className="text-[20px] leading-tight font-bold tracking-tight">管理员登录</h1>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
                使用管理员账号登录，查看用户、邀请与审计数据。
              </p>
            </div>

            <form className="space-y-4" onSubmit={(e) => void onSubmit(e)} noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="admin-username">管理员账号</Label>
                <Input
                  id="admin-username"
                  name="username"
                  autoComplete="username"
                  autoFocus
                  maxLength={64}
                  placeholder="请输入管理员账号"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={submitting}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="admin-password">密码</Label>
                <div className="relative">
                  <Input
                    id="admin-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    maxLength={128}
                    placeholder="请输入密码"
                    className="pr-11"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={submitting}
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                    className="absolute top-1/2 right-1.5 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>

              {(formError || errorCode) && (
                <Alert variant="destructive" data-testid="login-error">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>{formError ?? errorMessage(errorCode)}</span>
                </Alert>
              )}

              <Button type="submit" size="lg" className="w-full" disabled={submitting}>
                {submitting ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <LogIn aria-hidden="true" />
                )}
                {submitting ? '登录中…' : '登录'}
              </Button>
            </form>

            <div className="mt-5 flex items-start gap-2 rounded-xl bg-secondary/60 px-3.5 py-3 text-[12px] leading-relaxed text-muted-foreground">
              <LockKeyhole className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>
                仅限授权运营人员使用。登录会话仅保存在当前标签页，关闭标签页即失效；管理操作会写入审计日志。
              </span>
            </div>
          </CardContent>
        </Card>

        <div className="mt-5 flex items-center justify-center gap-1.5 text-[12px] text-muted-foreground/80">
          <ShieldCheck className="size-3.5" aria-hidden="true" />
          <span>HASH PLAY Admin · V0.1</span>
        </div>
      </div>
    </div>
  );
}

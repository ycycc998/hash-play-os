import * as React from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  type AdminUserDetail,
  type AdminUserDetailResponse,
  type AdminUserResponse,
} from '@hash-play/shared-types';
import {
  ArrowLeft,
  Ban,
  BellRing,
  CalendarClock,
  Coins,
  Info,
  Link2,
  Loader2,
  Lock,
  ShieldCheck,
  UserCheck,
  UserRound,
} from 'lucide-react';
import { ConfirmDialog } from '@admin/components/ConfirmDialog';
import { ErrorState, InlineSpinner } from '@admin/components/States';
import { Badge } from '@admin/components/ui/badge';
import { Button } from '@admin/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@admin/components/ui/card';
import { useToast } from '@admin/components/ui/toast';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { adminUserPath, adminUserStatusPath, isApiError } from '@admin/lib/api';
import { errorMessage, errorText } from '@admin/lib/errors';
import { CHANNEL_LABELS, LANGUAGE_LABELS, USER_STATUS_LABELS } from '@admin/lib/labels';
import { canWrite, cn, formatDateTime } from '@admin/lib/utils';

function DetailRow({
  label,
  children,
  mono = false,
}: {
  label: string;
  children: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-[12.5px] text-muted-foreground">{label}</dt>
      <dd className={cn('min-w-0 text-right text-[13px] font-medium break-words', mono && 'font-mono text-[12px]')}>
        {children}
      </dd>
    </div>
  );
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function UserDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { request, admin } = useAdminAuth();
  const { toast } = useToast();

  const [user, setUser] = React.useState<AdminUserDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);

  const [dialog, setDialog] = React.useState<'ban' | 'unban' | null>(null);
  const [reason, setReason] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const writable = canWrite(admin?.role);

  const load = React.useCallback(async () => {
    if (!UUID_RE.test(id)) {
      setUser(null);
      setLoading(false);
      setErrorCode('USER_NOT_FOUND');
      return;
    }
    setLoading(true);
    setErrorCode(null);
    try {
      const res = await request<AdminUserDetailResponse>(adminUserPath(id));
      setUser(res.user);
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setUser(null);
      setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
    } finally {
      setLoading(false);
    }
  }, [id, request]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const openDialog = (kind: 'ban' | 'unban') => {
    if (!writable) return;
    setReason('');
    setActionError(null);
    setDialog(kind);
  };

  const closeDialog = (open: boolean) => {
    if (submitting) return;
    if (!open) {
      setDialog(null);
      setActionError(null);
    }
  };

  const confirmStatusChange = async () => {
    if (!user || !dialog || !writable) return;
    const nextStatus = dialog === 'ban' ? 'banned' : 'active';
    const trimmedReason = reason.trim();
    setSubmitting(true);
    setActionError(null);
    try {
      const res = await request<AdminUserResponse>(adminUserStatusPath(user.id), {
        method: 'PATCH',
        body: {
          status: nextStatus,
          ...(dialog === 'ban' && trimmedReason ? { reason: trimmedReason.slice(0, 200) } : {}),
        },
      });
      setUser((prev) => (prev ? { ...prev, ...res.user } : prev));
      setDialog(null);
      setReason('');
      toast(dialog === 'ban' ? `已封禁用户 ${res.user.displayName}` : `已解除用户 ${res.user.displayName} 的封禁`, 'success');
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setDialog(null);
        return;
      }
      const message =
        isApiError(error) && (error.code === 'ADMIN_FORBIDDEN' || error.code === 'FORBIDDEN')
          ? errorMessage('ADMIN_FORBIDDEN')
          : errorText(error);
      setActionError(message);
      toast(message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !user) {
    return (
      <div className="animate-fade-in">
        <BackLink />
        <Card>
          <InlineSpinner label="正在加载用户详情…" />
        </Card>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="animate-fade-in">
        <BackLink />
        <ErrorState
          code={errorCode}
          title={errorCode === 'USER_NOT_FOUND' ? '未找到该用户' : undefined}
          onRetry={errorCode === 'ADMIN_FORBIDDEN' ? undefined : () => void load()}
        />
      </div>
    );
  }

  const isBanned = user.status === 'banned';

  return (
    <div className="animate-fade-in">
      <BackLink />

      {!writable && (
        <div
          data-testid="readonly-notice"
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-[13px] leading-relaxed text-warning"
        >
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>当前账号为只读角色（viewer），可以查看用户详情，但无法执行封禁 / 解封操作。如需操作请联系超级管理员或运营管理员。</span>
        </div>
      )}

      <Card className="mb-5 overflow-hidden">
        <div className="brand-gradient h-1.5 w-full" />
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex min-w-0 items-center gap-4">
            <span className="brand-gradient inline-flex size-14 shrink-0 items-center justify-center rounded-2xl text-xl font-bold text-white shadow-sm shadow-primary/25">
              {user.displayName.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-[21px] leading-tight font-bold tracking-tight">{user.displayName}</h1>
                <Badge variant={isBanned ? 'destructive' : 'success'} data-testid="user-status-badge">
                  {USER_STATUS_LABELS[user.status]}
                </Badge>
              </div>
              <p className="mt-1 text-[13px] text-muted-foreground">
                {user.username ? `@${user.username}` : '未设置用户名'}
                {user.nickname ? ` · 昵称：${user.nickname}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
              {loading && <Loader2 className="animate-spin" aria-hidden="true" />}
              刷新
            </Button>
            {isBanned ? (
              <Button
                type="button"
                size="sm"
                data-testid="unban-button"
                disabled={!writable}
                title={writable ? undefined : '只读角色不可执行解封操作'}
                onClick={() => openDialog('unban')}
              >
                <UserCheck aria-hidden="true" />
                解除封禁
              </Button>
            ) : (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                data-testid="ban-button"
                disabled={!writable}
                title={writable ? undefined : '只读角色不可执行封禁操作'}
                onClick={() => openDialog('ban')}
              >
                <Ban aria-hidden="true" />
                封禁用户
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserRound className="size-4 text-primary" aria-hidden="true" />
              账号信息
            </CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="divide-y divide-border/60">
              <DetailRow label="Telegram ID（脱敏）" mono>
                <span data-testid="masked-telegram-id">{user.telegramIdMasked}</span>
              </DetailRow>
              <DetailRow label="用户名">{user.username ? `@${user.username}` : '—'}</DetailRow>
              <DetailRow label="昵称">{user.nickname || '—'}</DetailRow>
              <DetailRow label="显示名称">{user.displayName}</DetailRow>
              <DetailRow label="界面语言">{LANGUAGE_LABELS[user.languageCode] ?? user.languageCode}</DetailRow>
              <DetailRow label="用户记录 ID" mono>
                {user.id}
              </DetailRow>
              <DetailRow label="注册时间">{formatDateTime(user.createdAt, 'zh')}</DetailRow>
              <DetailRow label="最近活跃">{formatDateTime(user.lastSeenAt, 'zh')}</DetailRow>
            </dl>
          </CardContent>
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Link2 className="size-4 text-primary" aria-hidden="true" />
                邀请信息
              </CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="divide-y divide-border/60">
                <DetailRow label="个人邀请码" mono>
                  <span className="tracking-[0.16em]">{user.inviteCode}</span>
                </DetailRow>
                <DetailRow label="已邀请人数">
                  <span className="tabular-nums">{user.invitedCount}</span>
                </DetailRow>
                <DetailRow label="是否绑定邀请人">
                  {user.invitedBy ? (
                    <Badge variant="success">已绑定</Badge>
                  ) : (
                    <Badge variant="secondary">未绑定</Badge>
                  )}
                </DetailRow>
                <DetailRow label="邀请人">
                  {user.invitedBy ? (
                    <Link
                      to={`/users/${user.invitedBy}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {user.invitedByDisplayName ?? '查看邀请人'}
                    </Link>
                  ) : (
                    '—'
                  )}
                </DetailRow>
                <DetailRow label="绑定时间">{formatDateTime(user.inviteBoundAt, 'zh')}</DetailRow>
                <DetailRow label="绑定来源渠道">
                  {user.channel ? CHANNEL_LABELS[user.channel] ?? user.channel : '—'}
                </DetailRow>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <BellRing className="size-4 text-primary" aria-hidden="true" />
                通知设置
              </CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="divide-y divide-border/60">
                <DetailRow label="好友加入通知">
                  {user.notifyOptIn ? (
                    <Badge variant="success">已开启</Badge>
                  ) : (
                    <Badge variant="secondary">已关闭</Badge>
                  )}
                </DetailRow>
              </dl>
              <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">
                该开关对应用户「我的」页面中的好友加入通知设置，仅影响 friend_joined 站内通知。
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card className="mt-5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
            状态操作说明
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5 text-[13px] leading-relaxed text-muted-foreground">
          <p className="flex items-start gap-2">
            <Ban className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-hidden="true" />
            <span>
              封禁：立即吊销该用户全部登录会话，用户再次登录会看到封禁提示；封禁原因会写入审计日志（可选，最多 200 字符）。
            </span>
          </p>
          <p className="flex items-start gap-2">
            <UserCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
            <span>解除封禁：恢复用户登录能力，并向该用户写入一条「账号已解除封禁」的站内通知。</span>
          </p>
          <p className="flex items-start gap-2">
            <Info className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span>
              隐私保护：管理后台只展示脱敏 Telegram ID（例如 30****02），不展示完整 Telegram ID；所有封禁 / 解封操作都会记录操作人与时间。
            </span>
          </p>
        </CardContent>
      </Card>

      <div className="mt-5 flex flex-wrap items-center gap-4 text-[12px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <Coins className="size-3.5" aria-hidden="true" />
          邀请奖励与积分将在后续版本开放，当前版本不涉及任何资金或积分数据。
        </span>
        <span className="inline-flex items-center gap-1.5">
          <CalendarClock className="size-3.5" aria-hidden="true" />
          时间均为本地时区展示
        </span>
      </div>

      <ConfirmDialog
        open={dialog !== null}
        onOpenChange={closeDialog}
        title={dialog === 'ban' ? '确认封禁该用户？' : '确认解除封禁？'}
        description={
          dialog === 'ban' ? (
            <span>
              即将封禁用户 <strong className="font-semibold text-foreground">{user.displayName}</strong>
              （{user.telegramIdMasked}）。封禁后该用户的全部会话会立即失效，且无法再次登录；该操作会写入审计日志。
            </span>
          ) : (
            <span>
              即将解除用户 <strong className="font-semibold text-foreground">{user.displayName}</strong>
              （{user.telegramIdMasked}）的封禁。解封后用户可以重新登录，并会收到一条账号已解除封禁的站内通知。
            </span>
          )
        }
        confirmLabel={dialog === 'ban' ? (submitting ? '封禁中…' : '确认封禁') : submitting ? '解封中…' : '确认解封'}
        destructive={dialog === 'ban'}
        loading={submitting}
        error={actionError}
        reason={
          dialog === 'ban'
            ? {
                value: reason,
                onChange: setReason,
                label: '封禁原因（可选）',
                placeholder: '例如：spam / 违规推广',
                hint: '会写入审计日志，最多 200 字符',
                maxLength: 200,
              }
            : undefined
        }
        onConfirm={() => void confirmStatusChange()}
      />
    </div>
  );
}

function BackLink() {
  return (
    <Link
      to="/users"
      className="mb-4 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <ArrowLeft className="size-3.5" aria-hidden="true" />
      返回用户列表
    </Link>
  );
}

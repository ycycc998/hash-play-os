import * as React from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  API_PATHS,
  type AdminTagsResponse,
  type AdminTagItem,
  type AdminUserDetail,
  type AdminUserDetailResponse,
  type AdminUserNoteItem,
  type AdminUserNoteResponse,
  type AdminUserNotesResponse,
  type AdminUserResponse,
  type AdminUserTagsResponse,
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
  MessageSquare,
  ShieldCheck,
  Tag,
  UserCheck,
  UserRound,
} from 'lucide-react';
import { ConfirmDialog } from '@admin/components/ConfirmDialog';
import { ErrorState, InlineSpinner } from '@admin/components/States';
import { Badge } from '@admin/components/ui/badge';
import { Button } from '@admin/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@admin/components/ui/card';
import { Textarea } from '@admin/components/ui/textarea';
import { useToast } from '@admin/components/ui/toast';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { useAdminFeatureFlags } from '@admin/contexts/AdminFeatureFlagsContext';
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
  const flags = useAdminFeatureFlags();
  const { toast } = useToast();
  const crmEnabled = flags.enabled('v05.crm');

  const [user, setUser] = React.useState<AdminUserDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);

  // V0.5 CRM：用户标签分配与备注（受 v05.crm 门禁）
  const [allTags, setAllTags] = React.useState<AdminTagItem[]>([]);
  const [tagsLoading, setTagsLoading] = React.useState(false);
  const [selectedTags, setSelectedTags] = React.useState<string[]>([]);
  const [savingTags, setSavingTags] = React.useState(false);
  const [tagsError, setTagsError] = React.useState('');
  const [tagsNotice, setTagsNotice] = React.useState('');
  const [notes, setNotes] = React.useState<AdminUserNoteItem[] | null>(null);
  const [notesLoading, setNotesLoading] = React.useState(false);
  const [notesError, setNotesError] = React.useState('');
  const [noteBody, setNoteBody] = React.useState('');
  const [noteError, setNoteError] = React.useState('');
  const [noteSaving, setNoteSaving] = React.useState(false);
  const [noteNotice, setNoteNotice] = React.useState('');
  const crmBusyRef = React.useRef(false);
  const crmSeqRef = React.useRef(0);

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

  const userTagsKey = user ? user.tags.join(',') : '';
  React.useEffect(() => {
    if (!user) return;
    setSelectedTags(user.tags);
  }, [user?.id, userTagsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const notesPath = React.useMemo(
    () => API_PATHS.adminUserNotes.replace(':id', encodeURIComponent(id)),
    [id],
  );
  const tagsPath = React.useMemo(
    () => API_PATHS.adminUserTags.replace(':id', encodeURIComponent(id)),
    [id],
  );

  React.useEffect(() => {
    if (!crmEnabled || !user || !UUID_RE.test(id)) {
      if (!crmEnabled) {
        setAllTags([]);
        setNotes(null);
      }
      return;
    }
    const seq = ++crmSeqRef.current;
    setTagsLoading(true);
    setNotesLoading(true);
    setTagsError('');
    setNotesError('');
    void Promise.allSettled([
      request<AdminTagsResponse>(API_PATHS.adminTags),
      request<AdminUserNotesResponse>(notesPath),
    ]).then((results) => {
      if (seq !== crmSeqRef.current) return;
      const [tagsRes, notesRes] = results;
      if (tagsRes.status === 'fulfilled') {
        setAllTags(tagsRes.value.items);
      } else if (!(isApiError(tagsRes.reason) && tagsRes.reason.status === 401)) {
        setTagsError(errorText(tagsRes.reason));
      }
      if (notesRes.status === 'fulfilled') {
        setNotes(notesRes.value.items);
      } else if (!(isApiError(notesRes.reason) && notesRes.reason.status === 401)) {
        setNotesError(errorText(notesRes.reason));
      }
      setTagsLoading(false);
      setNotesLoading(false);
    });
    return () => {
      crmSeqRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crmEnabled, id, notesPath, request, user?.id]);

  const toggleTag = (code: string) => {
    if (!writable) return;
    setTagsNotice('');
    setTagsError('');
    setSelectedTags((prev) =>
      prev.includes(code) ? prev.filter((entry) => entry !== code) : [...prev, code],
    );
  };

  const tagsDirty = React.useMemo(() => {
    if (!user) return false;
    const a = [...selectedTags].sort();
    const b = [...user.tags].sort();
    return a.length !== b.length || a.some((code, index) => code !== b[index]);
  }, [selectedTags, user]);

  const saveTags = async () => {
    if (!user || !writable || !crmEnabled || crmBusyRef.current) return;
    setTagsError('');
    setTagsNotice('');
    if (selectedTags.length > 50) {
      setTagsError('最多可分配 50 个标签');
      return;
    }
    const normalized = [...new Set(selectedTags)].sort();
    crmBusyRef.current = true;
    setSavingTags(true);
    try {
      const res = await request<AdminUserTagsResponse>(tagsPath, {
        method: 'PUT',
        body: { tags: normalized },
      });
      setUser((prev) => (prev ? { ...prev, tags: res.tags } : prev));
      setSelectedTags(res.tags);
      setTagsNotice('用户标签已保存');
      toast('用户标签已保存', 'success');
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setTagsError(errorText(error));
    } finally {
      crmBusyRef.current = false;
      setSavingTags(false);
    }
  };

  const addNote = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || !writable || !crmEnabled || crmBusyRef.current) return;
    setNoteError('');
    setNoteNotice('');
    const normalized = noteBody.replace(/\r\n?/g, '\n').trim();
    if (normalized.length < 1 || normalized.length > 2000) {
      setNoteError('备注需为 1–2000 个字符');
      return;
    }
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(normalized)) {
      setNoteError('备注包含不支持的字符');
      return;
    }
    crmBusyRef.current = true;
    setNoteSaving(true);
    try {
      const res = await request<AdminUserNoteResponse>(notesPath, {
        method: 'POST',
        body: { body: normalized },
      });
      setNotes((prev) => [res.note, ...(prev ?? [])]);
      setNoteBody('');
      setNoteNotice('备注已添加（仅纯文本保存，审计不记录正文）');
      toast('备注已添加', 'success');
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setNoteError(errorText(error));
    } finally {
      crmBusyRef.current = false;
      setNoteSaving(false);
    }
  };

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

      {crmEnabled && (
        <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-2">
          <Card data-testid="user-tags-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Tag className="size-4 text-primary" aria-hidden="true" />
                用户标签
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {!writable && (
                <p className="rounded-xl border border-warning/25 bg-warning/10 px-3.5 py-2.5 text-[12.5px] text-warning">
                  只读角色（viewer）可以查看用户标签，但不能修改分配。
                </p>
              )}
              {tagsLoading ? (
                <p className="text-[12.5px] text-muted-foreground">正在加载标签…</p>
              ) : allTags.length === 0 ? (
                <p className="text-[12.5px] text-muted-foreground">
                  暂无可用标签{user.tags.length > 0 ? '（当前已分配标签见下方）' : '，请先在「用户标签」页创建'}。
                </p>
              ) : (
                <div className="flex flex-wrap gap-2" data-testid="user-tag-options">
                  {allTags.map((tag) => {
                    const checked = selectedTags.includes(tag.code);
                    return (
                      <label
                        key={tag.code}
                        data-testid={`user-tag-option-${tag.code}`}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12.5px]',
                          checked
                            ? 'border-primary bg-accent text-accent-foreground'
                            : 'border-border bg-card',
                          !writable && 'cursor-default opacity-80',
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!writable || savingTags}
                          onChange={() => toggleTag(tag.code)}
                          className="size-3.5 accent-[var(--primary)]"
                        />
                        <span className="font-medium">{tag.name}</span>
                        <span className="font-mono text-[11px] text-muted-foreground">{tag.code}</span>
                      </label>
                    );
                  })}
                </div>
              )}
              {user.tags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5" data-testid="user-current-tags">
                  <span className="text-[12px] text-muted-foreground">当前标签：</span>
                  {user.tags.map((code) => (
                    <Badge key={code} variant="outline" className="font-mono">
                      {code}
                    </Badge>
                  ))}
                </div>
              )}
              {tagsError && (
                <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                  {tagsError}
                </p>
              )}
              {tagsNotice && (
                <p role="status" className="rounded-lg bg-success/10 px-3 py-2 text-[12.5px] text-success">
                  {tagsNotice}
                </p>
              )}
              {writable && (
                <Button
                  type="button"
                  size="sm"
                  data-testid="user-tags-save"
                  disabled={savingTags || tagsLoading || !tagsDirty}
                  onClick={() => void saveTags()}
                >
                  {savingTags && <Loader2 className="animate-spin" aria-hidden="true" />}
                  保存标签
                </Button>
              )}
            </CardContent>
          </Card>

          <Card data-testid="user-notes-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MessageSquare className="size-4 text-primary" aria-hidden="true" />
                用户备注
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {writable ? (
                <form onSubmit={(event) => void addNote(event)} noValidate className="space-y-2">
                  <label htmlFor="user-note-body" className="text-[13px] font-medium">
                    添加备注（纯文本 1–2000 字）
                  </label>
                  <Textarea
                    id="user-note-body"
                    data-testid="user-note-input"
                    rows={3}
                    maxLength={2000}
                    disabled={noteSaving}
                    placeholder="记录运营备注（纯文本）"
                    value={noteBody}
                    onChange={(event) => {
                      setNoteBody(event.target.value);
                      if (noteError) setNoteError('');
                    }}
                  />
                  <p
                    data-testid="user-notes-privacy-hint"
                    className="text-[12px] leading-relaxed text-muted-foreground"
                  >
                    请勿填写证件号/手机号等敏感信息。
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <Button type="submit" size="sm" disabled={noteSaving} data-testid="user-note-submit">
                      {noteSaving && <Loader2 className="animate-spin" aria-hidden="true" />}
                      添加备注
                    </Button>
                    <span className="text-[12px] tabular-nums text-muted-foreground">
                      {noteBody.length}/2000
                    </span>
                  </div>
                </form>
              ) : (
                <p className="rounded-xl border border-warning/25 bg-warning/10 px-3.5 py-2.5 text-[12.5px] text-warning">
                  只读角色（viewer）可以查看备注，但不能新增备注。
                </p>
              )}

              {noteError && (
                <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                  {noteError}
                </p>
              )}
              {noteNotice && (
                <p role="status" className="rounded-lg bg-success/10 px-3 py-2 text-[12.5px] text-success">
                  {noteNotice}
                </p>
              )}
              {notesError && (
                <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                  {notesError}
                </p>
              )}

              <div className="space-y-2 border-t border-border/60 pt-3">
                <div className="text-[12.5px] font-medium text-muted-foreground">
                  备注记录（{notes ? notes.length : user.notes.length}）
                </div>
                {notesLoading && !notes ? (
                  <p className="text-[12.5px] text-muted-foreground">正在加载备注…</p>
                ) : (notes ?? user.notes).length === 0 ? (
                  <p className="text-[12.5px] text-muted-foreground">暂无备注</p>
                ) : (
                  <ul className="space-y-2" data-testid="user-notes-list">
                    {(notes ?? user.notes).map((note) => (
                      <li
                        key={note.id}
                        data-testid={`user-note-${note.id}`}
                        className="rounded-xl border border-border/70 bg-secondary/30 px-3.5 py-2.5"
                      >
                        <p className="text-[13px] leading-relaxed break-words whitespace-pre-wrap">
                          {note.body}
                        </p>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {note.authorLabel ?? '管理员'} · {formatDateTime(note.createdAt, 'zh')}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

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

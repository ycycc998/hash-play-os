import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  API_PATHS,
  type AdminAuditLogItem,
  type Paginated,
} from '@hash-play/shared-types';
import { Lock, RefreshCw, ScrollText, X } from 'lucide-react';
import { PageHeader } from '@admin/components/PageHeader';
import { Pagination } from '@admin/components/Pagination';
import { EmptyTable, ErrorState, TableSkeleton } from '@admin/components/States';
import { Badge } from '@admin/components/ui/badge';
import { Button } from '@admin/components/ui/button';
import { Card } from '@admin/components/ui/card';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { isApiError } from '@admin/lib/api';
import {
  ACTOR_TYPE_LABELS,
  AUDIT_ACTIONS,
  actorTypeLabel,
  auditActionLabel,
} from '@admin/lib/labels';
import { cn, formatAuditMeta, formatDateTime, truncateMiddle } from '@admin/lib/utils';

const PAGE_SIZE = 20;
const ACTOR_TYPES = ['user', 'admin', 'system'] as const;

function parsePage(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

function parseActorType(raw: string | null): string {
  return raw && (ACTOR_TYPES as readonly string[]).includes(raw) ? raw : '';
}

export function AuditLogsPage() {
  const { request } = useAdminAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const page = parsePage(searchParams.get('page'));
  const action = searchParams.get('action') ?? '';
  const actorType = parseActorType(searchParams.get('actorType'));

  const [data, setData] = React.useState<Paginated<AdminAuditLogItem> | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const seqRef = React.useRef(0);

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setErrorCode(null);
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (action) params.set('action', action);
    if (actorType) params.set('actorType', actorType);
    try {
      const res = await request<Paginated<AdminAuditLogItem>>(`${API_PATHS.adminAuditLogs}?${params.toString()}`);
      if (seq !== seqRef.current) return;
      setData(res);
    } catch (error) {
      if (seq !== seqRef.current) return;
      if (!(isApiError(error) && error.status === 401)) {
        setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
      }
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [action, actorType, page, request]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const patchParams = (patch: { page?: number; action?: string; actorType?: string }) => {
    const next = new URLSearchParams(searchParams);
    if (patch.action !== undefined) {
      if (patch.action) next.set('action', patch.action);
      else next.delete('action');
      next.delete('page');
    }
    if (patch.actorType !== undefined) {
      if (patch.actorType) next.set('actorType', patch.actorType);
      else next.delete('actorType');
      next.delete('page');
    }
    if (patch.page !== undefined) {
      if (patch.page <= 1) next.delete('page');
      else next.set('page', String(patch.page));
    }
    setSearchParams(next, { replace: true });
  };

  const hasFilters = Boolean(action || actorType);
  const clearFilters = () => setSearchParams({}, { replace: true });
  const actionOptions = action && !(AUDIT_ACTIONS as readonly string[]).includes(action)
    ? [action, ...AUDIT_ACTIONS]
    : [...AUDIT_ACTIONS];

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="审计日志"
        description="记录管理员登录、用户状态变更与邀请绑定等关键操作，只读展示。"
        actions={
          <>
            {data && !errorCode && (
              <span className="rounded-full bg-secondary px-3 py-1 text-[12.5px] font-medium text-secondary-foreground">
                共 {data.total} 条记录
              </span>
            )}
            <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void load()}>
              <RefreshCw className={cn(loading && 'animate-spin')} aria-hidden="true" />
              刷新
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2.5 rounded-xl border border-border/70 bg-card px-4 py-3">
        <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-muted-foreground">
          <Lock className="size-3.5" aria-hidden="true" />
          只读
        </span>
        <span className="text-[12.5px] text-muted-foreground">审计日志不支持修改或删除。</span>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <select
            data-testid="audit-action-filter"
            aria-label="按操作类型筛选"
            value={action}
            onChange={(e) => patchParams({ action: e.target.value })}
            className="h-9 max-w-[240px] rounded-xl border border-input bg-background px-3 text-[12.5px] font-medium text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            <option value="">全部操作</option>
            {actionOptions.map((value) => (
              <option key={value} value={value}>
                {auditActionLabel(value)}（{value}）
              </option>
            ))}
          </select>

          <select
            data-testid="audit-actor-filter"
            aria-label="按操作人类型筛选"
            value={actorType}
            onChange={(e) => patchParams({ actorType: e.target.value })}
            className="h-9 rounded-xl border border-input bg-background px-3 text-[12.5px] font-medium text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            <option value="">全部操作人</option>
            {ACTOR_TYPES.map((value) => (
              <option key={value} value={value}>
                {ACTOR_TYPE_LABELS[value]}
              </option>
            ))}
          </select>

          {hasFilters && (
            <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
              <X aria-hidden="true" />
              清除筛选
            </Button>
          )}
        </div>
      </div>

      {errorCode && !loading ? (
        <ErrorState code={errorCode} onRetry={() => void load()} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] text-left text-[13px]" data-testid="audit-table">
              <thead>
                <tr className="border-b border-border/70 bg-secondary/35 text-[12px] text-muted-foreground">
                  <th className="px-4 py-3 font-medium whitespace-nowrap">时间</th>
                  <th className="px-4 py-3 font-medium">操作人</th>
                  <th className="px-4 py-3 font-medium">操作</th>
                  <th className="px-4 py-3 font-medium">目标</th>
                  <th className="px-4 py-3 font-medium">详情（meta）</th>
                  <th className="px-4 py-3 font-medium">IP</th>
                </tr>
              </thead>
              <tbody>
                {loading && !data && (
                  <tr>
                    <td colSpan={6} className="p-0">
                      <TableSkeleton rows={7} cols={5} />
                    </td>
                  </tr>
                )}

                {loading && data && (
                  <tr>
                    <td colSpan={6} className="border-b border-border/60 px-4 py-2 text-[12px] text-muted-foreground">
                      正在刷新日志…
                    </td>
                  </tr>
                )}

                {!loading && data && data.items.length === 0 && (
                  <EmptyTable colSpan={6}>
                    <div className="flex flex-col items-center gap-2">
                      <ScrollText className="size-8 text-muted-foreground/50" aria-hidden="true" />
                      <span>{hasFilters ? '没有符合筛选条件的审计日志' : '暂无审计日志'}</span>
                      {hasFilters && (
                        <Button type="button" variant="outline" size="sm" className="mt-1" onClick={clearFilters}>
                          清除筛选条件
                        </Button>
                      )}
                    </div>
                  </EmptyTable>
                )}

                {!loading &&
                  data?.items.map((log) => (
                    <tr
                      key={log.id}
                      className="border-b border-border/50 align-top last:border-0 hover:bg-secondary/25"
                    >
                      <td className="px-4 py-3 text-[12px] whitespace-nowrap text-muted-foreground">
                        {formatDateTime(log.createdAt, 'zh')}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium">
                          {log.actorLabel || actorTypeLabel(log.actorType)}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                          <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                            {actorTypeLabel(log.actorType)}
                          </Badge>
                          {log.actorId && (
                            <span className="font-mono" title={log.actorId}>
                              {truncateMiddle(log.actorId, 8, 4)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium whitespace-nowrap">{auditActionLabel(log.action)}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">{log.action}</div>
                      </td>
                      <td className="px-4 py-3">
                        {log.targetType || log.targetId ? (
                          <>
                            <div className="text-[12.5px] font-medium">{log.targetType ?? '—'}</div>
                            {log.targetId && (
                              <div className="mt-0.5 font-mono text-[11px] text-muted-foreground" title={log.targetId}>
                                {truncateMiddle(log.targetId, 8, 4)}
                              </div>
                            )}
                          </>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="max-w-[340px] px-4 py-3">
                        {log.meta && Object.keys(log.meta).length > 0 ? (
                          <pre className="max-h-28 overflow-auto rounded-lg bg-secondary/60 px-2.5 py-2 font-mono text-[11px] leading-relaxed break-all whitespace-pre-wrap text-secondary-foreground">
                            {formatAuditMeta(log.meta)}
                          </pre>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11.5px] whitespace-nowrap text-muted-foreground">
                        {log.ip ?? '—'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>

          {data && !errorCode && (
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              disabled={loading}
              onPageChange={(next) => patchParams({ page: next })}
            />
          )}
        </Card>
      )}
    </div>
  );
}

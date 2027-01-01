import * as React from 'react';
import {
  API_PATHS,
  MEMBERSHIP_FLAG,
  MEMBERSHIP_LIMITS,
  SUBSCRIPTION_FLAG,
  type AdminMembershipGrantsResponse,
  type AdminMembershipPlansResponse,
  type AdminSubscriptionOrdersResponse,
  type MembershipPlan,
  type MembershipRecord,
  type SubscriptionOrder,
} from '@hash-play/shared-types';
import { Lock } from 'lucide-react';
import { ConfirmDialog } from '@admin/components/ConfirmDialog';
import { FeatureLoadingCard } from '@admin/components/FeatureGate';
import { PageHeader } from '@admin/components/PageHeader';
import { ErrorState } from '@admin/components/States';
import { Badge } from '@admin/components/ui/badge';
import { Button } from '@admin/components/ui/button';
import { Card, CardContent } from '@admin/components/ui/card';
import { Input } from '@admin/components/ui/input';
import { Label } from '@admin/components/ui/label';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { useAdminFeatureFlags } from '@admin/contexts/AdminFeatureFlagsContext';
import { isApiError } from '@admin/lib/api';
import { errorText } from '@admin/lib/errors';
import { canManageFeatures, formatDateTime } from '@admin/lib/utils';

const STATUS_LABELS: Record<string, string> = {
  pending: '待开通', active: '生效中', expired: '已到期', cancelled: '已取消', refunded: '已退款',
};

function Placeholder() {
  return (
    <Card data-testid="membership-placeholder">
      <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
        <span className="inline-flex size-11 items-center justify-center rounded-2xl bg-warning/15 text-warning">
          <Lock className="size-5" aria-hidden="true" />
        </span>
        <h1 className="text-[16px] font-semibold">会员与订阅：需审批，默认关闭</h1>
        <p className="max-w-md text-[13px] leading-relaxed text-muted-foreground">
          须经创始人批准及法务与平台政策审核，再由超级管理员开启 {MEMBERSHIP_FLAG}。当前不接任何支付渠道。
        </p>
      </CardContent>
    </Card>
  );
}

export function MembershipPage() {
  const flags = useAdminFeatureFlags();
  const enabled = flags.enabled(MEMBERSHIP_FLAG);
  if (flags.loading && !enabled) return <FeatureLoadingCard />;
  if (!enabled) return <Placeholder />;
  return <MembershipInner subscriptionOn={flags.enabled(SUBSCRIPTION_FLAG)} />;
}

interface Pending {
  title: string;
  description: string;
  path: string;
  method: 'POST' | 'PATCH';
  body: object;
}

function MembershipInner({ subscriptionOn }: { subscriptionOn: boolean }) {
  const { request, admin } = useAdminAuth();
  const writable = canManageFeatures(admin?.role);
  const [plans, setPlans] = React.useState<MembershipPlan[]>([]);
  const [grants, setGrants] = React.useState<MembershipRecord[]>([]);
  const [orders, setOrders] = React.useState<SubscriptionOrder[]>([]);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState('');
  const [pending, setPending] = React.useState<Pending | null>(null);
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const [plan, setPlan] = React.useState({ code: '', name: '', tier: '1', slots: '0', cosmetics: false, support: false, adFree: false });
  const [grant, setGrant] = React.useState({ userId: '', planCode: '', days: '30' });

  const load = React.useCallback(async () => {
    setLoadError(null);
    try {
      const [p, g, o] = await Promise.all([
        request<AdminMembershipPlansResponse>(API_PATHS.adminMembershipPlans),
        request<AdminMembershipGrantsResponse>(API_PATHS.adminMembershipGrants),
        subscriptionOn ? request<AdminSubscriptionOrdersResponse>(API_PATHS.adminSubscriptionOrders) : Promise.resolve({ items: [] }),
      ]);
      setPlans(p.items);
      setGrants(g.items);
      setOrders(o.items);
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setLoadError(isApiError(error) ? error.code : 'UNKNOWN');
    }
  }, [request, subscriptionOn]);
  React.useEffect(() => {
    void load();
  }, [load]);

  if (loadError === 'FEATURE_DISABLED' || loadError === 'FEATURE_APPROVAL_REQUIRED') return <Placeholder />;
  if (loadError) return <ErrorState code={loadError} onRetry={() => void load()} />;

  const ask = (next: Pending) => {
    setActionError('');
    setPending(next);
  };
  const run = async () => {
    if (!pending || !writable || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await request(pending.path, { method: pending.method, body: pending.body });
    } catch (error) {
      if (!(isApiError(error) && error.status === 401)) setActionError(errorText(error));
    } finally {
      setPending(null);
      busyRef.current = false;
      setBusy(false);
      await load();
    }
  };

  const createPlan = (event: React.FormEvent) => {
    event.preventDefault();
    const tier = Number(plan.tier);
    const slots = Number(plan.slots);
    if (
      !/^[a-z][a-z0-9_]{1,31}$/.test(plan.code) || !plan.name.trim()
      || !Number.isInteger(tier) || tier < 1 || tier > MEMBERSHIP_LIMITS.maxTier
      || !Number.isInteger(slots) || slots < 0 || slots > MEMBERSHIP_LIMITS.maxExtraCosmeticSlots
    ) {
      setActionError(`请检查套餐编码、名称、等级（1–${MEMBERSHIP_LIMITS.maxTier}）和外观槽位（0–${MEMBERSHIP_LIMITS.maxExtraCosmeticSlots}）`);
      return;
    }
    ask({
      title: '确认创建套餐',
      description: `创建 ${plan.name.trim()}（${plan.code}），创建后默认停用。`,
      path: API_PATHS.adminMembershipPlans,
      method: 'POST',
      body: {
        code: plan.code,
        name: plan.name.trim(),
        tier,
        perks: { exclusiveCosmetics: plan.cosmetics, prioritySupport: plan.support, adFree: plan.adFree, extraCosmeticSlots: slots },
      },
    });
  };

  const createGrant = (event: React.FormEvent) => {
    event.preventDefault();
    const days = Number(grant.days);
    if (!grant.userId.trim() || !grant.planCode || !Number.isInteger(days) || days < 1 || days > MEMBERSHIP_LIMITS.maxGrantDays) {
      setActionError(`请填写用户 ID、选择套餐，天数为 1–${MEMBERSHIP_LIMITS.maxGrantDays}`);
      return;
    }
    ask({
      title: '确认授予会员',
      description: `向用户 ${grant.userId.trim()} 授予套餐 ${grant.planCode}，共 ${days} 天。`,
      path: API_PATHS.adminMembershipGrants,
      method: 'POST',
      body: { userId: grant.userId.trim(), planCode: grant.planCode, days },
    });
  };

  const text = (id: string, label: string, value: string, onChange: (next: string) => void) => (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
  const check = (key: 'cosmetics' | 'support' | 'adFree', label: string) => (
    <label className="flex items-center gap-2 text-[13px]">
      <input type="checkbox" checked={plan[key]} onChange={(e) => setPlan({ ...plan, [key]: e.target.checked })} />
      {label}
    </label>
  );

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title="会员与订阅" description="权益仅限外观与体验层，不影响玩法结果、积分或邀请收益。当前不接任何支付渠道。" />
      {!writable && <p className="text-[13px] text-muted-foreground" data-testid="membership-readonly">当前角色只读。</p>}
      {actionError && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[13px] text-destructive">{actionError}</p>}

      <Card>
        <CardContent className="space-y-3 py-4">
          <h2 className="text-[15px] font-semibold">套餐</h2>
          {plans.length === 0 && <p className="text-[13px] text-muted-foreground">还没有套餐</p>}
          {plans.map((item) => (
            <div key={item.code} data-testid={`plan-${item.code}`} className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <span>{item.name}（{item.code}）· 等级 {item.tier}</span>
              <span className="flex items-center gap-2">
                <Badge variant={item.enabled ? 'success' : 'secondary'}>{item.enabled ? '已启用' : '已停用'}</Badge>
                {writable && (
                  <Button
                    type="button" size="sm" variant="outline"
                    onClick={() => ask({
                      title: item.enabled ? '确认停用套餐' : '确认启用套餐',
                      description: `${item.enabled ? '停用' : '启用'} ${item.name}（${item.code}）。`,
                      path: API_PATHS.adminMembershipPlan.replace(':code', item.code),
                      method: 'PATCH',
                      body: { enabled: !item.enabled },
                    })}
                  >
                    {item.enabled ? '停用' : '启用'}
                  </Button>
                )}
              </span>
            </div>
          ))}
          {writable && (
            <form className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2" onSubmit={createPlan} noValidate>
              {text('plan-code', '套餐编码', plan.code, (code) => setPlan({ ...plan, code }))}
              {text('plan-name', '套餐名称', plan.name, (name) => setPlan({ ...plan, name }))}
              {text('plan-tier', '等级', plan.tier, (tier) => setPlan({ ...plan, tier }))}
              {text('plan-slots', '额外外观槽位（尚未生效）', plan.slots, (slots) => setPlan({ ...plan, slots }))}
              {check('cosmetics', '专属头像框/徽章（在装饰管理中标记会员专属）')}
              {check('support', '客服优先（新工单标为高优先级）')}
              {check('adFree', '无广告体验（当前没有广告，尚未生效）')}
              <Button type="submit" className="sm:col-span-2">创建套餐</Button>
            </form>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 py-4">
          <h2 className="text-[15px] font-semibold">会员记录（最近 100 条）</h2>
          {grants.length === 0 && <p className="text-[13px] text-muted-foreground">还没有会员记录</p>}
          {grants.map((item) => (
            <div key={item.id} data-testid={`grant-${item.id}`} className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <span className="break-all">{item.userId} · {item.planCode} · 至 {formatDateTime(item.endsAt, 'zh')}</span>
              <span className="flex items-center gap-2">
                <Badge variant={item.status === 'active' ? 'success' : 'secondary'}>{STATUS_LABELS[item.status]}</Badge>
                {writable && item.status === 'active' && (
                  <Button
                    type="button" size="sm" variant="outline"
                    onClick={() => ask({
                      title: '确认取消会员',
                      description: `立即取消用户 ${item.userId} 的 ${item.planCode}。`,
                      path: API_PATHS.adminMembershipGrantCancel.replace(':id', item.id),
                      method: 'POST',
                      body: {},
                    })}
                  >
                    取消会员
                  </Button>
                )}
              </span>
            </div>
          ))}
          {writable && (
            <form className="grid gap-3 border-t border-border pt-3 sm:grid-cols-3" onSubmit={createGrant} noValidate>
              {text('grant-user', '用户 ID', grant.userId, (userId) => setGrant({ ...grant, userId }))}
              <div className="space-y-1">
                <Label htmlFor="grant-plan">授予套餐</Label>
                <select
                  id="grant-plan"
                  className="h-11 w-full rounded-xl border border-input bg-card px-3 text-[14px]"
                  value={grant.planCode}
                  onChange={(e) => setGrant({ ...grant, planCode: e.target.value })}
                >
                  <option value="">请选择</option>
                  {plans.filter((item) => item.enabled).map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
                </select>
              </div>
              {text('grant-days', '天数', grant.days, (days) => setGrant({ ...grant, days }))}
              <Button type="submit" className="sm:col-span-3">授予会员</Button>
            </form>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-2 py-4">
          <h2 className="text-[15px] font-semibold">订阅订单（只读）</h2>
          {!subscriptionOn ? (
            <p className="text-[13px] text-muted-foreground" data-testid="subscription-off">订阅：需审批，默认关闭（{SUBSCRIPTION_FLAG}）。</p>
          ) : orders.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">还没有订阅订单</p>
          ) : (
            orders.map((order) => (
              <p key={order.id} className="text-[13px] break-all">
                {order.provider} · {order.providerRef} · {order.userId} · {order.planCode} · {STATUS_LABELS[order.status]}
              </p>
            ))
          )}
        </CardContent>
      </Card>

      {pending && (
        <ConfirmDialog
          open
          onOpenChange={(open) => { if (!open) setPending(null); }}
          title={pending.title}
          description={pending.description}
          confirmLabel="确认"
          loading={busy}
          onConfirm={() => void run()}
        />
      )}
    </div>
  );
}

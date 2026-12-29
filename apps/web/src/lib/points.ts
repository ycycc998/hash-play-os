/** 积分变更广播：领取成就、兑换权益后通知顶部/首页积分摘要重新拉取真实值。 */
export const POINTS_CHANGED_EVENT = 'hashplay:points-changed';

export function notifyPointsChanged(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event(POINTS_CHANGED_EVENT));
  }
}

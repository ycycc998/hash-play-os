import type { preHandlerHookHandler } from 'fastify';
import type { Db } from '@hash-play/database';
import { assertFeatureEnabled } from '../services/features';

/** 工厂绑定 DB 后按 key 创建路由 preHandler；先运行用户鉴权。 */
export function makeFeatureFlagGuard(db: Db) {
  return function featureFlagGuard(key: string): preHandlerHookHandler {
    return async () => { await assertFeatureEnabled(db, key); };
  };
}

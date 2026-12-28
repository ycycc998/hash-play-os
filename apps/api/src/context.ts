import type { Db, DbDriver } from '@hash-play/database';
import type { AppConfig } from './config';

/** 所有路由共享的模块化单体上下文 */
export interface AppContext {
  config: AppConfig;
  db: Db;
  driver: DbDriver | 'unknown';
  startedAt: number;
  /** 邀请二维码/链接使用的机器人用户名与前端地址 */
  inviteEnv: { botUsername: string; webappUrl: string };
}

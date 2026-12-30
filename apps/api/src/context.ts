import type { Db, DbDriver } from '@hash-play/database';
import type { AppConfig } from './config';
import type { RequestMetrics } from './lib/metrics';

/** 所有路由共享的模块化单体上下文 */
export interface AppContext {
  config: AppConfig;
  db: Db;
  driver: DbDriver | 'unknown';
  startedAt: number;
  /** 邀请二维码/链接使用的机器人用户名与前端地址 */
  inviteEnv: { botUsername: string; webappUrl: string };
  /** V1.0 M4-B19：进程内真实请求滑窗统计（P95 / 5xx） */
  metrics: RequestMetrics;
  /** PostgreSQL 连接池状态快照；PGlite 或注入 db 时为 null */
  poolInfo: (() => { totalCount: number; idleCount: number; waitingCount: number }) | null;
}

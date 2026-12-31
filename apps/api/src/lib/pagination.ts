import { AppError } from '../errors';

/** 游标分页：按 (created_at DESC, id DESC) 的稳定键，避免并发插入导致 offset 翻页漂移。 */
export interface Cursor {
  createdAt: Date;
  id: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeCursor(row: { createdAt: Date; id: string }): string {
  return Buffer.from(JSON.stringify({ t: row.createdAt.toISOString(), id: row.id }), 'utf8').toString(
    'base64url',
  );
}

export function decodeCursor(raw: string): Cursor {
  try {
    const decoded = Buffer.from(raw, 'base64url').toString('utf8');
    const parsed = JSON.parse(decoded) as { t?: unknown; id?: unknown };
    if (typeof parsed?.t !== 'string' || typeof parsed?.id !== 'string') throw new Error('shape');
    const createdAt = new Date(parsed.t);
    if (Number.isNaN(createdAt.getTime()) || !UUID_RE.test(parsed.id)) throw new Error('value');
    return { createdAt, id: parsed.id };
  } catch {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid cursor');
  }
}

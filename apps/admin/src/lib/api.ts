import { ERROR_CODES, type ApiErrorBody } from '@hash-play/shared-types';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string | null;
  readonly retryAfterSeconds: number | null;

  constructor(
    status: number,
    code: string,
    message?: string,
    requestId: string | null = null,
    retryAfterSeconds: number | null = null,
  ) {
    super(message ?? code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

import { API_PATHS } from '@hash-play/shared-types';

/** 替换路径里的 :id 占位符并做 URL 编码 */
export function adminUserPath(id: string): string {
  return API_PATHS.adminUser.replace(':id', encodeURIComponent(id));
}

export function adminUserStatusPath(id: string): string {
  return API_PATHS.adminUserStatus.replace(':id', encodeURIComponent(id));
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RequestOptions {
  method?: HttpMethod;
  body?: unknown;
  token?: string | null;
  signal?: AbortSignal;
}

function fallbackCodeForStatus(status: number): string {
  switch (status) {
    case 400:
      return ERROR_CODES.BAD_REQUEST;
    case 401:
      return ERROR_CODES.UNAUTHORIZED;
    case 403:
      return ERROR_CODES.ADMIN_FORBIDDEN;
    case 404:
      return ERROR_CODES.NOT_FOUND;
    case 413:
      return ERROR_CODES.PAYLOAD_TOO_LARGE;
    case 429:
      return ERROR_CODES.RATE_LIMITED;
    default:
      return status >= 500 ? ERROR_CODES.INTERNAL_ERROR : 'UNKNOWN';
  }
}

/** 管理后台统一 API 客户端：相对路径 /api/admin/*；token 只放 Authorization 头，不写日志 */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, token, signal } = options;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
      credentials: 'same-origin',
    });
  } catch (error) {
    if ((error as { name?: string } | null)?.name === 'AbortError') throw error;
    throw new ApiError(0, 'NETWORK_ERROR', 'Network request failed');
  }

  if (!res.ok) {
    let code = fallbackCodeForStatus(res.status);
    let message = res.statusText || code;
    let requestId: string | null = null;
    try {
      const data = (await res.json()) as Partial<ApiErrorBody>;
      if (data && typeof data.code === 'string' && data.code) code = data.code;
      if (data && typeof data.message === 'string') message = data.message;
      if (data && typeof data.requestId === 'string') requestId = data.requestId;
    } catch {
      /* 非 JSON 错误响应 */
    }
    const retryAfterRaw = res.headers?.get?.('retry-after');
    const retryAfter = retryAfterRaw !== null && retryAfterRaw !== undefined ? Number(retryAfterRaw) : null;
    throw new ApiError(
      res.status,
      code,
      message,
      requestId,
      retryAfter !== null && Number.isFinite(retryAfter) ? retryAfter : null,
    );
  }

  if (res.status === 204) return undefined as T;
  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiError(res.status, 'UNKNOWN', 'Malformed response body');
  }
}

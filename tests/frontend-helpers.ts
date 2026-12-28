import { vi } from 'vitest';

export interface FetchCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  /** JSON 解析后的请求体（若可解析），否则为原始字符串或 undefined */
  body: unknown;
  rawBody: string | undefined;
}

export type FetchHandler = (call: FetchCall) => Response | Promise<Response> | undefined;

/**
 * 前端组件测试用 fetch mock：记录每次请求（URL / 方法 / 头 / 请求体），
 * 并交给 handler 返回真实 Response，便于断言 token 只出现在 Authorization 头、请求体符合契约。
 */
export function installFetch(handler: FetchHandler): FetchCall[] {
  const calls: FetchCall[] = [];
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const headerBag = new Headers(init?.headers as HeadersInit | undefined);
    const headers: Record<string, string> = {};
    headerBag.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    const rawBody = typeof init?.body === 'string' ? init.body : undefined;
    let body: unknown;
    if (rawBody !== undefined) {
      try {
        body = JSON.parse(rawBody);
      } catch {
        body = rawBody;
      }
    }
    const call: FetchCall = { url, method, headers, body, rawBody };
    calls.push(call);
    const res = await handler(call);
    if (!res) throw new Error(`Unexpected fetch in test: ${method} ${url}`);
    return res;
  });
  vi.stubGlobal('fetch', mock);
  return calls;
}

export function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

export function errorResponse(status: number, code: string, requestId = 'req-test'): Response {
  return jsonResponse({ code, message: code, requestId }, status);
}

export function noContentResponse(): Response {
  return new Response(null, { status: 204 });
}

export function lastCallTo(calls: FetchCall[], pathPrefix: string, method?: string): FetchCall | undefined {
  return [...calls]
    .reverse()
    .find(
      (call) =>
        (call.url === pathPrefix || call.url.startsWith(`${pathPrefix}?`)) &&
        (!method || call.method === method),
    );
}

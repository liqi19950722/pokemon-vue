import { vi } from 'vitest'
import { API_BASE } from '@/lib/pokeapi/http'

export interface StubResponse {
  ok: boolean
  status: number
  headers: { get: (key: string) => string | null }
  json: () => Promise<unknown>
  text: () => Promise<string>
}

export function jsonResponse(data: unknown): StubResponse {
  return {
    ok: true,
    status: 200,
    headers: { get: () => 'application/json; charset=utf-8' },
    json: async () => data,
    text: async () => JSON.stringify(data),
  }
}

export function htmlResponse(): StubResponse {
  const body = '<!DOCTYPE html>\n<html>\n<body>Sign in</body>\n</html>'
  return {
    ok: true,
    status: 200,
    headers: { get: () => 'text/html; charset=utf-8' },
    json: async () => {
      throw new SyntaxError('Unexpected token < in JSON')
    },
    text: async () => body,
  }
}

export function errorResponse(status: number): StubResponse {
  return {
    ok: false,
    status,
    headers: { get: () => null },
    json: async () => ({}),
    text: async () => '',
  }
}

export interface ApiFetchMock {
  fn: ReturnType<typeof vi.fn>
  /** 去前缀后的请求路径集合（含 query），供断言 */
  calls: string[]
}

/**
 * 路由回放：path → 响应体。fail(path) 可注入指定路径的响应（503/HTML/网络 reject），
 * 用于同步失败率、拦截页、续跑场景。
 */
export function makeApiFetchMock(
  routes: Record<string, unknown>,
  fail?: (path: string) => StubResponse | 'reject' | null,
): ApiFetchMock {
  const calls: string[] = []
  const fn = vi.fn<(input: unknown) => Promise<StubResponse>>(async (input: unknown) => {
    const url = String(input)
    const path = url.startsWith(API_BASE) ? url.slice(API_BASE.length) : url
    calls.push(path)
    const injected = fail?.(path)
    if (injected === 'reject') throw new TypeError('Failed to fetch')
    if (injected) return injected
    const body = routes[path]
    if (body === undefined) return errorResponse(404)
    return jsonResponse(body)
  })
  return { fn, calls }
}

export function stubFetch(mock: ApiFetchMock) {
  vi.stubGlobal('fetch', mock.fn)
  return mock.fn
}

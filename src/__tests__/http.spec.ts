import { afterEach, describe, expect, it, vi } from 'vitest'

import { ApiError, getJson, hasInflight, pool, withRetry } from '@/lib/pokeapi/http'
import {
  errorResponse,
  htmlResponse,
  jsonResponse,
  makeApiFetchMock,
  type StubResponse,
} from './fixtures/apiFetch'

const originalFetch = globalThis.fetch

afterEach(() => {
  // 只还原 fetch：vi.unstubAllGlobals 会把 setup.ts 注入的 matchMedia/ResizeObserver
  // stub 一并清掉（同一文件环境），后续挂载 PrimeVue 组件即抛（同 SpeedLineView.spec 教训）
  vi.stubGlobal('fetch', originalFetch)
})

describe('getJson 响应守卫', () => {
  it('content-type 为 HTML 的 200 拦截页按 parse 类错误抛出，且不重试', async () => {
    const mock = makeApiFetchMock({}, (path) =>
      path === '/html-page' ? htmlResponse() : errorResponse(404),
    )
    vi.stubGlobal('fetch', mock.fn)

    const err = await getJson('/html-page', { retries: 2, baseMs: 0 }).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).kind).toBe('parse')
    expect((err as ApiError).message).toContain('可能被代理拦截')
    expect(mock.calls.filter((c) => c === '/html-page')).toHaveLength(1)
  })

  it('content-type 缺失（null headers）同样挡下', async () => {
    const bare: StubResponse = {
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({}),
      text: async () => '',
    }
    vi.stubGlobal('fetch', vi.fn(async () => bare))

    const err = await getJson('/no-ctype', { retries: 0 }).catch((e) => e)
    expect((err as ApiError).kind).toBe('parse')
  })

  it('200 + application/json 正常返回', async () => {
    const mock = makeApiFetchMock({ '/ok': { hello: '世界' } })
    vi.stubGlobal('fetch', mock.fn)
    await expect(getJson<{ hello: string }>('/ok')).resolves.toEqual({ hello: '世界' })
  })
})

describe('getJson 重试策略', () => {
  it('5xx 重试到上限后抛出，共 attempts = 1 + retries 次请求', async () => {
    const mock = makeApiFetchMock({}, (path) =>
      path === '/flaky' ? errorResponse(503) : errorResponse(404),
    )
    vi.stubGlobal('fetch', mock.fn)

    const err = await getJson('/flaky', { retries: 2, baseMs: 0 }).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).kind).toBe('http')
    expect((err as ApiError).status).toBe(503)
    expect(mock.calls.filter((c) => c === '/flaky')).toHaveLength(3)
  })

  it('429 退避后成功', async () => {
    let first = true
    const mock = makeApiFetchMock({ '/rate-limited': { ok: 1 } }, (path) => {
      if (path === '/rate-limited' && first) {
        first = false
        return errorResponse(429)
      }
      return null
    })
    vi.stubGlobal('fetch', mock.fn)

    await expect(getJson('/rate-limited', { baseMs: 0 })).resolves.toEqual({ ok: 1 })
    expect(mock.calls.filter((c) => c === '/rate-limited')).toHaveLength(2)
  })

  it('4xx（非 429）不浪费重试，一次即弃', async () => {
    const mock = makeApiFetchMock({}, () => errorResponse(404))
    vi.stubGlobal('fetch', mock.fn)

    const err = await getJson('/missing', { retries: 2, baseMs: 0 }).catch((e) => e)
    expect((err as ApiError).status).toBe(404)
    expect(mock.calls).toHaveLength(1)
  })

  it('网络 reject 包装为 network 类 ApiError 并重试', async () => {
    let first = true
    const mock = makeApiFetchMock({ '/net': { v: 2 } }, (path) => {
      if (path === '/net' && first) {
        first = false
        return 'reject'
      }
      return null
    })
    vi.stubGlobal('fetch', mock.fn)

    await expect(getJson('/net', { baseMs: 0 })).resolves.toEqual({ v: 2 })
    expect(mock.calls.filter((c) => c === '/net')).toHaveLength(2)

    // 持续 reject → 最终错误是 ApiError(network)，不是裸 TypeError
    const dead = makeApiFetchMock({}, () => 'reject')
    vi.stubGlobal('fetch', dead.fn)
    const err = await getJson('/dead', { retries: 1, baseMs: 0 }).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).kind).toBe('network')
  })

  it('json() 抛 SyntaxError 时包装为 parse 类而非冒泡裸错误', async () => {
    const broken: StubResponse = {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => {
        throw new SyntaxError('Unexpected end of JSON input')
      },
      text: async () => '',
    }
    vi.stubGlobal('fetch', vi.fn(async () => broken))

    const err = await getJson('/truncated', { retries: 0 }).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).kind).toBe('parse')
  })
})

describe('getJson 并发去重与中止', () => {
  it('同一 URL 的并发请求合并为一次 fetch', async () => {
    let release: (r: StubResponse) => void = () => {}
    const fn = vi.fn<() => Promise<StubResponse>>(
      () => new Promise<StubResponse>((resolve) => (release = () => resolve(jsonResponse({ n: 1 })))),
    )
    vi.stubGlobal('fetch', fn)

    const a = getJson('/dedup')
    const b = getJson('/dedup')
    expect(hasInflight('/dedup')).toBe(true)
    release(jsonResponse({ n: 1 }))
    const [ra, rb] = await Promise.all([a, b])
    expect(ra).toEqual({ n: 1 })
    expect(rb).toBe(ra) // 同一 promise，不是两次解析
    expect(fn).toHaveBeenCalledTimes(1)
    expect(hasInflight('/dedup')).toBe(false)
  })

  it('外部 signal 中止：in-flight fetch 收到 abort，promise 以 AbortError 拒绝', async () => {
    const controller = new AbortController()
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init?: { signal?: AbortSignal }) =>
          new Promise<StubResponse>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const e = new Error('Aborted')
              e.name = 'AbortError'
              reject(e)
            })
          }),
      ),
    )

    const p = getJson('/slow-abort', { signal: controller.signal, retries: 2, baseMs: 0 })
    controller.abort()
    const err = await p.catch((e) => e)
    expect((err as Error).name).toBe('AbortError')
    // AbortError 不进重试队列（isRetryable=false），且任务从 inflight 清掉
    expect(hasInflight('/slow-abort')).toBe(false)
  })

  it('超时以 network 类 ApiError 呈现（stub 尊重 inner signal）', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init?: { signal?: AbortSignal }) =>
          new Promise<StubResponse>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const e = new Error('timeout aborted')
              e.name = 'AbortError'
              reject(e)
            })
          }),
      ),
    )

    const err = await getJson('/timeout', { timeoutMs: 10, retries: 0 }).catch((e) => e)
    // 外层 signal 未中止 → fetchJsonOnce 包装成 ApiError
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).kind).toBe('network')
  })
})

describe('withRetry', () => {
  it('不可重试错误立即上抛；可重试错误按次数退避后成功', async () => {
    const fatal = new ApiError('fatal', 'u', 400, 'http')
    await expect(withRetry(() => Promise.reject(fatal), { retries: 3, baseMs: 0 })).rejects.toBe(
      fatal,
    )

    let calls = 0
    const out = await withRetry(
      async () => {
        calls++
        if (calls < 3) throw new TypeError('Failed to fetch')
        return 'done'
      },
      { retries: 2, baseMs: 0 },
    )
    expect(out).toBe('done')
    expect(calls).toBe(3)
  })
})

describe('pool 并发池', () => {
  it('限制并发宽度、失败隔离、结果齐全', async () => {
    let active = 0
    let maxActive = 0
    const items = Array.from({ length: 12 }, (_, i) => i)
    const r = await pool(items, 3, async (i) => {
      active++
      maxActive = Math.max(maxActive, active)
      await new Promise((res) => setTimeout(res, 1))
      active--
      if (i === 5) throw new Error(`boom ${i}`)
      return i * 10
    })
    expect(maxActive).toBeLessThanOrEqual(3)
    expect(r.failed).toHaveLength(1)
    expect(r.failed[0]?.item).toBe(5)
    expect(r.ok.sort((a, b) => a - b)).toHaveLength(11)
    expect(r.ok).not.toContain(50)
  })

  it('limit 大于任务数时不空转；空数组直接返回', async () => {
    const r = await pool([1, 2], 8, async (x) => x)
    expect(r.ok).toEqual([1, 2])
    const empty = await pool([], 4, async (x: number) => x)
    expect(empty.ok).toEqual([])
    expect(empty.failed).toEqual([])
  })
})

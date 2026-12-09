export const API_BASE = import.meta.env.VITE_POKEAPI_BASE ?? 'https://pokeapi.co/api/v2'

export type ApiErrorKind = 'http' | 'network' | 'parse' | 'timeout'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly url: string,
    readonly status: number,
    readonly kind: ApiErrorKind,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export interface HttpOptions {
  signal?: AbortSignal
  timeoutMs?: number
  /** 重试次数（不含首次），默认 2 */
  retries?: number
  /** 退避基数毫秒，默认 600 */
  baseMs?: number
  /** 注入时钟（测试用） */
  now?: () => number
}

// 同一 URL 的并发请求合并：store 级的 inflight 去重粒度不够，
// 同步编排里多个阶段可能碰同一端点。
const inflight = new Map<string, Promise<unknown>>()

function isRetryable(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.kind === 'network' || err.kind === 'timeout' || err.status === 429 || err.status >= 500
  }
  return err instanceof Error && err.name === 'AbortError' ? false : true
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: { retries?: number; baseMs?: number; signal?: AbortSignal } = {},
): Promise<T> {
  const retries = opts.retries ?? 2
  const baseMs = opts.baseMs ?? 600
  let lastErr: unknown
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (opts.signal?.aborted) throw new Error('同步已中止')
    try {
      return await fn()
    } catch (err) {
      lastErr = err
      if (attempt === retries || !isRetryable(err)) throw err
      // 指数退避 + 抖动，避免整批失败后同刻齐发
      const delay = baseMs * 2 ** attempt * (0.5 + Math.random())
      await sleep(delay)
    }
  }
  throw lastErr
}

async function fetchJsonOnce<T>(url: string, opts: HttpOptions): Promise<T> {
  const timeoutMs = opts.timeoutMs ?? 20_000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onOuterAbort = () => controller.abort()
  opts.signal?.addEventListener('abort', onOuterAbort)

  let res: Response
  try {
    res = await fetch(url, { signal: controller.signal })
  } catch (err) {
    if (opts.signal?.aborted) throw err
    const reason = err instanceof Error ? err.message : String(err)
    throw new ApiError(`请求 ${url} 失败：${reason}`, url, 0, 'network')
  } finally {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onOuterAbort)
  }

  if (!res.ok) {
    throw new ApiError(`请求 ${url} 失败：HTTP ${res.status}`, url, res.status, 'http')
  }
  // 200 但正文是 HTML（Cloudflare 挑战页/认证门户/代理拦截）必须在这里挡掉，
  // 否则 json() 抛裸 SyntaxError，且脏内容可能被当成有效响应写库。
  const contentType = res.headers?.get?.('content-type') ?? ''
  if (!contentType.includes('application/json')) {
    throw new ApiError(
      `请求 ${url} 返回非 JSON 内容（content-type: ${contentType || '未知'}，可能被代理拦截）`,
      url,
      res.status,
      'parse',
    )
  }
  try {
    return (await res.json()) as T
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    throw new ApiError(`解析 ${url} 失败：${reason}`, url, res.status, 'parse')
  }
}

/** 唯一取数入口：path 以 / 开头（拼 API_BASE）或完整 URL */
export function getJson<T>(path: string, opts: HttpOptions = {}): Promise<T> {
  const url = path.startsWith('http') ? path : `${API_BASE}${path}`
  const existing = inflight.get(url)
  if (existing) return existing as Promise<T>

  const task = withRetry(() => fetchJsonOnce<T>(url, opts), {
    retries: opts.retries,
    baseMs: opts.baseMs,
    signal: opts.signal,
  }).finally(() => inflight.delete(url))
  inflight.set(url, task)
  return task
}

/** 探测当前是否有该 URL 的进行中请求（测试与调试用） */
export function hasInflight(path: string): boolean {
  const url = path.startsWith('http') ? path : `${API_BASE}${path}`
  return inflight.has(url)
}

export interface PoolFailure<R> {
  item: R
  error: unknown
}

export interface PoolResult<T, R> {
  ok: T[]
  failed: PoolFailure<R>[]
}

/**
 * 手写并发池（项目零运行时依赖风格）：单条失败不中断整体，
 * 失败收集进 failed，由调用方决定降级语义。
 */
export async function pool<In, Out>(
  items: readonly In[],
  limit: number,
  worker: (item: In, index: number) => Promise<Out>,
): Promise<PoolResult<Out, In>> {
  const ok: Out[] = []
  const failed: PoolFailure<In>[] = []
  let cursor = 0
  const width = Math.max(1, Math.min(limit, items.length))
  const runners = Array.from({ length: width }, async () => {
    for (;;) {
      const index = cursor++
      if (index >= items.length) return
      const item = items[index] as In
      try {
        ok.push(await worker(item, index))
      } catch (error) {
        failed.push({ item, error })
      }
    }
  })
  await Promise.all(runners)
  return { ok, failed }
}

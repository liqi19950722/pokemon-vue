import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

// 网络编排本身由 sync.spec.ts 用 fetch 桩打全链路；本文件只测同步页 store
// 对 ensurePokemonSync 结果/失败/中止的状态机反应，直接 mock 同步层。
vi.mock('@/lib/pokeapi/sync', () => ({
  ensurePokemonSync: vi.fn<(opts?: SyncOptions) => Promise<SyncReport>>(),
  abortSync: vi.fn<() => void>(),
  SyncIncompleteError: class extends Error {
    constructor(message: string, readonly failedIds: number[]) {
      super(message)
      this.name = 'SyncIncompleteError'
    }
  },
}))

import type { SyncOptions, SyncReport } from '@/lib/pokeapi/sync'
import { abortSync, ensurePokemonSync } from '@/lib/pokeapi/sync'
import { db } from '@/db/schema'
import { useSyncStore } from '@/stores/sync'
import {
  fromCacheReport,
  markSpeedSynced,
  seedSpeedDb,
  syncedReport,
  T0,
} from './fixtures/speedSeed'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  vi.mocked(ensurePokemonSync).mockReset().mockResolvedValue(fromCacheReport)
  vi.mocked(abortSync).mockReset()
})

describe('useSyncStore 编排状态机', () => {
  it('start 成功：done + progress 复位 + stats 刷新', async () => {
    vi.mocked(ensurePokemonSync).mockImplementation(async (opts) => {
      opts?.onProgress?.({ phase: 'pokemon', done: 3, total: 5, startedAt: T0 })
      await seedSpeedDb()
      return syncedReport
    })
    const store = useSyncStore()

    await store.start()

    expect(store.status).toBe('done')
    expect(store.progress).toBeNull()
    expect(store.errorMessage).toBe('')
    expect(store.rowStats.pokemon).toBe(5)
    expect(store.hasData).toBe(true)
  })

  it('start 失败：error + 展示文案，进度清空', async () => {
    vi.mocked(ensurePokemonSync).mockRejectedValue(
      new Error('上游宝可梦列表为空（响应可能被拦截）'),
    )
    const store = useSyncStore()

    await store.start()

    expect(store.status).toBe('error')
    expect(store.errorMessage).toContain('响应可能被拦截')
    expect(store.progress).toBeNull()
  })

  it('force=true 透传给同步层', async () => {
    const store = useSyncStore()

    await store.start(true)

    expect(vi.mocked(ensurePokemonSync).mock.calls[0]?.[0]).toMatchObject({ force: true })
  })

  it('中止（AbortError）不算失败：空库回 idle，有存量回 done', async () => {
    vi.mocked(ensurePokemonSync).mockRejectedValue(new DOMException('aborted', 'AbortError'))
    const store = useSyncStore()

    await store.start()
    expect(store.status).toBe('idle')
    expect(store.errorMessage).toBe('')

    await seedSpeedDb()
    await store.refreshStats()
    await store.start()
    expect(store.status).toBe('done')
  })

  it('并发 start 共享同一个 inflight，不发两份请求集', async () => {
    let release: () => void = () => {}
    vi.mocked(ensurePokemonSync).mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve(fromCacheReport)
        }),
    )
    const store = useSyncStore()

    const both = Promise.all([store.start(), store.start()])
    await vi.waitFor(() => expect(ensurePokemonSync).toHaveBeenCalledTimes(1))
    release()
    await both

    expect(ensurePokemonSync).toHaveBeenCalledTimes(1)
  })

  it('abort 动作直通同步层的 abortSync', () => {
    const store = useSyncStore()
    store.abort()
    expect(abortSync).toHaveBeenCalledTimes(1)
  })

  it('refreshStats 汇总各表行数与最近同步时间', async () => {
    await seedSpeedDb()
    await markSpeedSynced(T0)
    await db.natures.put({
      id: 1,
      identifier: 'hardy',
      nameZh: '勤奋',
      increasedStat: null,
      decreasedStat: null,
      syncedAt: T0,
    })
    const store = useSyncStore()

    await store.refreshStats()

    expect(store.rowStats).toEqual({ pokemon: 5, species: 0, moves: 0, items: 0, nature: 1 })
    expect(store.lastSyncAt).toBe(T0)
  })

  it('clearData 整库删除并把状态、统计、水位线全部复位', async () => {
    await seedSpeedDb()
    await markSpeedSynced(T0)
    const store = useSyncStore()
    await store.refreshStats()
    expect(store.hasData).toBe(true)

    await store.clearData()

    expect(await db.pokemon.count()).toBe(0)
    expect(await db.meta.count()).toBe(0)
    expect(store.status).toBe('idle')
    expect(store.rowStats.pokemon).toBe(0)
    expect(store.lastSyncAt).toBeNull()
    expect(store.hasData).toBe(false)
  })
})

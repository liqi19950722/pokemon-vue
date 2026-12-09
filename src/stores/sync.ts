import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

import { db } from '@/db/schema'
import { readSyncMeta, resetLocalDatabase } from '@/db/queries'
import { abortSync, ensurePokemonSync, type SyncProgress } from '@/lib/pokeapi/sync'

export type SyncStatus = 'idle' | 'syncing' | 'done' | 'error'

export interface SyncRowStats {
  pokemon: number
  species: number
  moves: number
  items: number
  nature: number
}

const emptyStats: SyncRowStats = { pokemon: 0, species: 0, moves: 0, items: 0, nature: 0 }

/** 同步编排唯一入口：只有同步页调它，速度线页纯读库 */
export const useSyncStore = defineStore('sync', () => {
  const status = ref<SyncStatus>('idle')
  const progress = ref<SyncProgress | null>(null)
  const errorMessage = ref('')
  const lastSyncAt = ref<number | null>(null)
  const rowStats = ref<SyncRowStats>({ ...emptyStats })
  const hasData = computed(() => rowStats.value.pokemon > 0)

  let inflight: Promise<void> | null = null

  async function refreshStats(): Promise<void> {
    const [pokemon, species, moves, items, nature, meta] = await Promise.all([
      db.pokemon.count(),
      db.species.count(),
      db.moves.count(),
      db.items.count(),
      db.natures.count(),
      readSyncMeta().catch(() => undefined),
    ])
    rowStats.value = { pokemon, species, moves, items, nature }
    lastSyncAt.value = meta?.completedAt ?? null
  }

  async function runStart(force: boolean): Promise<void> {
    status.value = 'syncing'
    errorMessage.value = ''
    progress.value = null
    try {
      await ensurePokemonSync({ force, onProgress: (p) => (progress.value = p) })
      status.value = 'done'
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        // 「稍后再说」：不算失败，回到待同步状态
        status.value = hasData.value ? 'done' : 'idle'
      } else {
        errorMessage.value = err instanceof Error ? err.message : String(err)
        status.value = 'error'
      }
    } finally {
      progress.value = null
      await refreshStats().catch(() => {})
    }
  }

  /** 连点只共享同一次同步，不发两份请求集。
   *  status 已离开 syncing 时 inflight 只剩收尾（刷 stats），此时新点击必须真的重开一轮，
   *  否则错误卡上的「重试」会撞进上一轮的尾巴被静默吞掉。 */
  function start(force = false): Promise<void> {
    if (inflight && status.value === 'syncing') return inflight
    inflight = runStart(force).finally(() => {
      inflight = null
    })
    return inflight
  }

  function abort(): void {
    abortSync()
  }

  async function clearData(): Promise<void> {
    await resetLocalDatabase()
    status.value = 'idle'
    progress.value = null
    errorMessage.value = ''
    lastSyncAt.value = null
    rowStats.value = { ...emptyStats }
  }

  return {
    status,
    progress,
    errorMessage,
    lastSyncAt,
    rowStats,
    hasData,
    refreshStats,
    start,
    abort,
    clearData,
  }
})

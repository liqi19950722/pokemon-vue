import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

import { readPokemonRows } from '@/db/queries'
import type { PokemonRow } from '@/db/schema'
import { speedlineVisibleRows } from '@/lib/pokedex/formCategories'
import { toSpeedEntry } from '@/lib/speed/mapper'
import { DEFAULT_NATURES, NATURE_RANK, createDefaultConfig } from '@/lib/speed/config'
import { DEFAULT_STATUS, evForNature, finalSpeed } from '@/lib/speed/stats'
import type { Nature, PokemonSpeedConfig, SpeedEntry, SpeedRowItem } from '@/lib/speed/types'

// 网络同步已整体挪到同步页（stores/sync.ts），这里只读本地 IndexedDB
export type LoadStatus = 'idle' | 'loading' | 'ready' | 'empty'

// 一次性回收旧 CSV 通路的 localStorage 缓存（迁移后无人再读它，留着白占 5MB 配额）
localStorage.removeItem('speedline-entries-v1')

export const useSpeedLineStore = defineStore('speedline', () => {
  const status = ref<LoadStatus>('idle')
  const entries = ref<SpeedEntry[]>([])
  /** 规则过滤前的全量可见行缓存；allowedIds 变化时从这里重导出 entries，不再读库 */
  const allEntries = ref<SpeedEntry[]>([])
  const allowedIds = ref<Set<number> | null>(null)

  const natures = ref<Nature[]>([...DEFAULT_NATURES])
  const selected = ref<number[]>([])
  const configs = ref<Map<number, PokemonSpeedConfig>>(new Map())
  const generation = ref<number | null>(null)

  // 读取必须是纯函数：在 speedRows computed 里 materialize 一份配置会自激重算。
  // 未配置返回 undefined，默认值在调用点兜住。
  function configOf(pokemonId: number): PokemonSpeedConfig | undefined {
    return configs.value.get(pokemonId)
  }

  /** 只在用户事件里调用（面板点「确定」时），返回 map 里的可写代理。 */
  function ensureConfig(pokemonId: number): PokemonSpeedConfig {
    const existing = configs.value.get(pokemonId)
    if (existing) return existing
    const created = createDefaultConfig()
    configs.value.set(pokemonId, created)
    return created
  }

  function updateConfig(pokemonId: number, patch: Partial<Omit<PokemonSpeedConfig, 'natureOverride'>>): void {
    const config = ensureConfig(pokemonId)
    if (patch.item !== undefined) config.item = patch.item
    if (patch.stage !== undefined) config.stage = patch.stage
    if (patch.status) config.status = { ...config.status, ...patch.status }
  }

  /** 行努力值同款「键存在与否」约定：null 撤掉该档设置、回到档位默认 */
  function setRowEv(pokemonId: number, nature: Nature, ev: number | null): void {
    const config = ensureConfig(pokemonId)
    if (ev === null) delete config.evByNature[nature]
    else config.evByNature[nature] = ev
  }

  /**
   * 性格覆盖用「键存在与否」表达：传 null 是撤回覆盖、回到顶部铺档，
   * 而不是写一个 null 进去（那会让 `cfg.natureOverride` 的真值判断骗过人）。
   */
  function setNatureOverride(pokemonId: number, nature: Nature | null): void {
    const config = ensureConfig(pokemonId)
    if (nature === null) delete config.natureOverride
    else config.natureOverride = nature
  }

  function materialize(): void {
    const allow = allowedIds.value
    entries.value = allow ? allEntries.value.filter((e) => allow.has(e.pokemonId)) : allEntries.value.slice()
  }

  /** 冠军速度线用：null = 全国全量；传规则名单 id 收敛 */
  function setAllowedIds(ids: number[] | null): void {
    allowedIds.value = ids ? new Set(ids) : null
    if (status.value === 'ready' || status.value === 'empty') materialize()
  }

  async function load(): Promise<void> {
    status.value = 'loading'
    let rows: PokemonRow[]
    try {
      rows = await readPokemonRows()
    } catch {
      // 隐私模式/IndexedDB 不可用：等价空库，界面引导去同步页
      rows = []
    }
    // 速度线保留原始+地区+Mega（含原始回归）+点名形态，排除极巨化/纯外观
    allEntries.value = speedlineVisibleRows(rows).map(toSpeedEntry)
    materialize()
    status.value = allEntries.value.length > 0 ? 'ready' : 'empty'
  }

  function ensureLoaded(): Promise<void> {
    if (status.value === 'loading') return Promise.resolve()
    if (status.value === 'ready' && entries.value.length > 0) return Promise.resolve()
    return load()
  }

  const filtered = computed(() => {
    const picked = selected.value
    return entries.value.filter((entry) => {
      if (generation.value !== null && entry.generation !== generation.value) return false
      // 多选非空就是「只比这几只」：它比文字搜索更强，搜索词已经退化成下拉里的候选过滤。
      if (picked.length > 0 && !picked.includes(entry.pokemonId)) return false
      return true
    })
  })

  const visibleCount = computed(() => speedRows.value.length)

  /**
   * 铺档：一只宝可梦按「自己的性格覆盖，没有就按顶部勾选的性格集合」展开成 1..N 行。
   * 比较器要构成全序 —— 同一只现在会产生多行，只靠 speed/order 两档会留下并列，
   * 并列行的 tierStart 会随重排漂移，所以再补性格档位和 pokemonId 兜底。
   */
  const speedRows = computed<SpeedRowItem[]>(() => {
    const spread = natures.value
    const items: SpeedRowItem[] = []
    for (const entry of filtered.value) {
      const cfg = configOf(entry.pokemonId)
      const variants = cfg?.natureOverride ? [cfg.natureOverride] : spread
      for (const nature of variants) {
        // 每档独立努力值：设置值优先，未设置吃档位默认（0速 0、其余 32）
        const ev = evForNature(nature, cfg?.evByNature[nature])
        items.push({
          entry,
          nature,
          ev,
          speed: finalSpeed({
            baseSpeed: entry.baseSpeed,
            ev,
            nature,
            item: cfg?.item ?? 'none',
            status: cfg?.status ?? DEFAULT_STATUS,
            stage: cfg?.stage ?? 0,
          }),
          tierStart: false,
          rowKey: `${entry.pokemonId}#${nature}`,
        })
      }
    }

    items.sort(
      (a, b) =>
        b.speed - a.speed ||
        a.entry.order - b.entry.order ||
        NATURE_RANK[a.nature] - NATURE_RANK[b.nature] ||
        a.entry.pokemonId - b.entry.pokemonId,
    )

    let previous: number | null = null
    for (const item of items) {
      item.tierStart = previous === null || previous !== item.speed
      previous = item.speed
    }
    return items
  })

  function clearFilters(): void {
    generation.value = null
    selected.value = []
  }

  return {
    status,
    entries,
    allowedIds,
    natures,
    selected,
    configs,
    generation,
    configOf,
    updateConfig,
    setRowEv,
    setNatureOverride,
    setAllowedIds,
    visibleCount,
    speedRows,
    load,
    ensureLoaded,
    clearFilters,
  }
})

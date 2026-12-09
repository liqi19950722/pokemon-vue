import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

// 速度线 store 已是纯读库；同步编排由 sync.spec.ts（fetch 桩全链路）与
// sync.store.spec.ts（编排状态机）分别覆盖。这里只包一层真实现，
// 让个别用例能单独 mock 读库失败（隐私模式/IndexedDB 被禁）。
vi.mock('@/db/queries', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/db/queries')>()
  return {
    ...actual,
    readPokemonRows: vi.fn<typeof actual.readPokemonRows>(() => actual.readPokemonRows()),
  }
})

import { db } from '@/db/schema'
import { readPokemonRows } from '@/db/queries'
import { useSpeedLineStore } from '@/stores/speedline'
import { seedSpeedDb as seedDb } from './fixtures/speedSeed'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  // mockReset 会清掉包装层默认实现，每个用例显式指回真实 Dexie 读
  vi.mocked(readPokemonRows).mockReset().mockImplementation(() => db.pokemon.toArray())
})

describe('加载状态机（纯读本地库）', () => {
  it('库里有存量：ensureLoaded 直接进 ready 并映射 entries', async () => {
    await seedDb()
    const store = useSpeedLineStore()

    await store.ensureLoaded()

    expect(store.status).toBe('ready')
    expect(store.entries.map((e) => e.pokemonId)).toEqual([1, 3, 898, 10001, 10042])
    expect(store.entries.find((e) => e.pokemonId === 898)?.nameZh).toBe('雷吉艾勒奇')
  })

  it('空库进 empty：页面据此渲染去同步页的引导', async () => {
    const store = useSpeedLineStore()

    await store.ensureLoaded()

    expect(store.status).toBe('empty')
    expect(store.entries).toEqual([])
  })

  it('ready 之后 ensureLoaded 命中内存态，不再读库', async () => {
    await seedDb()
    const store = useSpeedLineStore()
    await store.ensureLoaded()
    expect(readPokemonRows).toHaveBeenCalledTimes(1)

    await store.ensureLoaded()
    expect(readPokemonRows).toHaveBeenCalledTimes(1)
  })

  it('读库异常（隐私模式/IndexedDB 被禁）等价空库', async () => {
    vi.mocked(readPokemonRows).mockRejectedValueOnce(new Error('IndexedDB blocked'))
    const store = useSpeedLineStore()

    await store.ensureLoaded()

    expect(store.status).toBe('empty')
    expect(store.entries).toEqual([])
  })

  it('load() 强制重读：外部清库后回到 empty，外部补种后回到 ready', async () => {
    await seedDb()
    const store = useSpeedLineStore()
    await store.ensureLoaded()

    await db.pokemon.clear()
    await store.load()
    expect(store.status).toBe('empty')
    expect(store.entries).toEqual([])

    await seedDb()
    await store.load()
    expect(store.status).toBe('ready')
    expect(store.entries).toHaveLength(5)
  })
})

describe('speedRows 派生', () => {
  beforeEach(async () => {
    await seedDb()
  })

  it('默认只铺满速一档：按最终速度降序并标记档位', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()

    expect(store.natures).toEqual(['neutral'])
    expect(store.speedRows.map((r) => r.speed)).toEqual([252, 202, 202, 132, 97])
    expect(store.speedRows.map((r) => r.tierStart)).toEqual([true, true, false, true, true])
    // 徽章的数据源搬到了行上：无修正时逐只努力值默认 32、性格取该行铺档值
    expect(store.speedRows.map((r) => r.ev)).toEqual([32, 32, 32, 32, 32])
    expect(store.speedRows.every((r) => r.nature === 'neutral')).toBe(true)
  })

  it('同档位内按 order 稳定排序', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()

    expect(store.speedRows[1]?.entry.pokemonId).toBe(10042)
    expect(store.speedRows[2]?.entry.pokemonId).toBe(10001)
  })

  it('dexNumber 随行透传：形态体指向基础物种编号', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()

    expect(store.entries.find((e) => e.pokemonId === 10042)?.dexNumber).toBe(142)
    expect(store.entries.find((e) => e.pokemonId === 10001)?.dexNumber).toBe(386)
    expect(store.entries.find((e) => e.pokemonId === 1)?.dexNumber).toBe(1)
  })

  it('极速 + 满速两档铺开后每只出现两行，档位标记正确', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()
    store.natures = ['boosted', 'neutral']

    expect(store.speedRows.map((r) => r.speed)).toEqual([
      277, 252, 222, 222, 202, 202, 145, 132, 106, 97,
    ])

    // 同一只宝可梦现在必然出现多次，v-for / scroller 的键必须是 rowKey 而不是 pokemonId
    const keys = store.speedRows.map((r) => r.rowKey)
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys).toContain('898#boosted')
    expect(keys).toContain('898#neutral')
  })

  it('三档全选得到 15 行', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()
    store.natures = ['boosted', 'neutral', 'hindered']

    expect(store.speedRows).toHaveLength(15)
    // 0速档未设置吃默认 0 努力：floor((base+20)*0.9) → 200→198、150→153、80→90、45→58
    expect(store.speedRows.map((r) => r.speed)).toEqual([
      277, 252, 222, 222, 202, 202, 198, 153, 153, 145, 132, 106, 97, 90, 58,
    ])
    expect(store.visibleCount).toBe(15)
  })

  it('铺档顺序反过来不影响结果：排序看数值不看勾选顺序', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()
    store.natures = ['neutral', 'boosted']

    expect(store.speedRows.map((r) => r.speed)).toEqual([
      277, 252, 222, 222, 202, 202, 145, 132, 106, 97,
    ])
  })

  it('单档改努力值：满速 200 种族 → 0 点努力值得到 220，且只动这一只', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()

    store.setRowEv(898, 'neutral', 0)

    expect(store.speedRows.find((r) => r.entry.pokemonId === 898)?.speed).toBe(220)
    expect(store.speedRows.find((r) => r.entry.pokemonId === 898)?.ev).toBe(0)
    expect(store.speedRows.map((r) => r.speed)).toEqual([220, 202, 202, 132, 97])
  })

  it('行独立性：setRowEv 只改本档，其余档吃各自默认；null 撤回', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()
    store.natures = ['boosted', 'neutral', 'hindered']
    store.setRowEv(898, 'boosted', 16)

    const rows = () => store.speedRows.filter((r) => r.entry.pokemonId === 898)
    expect(rows().map((r) => `${r.nature}:${r.ev}:${r.speed}`)).toEqual([
      'boosted:16:259',
      'neutral:32:252',
      'hindered:0:198',
    ])

    // 0速档不再是钉死 0：单独设置吃到自己的滑块值，别的档不动
    store.setRowEv(898, 'hindered', 16)
    expect(rows().map((r) => `${r.nature}:${r.ev}:${r.speed}`)).toEqual([
      'boosted:16:259',
      'neutral:32:252',
      'hindered:16:212',
    ])

    store.setRowEv(898, 'boosted', null)
    expect(store.configOf(898)?.evByNature).toEqual({ hindered: 16 })
    expect(rows().find((r) => r.nature === 'boosted')?.speed).toBe(277)
  })

  it('逐只性格覆盖让这只只出一行，且不被顶部铺档冲掉', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()

    store.setNatureOverride(898, 'neutral')
    store.natures = ['boosted', 'hindered']

    const regieleki = store.speedRows.filter((r) => r.entry.pokemonId === 898)
    expect(regieleki).toHaveLength(1)
    expect(regieleki[0]?.speed).toBe(252)
    // 其余成员照常铺成两档（0速档未设置吃默认 0 努力 → 153）
    expect(store.speedRows.filter((r) => r.entry.pokemonId === 10042).map((r) => r.speed)).toEqual([
      222, 153,
    ])
  })

  it('撤回性格覆盖后回到顶部铺档', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()

    store.setNatureOverride(898, 'hindered')
    expect(store.speedRows.filter((r) => r.entry.pokemonId === 898)).toHaveLength(1)

    store.setNatureOverride(898, null)
    expect(store.speedRows.filter((r) => r.entry.pokemonId === 898).map((r) => r.speed)).toEqual([
      252,
    ])
    expect(store.configOf(898)?.natureOverride).toBeUndefined()
  })

  it('道具 / 状态 / 能力变化按整数比重算最终速度', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()
    const speedOf898 = () => store.speedRows.find((r) => r.entry.pokemonId === 898)?.speed

    store.updateConfig(898, { item: 'choice_scarf' })
    // 378 高于其余全部（202/132/97），所以这只被挤到第一行
    expect(speedOf898()).toBe(378)
    expect(store.speedRows[0]?.entry.pokemonId).toBe(898)

    store.updateConfig(898, { item: 'none', status: { paralyzed: false, tailwind: true } })
    expect(speedOf898()).toBe(504)

    // 72 低于化石翼龙的 202，行位置下沉是重排的正常结果，断言只认这只自己
    store.updateConfig(898, { status: { paralyzed: false, tailwind: false }, stage: -5 })
    expect(speedOf898()).toBe(72)
    expect(store.speedRows.map((r) => r.speed)).toEqual([202, 202, 132, 97, 72])
  })

  it('配置只活在内存里：重读库也不丢逐只配置', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()
    store.setRowEv(898, 'neutral', 0)

    await store.load()
    expect(store.configOf(898)?.evByNature.neutral).toBe(0)
    // 旧 CSV 通路的 localStorage 缓存被一次性回收，不会再写回
    expect(localStorage.getItem('speedline-entries-v1')).toBeNull()
  })

  it('多选宝可梦：非空时只展示选中的几只（跨铺档变体）', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()

    store.selected = [898]
    expect(store.speedRows.map((r) => r.speed)).toEqual([252])

    store.natures = ['boosted', 'neutral']
    store.selected = [898, 10042]
    expect(store.speedRows.map((r) => r.speed)).toEqual([277, 252, 222, 202])

    store.selected = []
    expect(store.speedRows).toHaveLength(10)
  })

  it('多选与世代冲突时得到 0 行，但选中本身就算筛选条件', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()

    store.selected = [898]
    store.generation = 3

    expect(store.visibleCount).toBe(0)
  })

  it('逐只道具会把该行挤到别的档位（配置变更即重排）', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()

    store.updateConfig(898, { item: 'iron_ball' })

    // 252 × 0.5 = 126，掉到两只 150 种族（202）之后
    expect(store.speedRows.map((r) => r.speed)).toEqual([202, 202, 132, 126, 97])
    expect(store.speedRows.find((r) => r.entry.pokemonId === 898)?.tierStart).toBe(true)
  })

  it('按世代筛选，clearFilters 复位多选与世代', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()

    store.generation = 3
    expect(store.speedRows.map((r) => r.entry.pokemonId)).toEqual([10001])

    store.selected = [898]
    store.clearFilters()

    expect(store.selected).toEqual([])
    expect(store.generation).toBeNull()
    expect(store.visibleCount).toBe(5)
  })
})

describe('冠军规则收敛（allowedIds）', () => {
  it('ready 后切换名单即时重导出 entries，不再读库；null 还原全量', async () => {
    await seedDb()
    const store = useSpeedLineStore()
    await store.ensureLoaded()
    const reads = vi.mocked(readPokemonRows).mock.calls.length

    store.setAllowedIds([898, 10042])
    expect(store.entries.map((e) => e.pokemonId)).toEqual([898, 10042])

    store.setAllowedIds(null)
    expect(store.entries).toHaveLength(5)
    expect(vi.mocked(readPokemonRows)).toHaveBeenCalledTimes(reads)
  })

  it('load 之前设好名单：装载时按名单 materialize', async () => {
    await seedDb()
    const store = useSpeedLineStore()
    store.setAllowedIds([3])

    await store.load()
    expect(store.entries.map((e) => e.pokemonId)).toEqual([3])
    expect(store.status).toBe('ready')
  })

  it('名单全落空时 entries 为 0 但库不空仍是 ready（不误弹同步引导）', async () => {
    await seedDb()
    const store = useSpeedLineStore()
    store.setAllowedIds([99999])

    await store.load()
    expect(store.entries).toEqual([])
    expect(store.status).toBe('ready')
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { db, SCHEMA_VERSION, type PokemonRow } from '@/db/schema'
import { getItemRow, readSyncMeta, SYNC_LOCK_KEY, SYNC_META_KEY } from '@/db/queries'
import {
  ensureItemDetail,
  ensureItemDetails,
  ensureMoveDetails,
  ensurePokemonSync,
  SyncIncompleteError,
  SYNC_LOCK_TTL_MS,
  type SyncProgress,
} from '@/lib/pokeapi/sync'
import { apiRoutes, expectedPokemonIds } from './fixtures/pokeApi'
import { errorResponse, htmlResponse, makeApiFetchMock, stubFetch } from './fixtures/apiFetch'

const T0 = 1_700_000_000_000
const DAY = 24 * 60 * 60 * 1000
const MIN = 60 * 1000

const originalFetch = globalThis.fetch
const baseOpts = {
  now: () => T0,
  baseMs: 0,
  minExpectedPokemon: 1,
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.stubGlobal('fetch', originalFetch)
})

describe('ensurePokemonSync 全量首同步', () => {
  it('空库跑完六个阶段，各表落行、meta 置 completed', async () => {
    const api = makeApiFetchMock(apiRoutes())
    stubFetch(api)
    const phases: SyncProgress[] = []

    const report = await ensurePokemonSync({ ...baseOpts, onProgress: (p) => phases.push(p) })
    expect(report).toMatchObject({ fromCache: false, failed: 0 })

    // 阶段推进顺序（允许同阶段多次 emit，按首次出现断言）
    const order = [...new Set(phases.map((p) => p.phase))]
    expect(order).toEqual(['lists', 'dicts', 'species', 'chains', 'pokemon', 'finalize'])
    const last = phases[phases.length - 1]
    expect(last).toMatchObject({ phase: 'finalize', done: 1, total: 1 })

    expect(await db.pokemon.count()).toBe(5)
    expect((await db.pokemon.toArray()).map((r) => r.id).sort((a, b) => a - b)).toEqual(
      [...expectedPokemonIds].sort((a, b) => a - b),
    )

    // finalize 反范式化：中文名/世代来自 species，dex 号取物种 id
    const aerodactyl = await db.pokemon.get(10042)
    expect(aerodactyl).toMatchObject({
      nameZh: '化石翼龙',
      generation: 1,
      dexNumber: 142,
      formLabel: '超级',
      baseSpeed: 150,
    })
    const deoxys = await db.pokemon.get(10001)
    expect(deoxys).toMatchObject({ nameZh: '代欧奇希斯', generation: 3, formLabel: '攻击形态' })
    const bulbasaur = await db.pokemon.get(1)
    expect(bulbasaur).toMatchObject({ nameZh: '妙蛙种子', generation: 1, formLabel: null })
    expect(bulbasaur?.stats).toEqual({
      hp: 50,
      attack: 50,
      defense: 50,
      'special-attack': 50,
      'special-defense': 50,
      speed: 45,
    })

    // 招式图谱单独成表
    const moveRow = await db.pokemonMoves.get(1)
    expect(moveRow?.moveIds).toEqual([1, 71])

    // 字典表
    expect(await db.species.count()).toBe(5)
    // 字典只抓 type 列表里的 id（12/13）；10042 引用到的飞行系(3)不在列表内
    expect((await db.types.toArray()).map((t) => t.id).sort((a, b) => a - b)).toEqual([12, 13])
    expect((await db.types.get(12))?.nameZh).toBe('草')
    expect((await db.abilities.get(9))?.nameZh).toBe('静电')
    expect(await db.eggGroups.count()).toBe(2)
    expect(await db.evolutionChains.get(1)).toBeTruthy()
    expect(await db.natures.count()).toBe(3)
    expect((await db.natures.get(2))?.nameZh).toBe('大胆')
    expect((await db.natures.get(3))?.increasedStat).toBe('speed')
    expect((await db.natures.get(1))?.increasedStat).toBeNull()

    // moves/items 只英文预热，明细留待惰性补
    const pound = await db.moves.get(1)
    expect(pound).toMatchObject({ identifier: 'pound', nameZh: null, zhSyncedAt: null })
    expect(await db.items.count()).toBe(1)

    // meta 水位线 + 上游 count
    const meta = await readSyncMeta()
    expect(meta).toMatchObject({ completed: true, completedAt: T0, dataSchema: SCHEMA_VERSION })
    expect(meta?.totals).toMatchObject({ pokemon: 5, 'pokemon-species': 5, move: 3, item: 1, nature: 3 })

    // 锁用完即释放
    expect(await db.meta.get(SYNC_LOCK_KEY)).toBeUndefined()

    // 9 个 list 端点各恰一次
    expect(api.calls.filter((c) => c.includes('?limit=50000'))).toHaveLength(9)
  })
})

describe('ensurePokemonSync 秒开与互斥', () => {
  it('新鲜缓存（<30d）二次调用零网络', async () => {
    const api = makeApiFetchMock(apiRoutes())
    stubFetch(api)
    await ensurePokemonSync(baseOpts)
    const callsAfterFirst = api.calls.length

    const report = await ensurePokemonSync({ ...baseOpts, now: () => T0 + DAY })
    expect(report.fromCache).toBe(true)
    expect(api.calls).toHaveLength(callsAfterFirst)
  })

  it('老库无 natures：新鲜缓存也不短路，走 dicts 补性格且明细不重抓', async () => {
    const api = makeApiFetchMock(apiRoutes())
    stubFetch(api)
    await ensurePokemonSync(baseOpts)
    // 模拟 v7 之前同步过的库：meta completed 且新鲜，但性格表为空
    await db.natures.clear()

    const api2 = makeApiFetchMock(apiRoutes())
    stubFetch(api2)
    const report = await ensurePokemonSync({ ...baseOpts, now: () => T0 + DAY })
    expect(report.fromCache).toBe(false)
    expect(api2.calls).toContain('/nature/1')
    // 差集续跑：明细都在，不重抓
    expect(api2.calls).not.toContain('/pokemon/1')
    expect(await db.natures.count()).toBe(3)
  })

  it('他页持锁未过期时直接读库不发请求；僵尸锁照常吃下', async () => {
    // 活跃锁：60s 前上的锁 < 15min TTL → 短路
    await db.meta.put({ key: SYNC_LOCK_KEY, value: { at: T0 } })
    const api = makeApiFetchMock(apiRoutes())
    stubFetch(api)

    const held = await ensurePokemonSync({ ...baseOpts, now: () => T0 + MIN })
    expect(held.fromCache).toBe(true)
    expect(api.calls).toHaveLength(0)
    // 未持锁者不得误删他人锁
    expect(await db.meta.get(SYNC_LOCK_KEY)).toBeTruthy()

    // 僵尸锁（超过 TTL）→ 视为上个标签页崩溃，正常开同步
    await db.meta.put({ key: SYNC_LOCK_KEY, value: { at: T0 - SYNC_LOCK_TTL_MS - 1 } })
    const report = await ensurePokemonSync({ ...baseOpts, now: () => T0 + DAY })
    expect(report.fromCache).toBe(false)
    expect(await db.pokemon.count()).toBe(5)
    expect(await db.meta.get(SYNC_LOCK_KEY)).toBeUndefined()
  })

  it('force 跳过新鲜缓存，明细全量重抓（“重新拉取”语义）', async () => {
    const api = makeApiFetchMock(apiRoutes())
    stubFetch(api)
    await ensurePokemonSync(baseOpts)
    const firstCalls = api.calls.length

    const report = await ensurePokemonSync({ ...baseOpts, force: true })
    expect(report.fromCache).toBe(false)
    expect(api.calls.slice(firstCalls)).toContain('/pokemon/1')
    expect(await db.pokemon.count()).toBe(5)
    expect(await readSyncMeta()).toBeTruthy()
  })
})

describe('ensurePokemonSync 续跑与护栏', () => {
  it('单只持续 503 → 失败率护栏拒绝置 completed；二次调用只补差集', async () => {
    // 第一轮：/pokemon/898 持续 503（重试耗尽后计入 failed）
    const failing = makeApiFetchMock(apiRoutes(), (path) =>
      path === '/pokemon/898' ? errorResponse(503) : null,
    )
    stubFetch(failing)
    await expect(ensurePokemonSync(baseOpts)).rejects.toBeInstanceOf(SyncIncompleteError)

    // 已成功的部分都落了盘，但 meta 未 completed，锁已释放
    expect(await db.pokemon.count()).toBe(4)
    expect(await readSyncMeta()).toBeUndefined()
    expect(await db.meta.get(SYNC_LOCK_KEY)).toBeUndefined()

    // 第二轮：无故障，只补缺失
    const resuming = makeApiFetchMock(apiRoutes())
    stubFetch(resuming)
    const report = await ensurePokemonSync(baseOpts)
    expect(report.fromCache).toBe(false)

    expect(resuming.calls).toContain('/pokemon/898')
    expect(resuming.calls).not.toContain('/pokemon/1')
    expect(resuming.calls).not.toContain('/pokemon-species/142')
    // type/egg-group/nature 字典每次都刷（克制关系可能被上游调整）
    expect(resuming.calls).toContain('/type/12')
    expect(resuming.calls).toContain('/egg-group/1')
    expect(resuming.calls).toContain('/nature/2')

    expect(await db.pokemon.count()).toBe(5)
    expect((await db.pokemon.get(898))?.nameZh).toBe('雷吉艾勒奇')
    expect((await readSyncMeta())?.completed).toBe(true)
  })

  it('全部端点返回 200 HTML 拦截页：列表阶段即失败，库内零污染', async () => {
    const api = makeApiFetchMock({}, () => htmlResponse())
    stubFetch(api)
    await expect(ensurePokemonSync(baseOpts)).rejects.toThrow('列表端点拉取失败')
    expect(await db.pokemon.count()).toBe(0)
    // parse 类错误不可重试：9 个 list 端点各恰一次
    expect(api.calls).toHaveLength(9)
  })

  it('行数低于默认 minExpectedPokemon 护栏：数据落盘但不算成功', async () => {
    stubFetch(makeApiFetchMock(apiRoutes()))
    await expect(
      // 默认 500 条下限，fixture 只有 5 条
      ensurePokemonSync({ now: () => T0, baseMs: 0 }),
    ).rejects.toThrow(SyncIncompleteError)
    expect(await db.pokemon.count()).toBe(5)
    expect(await readSyncMeta()).toBeUndefined()
  })

  it('上游列表被拦成空集时拒绝开跑（防清库误删）', async () => {
    const emptyList = {
      ...apiRoutes(),
      '/pokemon?limit=50000': { count: 0, next: null, previous: null, results: [] },
    }
    stubFetch(makeApiFetchMock(emptyList))
    await expect(ensurePokemonSync(baseOpts)).rejects.toThrow('上游宝可梦列表为空')
  })

  it('上游删号自愈：本地存在但 list 已不含的行在 finalize 清掉', async () => {
    stubFetch(makeApiFetchMock(apiRoutes()))
    await ensurePokemonSync(baseOpts)

    const ghost: PokemonRow = {
      id: 9999,
      speciesId: 9999,
      dexNumber: 9999,
      identifier: 'ghost',
      nameZh: '幽灵',
      formLabel: null,
      generation: 1,
      order: 1,
      isDefault: true,
      baseSpeed: 10,
      stats: { hp: 1, attack: 1, defense: 1, 'special-attack': 1, 'special-defense': 1, speed: 10 },
      height: 1,
      weight: 1,
      typeIds: [],
      abilities: [],
      heldItemIds: [],
      formId: 9999,
      formIdentifier: null,
      syncedAt: T0,
    }
    await db.pokemon.put(ghost)
    // completed 且新鲜时 sync 会短路，用 force 真正走一遍 finalize
    await ensurePokemonSync({ ...baseOpts, force: true })
    expect(await db.pokemon.get(9999)).toBeUndefined()
    expect(await db.pokemon.count()).toBe(5)
  })

  it('meta.dataSchema 漂移 → 清库重建', async () => {
    stubFetch(makeApiFetchMock(apiRoutes()))
    await ensurePokemonSync(baseOpts)

    const row = await db.meta.get(SYNC_META_KEY)
    await db.meta.put({
      key: SYNC_META_KEY,
      value: { ...(row as unknown as { value: Record<string, unknown> }).value, dataSchema: 999 },
    })
    const first = await db.pokemon.get(1)
    await db.pokemon.put({ ...(first as PokemonRow), id: 777, nameZh: '旧语义脏行' })

    const api = makeApiFetchMock(apiRoutes())
    stubFetch(api)
    await ensurePokemonSync(baseOpts)
    // 整库 delete 后重建：脏行随库消失，明细全量重抓
    expect(await db.pokemon.get(777)).toBeUndefined()
    expect(api.calls).toContain('/pokemon/1')
    expect(await db.pokemon.count()).toBe(5)
  })
})

describe('惰性明细', () => {
  it('ensureMoveDetails 补中文后二次调用零请求', async () => {
    stubFetch(makeApiFetchMock(apiRoutes()))
    await ensurePokemonSync(baseOpts)

    const api = makeApiFetchMock(apiRoutes())
    stubFetch(api)
    await ensureMoveDetails([1])
    const pound = await db.moves.get(1)
    expect(pound).toMatchObject({ nameZh: '拍打', power: 40, zhSyncedAt: expect.any(Number) })
    expect(api.calls).toEqual(['/move/1'])

    await ensureMoveDetails([1])
    expect(api.calls).toHaveLength(1)
  })

  it('重复 identifier（roseli-berry 场景）不再触发唯一索引冲突，两条都入库', async () => {
    const base = apiRoutes()
    // 路由 key 从 apiRoutes() 拷贝而来（同一模板字符串常量），直接按后缀定位，避免字面量重复
    const listKey = Object.keys(base).find((k) => k.startsWith('/item?'))!
    const list = base[listKey] as typeof base[typeof listKey] & {
      count: number
      results: { name: string; url: string }[]
    }
    const first = list.results[0]!
    // 同 identifier、不同 id：roseli-berry 实况，旧 &identifier 唯一索引就是死在这种数据上
    // 注意拷贝而不是原地 push，否则会污染后续用例共用的 apiRoutes fixture
    const routes = {
      ...base,
      [listKey]: {
        ...list,
        count: list.count + 1,
        results: [...list.results, { ...first, url: first.url.replace(/\/\d+\/$/, '/12345/') }],
      },
    }
    stubFetch(makeApiFetchMock(routes))
    await ensurePokemonSync(baseOpts)
    expect(await db.items.count()).toBe(2)
  })

  it('ensureItemDetail 补道具中文名，已同步则短路', async () => {
    stubFetch(makeApiFetchMock(apiRoutes()))
    await ensurePokemonSync(baseOpts)

    const api = makeApiFetchMock(apiRoutes())
    stubFetch(api)
    await ensureItemDetail(234)
    expect((await getItemRow(234))?.nameZh).toBe('吃剩下的东西')
    // 明细是按上游 id 找行回填 pk 覆盖，不是又插一条（fixture 的 item list 只有 234 一条）
    expect(await db.items.count()).toBe(1)
    // 明细入库顺带补全分类实体（每类全局一次）
    expect(await db.itemCategories.count()).toBe(1)

    await ensureItemDetail(234)
    // 一次明细 + 一次分类
    expect(api.calls).toHaveLength(2)
  })

  it('ensureItemDetail 对缺 categoryIdentifier 的老明细行重抓补全', async () => {
    stubFetch(makeApiFetchMock(apiRoutes()))
    await ensurePokemonSync(baseOpts)
    await ensureItemDetail(234)

    // 模拟新字段上线前同步过的行：zhSyncedAt 有值但没有 category/描述/effectEn
    const stale = (await db.items.where('id').equals(234).first())!
    delete stale.categoryIdentifier
    delete stale.flavorZh
    delete stale.effectEn
    await db.items.put(stale)

    const api = makeApiFetchMock(apiRoutes())
    stubFetch(api)
    await ensureItemDetail(234)
    expect(api.calls).toHaveLength(1)
    const row = await getItemRow(234)
    expect(row?.categoryIdentifier).toBe('misc-usable-items')
    expect(row?.flavorZh).toContain('恢复一些体力')
    expect(row?.effectEn).toContain('Restores 1/16')
  })

  it('ensureItemDetails 批量：单条失败不影响其余，重跑已同步短路', async () => {
    stubFetch(makeApiFetchMock(apiRoutes()))
    await ensurePokemonSync(baseOpts)

    const api = makeApiFetchMock(apiRoutes())
    stubFetch(api)
    await ensureItemDetails([234, 999])
    expect((await getItemRow(234))?.categoryIdentifier).toBe('misc-usable-items')
    expect(await db.items.where('id').equals(999).count()).toBe(0)
    expect(await db.itemCategories.count()).toBe(1)

    await ensureItemDetails([234, 999])
    // 234 明细+分类短路：第二轮只发生 999 的失败请求
    expect(api.calls.filter((c) => c.startsWith('/item/234'))).toHaveLength(1)
    expect(api.calls.filter((c) => c.startsWith('/item-category/'))).toHaveLength(1)
  })
})

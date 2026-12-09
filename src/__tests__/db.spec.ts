import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'

import { db, SCHEMA_VERSION, getMeta, putMeta, type PokemonRow } from '@/db/schema'
import {
  countPokemon,
  getEvolutionChainBySpecies,
  getItemRow,
  getPokemonMoveRow,
  knownIds,
  knownItemIds,
  readPokemonRows,
  readSyncMeta,
  SYNC_META_KEY,
} from '@/db/queries'
import { trimChainDto, trimPokemonDto } from '@/lib/pokeapi/mappers'
import { apiChain1, apiPokemon1 } from './fixtures/pokeApi'

const T0 = 1_700_000_000_000

function seedPokemon(): PokemonRow[] {
  const rows = [
    trimPokemonDto(apiPokemon1, T0)!,
    trimPokemonDto({ ...apiPokemon1, id: 898, name: 'regieleki', order: 952 }, T0)!,
  ]
  return rows.map((r) => r.row)
}

const emptyRelations = {
  doubleDamageTo: [],
  halfDamageTo: [],
  noDamageTo: [],
  doubleDamageFrom: [],
  halfDamageFrom: [],
  noDamageFrom: [],
}

describe('Dexie schema 读写', () => {
  it('pokemon 行 roundtrip 保真（含 stats/abilities 等无索引嵌套字段）', async () => {
    const [row] = seedPokemon()
    await db.pokemon.put(row!)
    const loaded = await db.pokemon.get(row!.id)
    expect(loaded).toEqual(row)
    expect(loaded?.stats.hp).toBe(50)
    expect(loaded?.abilities[0]).toEqual({ id: 34, slot: 1, hidden: false })
  })

  it('复合索引 [generation+order] 可按世代过滤并保序', async () => {
    const rows = seedPokemon()
    await db.pokemon.bulkPut([
      { ...rows[0]!, generation: 1, order: 1 },
      { ...rows[1]!, generation: 1, order: 952 },
      { ...rows[0]!, id: 777, generation: 3, order: 3 },
    ])
    const gen1 = await db.pokemon
      .where('[generation+order]')
      .between([1, Dexie.minKey], [1, Dexie.maxKey])
      .toArray()
    expect(gen1.map((r) => r.order)).toEqual([1, 952])
  })

  it('readPokemonRows / countPokemon 为读侧主路径', async () => {
    expect(await countPokemon()).toBe(0)
    await db.pokemon.bulkPut(seedPokemon())
    expect(await countPokemon()).toBe(2)
    expect((await readPokemonRows()).map((r) => r.id)).toEqual([1, 898])
  })

  it('evolutionChains 的 *speciesIds 多值索引支持链上任意物种反查', async () => {
    await db.evolutionChains.put(trimChainDto(apiChain1, T0))
    const byMiddle = await getEvolutionChainBySpecies(2)
    expect(byMiddle?.id).toBe(1)
    expect(byMiddle?.speciesIds).toEqual([1, 2, 3])
    expect(await getEvolutionChainBySpecies(999)).toBeUndefined()
  })

  it('pokemonMoves 独立成表，按 pokemonId 读招式图谱', async () => {
    const trimmed = trimPokemonDto(apiPokemon1, T0)!
    await db.pokemonMoves.put({
      pokemonId: trimmed.row.id,
      moveIds: trimmed.moveIds,
      syncedAt: T0,
    })
    expect(await getPokemonMoveRow(1)).toEqual([1, 71])
    expect(await getPokemonMoveRow(12345)).toEqual([])
  })

  it('knownIds 返回各表主键全集（同步 diff 的右操作数）', async () => {
    await db.pokemon.bulkPut(seedPokemon())
    expect(await knownIds('pokemon')).toEqual(new Set([1, 898]))
    expect(await knownIds('species')).toEqual(new Set<number>())
  })

  it('items 主键自增：相同 id/identifier 的重复行可共存，knownItemIds 返回上游 id 全集', async () => {
    const base = {
      identifier: 'berry',
      nameZh: null,
      cost: null,
      flingPower: null,
      isBattleItem: null,
      attributes: [],
      zhSyncedAt: null,
    }
    // bulkPut 不带 pk → 两条都插入（重复行每轮重新 put 是可接受成本）
    await db.items.bulkPut([
      { ...base, id: 215 },
      { ...base, id: 215 },
      { ...base, id: 216 },
    ])
    expect(await db.items.count()).toBe(3)
    const rows = await db.items.toArray()
    expect(new Set(rows.map((r) => r.pk)).size).toBe(3)
    expect(await knownItemIds()).toEqual(new Set([215, 216]))
    expect((await getItemRow(215))?.id).toBe(215)
    expect(await getItemRow(9999)).toBeUndefined()
  })

  it('types 的 &identifier 唯一索引拒绝重复标识符', async () => {
    await db.types.put({
      id: 12,
      identifier: 'grass',
      nameZh: '草',
      damageRelations: emptyRelations,
      moveDamageClass: null,
      syncedAt: T0,
    })
    await expect(
      db.types.put({
        id: 99,
        identifier: 'grass',
        nameZh: '假草',
        damageRelations: emptyRelations,
        moveDamageClass: null,
        syncedAt: T0,
      }),
    ).rejects.toThrow(/uniqueness|already exists/i)
  })

  it('readSyncMeta 在 dataSchema 不匹配时视为无缓存', async () => {
    await putMeta(SYNC_META_KEY, {
      completed: true,
      completedAt: T0,
      totals: {},
      dataSchema: SCHEMA_VERSION + 1,
      failures: {},
      partialDone: 0,
    })
    expect(await readSyncMeta()).toBeUndefined()

    await db.meta.put({
      key: SYNC_META_KEY,
      value: {
        completed: true,
        completedAt: T0,
        totals: { pokemon: 1351 },
        dataSchema: SCHEMA_VERSION,
        failures: {},
        partialDone: 0,
      },
    })
    expect((await readSyncMeta())?.totals.pokemon).toBe(1351)
    expect((await getMeta<{ totals: Record<string, number> }>(SYNC_META_KEY))?.totals.pokemon).toBe(
      1351,
    )
  })
})

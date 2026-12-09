import { describe, expect, it } from 'vitest'

import {
  getPokemonDetailBundle,
  getMoveRows,
  searchPokemon,
} from '@/db/queries'
import { db, type SpeciesRow, type TypeRow } from '@/db/schema'
import {
  capturePercent,
  damageClassLabel,
  describeEvolutionDetails,
  genderText,
  habitatLabel,
  STAT_ABBR,
} from '@/lib/pokedex/labels'
import { defensiveMatchups, offensiveMatchups } from '@/lib/pokedex/relations'
import { TYPE_COLORS, typeColor } from '@/lib/pokedex/typeColors'
import { bst, rangeText, statRange, STAT_ORDER } from '@/lib/pokedex/statRanges'
import { SEED_ROWS, T0 } from './fixtures/speedSeed'

describe('statRange（官方能力值公式）', () => {
  it('HP 锚点与附图一致：45 → 105–152 / 200–294（无性格修正）', () => {
    expect(statRange(45, true, 50)).toEqual({ min: 105, max: 152 })
    expect(statRange(45, true, 100)).toEqual({ min: 200, max: 294 })
  })

  it('非 HP 锚点按正确公式（附图非 HP 列漏 +level，不采用）：攻击49 → 93–166 / 182–326', () => {
    expect(statRange(49, false, 50)).toEqual({ min: 93, max: 166 })
    expect(statRange(49, false, 100)).toEqual({ min: 182, max: 326 })
  })

  it('速度45 与特攻65 锚点', () => {
    expect(statRange(45, false, 50)).toEqual({ min: 90, max: 161 })
    expect(statRange(45, false, 100)).toEqual({ min: 175, max: 317 })
    expect(statRange(65, false, 50)).toEqual({ min: 108, max: 183 })
    expect(statRange(65, false, 100)).toEqual({ min: 211, max: 361 })
  })

  it('rangeText 与 bst（妙蛙种子六维 45/49/49/65/65/45 总和 318）', () => {
    expect(rangeText({ min: 105, max: 152 })).toBe('105–152')
    expect(
      bst({
        hp: 45,
        attack: 49,
        defense: 49,
        'special-attack': 65,
        'special-defense': 65,
        speed: 45,
      }),
    ).toBe(318)
  })
})

function makeType(id: number, relations: Partial<TypeRow['damageRelations']> = {}): TypeRow {
  return {
    id,
    identifier: `type-${id}`,
    nameZh: `属性${id}`,
    damageRelations: {
      doubleDamageTo: [],
      halfDamageTo: [],
      noDamageTo: [],
      doubleDamageFrom: [],
      halfDamageFrom: [],
      noDamageFrom: [],
      ...relations,
    },
    moveDamageClass: null,
    syncedAt: T0,
  }
}

// T1：弱 3、抗 4/8、免疫 5；T2：弱 3、抗 7/8；9 完全中立。
// 被引用的 3–8 也必须是行：matchups 遍历的是 allTypes 全集，攻击方/目标方都从中产生。
const ALL_TYPES = [
  makeType(1, {
    doubleDamageFrom: [3],
    halfDamageFrom: [4, 8],
    noDamageFrom: [5],
    doubleDamageTo: [3],
    halfDamageTo: [4],
    noDamageTo: [6],
  }),
  makeType(2, { doubleDamageFrom: [3], halfDamageFrom: [7, 8] }),
  makeType(3),
  makeType(4),
  makeType(5),
  makeType(6),
  makeType(7),
  makeType(8),
  makeType(9),
]

const ids = (list: TypeRow[]) => list.map((t) => t.id)

describe('matchups（属性克制聚合）', () => {
  it('单属性防守：×2 / ×½ / ×0 分桶，中立属性不出现在结果里', () => {
    const m = defensiveMatchups([1], ALL_TYPES)
    expect(ids(m.x2)).toEqual([3])
    expect(ids(m.half)).toEqual([4, 8])
    expect(ids(m.immune)).toEqual([5])
    expect(m.x4).toEqual([])
    expect(m.quarter).toEqual([])
    expect(ids(m.half).includes(9)).toBe(false)
  })

  it('双属性防守：同弱点叠 ×4，双抗叠 ×¼，免疫一票否决压过弱点', () => {
    const m = defensiveMatchups([1, 2], ALL_TYPES)
    expect(ids(m.x4)).toEqual([3])
    expect(ids(m.quarter)).toEqual([8])
    expect(ids(m.half)).toEqual([4, 7])
    expect(ids(m.immune)).toEqual([5])
  })

  it('进攻端：己方 ×2/×0 用 *To 关系，双属性同目标叠 ×4', () => {
    const single = offensiveMatchups([1], ALL_TYPES)
    expect(ids(single.x2)).toEqual([3])
    expect(ids(single.half)).toEqual([4])
    expect(ids(single.immune)).toEqual([6])

    const dual = offensiveMatchups([1, 1], ALL_TYPES)
    expect(ids(dual.x4)).toEqual([3])
  })
})

describe('labels 小字典', () => {
  it('伤害分类', () => {
    expect(damageClassLabel('physical')).toBe('物理')
    expect(damageClassLabel('special')).toBe('特殊')
    expect(damageClassLabel('status')).toBe('变化')
    expect(damageClassLabel(null)).toBe('--')
    expect(damageClassLabel('weird')).toBe('weird')
  })

  it('性别比例与捕获率', () => {
    expect(genderText(-1)).toBe('无性别')
    expect(genderText(null)).toBe('未知')
    expect(genderText(6)).toBe('♂ 25.0% / ♀ 75.0%')
    expect(capturePercent(45)).toBe('17.6%')
    expect(capturePercent(null)).toBe('--')
  })

  it('栖息地与进化条件文案', () => {
    expect(habitatLabel(8)).toBe('洞穴')
    expect(habitatLabel(99)).toBe('栖息地#99')
    expect(habitatLabel(null)).toBe(null)

    expect(describeEvolutionDetails([{ trigger: 'level-up', min_level: 16 }])).toBe('Lv.16')
    expect(describeEvolutionDetails([{ trigger: 'trade' }])).toBe('交换')
    expect(
      describeEvolutionDetails([{ trigger: 'use-item', itemId: 100 }], (id) => (id === 100 ? '火之石' : null)),
    ).toBe('火之石')
    expect(describeEvolutionDetails([{ trigger: 'level-up', min_happiness: 220 }])).toBe('亲密度 220')
    expect(describeEvolutionDetails([])).toBe('')
  })
})

function makeSpecies(over: Partial<SpeciesRow> & { id: number }): SpeciesRow {
  return {
    identifier: `species-${over.id}`,
    nameZh: `物种${over.id}`,
    generation: 1,
    isLegendary: false,
    isMythical: false,
    isBaby: false,
    captureRate: 45,
    genderRate: 1,
    baseHappiness: 70,
    growthRate: 'medium-slow',
    habitatId: null,
    colorId: null,
    eggGroupIds: [],
    evolutionChainId: null,
    syncedAt: T0,
    ...over,
  }
}

describe('searchPokemon', () => {
  it('无条件返回可见形态并按 dexNumber → order 排序（mega 10042 折叠掉）', async () => {
    await db.pokemon.bulkPut(SEED_ROWS)
    const rows = await searchPokemon()
    expect(rows.map((r) => r.id)).toEqual([1, 3, 10001, 898])
  })

  it('名字命中中文名或英文 identifier（忽略大小写）', async () => {
    await db.pokemon.bulkPut(SEED_ROWS)
    expect((await searchPokemon({ text: '妙蛙' })).map((r) => r.id)).toEqual([1, 3])
    expect((await searchPokemon({ text: ' REGIELEKI ' })).map((r) => r.id)).toEqual([898])
    expect(await searchPokemon({ text: '不存在' })).toEqual([])
  })

  it('属性过滤走 typeIds 包含（双属性两个都能命中）', async () => {
    await db.pokemon.bulkPut(SEED_ROWS)
    expect((await searchPokemon({ typeId: 13 })).map((r) => r.id)).toEqual([898])
    // 妙蛙种子 grass(12)+poison(4)
    expect((await searchPokemon({ typeId: 4 })).map((r) => r.id)).toEqual([1])
  })

  it('世代过滤 + 组合条件', async () => {
    await db.pokemon.bulkPut(SEED_ROWS)
    expect((await searchPokemon({ generation: 1 })).map((r) => r.id)).toEqual([1, 3])
    expect((await searchPokemon({ generation: 1, typeId: 12 })).map((r) => r.id)).toEqual([1, 3])
  })

  it('冠军过滤：allowedIds 收敛名单；includeMegaRows 让超级行回到候选', async () => {
    await db.pokemon.bulkPut(SEED_ROWS)
    // 默认谓词下 mega 10042 已被折叠，名单再包含也不出现
    expect((await searchPokemon({ allowedIds: new Set([3, 10042]) })).map((r) => r.id)).toEqual([3])
    // 放宽谓词后按名单出现，排序仍按 dexNumber（142 在 386/898 前）
    expect(
      (await searchPokemon({ includeMegaRows: true, allowedIds: new Set([3, 10042]) })).map((r) => r.id),
    ).toEqual([3, 10042])
    expect((await searchPokemon({ includeMegaRows: true })).map((r) => r.id)).toEqual([
      1, 3, 10042, 10001, 898,
    ])
  })
})

describe('getPokemonDetailBundle / getMoveRows', () => {
  it('pokemon 不存在返回 null', async () => {
    expect(await getPokemonDetailBundle(12345)).toBe(null)
  })

  it('聚合自身行：属性解析、特性对齐、链与链上物种、招式 id', async () => {
    const bulbasaur = SEED_ROWS[0]!
    await db.pokemon.put(bulbasaur)
    await db.species.bulkPut([
      makeSpecies({ id: 1, eggGroupIds: [2, 7], evolutionChainId: 1 }),
      makeSpecies({ id: 2 }),
      makeSpecies({ id: 3 }),
    ])
    await db.types.bulkPut([makeType(12), makeType(4), makeType(10)])
    await db.abilities.put({
      id: 34,
      identifier: 'overgrow',
      nameZh: '茂盛',
      effectZh: 'HP 少时草属性招式的威力提升。',
      generationId: 3,
      isMainSeries: true,
      syncedAt: T0,
    })
    await db.evolutionChains.put({
      id: 1,
      speciesIds: [1, 2, 3],
      root: { speciesId: 1, children: [{ speciesId: 2, details: [{ trigger: 'level-up', min_level: 16 }], children: [] }] },
      syncedAt: T0,
    })
    await db.pokemonMoves.put({ pokemonId: 1, moveIds: [1, 71], syncedAt: T0 })

    const bundle = await getPokemonDetailBundle(1)
    expect(bundle).not.toBe(null)
    expect(bundle!.pokemon.id).toBe(1)
    expect(bundle!.species?.nameZh).toBe('物种1')
    expect(bundle!.ownTypes.map((t) => t.id)).toEqual([12, 4])
    expect(bundle!.allTypes).toHaveLength(3)
    expect(bundle!.abilities[0]).toEqual({
      id: 34,
      slot: 1,
      hidden: false,
      row: {
        id: 34,
        identifier: 'overgrow',
        nameZh: '茂盛',
        effectZh: 'HP 少时草属性招式的威力提升。',
        generationId: 3,
        isMainSeries: true,
        syncedAt: T0,
      },
    })
    expect(bundle!.eggGroups.map((g) => g.id)).toEqual([])
    expect(bundle!.chain?.speciesIds).toEqual([1, 2, 3])
    expect(Object.keys(bundle!.chainSpecies)).toEqual(['1', '2', '3'])
    expect(bundle!.moveIds).toEqual([1, 71])
  })

  it('abilities 表缺行时 row 为 null，页面可回退英文', async () => {
    await db.pokemon.put(SEED_ROWS[0]!)
    const bundle = await getPokemonDetailBundle(1)
    expect(bundle!.abilities[0]!.row).toBe(null)
    expect(bundle!.species).toBe(null)
    expect(bundle!.chain).toBe(null)
  })

  it('getMoveRows 按 id 批量读，缺行跳过', async () => {
    await db.moves.bulkPut([
      {
        id: 1,
        identifier: 'pound',
        nameZh: '拍击',
        typeId: 1,
        damageClass: 'physical',
        power: 40,
        pp: 35,
        accuracy: 100,
        priority: 0,
        generation: 1,
        target: 'selected-pokemon',
        zhSyncedAt: T0,
      },
      {
        id: 71,
        identifier: 'thunder',
        nameZh: null,
        typeId: 13,
        damageClass: 'special',
        power: 110,
        pp: 10,
        accuracy: 70,
        priority: 0,
        generation: 1,
        target: 'selected-pokemon',
        zhSyncedAt: null,
      },
    ])
    const rows = await getMoveRows([1, 71, 999])
    expect(rows.map((r) => r.id)).toEqual([1, 71])
  })
})

describe('属性配色与缩写表（UI 改版数据层）', () => {
  it('TYPE_COLORS 覆盖 18 个属性，取值与参考图一致', () => {
    expect(Object.keys(TYPE_COLORS)).toHaveLength(18)
    expect(TYPE_COLORS.grass).toBe('#3FA129')
    expect(TYPE_COLORS.electric).toBe('#FAC000')
    expect(TYPE_COLORS.fairy).toBe('#EF70EF')
  })

  it('typeColor：已知 identifier 命中，未知/空回退一般灰', () => {
    expect(typeColor('fire')).toBe('#E62829')
    expect(typeColor('type-99')).toBe('#9FA19F')
    expect(typeColor(null)).toBe('#9FA19F')
    expect(typeColor(undefined)).toBe('#9FA19F')
  })

  it('STAT_ABBR 与 STAT_ORDER 对齐：HP/Atk/Def/Spa/Spd/Spe', () => {
    expect(STAT_ORDER.map((key) => STAT_ABBR[key])).toEqual([
      'HP',
      'Atk',
      'Def',
      'Spa',
      'Spd',
      'Spe',
    ])
  })
})

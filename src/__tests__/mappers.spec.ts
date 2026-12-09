import { describe, expect, it } from 'vitest'

import {
  deriveFormLabel,
  formIdentifierOf,
  isPokemonRow,
  parseIdFromUrl,
  pickZhName,
  readable,
  trimAbilityDto,
  trimChainDto,
  trimEggGroupDto,
  trimItemCategoryDto,
  trimItemDto,
  trimMoveDto,
  trimNatureDto,
  trimPokemonDto,
  trimSpeciesDto,
  trimTypeDto,
} from '@/lib/pokeapi/mappers'
import {
  apiAbility34,
  apiAbility9,
  apiChain1,
  apiChain142,
  apiEggGroup1,
  apiItem234,
  apiItemCategory37,
  apiMove1,
  apiNature1,
  apiNature2,
  apiNature3,
  apiNatureNoZh,
  apiPokemon1,
  apiPokemon10001,
  apiPokemon10042,
  apiPokemon898,
  apiSpecies1,
  apiSpecies386,
  apiType3,
} from './fixtures/pokeApi'

const T0 = 1_700_000_000_000

describe('parseIdFromUrl', () => {
  it('解析尾部数字，带/不带斜杠均可', () => {
    expect(parseIdFromUrl('https://pokeapi.co/api/v2/pokemon-species/142/')).toBe(142)
    expect(parseIdFromUrl('https://pokeapi.co/api/v2/pokemon/10042')).toBe(10042)
  })

  it('空值与无数字 URL 返回 null', () => {
    expect(parseIdFromUrl(undefined)).toBeNull()
    expect(parseIdFromUrl(null)).toBeNull()
    expect(parseIdFromUrl('')).toBeNull()
    expect(parseIdFromUrl('https://pokeapi.co/api/v2/move/')).toBeNull()
  })
})

describe('pickZhName / readable', () => {
  it('只命中 zh-hans，不误取 zh-hant', () => {
    expect(pickZhName(apiSpecies1.names)).toBe('妙蛙种子')
    expect(
      pickZhName([{ language: { name: 'zh-hant', url: '' }, name: '繁-妙蛙种子' }]),
    ).toBeNull()
  })

  it('identifier 下划线/连字符转空格', () => {
    expect(readable('aerodactyl-mega')).toBe('aerodactyl mega')
  })
})

describe('deriveFormLabel / formIdentifierOf', () => {
  it('形态体前缀剥离后命中本地字典', () => {
    expect(deriveFormLabel('aerodactyl-mega', 'aerodactyl')).toBe('超级')
    expect(deriveFormLabel('deoxys-attack', 'deoxys')).toBe('攻击形态')
    expect(formIdentifierOf('aerodactyl-mega', 'aerodactyl')).toBe('mega')
  })

  it('字典未命中回退可读化后缀', () => {
    expect(deriveFormLabel('starters-weird-suffix', 'starters')).toBe('weird suffix')
    expect(formIdentifierOf('starters-weird-suffix', 'starters')).toBe('weird-suffix')
  })

  it('普通形态（identifier 不含物种前缀）不给标签', () => {
    expect(deriveFormLabel('bulbasaur', 'bulbasaur')).toBeNull()
    expect(formIdentifierOf('bulbasaur', 'bulbasaur')).toBeNull()
  })

  it('Work D 新键：极巨化 / 牵绊变身 / 我行我素', () => {
    expect(deriveFormLabel('pikachu-gmax', 'pikachu')).toBe('极巨化')
    expect(deriveFormLabel('toxtricity-amped-gmax', 'toxtricity')).toBe('极巨化')
    expect(deriveFormLabel('urshifu-rapid-strike-gmax', 'urshifu')).toBe('极巨化')
    expect(deriveFormLabel('eternatus-eternamax', 'eternatus')).toBe('无极巨化')
    expect(deriveFormLabel('magearna-battle-bond', 'magearna')).toBe('牵绊变身')
    expect(deriveFormLabel('slowpoke-own-tempo', 'slowpoke')).toBe('我行我素')
  })

  it('isDefault 占位后缀不落标（deoxys-normal ≠「属性：一般」），非默认行不受影响', () => {
    expect(deriveFormLabel('deoxys-normal', 'deoxys', true)).toBeNull()
    expect(deriveFormLabel('deoxys-normal', 'deoxys', false)).toBe('属性：一般')
    // urshifu-single-strike 是默认行但后缀真实，保留
    expect(deriveFormLabel('urshifu-single-strike', 'urshifu', true)).toBe('一击流')
  })
})

describe('trimPokemonDto', () => {
  it('普通形态 1 号：六维、引用、图片外的全部读侧字段一次裁剪', () => {
    const trimmed = trimPokemonDto(apiPokemon1, T0)!
    expect(trimmed.row).toMatchObject({
      id: 1,
      speciesId: 1,
      dexNumber: 1,
      identifier: 'bulbasaur',
      nameZh: 'bulbasaur', // 占位可读化，finalize 阶段覆盖为中文名
      formLabel: null,
      formIdentifier: null,
      generation: 0, // 同上，占位后由 finalize 覆盖
      order: 1,
      isDefault: true,
      baseSpeed: 45,
      height: 7,
      weight: 69,
      typeIds: [12, 4],
      abilities: [{ id: 34, slot: 1, hidden: false }],
      heldItemIds: [],
      formId: 1,
      syncedAt: T0,
    })
    expect(trimmed.row.stats).toEqual({
      hp: 50,
      attack: 50,
      defense: 50,
      'special-attack': 50,
      'special-defense': 50,
      speed: 45,
    })
    expect(trimmed.moveIds).toEqual([1, 71])
  })

  it('形态体 10042：dexNumber 取物种号 142，formLabel 走字典，formId 取形态表 id', () => {
    const { row } = trimPokemonDto(apiPokemon10042, T0)!
    expect(row).toMatchObject({
      speciesId: 142,
      dexNumber: 142,
      baseSpeed: 150,
      order: 550,
      isDefault: false,
      formLabel: '超级',
      formIdentifier: 'mega',
      formId: 10142,
      typeIds: [6, 3],
    })
  })

  it('攻击形态 10001：道具引用与形态 id 一并裁剪', () => {
    const { row, moveIds } = trimPokemonDto(apiPokemon10001, T0)!
    expect(row.heldItemIds).toEqual([222])
    expect(row.formLabel).toBe('攻击形态')
    expect(row.formId).toBe(10031)
    expect(moveIds).toEqual([1])
  })

  it('缺 speed 行的响应返回 null（旧 CSV 通路「无速度行即跳过」同语义）', () => {
    const noSpeed = {
      ...apiPokemon898,
      stats: apiPokemon898.stats!.filter((s) => s.stat?.name !== 'speed'),
    }
    expect(trimPokemonDto(noSpeed, T0)).toBeNull()
  })
})

describe('trimSpeciesDto', () => {
  it('中文名/世代/捕获率/性别比例/蛋组/进化链引用全量落表', () => {
    const row = trimSpeciesDto(apiSpecies1, T0)
    expect(row).toMatchObject({
      id: 1,
      nameZh: '妙蛙种子',
      generation: 1,
      captureRate: 45,
      genderRate: 1,
      eggGroupIds: [1, 5],
      evolutionChainId: 1,
      growthRate: 'erratic',
      habitatId: 1,
      colorId: 5,
      syncedAt: T0,
    })
  })

  it('无性别幻兽 386：gender_rate=-1、蛋组为空、世代 3', () => {
    const row = trimSpeciesDto(apiSpecies386, T0)
    expect(row).toMatchObject({
      nameZh: '代欧奇希斯',
      generation: 3,
      captureRate: 3,
      genderRate: -1,
      eggGroupIds: [],
      evolutionChainId: 386,
    })
  })

  it('缺中文名时回退可读化 identifier', () => {
    // 上游 names 实际总是数组，这里模拟缺失只能强转
    const row = trimSpeciesDto({ ...apiSpecies1, names: undefined } as never, T0)
    expect(row.nameZh).toBe('bulbasaur')
  })
})

describe('trimTypeDto', () => {
  it('克制矩阵六组全部转 id 数组', () => {
    const row = trimTypeDto(apiType3, T0)
    expect(row.nameZh).toBe('飞行')
    expect(row.identifier).toBe('flying')
    expect(row.moveDamageClass).toBe('physical')
    expect(row.damageRelations).toEqual({
      doubleDamageTo: [2, 7, 12],
      halfDamageTo: [6, 9, 13],
      noDamageTo: [],
      doubleDamageFrom: [6, 13, 15],
      halfDamageFrom: [2, 7, 12],
      noDamageFrom: [5],
    })
  })

  it('无 zh-hans 名时回退可读化英文', () => {
    expect(trimTypeDto(apiType3, T0).nameZh).toBe('飞行')
    const noZh = {
      ...apiType3,
      names: [{ name: 'Flying', language: { name: 'english', url: '' } }],
    }
    expect(trimTypeDto(noZh, T0).nameZh).toBe('flying')
  })
})

describe('trimAbilityDto / trimEggGroupDto', () => {
  it('特性中文效果取 zh-hans flavor_text 并压平空白', () => {
    const row = trimAbilityDto(apiAbility9, T0)
    expect(row).toMatchObject({
      id: 9,
      identifier: 'static',
      nameZh: '静电',
      generationId: 3,
      isMainSeries: true,
    })
    expect(row.effectZh).toBe('身体带着静电，有时会麻痹接触自己的对手。')
    expect(row.effectEn).toBe('Has a 30% chance of paralysing attacking Pokemon on contact.')
  })

  it('trimAbilityDto 落英文 short_effect 到 effectEn', () => {
    const r34 = trimAbilityDto(apiAbility34, T0)
    expect(r34.effectEn).toBe('Boosts grass moves.')
  })

  it('蛋组中文名', () => {
    expect(trimEggGroupDto(apiEggGroup1, T0)).toMatchObject({
      id: 1,
      identifier: 'monster',
      nameZh: '怪兽组',
    })
  })
})

describe('trimNatureDto', () => {
  it('性格中文名 + 增减项映射为 StatKey', () => {
    expect(trimNatureDto(apiNature2, T0)).toEqual({
      id: 2,
      identifier: 'bold',
      nameZh: '大胆',
      increasedStat: 'defense',
      decreasedStat: 'attack',
      syncedAt: T0,
    })
    expect(trimNatureDto(apiNature3, T0)).toMatchObject({
      increasedStat: 'speed',
      decreasedStat: 'attack',
    })
  })

  it('中性性格增减项皆 null', () => {
    const row = trimNatureDto(apiNature1, T0)
    expect(row.increasedStat).toBeNull()
    expect(row.decreasedStat).toBeNull()
  })

  it('缺 zh-hans 名回退可读化 identifier', () => {
    expect(trimNatureDto(apiNatureNoZh, T0).nameZh).toBe('serious')
  })

  it('非法 stat 名收敛为 null', () => {
    const row = trimNatureDto(
      { ...apiNature2, increased_stat: { name: 'magic', url: 'x' } } as never,
      T0,
    )
    expect(row.increasedStat).toBeNull()
  })
})

describe('trimChainDto', () => {
  it('嵌套树裁剪 + 链上物种全集（多值索引用）', () => {
    const row = trimChainDto(apiChain1, T0)
    expect(row.id).toBe(1)
    expect(row.speciesIds).toEqual([1, 2, 3])
    expect(row.root.speciesId).toBe(1)
    expect(row.root.children[0]).toMatchObject({ speciesId: 2 })
    expect(row.root.children[0]?.details[0]).toEqual({ trigger: 'level-up', min_level: 16 })
    expect(row.root.children[0]?.children[0]?.details[0]).toEqual({
      trigger: 'level-up',
      min_level: 32,
    })
  })

  it('无进化链（142）只剩根节点', () => {
    const row = trimChainDto(apiChain142, T0)
    expect(row.speciesIds).toEqual([142])
    expect(row.root.children).toEqual([])
  })
})

describe('trimMoveDto / trimItemDto', () => {
  it('招式明细：中文名 + 威力/PP + 引用 id 化，zhSyncedAt 置时间戳', () => {
    const row = trimMoveDto(apiMove1, T0)
    expect(row).toMatchObject({
      id: 1,
      identifier: 'pound',
      nameZh: '拍打',
      typeId: 1,
      damageClass: 'physical',
      power: 40,
      pp: 35,
      accuracy: 100,
      priority: 0,
      generation: 1,
      target: 'selected-pokemon',
      zhSyncedAt: T0,
    })
  })

  it('招式无中文名时 nameZh 为 null（区别于 pokemon 的可读化回退）', () => {
    const row = trimMoveDto({ ...apiMove1, names: undefined } as never, T0)
    expect(row.nameZh).toBeNull()
  })

  it('道具明细：吃剩下的东西', () => {
    const row = trimItemDto(apiItem234, T0)
    expect(row).toMatchObject({
      id: 234,
      identifier: 'leftovers',
      nameZh: '吃剩下的东西',
      flingPower: 10,
      attributes: ['hold-effect'],
      zhSyncedAt: T0,
      categoryIdentifier: 'misc-usable-items',
      // 取 zh-hans 第一条 flavor，换行原样保留
      flavorZh: '在每一回合结束时，\n携带它的宝可梦会恢复一些体力。',
      // 伤害计算器解析源：英文 short_effect 原文
      effectEn: "Restores 1/16 (6.25%) holder's max HP at the end of each turn.",
    })
  })

  it('道具明细缺 category / 中文 flavor 时落 null', () => {
    const row = trimItemDto(
      { id: 1, name: 'x', cost: null, fling_power: null, attributes: [], names: [] } as never,
      T0,
    )
    expect(row.categoryIdentifier).toBeNull()
    expect(row.flavorZh).toBeNull()
    expect(row.effectEn).toBeNull()
  })

  it('道具分类实体：identifier 入库，上游暂无 zh-hans 名时 nameZh 为 null', () => {
    const row = trimItemCategoryDto(apiItemCategory37, T0)
    expect(row).toMatchObject({
      id: 37,
      identifier: 'misc-usable-items',
      nameZh: null,
      syncedAt: T0,
    })
  })
})

describe('isPokemonRow', () => {
  it('合法行通过，缺关键字段拒绝', () => {
    const { row } = trimPokemonDto(apiPokemon1, T0)!
    expect(isPokemonRow(row)).toBe(true)
    expect(isPokemonRow({ ...row, baseSpeed: undefined })).toBe(false)
    expect(isPokemonRow({ ...row, nameZh: 1 })).toBe(false)
    expect(isPokemonRow(null)).toBe(false)
    expect(isPokemonRow('x')).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'

import type { PokemonRow } from '@/db/schema'
import {
  categoryOf,
  differsFromDefault,
  displayNameOf,
  formLabelFromIdentifier,
  isListVisible,
  isSpeedlineVisible,
  isTabVisible,
  listVisibleRows,
  speedlineVisibleRows,
  tabVisibleSiblings,
} from '@/lib/pokedex/formCategories'

const T0 = 1_700_000_000_000

function mkRow(over: Partial<PokemonRow> = {}): PokemonRow {
  return {
    id: 100,
    speciesId: 10,
    dexNumber: 10,
    identifier: 'mon',
    nameZh: '监测兽',
    formLabel: null,
    generation: 1,
    order: 1,
    isDefault: true,
    baseSpeed: 50,
    stats: { hp: 50, attack: 50, defense: 50, 'special-attack': 50, 'special-defense': 50, speed: 50 },
    height: 10,
    weight: 10,
    typeIds: [1],
    abilities: [],
    heldItemIds: [],
    formId: 100,
    formIdentifier: null,
    syncedAt: T0,
    ...over,
  }
}

describe('categoryOf（token 优先分类）', () => {
  it('默认行恒为 base，即使带真后缀（武道熊师一击流 / 代欧奇希斯 normal）', () => {
    expect(categoryOf(mkRow({ isDefault: true, formIdentifier: 'single-strike' }))).toBe('base')
    expect(categoryOf(mkRow({ isDefault: true, formIdentifier: 'normal' }))).toBe('base')
    expect(categoryOf(mkRow())).toBe('base')
  })

  it('mega 走 token：复合后缀 mega 在任意位置都命中', () => {
    for (const fi of ['mega', 'mega-x', 'mega-y', 'mega-z', 'mega-female', 'curly-mega', 'male-mega', 'original-mega']) {
      expect(categoryOf(mkRow({ isDefault: false, formIdentifier: fi }))).toBe('mega')
    }
  })

  it('primal / gmax token / eternamax 特例', () => {
    expect(categoryOf(mkRow({ isDefault: false, formIdentifier: 'primal' }))).toBe('primal')
    for (const fi of ['gmax', 'amped-gmax', 'low-key-gmax', 'single-strike-gmax', 'rapid-strike-gmax']) {
      expect(categoryOf(mkRow({ isDefault: false, formIdentifier: fi }))).toBe('gigantamax')
    }
    expect(categoryOf(mkRow({ isDefault: false, formIdentifier: 'eternamax' }))).toBe('gigantamax')
  })

  it('地区形态 exact 命中；galar-zen / alola-cap 不误伤，落 alternate', () => {
    for (const fi of ['alola', 'galar', 'galar-standard', 'hisui', 'paldea', 'paldea-aqua-breed']) {
      expect(categoryOf(mkRow({ isDefault: false, formIdentifier: fi }))).toBe('regional')
    }
    expect(categoryOf(mkRow({ isDefault: false, formIdentifier: 'galar-zen' }))).toBe('alternate')
    expect(categoryOf(mkRow({ isDefault: false, formIdentifier: 'alola-cap' }))).toBe('alternate')
  })

  it('太晶 cosmetic，其余 alternate', () => {
    expect(categoryOf(mkRow({ isDefault: false, formIdentifier: 'terastal' }))).toBe('cosmetic')
    expect(categoryOf(mkRow({ isDefault: false, formIdentifier: 'attack' }))).toBe('alternate')
  })
})

describe('formLabelFromIdentifier（version(4) 迁移的同一函数）', () => {
  it('默认行的占位后缀清空标签；真后缀保留', () => {
    expect(formLabelFromIdentifier(mkRow({ isDefault: true, formIdentifier: 'normal' }))).toBeNull()
    expect(formLabelFromIdentifier(mkRow({ isDefault: true, formIdentifier: 'standard' }))).toBeNull()
    expect(formLabelFromIdentifier(mkRow({ isDefault: true, formIdentifier: 'single-strike' }))).toBe('一击流')
    expect(formLabelFromIdentifier(mkRow({ isDefault: true }))).toBeNull()
  })

  it('新字典键命中，未知后缀可读化回退', () => {
    expect(formLabelFromIdentifier(mkRow({ isDefault: false, formIdentifier: 'gmax' }))).toBe('极巨化')
    expect(formLabelFromIdentifier(mkRow({ isDefault: false, formIdentifier: 'amped-gmax' }))).toBe('极巨化')
    expect(formLabelFromIdentifier(mkRow({ isDefault: false, formIdentifier: 'battle-bond' }))).toBe('牵绊变身')
    expect(formLabelFromIdentifier(mkRow({ isDefault: false, formIdentifier: 'own-tempo' }))).toBe('我行我素')
    expect(formLabelFromIdentifier(mkRow({ isDefault: false, formIdentifier: 'weird-suffix' }))).toBe('weird suffix')
  })
})

describe('displayNameOf（rev5 命名）', () => {
  it('超级{{宝可梦}} / ＸＹＺ 后缀 / 原始前缀', () => {
    expect(displayNameOf(mkRow({ isDefault: false, formIdentifier: 'mega', nameZh: '化石翼龙' }))).toBe('超级化石翼龙')
    expect(displayNameOf(mkRow({ isDefault: false, formIdentifier: 'mega-x', nameZh: '喷火龙' }))).toBe('超级喷火龙Ｘ')
    expect(displayNameOf(mkRow({ isDefault: false, formIdentifier: 'mega-z', nameZh: '裂空座' }))).toBe('超级裂空座Ｚ')
    expect(displayNameOf(mkRow({ isDefault: false, formIdentifier: 'curly-mega', nameZh: '米立龙' }))).toBe('超级米立龙')
    expect(displayNameOf(mkRow({ isDefault: false, formIdentifier: 'primal', nameZh: '固拉多' }))).toBe('原始固拉多')
  })

  it('非 mega/primal 名称不变', () => {
    expect(displayNameOf(mkRow({ isDefault: false, formIdentifier: 'gmax', nameZh: '皮卡丘' }))).toBe('皮卡丘')
    expect(displayNameOf(mkRow({ isDefault: false, formIdentifier: 'alola', nameZh: '雷丘' }))).toBe('雷丘')
    expect(displayNameOf(mkRow({ nameZh: '妙蛙种子' }))).toBe('妙蛙种子')
  })
})

describe('可见性谓词', () => {
  const def = mkRow({ id: 10, order: 1 })

  it('列表：base/regional 进；mega/primal/gmax/cosmetic 不进', () => {
    expect(isListVisible(def, def)).toBe(true)
    expect(isListVisible(mkRow({ isDefault: false, formIdentifier: 'alola' }), def)).toBe(true)
    expect(isListVisible(mkRow({ isDefault: false, formIdentifier: 'mega' }), def)).toBe(false)
    expect(isListVisible(mkRow({ isDefault: false, formIdentifier: 'primal' }), def)).toBe(false)
    expect(isListVisible(mkRow({ isDefault: false, formIdentifier: 'gmax' }), def)).toBe(false)
    expect(isListVisible(mkRow({ isDefault: false, formIdentifier: 'terastal' }), def)).toBe(false)
  })

  it('速度线：mega/primal 进、gmax/cosmetic 不进', () => {
    expect(isSpeedlineVisible(mkRow({ isDefault: false, formIdentifier: 'mega' }), def)).toBe(true)
    expect(isSpeedlineVisible(mkRow({ isDefault: false, formIdentifier: 'primal' }), def)).toBe(true)
    expect(isSpeedlineVisible(mkRow({ isDefault: false, formIdentifier: 'single-strike-gmax' }), def)).toBe(false)
    expect(isSpeedlineVisible(mkRow({ isDefault: false, formIdentifier: 'terastal' }), def)).toBe(false)
  })

  it('alternate：同值同属性隐藏、异值保留、FORCE_KEEP 点名保留', () => {
    expect(isListVisible(mkRow({ isDefault: false, formIdentifier: 'male' }), def)).toBe(false)
    expect(
      isListVisible(mkRow({ isDefault: false, formIdentifier: 'attack', stats: { ...def.stats, attack: 150 } }), def),
    ).toBe(true)
    expect(isListVisible(mkRow({ isDefault: false, formIdentifier: 'curly' }), def)).toBe(true)
    expect(isListVisible(mkRow({ isDefault: false, formIdentifier: 'resolute' }), def)).toBe(true)
  })

  it('alternate：属性不同也算异值（蕾冠王白马）；FORCE_HIDE 恒隐藏（密勒顿浮水）', () => {
    expect(
      isListVisible(mkRow({ isDefault: false, formIdentifier: 'ice', typeIds: [1, 15] }), def),
    ).toBe(true)
    expect(
      isListVisible(mkRow({ isDefault: false, formIdentifier: 'aquatic-mode', typeIds: [1, 11] }), def),
    ).toBe(false)
    // totem/starter 活动变体：种族值有加成也恒隐藏
    expect(
      isListVisible(mkRow({ isDefault: false, formIdentifier: 'totem', stats: { ...def.stats, hp: 75 } }), def),
    ).toBe(false)
    expect(isSpeedlineVisible(mkRow({ isDefault: false, formIdentifier: 'starter' }), def)).toBe(false)
    expect(isTabVisible(mkRow({ isDefault: false, formIdentifier: 'totem-alola' }), def)).toBe(false)
    expect(isTabVisible(mkRow({ isDefault: false, formIdentifier: 'drive-mode', typeIds: [1, 13] }), def)).toBe(false)
  })

  it('默认行缺失时 alternate fail-open，mega/gmax 恒分类排除', () => {
    expect(isListVisible(mkRow({ isDefault: false, formIdentifier: 'male' }), undefined)).toBe(true)
    expect(isListVisible(mkRow({ isDefault: false, formIdentifier: 'mega' }), undefined)).toBe(false)
  })

  it('tab：mega/gmax 可见，cosmetic 与同值 alternate 隐藏', () => {
    expect(isTabVisible(mkRow({ isDefault: false, formIdentifier: 'mega' }), def)).toBe(true)
    expect(isTabVisible(mkRow({ isDefault: false, formIdentifier: 'gmax' }), def)).toBe(true)
    expect(isTabVisible(mkRow({ isDefault: false, formIdentifier: 'terastal' }), def)).toBe(false)
    expect(isTabVisible(mkRow({ isDefault: false, formIdentifier: 'male' }), def)).toBe(false)
  })

  it('differsFromDefault：六维或属性任一不同即异值，顺序无关', () => {
    expect(differsFromDefault(mkRow({ typeIds: [2] }), mkRow({ typeIds: [1] }))).toBe(true)
    expect(differsFromDefault(mkRow({ typeIds: [2, 1] }), mkRow({ typeIds: [1, 2] }))).toBe(false)
    expect(differsFromDefault(mkRow({ stats: { ...def.stats, hp: 51 } }), def)).toBe(true)
    expect(differsFromDefault(mkRow(), def)).toBe(false)
  })
})

describe('行集过滤器', () => {
  it('listVisibleRows：无默认行的 mega 也排除；其余原样', () => {
    const rows = [
      mkRow({ id: 1, speciesId: 1 }),
      mkRow({ id: 10042, speciesId: 142, isDefault: false, formIdentifier: 'mega', nameZh: '化石翼龙' }),
    ]
    expect(listVisibleRows(rows).map((r) => r.id)).toEqual([1])
  })

  it('speedlineVisibleRows：mega 保留（id 顺序稳定）', () => {
    const rows = [
      mkRow({ id: 1, speciesId: 1 }),
      mkRow({ id: 10042, speciesId: 142, isDefault: false, formIdentifier: 'mega', nameZh: '化石翼龙' }),
      mkRow({ id: 10150, speciesId: 25, isDefault: false, formIdentifier: 'gmax', nameZh: '皮卡丘' }),
    ]
    expect(speedlineVisibleRows(rows).map((r) => r.id)).toEqual([1, 10042])
  })

  it('小陨星（774）折叠：默认流星 + 一条核心，核心标签「核心」', () => {
    const rows = [
      mkRow({ id: 774, speciesId: 774, identifier: 'minior-red-meteor', formIdentifier: 'red-meteor', formLabel: '流星的样子', order: 5 }),
      mkRow({ id: 7741, speciesId: 774, identifier: 'minior-orange-meteor', isDefault: false, formIdentifier: 'orange-meteor', formLabel: '流星的样子' }),
      mkRow({ id: 7742, speciesId: 774, identifier: 'minior-blue', isDefault: false, formIdentifier: 'blue', formLabel: '蓝色核心' }),
      mkRow({ id: 7743, speciesId: 774, identifier: 'minior-red', isDefault: false, formIdentifier: 'red', formLabel: '红色核心' }),
    ]
    const kept = listVisibleRows(rows)
    // 核心取最小 id（蓝核 7742），红核折叠掉
    expect(kept.map((r) => r.id)).toEqual([774, 7742])
    expect(kept[1]!.formLabel).toBe('核心')
    // 原行不被就地改写
    expect(rows[2]!.formLabel).toBe('蓝色核心')
    expect(speedlineVisibleRows(rows).map((r) => r.id)).toEqual([774, 7742])
  })

  it('tabVisibleSiblings：默认行开头，cosmetic 剔除，其余按 order', () => {
    const rows = [
      mkRow({ id: 10042, speciesId: 142, isDefault: false, formIdentifier: 'mega', order: 3 }),
      mkRow({ id: 10150, speciesId: 142, isDefault: false, formIdentifier: 'gmax', order: 4 }),
      mkRow({ id: 142, speciesId: 142, order: 1 }),
      mkRow({ id: 999, speciesId: 142, isDefault: false, formIdentifier: 'terastal', order: 2 }),
      mkRow({ id: 7, speciesId: 7, order: 1 }),
    ]
    expect(tabVisibleSiblings(rows, 142).map((r) => r.id)).toEqual([142, 10042, 10150])
  })
})

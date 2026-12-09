import { describe, expect, it } from 'vitest'

import type { NatureRow, PokemonRow, TypeRow } from '@/db/schema'
import {
  calcMoveDamage,
  defaultMods,
  finalStatsOf,
  frac,
  halfDownFrac,
  noScreens,
  resolveMoveType,
  stageMultiplier,
  turnsToKo,
  typeEffectiveness,
  type CalcInput,
  type FighterInput,
  type MoveDamage,
  type MoveInfo,
  verdictText,
  zeroStages,
} from '@/lib/champions/damage'

/** 上游标准属性 id 子集（足够覆盖用例） */
const T = {
  normal: 1,
  fighting: 2,
  flying: 3,
  ground: 5,
  rock: 6,
  bug: 7,
  steel: 9,
  fire: 10,
  water: 11,
  grass: 12,
  electric: 13,
  psychic: 14,
  ice: 15,
  dragon: 16,
}

interface Rel {
  double?: number[]
  half?: number[]
  none?: number[]
}

function typeRow(id: number, identifier: string, nameZh: string, rel: Rel): TypeRow {
  return {
    id,
    identifier,
    nameZh,
    damageRelations: {
      doubleDamageTo: rel.double ?? [],
      halfDamageTo: rel.half ?? [],
      noDamageTo: rel.none ?? [],
      doubleDamageFrom: [],
      halfDamageFrom: [],
      noDamageFrom: [],
    },
    moveDamageClass: null,
    syncedAt: 0,
  }
}

const typesById = new Map<number, TypeRow>(
  [
    typeRow(T.normal, 'normal', '一般', {}),
    typeRow(T.fighting, 'fighting', '格斗', { double: [T.normal, T.rock, T.steel] }),
    typeRow(T.flying, 'flying', '飞行', { double: [T.grass, T.fighting, T.bug], half: [T.electric, T.rock, T.steel] }),
    typeRow(T.ground, 'ground', '地面', { double: [T.fire, T.electric, T.rock, T.steel], half: [T.bug, T.grass] }),
    typeRow(T.rock, 'rock', '岩石', { double: [T.fire, T.ice, T.flying, T.bug], half: [T.fighting, T.ground, T.steel] }),
    typeRow(T.bug, 'bug', '虫', { double: [T.grass, T.psychic], half: [T.fire, T.fighting] }),
    typeRow(T.steel, 'steel', '钢', { double: [T.ice], half: [T.fire, T.water, T.steel] }),
    typeRow(T.fire, 'fire', '火', { double: [T.bug, T.steel, T.grass, T.ice], half: [T.fire, T.water, T.rock, T.dragon] }),
    typeRow(T.water, 'water', '水', { double: [T.ground, T.rock, T.fire], half: [T.water, T.grass, T.dragon] }),
    typeRow(T.grass, 'grass', '草', { double: [T.ground, T.rock, T.water], half: [T.fire, T.grass, T.flying, T.bug, T.dragon, T.steel] }),
    typeRow(T.electric, 'electric', '电', { double: [T.flying, T.water], half: [T.grass, T.electric], none: [T.ground] }),
    typeRow(T.psychic, 'psychic', '超能力', { double: [T.fighting], half: [T.psychic, T.steel] }),
    typeRow(T.ice, 'ice', '冰', { double: [T.flying, T.ground, T.grass, T.dragon], half: [T.fire, T.water, T.ice, T.steel] }),
    typeRow(T.dragon, 'dragon', '龙', { double: [T.dragon], half: [T.steel] }),
  ].map((t) => [t.id, t]),
)

function fighter(over: Partial<FighterInput> = {}): FighterInput {
  return {
    typeIds: [],
    stats: { hp: 200, attack: 100, defense: 100, 'special-attack': 100, 'special-defense': 100, speed: 100 },
    currentHp: 200,
    stages: zeroStages(),
    ...over,
  }
}

function move(over: Partial<MoveInfo> = {}): MoveInfo {
  return {
    id: 1,
    identifier: 'tackle',
    typeId: T.normal,
    damageClass: 'physical',
    power: 100,
    priority: 0,
    target: 'selected-pokemon',
    ...over,
  }
}

function input(over: Partial<CalcInput> = {}): CalcInput {
  return {
    move: move(),
    attacker: fighter(),
    defender: fighter(),
    attackerMods: defaultMods(),
    burn: false,
    helping: false,
    screens: noScreens(),
    weather: 'none',
    terrain: 'none',
    doubles: false,
    typesById,
    ...over,
  }
}

describe('五舍六入 halfDownFrac', () => {
  it.each([
    [frac(801, 2), 400], // 400.5 → 舍
    [frac(2003, 5), 401], // 400.6 → 入
    [frac(2002, 5), 400], // 400.4 → 舍
    [frac(400), 400], // 整数不动
  ])('%o → %i', (f, expected) => {
    expect(halfDownFrac(f)).toBe(expected)
  })
})

describe('typeEffectiveness（含乱流压制）', () => {
  const charizard = [T.fire, T.flying]
  it('常规连乘：岩石打火+飞 = 4×', () => {
    expect(effNum(T.rock, charizard)).toBe(4)
  })
  it('乱流：电 1× / 冰 ½× / 岩 2×（喷火龙）', () => {
    expect(effNum(T.electric, charizard, true)).toBe(1)
    expect(effNum(T.ice, charizard, true)).toBeCloseTo(0.5)
    expect(effNum(T.rock, charizard, true)).toBe(2)
    // 无乱流对照
    expect(effNum(T.electric, charizard)).toBe(2)
    expect(effNum(T.rock, charizard)).toBe(4)
  })
  it('免疫一票否决：电打地面', () => {
    const r = typeEffectiveness(T.electric, [T.ground], typesById)
    expect(r.immune).toBe(true)
    expect(r.multiplier.n).toBe(0)
  })
})

function effNum(moveId: number, defIds: number[], winds = false): number {
  const r = typeEffectiveness(moveId, defIds, typesById, { winds })
  return r.multiplier.n / r.multiplier.d
}

describe('stageMultiplier', () => {
  it('正向 ×(2+s)/2、负向 2/(2-s)', () => {
    expect(stageMultiplier(2, 'atk', false).n / stageMultiplier(2, 'atk', false).d).toBe(2)
    expect(stageMultiplier(-2, 'atk', false).n / stageMultiplier(-2, 'atk', false).d).toBe(0.5)
  })
  it('暴击钳制：攻方负段无效、防方正段无效', () => {
    expect(stageMultiplier(-2, 'atk', true).n).toBe(2)
    expect(stageMultiplier(2, 'def', true).n / stageMultiplier(2, 'def', true).d).toBe(1)
  })
})

describe('calcMoveDamage 基础管线', () => {
  // bd = floor(floor(22×100×100/100)/50)+2 = 46
  it('无 STAB 无修正：普通 39..46、暴击 58..69', () => {
    const { normal, crit } = calcMoveDamage(input())
    expect([normal.minDamage, normal.maxDamage]).toEqual([39, 46])
    expect([crit.minDamage, crit.maxDamage]).toEqual([58, 69])
    expect(crit.factors).toContain('击中要害 ×1.5')
  })
  it('STAB 后段五舍六入：普通 58..69、暴击 87..103（103.5→103 非四舍五入）', () => {
    const { normal, crit } = calcMoveDamage(
      input({ attacker: fighter({ typeIds: [T.normal] }) }),
    )
    expect([normal.minDamage, normal.maxDamage]).toEqual([58, 69])
    expect([crit.minDamage, crit.maxDamage]).toEqual([87, 103])
  })
  it('狙击手暴击覆盖 ×2.25（含 STAB）：130..154', () => {
    const mods = { ...defaultMods(), critOverride: frac(9, 4) }
    const { crit } = calcMoveDamage(
      input({ attacker: fighter({ typeIds: [T.normal] }), attackerMods: mods }),
    )
    expect([crit.minDamage, crit.maxDamage]).toEqual([130, 154])
  })
  it('适应力 STAB 覆盖 ×2：78..92', () => {
    const mods = { ...defaultMods(), stabOverride: frac(2) }
    const { normal } = calcMoveDamage(
      input({ attacker: fighter({ typeIds: [T.normal] }), attackerMods: mods }),
    )
    expect([normal.minDamage, normal.maxDamage]).toEqual([78, 92])
  })
  it('克制 ×2 末段 floor：火打草 116..138', () => {
    const { normal } = calcMoveDamage(
      input({
        move: move({ identifier: 'flamethrower', typeId: T.fire }),
        attacker: fighter({ typeIds: [T.fire] }),
        defender: fighter({ typeIds: [T.grass] }),
      }),
    )
    expect(normal.typeMultiplier).toBe(2)
    expect([normal.minDamage, normal.maxDamage]).toEqual([116, 138])
  })
  it('免疫：电打地面', () => {
    const { normal } = calcMoveDamage(
      input({
        move: move({ identifier: 'thunderbolt', typeId: T.electric, damageClass: 'special' }),
        defender: fighter({ typeIds: [T.ground] }),
      }),
    )
    expect(normal.immune).toBe(true)
    expect(normal.rolls).toEqual([])
  })
  it('技师类威力 ×1.5：power40→60 → bd 28 → 23..28', () => {
    const mods = { ...defaultMods(), powerMult: frac(3, 2) }
    const { normal } = calcMoveDamage(
      input({ move: move({ power: 40 }), attackerMods: mods }),
    )
    expect([normal.minDamage, normal.maxDamage]).toEqual([23, 28])
  })
  it('占当前HP%：敌 currentHp 50 → 78%~92%', () => {
    const { normal } = calcMoveDamage(input({ defender: fighter({ currentHp: 50 }) }))
    expect(normal.hpPctMin).toBeCloseTo(78)
    expect(normal.hpPctMax).toBeCloseTo(92)
  })
  it('变化招式 status:true', () => {
    const { normal } = calcMoveDamage(
      input({ move: move({ power: null, damageClass: 'status' }) }),
    )
    expect(normal.status).toBe(true)
  })
})

describe('段位', () => {
  it('攻+2 → bd 90 → 76..90', () => {
    const a = fighter({ stages: { ...zeroStages(), attack: 2 } })
    const { normal } = calcMoveDamage(input({ attacker: a }))
    expect([normal.minDamage, normal.maxDamage]).toEqual([76, 90])
  })
  it('防-1 → def 66.67 → bd 68 → 57..68', () => {
    const d = fighter({ stages: { ...zeroStages(), defense: -1 } })
    const { normal } = calcMoveDamage(input({ defender: d }))
    expect([normal.minDamage, normal.maxDamage]).toEqual([57, 68])
  })
  it('暴击钳制段：攻-2 普通 20..24、暴击行不受负段影响 58..69', () => {
    const a = fighter({ stages: { ...zeroStages(), attack: -2 } })
    const { normal, crit } = calcMoveDamage(input({ attacker: a }))
    expect([normal.minDamage, normal.maxDamage]).toEqual([20, 24])
    expect([crit.minDamage, crit.maxDamage]).toEqual([58, 69])
  })
})

describe('天气', () => {
  const fireMove = input({ move: move({ identifier: 'flamethrower', typeId: T.fire }) })
  const waterMove = input({
    move: move({ identifier: 'surf', typeId: T.water, damageClass: 'special' }),
  })
  it('大晴天：火 ×1.5 → 58..69；水 ×0.5 → 19..23', () => {
    const sun = 'sun' as const
    const fire = calcMoveDamage({ ...fireMove, weather: sun }).normal
    expect([fire.minDamage, fire.maxDamage]).toEqual([58, 69])
    const water = calcMoveDamage({ ...waterMove, weather: sun }).normal
    expect([water.minDamage, water.maxDamage]).toEqual([19, 23])
  })
  it('下雨：水 ×1.5 → 58..69', () => {
    const r = calcMoveDamage({ ...waterMove, weather: 'rain' }).normal
    expect([r.minDamage, r.maxDamage]).toEqual([58, 69])
  })
  it('大雨：水 ×1.5 → 58..69，火攻招 blocked=weather', () => {
    const water = calcMoveDamage({ ...waterMove, weather: 'heavyRain' }).normal
    expect([water.minDamage, water.maxDamage]).toEqual([58, 69])
    expect(calcMoveDamage({ ...fireMove, weather: 'heavyRain' }).normal.blocked).toBe('weather')
  })
  it('大日照：火 ×1.5 → 58..69，水攻招 blocked=weather；变化火招不失败', () => {
    const fire = calcMoveDamage({ ...fireMove, weather: 'harshSun' }).normal
    expect([fire.minDamage, fire.maxDamage]).toEqual([58, 69])
    expect(calcMoveDamage({ ...waterMove, weather: 'harshSun' }).normal.blocked).toBe('weather')
    const statusFire = calcMoveDamage({
      ...input({ move: move({ typeId: T.fire, power: null, damageClass: 'status' }) }),
      weather: 'harshSun',
    }).normal
    expect(statusFire.blocked).toBeNull()
    expect(statusFire.status).toBe(true)
  })
  it('乱流伤害：岩打火+飞 2×（非4×）→ 78..92', () => {
    const { normal } = calcMoveDamage(
      input({
        move: move({ identifier: 'rock-slide', typeId: T.rock }),
        defender: fighter({ typeIds: [T.fire, T.flying] }),
        weather: 'strongWinds',
      }),
    )
    expect(normal.typeMultiplier).toBe(2)
    expect([normal.minDamage, normal.maxDamage]).toEqual([78, 92])
  })
  it('沙暴：岩石受击方特防 ×1.5（水打岩 ×2 基准 78..92 → 52..62）', () => {
    const special = input({
      move: move({ identifier: 'surf', typeId: T.water, damageClass: 'special' }),
      defender: fighter({ typeIds: [T.rock] }),
    })
    const sand = calcMoveDamage({ ...special, weather: 'sand' }).normal
    expect([sand.minDamage, sand.maxDamage]).toEqual([52, 62])
    expect(sand.factors).toContain('沙暴：岩石特防 ×1.5')
    const noSand = calcMoveDamage(special).normal
    expect([noSand.minDamage, noSand.maxDamage]).toEqual([78, 92])
  })
  it('下雪：冰受击方防御 ×1.5 → 26..31', () => {
    const snow = calcMoveDamage(
      input({ defender: fighter({ typeIds: [T.ice] }), weather: 'snow' }),
    ).normal
    expect([snow.minDamage, snow.maxDamage]).toEqual([26, 31])
    expect(snow.factors).toContain('下雪：冰防御 ×1.5')
  })
})

describe('resolveMoveType 变属性招式', () => {
  const weatherBall = move({ identifier: 'weather-ball', typeId: T.normal, damageClass: 'special', power: 50 })
  it('气象球：雨→水、晴→火、雪→冰、沙→岩、乱流→普通', () => {
    expect(resolveMoveType(weatherBall, 'rain', 'none', typesById)).toBe(T.water)
    expect(resolveMoveType(weatherBall, 'sun', 'none', typesById)).toBe(T.fire)
    expect(resolveMoveType(weatherBall, 'snow', 'none', typesById)).toBe(T.ice)
    expect(resolveMoveType(weatherBall, 'sand', 'none', typesById)).toBe(T.rock)
    expect(resolveMoveType(weatherBall, 'strongWinds', 'none', typesById)).toBe(T.normal)
  })
  it('大雨下气象球=水招：不失败、威力×2 且吃大雨 ×1.5（power100 bd=46 → 69 → 58..69）', () => {
    const { normal } = calcMoveDamage(
      input({ move: weatherBall, weather: 'heavyRain' }),
    )
    expect(normal.blocked).toBeNull()
    expect(normal.factors).toContain('变为水属性')
    expect(normal.factors).toContain('气象球：天气中威力 ×2')
    expect([normal.minDamage, normal.maxDamage]).toEqual([58, 69])
  })
  it('大晴天气象球=火招：威力×2 + 晴天火 ×1.5 → 58..69；乱流不加倍、保持普通 50 → 20..24', () => {
    const sun = calcMoveDamage(input({ move: weatherBall, weather: 'sun' })).normal
    expect(sun.factors).toContain('变为火属性')
    expect(sun.factors).toContain('天气：火 ×1.5')
    expect([sun.minDamage, sun.maxDamage]).toEqual([58, 69])
    const winds = calcMoveDamage(input({ move: weatherBall, weather: 'strongWinds' })).normal
    expect(winds.factors).not.toContain('气象球：天气中威力 ×2')
    expect([winds.minDamage, winds.maxDamage]).toEqual([20, 24])
  })
  it('大日照下气象球=火招：不失败、水招才失败', () => {
    const { normal } = calcMoveDamage(input({ move: weatherBall, weather: 'harshSun' }))
    expect(normal.blocked).toBeNull()
    expect(normal.typeMultiplier).toBe(1)
  })
  const terrainPulse = move({ identifier: 'terrain-pulse', typeId: T.normal, damageClass: 'special', power: 50 })
  it('大地之力随场地：电气→电、无场地→普通；fixture 缺妖精行时薄雾回退原属性', () => {
    expect(resolveMoveType(terrainPulse, 'none', 'electric', typesById)).toBe(T.electric)
    expect(resolveMoveType(terrainPulse, 'none', 'none', typesById)).toBe(T.normal)
    expect(resolveMoveType(terrainPulse, 'none', 'misty', typesById)).toBe(T.normal)
  })
})

describe('场地', () => {
  const electricMove = input({
    move: move({ identifier: 'thunderbolt', typeId: T.electric, damageClass: 'special' }),
  })
  it('电气场地：电 ×1.3 → bd 46 → 60 → 51..60', () => {
    const { normal } = calcMoveDamage({ ...electricMove, terrain: 'electric' })
    expect([normal.minDamage, normal.maxDamage]).toEqual([51, 60])
  })
  it('青草场地：草 ×1.3 → 51..60', () => {
    const { normal } = calcMoveDamage(
      input({ move: move({ identifier: 'leaf-blade', typeId: T.grass }), terrain: 'grassy' }),
    )
    expect([normal.minDamage, normal.maxDamage]).toEqual([51, 60])
  })
  it('青草场地：仅地震/重踏/震级 ×0.5，其他地面招（十万马力）不受影响', () => {
    const { normal } = calcMoveDamage(
      input({ move: move({ identifier: 'earthquake', typeId: T.ground }), terrain: 'grassy' }),
    )
    expect(normal.factors).toContain('青草场地：地震/重踏/震级 ×0.5')
    expect([normal.minDamage, normal.maxDamage]).toEqual([19, 23])
    // 非青草场地对照
    const plain = calcMoveDamage(input({ move: move({ identifier: 'earthquake', typeId: T.ground }) })).normal
    expect([plain.minDamage, plain.maxDamage]).toEqual([39, 46])
    // 重踏 60：bd 28 → 14 → 11..14
    const bulldoze = calcMoveDamage(
      input({ move: move({ identifier: 'bulldoze', typeId: T.ground, power: 60 }), terrain: 'grassy' }),
    ).normal
    expect([bulldoze.minDamage, bulldoze.maxDamage]).toEqual([11, 14])
    // 震级 70：bd 32 → 16 → 13..16
    const magnitude = calcMoveDamage(
      input({ move: move({ identifier: 'magnitude', typeId: T.ground, power: 70 }), terrain: 'grassy' }),
    ).normal
    expect([magnitude.minDamage, magnitude.maxDamage]).toEqual([13, 16])
    // 十万马力 95：bd 43 不吃减半，与无场地一致
    const hhGrassy = calcMoveDamage(
      input({ move: move({ identifier: 'high-horsepower', typeId: T.ground, power: 95 }), terrain: 'grassy' }),
    ).normal
    const hhPlain = calcMoveDamage(
      input({ move: move({ identifier: 'high-horsepower', typeId: T.ground, power: 95 }) }),
    ).normal
    expect(hhGrassy.factors).not.toContain('青草场地：地震/重踏/震级 ×0.5')
    expect([hhGrassy.minDamage, hhGrassy.maxDamage]).toEqual([36, 43])
    expect([hhPlain.minDamage, hhPlain.maxDamage]).toEqual([36, 43])
  })
  it('薄雾场地：龙 ×0.5 → 19..23', () => {
    const { normal } = calcMoveDamage(
      input({ move: move({ identifier: 'outrage', typeId: T.dragon }), terrain: 'misty' }),
    )
    expect([normal.minDamage, normal.maxDamage]).toEqual([19, 23])
  })
  it('精神场地：超能 ×1.3 → 51..60；先制招 blocked；非先制不受影响', () => {
    const psychicMove = input({
      move: move({ identifier: 'psychic', typeId: T.psychic, damageClass: 'special' }),
    })
    const boost = calcMoveDamage({ ...psychicMove, terrain: 'psychic' }).normal
    expect([boost.minDamage, boost.maxDamage]).toEqual([51, 60])
    const prio = calcMoveDamage(
      input({ move: move({ identifier: 'extreme-speed', priority: 2 }), terrain: 'psychic' }),
    ).normal
    expect(prio.blocked).toBe('psychic-terrain')
    const noPrio = calcMoveDamage(
      input({ move: move({ identifier: 'extreme-speed', priority: 0 }), terrain: 'psychic' }),
    ).normal
    expect(noPrio.blocked).toBeNull()
  })
  const expandingForce = move({ identifier: 'expanding-force', typeId: T.psychic, damageClass: 'special', power: 80 })
  it('广域战力（单打）：精神场地威力×1.5与场地×1.3叠乘 → 59..70（修复前40..48）；暴击 89..105', () => {
    const plain = calcMoveDamage(input({ move: expandingForce })).normal
    expect([plain.minDamage, plain.maxDamage]).toEqual([31, 37])
    expect(plain.factors).not.toContain('精神场地：广域战力威力 ×1.5')
    const { normal, crit } = calcMoveDamage(input({ move: expandingForce, terrain: 'psychic' }))
    expect(normal.factors).toContain('精神场地 ×1.3')
    expect(normal.factors).toContain('精神场地：广域战力威力 ×1.5')
    expect([normal.minDamage, normal.maxDamage]).toEqual([59, 70])
    expect(crit.factors).toContain('击中要害 ×1.5')
    expect([crit.minDamage, crit.maxDamage]).toEqual([89, 105])
  })
  it('广域战力：双打+精神场地打全体吃 ×0.75 → 45..53；暴击 67..79；无场地/单打不受影响', () => {
    const { normal, crit } = calcMoveDamage(input({ move: expandingForce, terrain: 'psychic', doubles: true }))
    expect(normal.factors).toContain('双打范围减伤（精神场地广域战力打全体）×0.75')
    expect([normal.minDamage, normal.maxDamage]).toEqual([45, 53])
    expect([crit.minDamage, crit.maxDamage]).toEqual([67, 79])
    const noTerrain = calcMoveDamage(input({ move: expandingForce, doubles: true })).normal
    expect(noTerrain.factors).not.toContain('双打范围减伤（精神场地广域战力打全体）×0.75')
    expect([noTerrain.minDamage, noTerrain.maxDamage]).toEqual([31, 37])
  })
  it('广域战力：精神场地下 STAB/克制段顺序不受威力加成影响 → 176..210', () => {
    const { normal } = calcMoveDamage(
      input({
        move: expandingForce,
        terrain: 'psychic',
        attacker: fighter({ typeIds: [T.psychic] }),
        defender: fighter({ typeIds: [T.fighting] }),
      }),
    )
    expect([normal.minDamage, normal.maxDamage]).toEqual([176, 210])
  })
})

describe('屏幕/帮助/灼伤/双打', () => {
  const reflect = { reflect: true, lightScreen: false, auroraVeil: false }
  it('反射壁物理 ×0.5 → 19..23；对特殊无效', () => {
    const { normal } = calcMoveDamage(input({ screens: reflect }))
    expect([normal.minDamage, normal.maxDamage]).toEqual([19, 23])
    const special = calcMoveDamage(
      input({ move: move({ damageClass: 'special' }), screens: reflect }),
    ).normal
    expect([special.minDamage, special.maxDamage]).toEqual([39, 46])
  })
  it('Champions 口径：急所无视壁（反射壁下暴击 58..69，无壁徽标）', () => {
    const { crit } = calcMoveDamage(input({ screens: reflect }))
    expect([crit.minDamage, crit.maxDamage]).toEqual([58, 69])
    expect(crit.factors.some((f) => f.startsWith('反射壁'))).toBe(false)
    const light = calcMoveDamage(
      input({ move: move({ damageClass: 'special' }), screens: { reflect: false, lightScreen: true, auroraVeil: false } }),
    ).crit
    expect([light.minDamage, light.maxDamage]).toEqual([58, 69])
    const aurora = calcMoveDamage(input({ screens: { ...noScreens(), auroraVeil: true } })).crit
    expect([aurora.minDamage, aurora.maxDamage]).toEqual([58, 69])
  })
  it('光墙特殊 ×0.5；极光幕两者皆然 → 19..23', () => {
    const special = calcMoveDamage(
      input({ move: move({ damageClass: 'special' }), screens: { reflect: false, lightScreen: true, auroraVeil: false } }),
    ).normal
    expect([special.minDamage, special.maxDamage]).toEqual([19, 23])
    const aurora = calcMoveDamage(
      input({ screens: { reflect: false, lightScreen: false, auroraVeil: true } }),
    ).normal
    expect([aurora.minDamage, aurora.maxDamage]).toEqual([19, 23])
  })
  it('双打：仅范围招 ×0.75（单体招不变）；范围招叠加屏幕 ×2/3 → 19..23', () => {
    const spread = move({ target: 'all-opponents' })
    const { normal } = calcMoveDamage(input({ doubles: true, move: spread, screens: reflect }))
    expect([normal.minDamage, normal.maxDamage]).toEqual([19, 23])
    const spreadOnly = calcMoveDamage(input({ doubles: true, move: spread })).normal
    expect([spreadOnly.minDamage, spreadOnly.maxDamage]).toEqual([28, 34])
    const single = calcMoveDamage(input({ doubles: true })).normal
    expect([single.minDamage, single.maxDamage]).toEqual([39, 46])
    const nullTarget = calcMoveDamage(input({ doubles: true, move: move({ target: null }) })).normal
    expect([nullTarget.minDamage, nullTarget.maxDamage]).toEqual([39, 46])
  })
  it('帮助 ×1.5 → 58..69', () => {
    const { normal } = calcMoveDamage(input({ helping: true }))
    expect([normal.minDamage, normal.maxDamage]).toEqual([58, 69])
  })
  it('灼伤物理 ×0.5 → 19..23；毅力豁免回到 39..46；特殊不受影响', () => {
    const burned = calcMoveDamage(input({ burn: true })).normal
    expect([burned.minDamage, burned.maxDamage]).toEqual([19, 23])
    const guts = calcMoveDamage(
      input({ burn: true, attackerMods: { ...defaultMods(), burnImmune: true } }),
    ).normal
    expect([guts.minDamage, guts.maxDamage]).toEqual([39, 46])
    const special = calcMoveDamage(
      input({ burn: true, move: move({ damageClass: 'special' }) }),
    ).normal
    expect([special.minDamage, special.maxDamage]).toEqual([39, 46])
  })
})

describe('道具末段 ×finalMult（生命宝珠锚点）', () => {
  const orb = { ...defaultMods(), finalMult: frac(13, 10) }
  it('无 STAB：bd 46 → rolls 39..46 → ×1.3 五舍六入 → 51..60', () => {
    const { normal } = calcMoveDamage(input({ attackerMods: orb }))
    expect([normal.minDamage, normal.maxDamage]).toEqual([51, 60])
  })
  it('含 STAB（×2 覆盖）：STAB 后 58..69 → ×1.3 → 75..90', () => {
    const mods = { ...orb, stabOverride: frac(2) }
    const { normal } = calcMoveDamage(
      input({ attacker: fighter({ typeIds: [T.normal] }), move: move(), attackerMods: mods }),
    )
    expect([normal.minDamage, normal.maxDamage]).toEqual([101, 120])
  })
})

describe('参照计算器回归锚点（赛富豪/超级耿鬼，双打）', () => {
  const ghost = typeRow(17, 'ghost', '幽灵', { double: [T.psychic, 17] })
  const poison = typeRow(4, 'poison', '毒', {})
  const refTypes = new Map(typesById).set(ghost.id, ghost).set(poison.id, poison)
  /** 赛富豪 特攻187 幽灵系+生命宝珠 vs 超级耿鬼 幽灵/毒 特防143 HP167 */
  function gholdengoInput(): CalcInput {
    return {
      move: move({ identifier: 'shadow-ball', typeId: ghost.id, damageClass: 'special', power: 80 }),
      attacker: fighter({ typeIds: [T.steel, ghost.id], stats: { hp: 179, attack: 72, defense: 115, 'special-attack': 187, 'special-defense': 111, speed: 136 } }),
      defender: fighter({ typeIds: [ghost.id, poison.id], stats: { hp: 167, attack: 76, defense: 100, 'special-attack': 209, 'special-defense': 143, speed: 156 }, currentHp: 167 }),
      attackerMods: { ...defaultMods(), finalMult: frac(13, 10) },
      burn: false,
      helping: false,
      screens: noScreens(),
      weather: 'none',
      terrain: 'grassy',
      doubles: true,
      typesById: refTypes,
    }
  }
  it('暗影球 156..187（bd 48 ×1.3 末段，单体招在双打不减伤）', () => {
    const { normal } = calcMoveDamage(gholdengoInput())
    expect([normal.minDamage, normal.maxDamage]).toEqual([156, 187])
  })
  it('超级耿鬼 暗影球 170..204（bd 68，无道具）', () => {
    const base = gholdengoInput()
    const { normal } = calcMoveDamage({
      ...base,
      attacker: base.defender,
      defender: base.attacker,
      attackerMods: defaultMods(),
    })
    expect([normal.minDamage, normal.maxDamage]).toEqual([170, 204])
  })
  it('十万伏特 58..69（bd 53，×1.3 末段）', () => {
    const base = gholdengoInput()
    const { normal } = calcMoveDamage({
      ...base,
      move: move({ identifier: 'thunderbolt', typeId: T.electric, damageClass: 'special', power: 90 }),
    })
    expect([normal.minDamage, normal.maxDamage]).toEqual([58, 69])
  })
  it('淘金潮 87..103（bd 71，范围招双打 ×0.75 后进 preRandom，STAB 后 ×1.3 末段）', () => {
    const base = gholdengoInput()
    const { normal } = calcMoveDamage({
      ...base,
      move: move({ identifier: 'make-it-rain', typeId: T.steel, damageClass: 'special', power: 120, target: 'all-opponents' }),
      attackerMods: { ...defaultMods(), finalMult: frac(13, 10) },
    })
    expect([normal.minDamage, normal.maxDamage]).toEqual([87, 103])
  })
})

describe('受击方减伤特性（坚硬岩石锚点：青草制造者藤藤蛇猿 vs 超甲狂犀）', () => {
  /** 参照计算器图：青草滑梯 203~246 / 急速折返 44~53（青草场地×1.3、生命宝珠末段、双打单体招） */
  function rillaboomInput(defenderAbility: CalcInput['defenderAbility']): CalcInput {
    return {
      move: move({ identifier: 'grassy-glide', typeId: T.grass, damageClass: 'physical', power: 55 }),
      attacker: fighter({ typeIds: [T.grass], stats: { hp: 207, attack: 194, defense: 110, 'special-attack': 72, 'special-defense': 90, speed: 107 }, currentHp: 207 }),
      defender: fighter({ typeIds: [T.ground, T.rock], stats: { hp: 222, attack: 211, defense: 152, 'special-attack': 67, 'special-defense': 75, speed: 60 }, currentHp: 222 }),
      attackerMods: { ...defaultMods(), finalMult: frac(13, 10) },
      defenderAbility,
      burn: false,
      helping: false,
      screens: noScreens(),
      weather: 'none',
      terrain: 'grassy',
      doubles: true,
      typesById,
    }
  }
  const solidRock = { mult: frac(3, 4), label: '坚硬岩石：克制伤害 ×0.75' }

  it('青草滑梯 203..246（相性 4×→×3/4=3×，bd 32 → preRandom 42）', () => {
    const { normal } = calcMoveDamage(rillaboomInput(solidRock))
    expect([normal.minDamage, normal.maxDamage]).toEqual([203, 246])
  })
  it('无减伤特性时 270..328（4× 全额）', () => {
    const { normal } = calcMoveDamage(rillaboomInput(null))
    expect([normal.minDamage, normal.maxDamage]).toEqual([270, 328])
  })
  it('相性 ≤1 不吃减伤：急速折返 44..53（虫对地面/岩石 ½×2=1）', () => {
    const base = rillaboomInput(solidRock)
    const { normal } = calcMoveDamage({
      ...base,
      move: move({ identifier: 'u-turn', typeId: T.bug, damageClass: 'physical', power: 70 }),
    })
    expect([normal.minDamage, normal.maxDamage]).toEqual([44, 53])
  })
})

describe('turnsToKo', () => {
  it('HP300 每击100 + 每回合18回复 → 4 回合', () => {
    expect(turnsToKo(300, 300, 100, { perTurn: 18, sitrus: false })).toBe(4)
  })
  it('文柚果一次性：HP300 每击120 → 无果 3 回合、有果 4 回合', () => {
    expect(turnsToKo(300, 300, 120, { perTurn: 0, sitrus: false })).toBe(3)
    expect(turnsToKo(300, 300, 120, { perTurn: 0, sitrus: true })).toBe(4)
  })
  it('起始已半血：首回合结算即触发文柚果', () => {
    // 150 ≤ 300/2 → 第一击后 +75
    expect(turnsToKo(150, 300, 100, { perTurn: 0, sitrus: true })).toBe(3)
    expect(turnsToKo(150, 300, 100, { perTurn: 0, sitrus: false })).toBe(2)
  })
  it('弱点果首击减半：HP200 每击100 → 2 回合变 3 回合', () => {
    expect(turnsToKo(200, 200, 100, { perTurn: 0, sitrus: false }, frac(1, 2))).toBe(3)
    expect(turnsToKo(200, 200, 100, { perTurn: 0, sitrus: false })).toBe(2)
  })
  it('回复 ≥ 伤害 → null', () => {
    expect(turnsToKo(100, 100, 10, { perTurn: 30, sitrus: false })).toBeNull()
  })
  it('回复不超过最大 HP', () => {
    expect(turnsToKo(290, 300, 50, { perTurn: 100, sitrus: false })).toBeNull()
  })
})

describe('verdictText', () => {
  const dmg = (min: number, max: number, over: Partial<MoveDamage> = {}): MoveDamage => ({
    blocked: null,
    immune: false,
    status: false,
    rolls: Array.from({ length: 16 }, (_, i) => Math.round(min + ((max - min) * i) / 15)),
    minDamage: min,
    maxDamage: max,
    hpPctMin: 0,
    hpPctMax: 0,
    typeMultiplier: 1,
    factors: [],
    ...over,
  })
  const baseCtx = {
    startHp: 200,
    maxHp: 200,
    heal: { perTurn: 0, sitrus: false },
    firstHitMult: null,
    healSources: [],
  }
  it('确定击杀！/ 确定N次攻击击倒 + 回复后缀', () => {
    expect(verdictText(dmg(250, 300), baseCtx)).toBe('确定击杀！')
    expect(
      verdictText(dmg(100, 130), { ...baseCtx, startHp: 300, maxHp: 300, heal: { perTurn: 18, sitrus: false }, healSources: ['吃剩的东西回复'] }),
    ).toBe('确定4次攻击击倒（在吃剩的东西回复后）')
  })
  it('一击必杀但首击被弱点果折半 → 不再是确定击杀', () => {
    expect(
      verdictText(dmg(100, 130), { ...baseCtx, firstHitMult: frac(1, 2) }),
    ).toBe('确定3次攻击击倒（弱点果首击减半）')
  })
  it('可能击杀（x/16）：min 打不死（回复拉锯）但高档位可秒', () => {
    const d = dmg(9, 11)
    expect(
      verdictText(d, { ...baseCtx, startHp: 10, maxHp: 10, heal: { perTurn: 9, sitrus: false } }),
    ).toMatch(/^可能击杀（\d+\/16）$/)
  })
  it('无法击倒 / 免疫 / 变化 / 天气失败 / 先制无效', () => {
    expect(verdictText(dmg(9, 10), { ...baseCtx, startHp: 100, maxHp: 100, heal: { perTurn: 20, sitrus: false } })).toBe('无法击倒')
    expect(verdictText(dmg(0, 0, { immune: true }), baseCtx)).toBe('免疫')
    expect(verdictText(dmg(0, 0, { status: true }), baseCtx)).toBe('变化招式')
    expect(verdictText(dmg(0, 0, { blocked: 'weather' }), { ...baseCtx, weatherFailText: '火属性攻击招式在大日照下使用失败' })).toBe('火属性攻击招式在大日照下使用失败')
    expect(verdictText(dmg(0, 0, { blocked: 'psychic-terrain' }), baseCtx)).toBe('被精神场地无效')
  })
})

describe('finalStatsOf', () => {
  const nature: NatureRow = {
    id: 1,
    identifier: 'modest',
    nameZh: '保守',
    increasedStat: 'special-attack',
    decreasedStat: 'attack',
    syncedAt: 0,
  }
  it('对齐 championStat：HP=base+sp+75，其余含性格修正', () => {
    const base: PokemonRow['stats'] = { hp: 80, attack: 100, defense: 100, 'special-attack': 100, 'special-defense': 100, speed: 100 }
    const sp = { hp: 32, attack: 0, defense: 0, 'special-attack': 32, 'special-defense': 0, speed: 2 }
    const f = finalStatsOf(base, sp, nature)
    expect(f.hp).toBe(80 + 32 + 75)
    expect(f.attack).toBe(Math.floor((100 + 20) * 0.9))
    expect(f['special-attack']).toBe(Math.floor((100 + 20 + 32) * 1.1))
    expect(f.speed).toBe(122)
  })
})

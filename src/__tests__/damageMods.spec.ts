import { describe, expect, it } from 'vitest'

import { fracToNumber, type MoveInfo } from '@/lib/champions/damage'
import {
  firstHitMultiplier,
  parseAbilityDefense,
  parseItemEffect,
  resolveAttackMods,
  resolveHealProfile,
  type AbilityLike,
} from '@/lib/champions/damageMods'
import type { ItemRow, TypeRow } from '@/db/schema'

/** 常用属性行（id 与线上 PokéAPI 一致），只留解析所需字段 */
function tRow(id: number, identifier: string, nameZh: string, doubleTo: number[] = []): TypeRow {
  return {
    id,
    identifier,
    nameZh,
    damageRelations: {
      doubleDamageTo: doubleTo,
      halfDamageTo: [],
      noDamageTo: [],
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
    tRow(1, 'normal', '一般'),
    tRow(5, 'ground', '地面', [4, 6, 10, 13]),
    tRow(6, 'rock', '岩石'),
    tRow(7, 'bug', '虫'),
    tRow(10, 'fire', '火'),
    tRow(11, 'water', '水'),
    tRow(12, 'grass', '草'),
    tRow(13, 'electric', '电'),
  ].map((t) => [t.id, t]),
)

function move(over: Partial<MoveInfo> = {}): MoveInfo {
  return {
    id: 1,
    identifier: 'tackle',
    typeId: 1,
    damageClass: 'physical',
    power: 40,
    priority: 0,
    target: 'selected-pokemon',
    ...over,
  }
}

function ability(identifier: string, nameZh: string | null = identifier): AbilityLike {
  return { identifier, nameZh }
}

function mkItem(over: Partial<ItemRow> & { id: number; identifier: string }): ItemRow {
  return {
    nameZh: null,
    cost: null,
    flingPower: null,
    isBattleItem: null,
    attributes: [],
    zhSyncedAt: null,
    ...over,
  }
}

describe('parseItemEffect（英文 short_effect → 结构化修正）', () => {
  it('属性提升道具：magnet → 电 ×1.2', () => {
    const eff = parseItemEffect(
      mkItem({
        id: 106,
        identifier: 'magnet',
        nameZh: '磁铁',
        effectEn: 'Held: Electric-Type moves from holder do 20% more damage.',
      }),
      typesById,
    )
    expect(eff?.powerTypeId).toBe(13)
    expect(eff?.powerPct).toBe(20)
  })

  it('减弱果：yache → 地面首击减半', () => {
    const eff = parseItemEffect(
      mkItem({
        id: 154,
        identifier: 'yache-berry',
        effectEn:
          'Held: Consumed when struck by a super-effective Ground-type attack to halve the damage.',
      }),
      typesById,
    )
    expect(eff?.protectTypeId).toBe(5)
  })

  it('吃剩的东西：Restores 1/16 → healPerTurn', () => {
    const eff = parseItemEffect(
      mkItem({
        id: 234,
        identifier: 'leftovers',
        effectEn: "Restores 1/16 (6.25%) holder's max HP at the end of each turn.",
      }),
      typesById,
    )
    expect(eff?.healPerTurn).toBe(true)
  })

  it('文柚果：1/2 阈值回复 1/4 → sitrus', () => {
    const eff = parseItemEffect(
      mkItem({
        id: 165,
        identifier: 'sitrus-berry',
        effectEn: 'Consumed at 1/2 max HP to recover 1/4 max HP.',
      }),
      typesById,
    )
    expect(eff?.sitrus).toBe(true)
  })

  it('讲究系列：攻 / 特攻 ×1.5', () => {
    const band = parseItemEffect(
      mkItem({ id: 220, identifier: 'choice-band', effectEn: 'Holder Physical attacks do 50% more damage.' }),
      typesById,
    )
    expect(band?.attackPct).toBe(50)
    const specs = parseItemEffect(
      mkItem({ id: 221, identifier: 'choice-specs', effectEn: 'Holder Special attacks do 50% more damage.' }),
      typesById,
    )
    expect(specs?.spAttackPct).toBe(50)
  })

  it('生命宝珠：通用 extra damage → finalPct', () => {
    const eff = parseItemEffect(
      mkItem({
        id: 265,
        identifier: 'life-orb',
        effectEn: "Holder's attacks inflict 30% extra damage, but holder loses 10% max HP each turn.",
      }),
      typesById,
    )
    expect(eff?.finalPct).toBe(30)
  })

  it('属性名查不到（乱码文案）→ null；无 effectEn → null', () => {
    expect(
      parseItemEffect(
        mkItem({
          id: 1,
          identifier: 'x',
          effectEn: 'Dragonfruit-Type moves from holder do 20% more damage.',
        }),
        typesById,
      ),
    ).toBeNull()
    expect(parseItemEffect(mkItem({ id: 2, identifier: 'y' }), typesById)).toBeNull()
    expect(
      parseItemEffect(mkItem({ id: 3, identifier: 'z', effectEn: null }), typesById),
    ).toBeNull()
  })
})

describe('resolveAttackMods：特性静态映射', () => {
  it('适应力 stabOverride ×2；狙击手 critOverride ×2.25', () => {
    expect(fracToNumber(resolveAttackMods({ move: move(), ability: ability('adaptability', '适应力'), typesById }).stabOverride!)).toBe(2)
    const sniper = resolveAttackMods({ move: move(), ability: ability('sniper', '狙击手'), typesById })
    expect(fracToNumber(sniper.critOverride!)).toBeCloseTo(2.25)
  })

  it('技术高手：威力 ≤60 触发、>60 不触发', () => {
    expect(fracToNumber(resolveAttackMods({ move: move({ power: 60 }), ability: ability('technician', '技术高手'), typesById }).powerMult)).toBe(1.5)
    expect(fracToNumber(resolveAttackMods({ move: move({ power: 70 }), ability: ability('technician', '技术高手'), typesById }).powerMult)).toBe(1)
  })

  it('大力士/纯力：攻击 ×2', () => {
    expect(fracToNumber(resolveAttackMods({ move: move(), ability: ability('huge-power', '怪力钳'), typesById }).attackMult)).toBe(2)
    expect(fracToNumber(resolveAttackMods({ move: move(), ability: ability('pure-power', '纯力'), typesById }).attackMult)).toBe(2)
  })

  it('毅力：灼伤时攻击 ×2 且豁免灼伤减半；未灼伤无效', () => {
    const guts = resolveAttackMods({ move: move(), ability: ability('guts', '毅力'), burned: true, typesById })
    expect(fracToNumber(guts.attackMult)).toBe(2)
    expect(guts.burnImmune).toBe(true)
    expect(fracToNumber(resolveAttackMods({ move: move(), ability: ability('guts', '毅力'), typesById }).attackMult)).toBe(1)
  })

  it('中毒激升：中毒时物理招 ×2（Champions M-D 口径）；特殊招/未中毒不触发', () => {
    const hit = resolveAttackMods({ move: move(), ability: ability('poison-boost', '中毒激升'), poisoned: true, typesById })
    expect(fracToNumber(hit.powerMult)).toBe(2)
    expect(hit.labels.some((l) => l.includes('中毒激升'))).toBe(true)
    expect(
      fracToNumber(resolveAttackMods({ move: move({ damageClass: 'special' }), ability: ability('poison-boost', '中毒激升'), poisoned: true, typesById }).powerMult),
    ).toBe(1)
    expect(
      fracToNumber(resolveAttackMods({ move: move(), ability: ability('poison-boost', '中毒激升'), typesById }).powerMult),
    ).toBe(1)
  })

  it('HP 条件特性：HP≤1/3 且招属性匹配才 ×1.5', () => {
    const cases = [
      ['overgrow', '茂盛', 12],
      ['blaze', '猛火', 10],
      ['torrent', '激流', 11],
      ['swarm', '虫之预感', 7],
    ] as const
    for (const [id, zh, typeId] of cases) {
      const hit = resolveAttackMods({
        move: move({ typeId }),
        ability: ability(id, zh),
        lowHp: true,
        typesById,
      })
      expect(fracToNumber(hit.powerMult)).toBe(1.5)
      expect(hit.labels.join()).toContain(`${zh}已生效 ×1.5（HP≤1/3）`)
      expect(fracToNumber(resolveAttackMods({ move: move({ typeId }), ability: ability(id, zh), typesById }).powerMult)).toBe(1)
      expect(fracToNumber(resolveAttackMods({ move: move({ typeId: 1 }), ability: ability(id, zh), lowHp: true, typesById }).powerMult)).toBe(1)
    }
  })

  it('道具修正并入：magnet 电招 ×1.2、讲究头带物理攻段 ×1.5、生命宝珠 final ×1.3', () => {
    const magnet = parseItemEffect(
      mkItem({ id: 106, identifier: 'magnet', nameZh: '磁铁', effectEn: 'Held: Electric-Type moves from holder do 20% more damage.' }),
      typesById,
    )!
    const elec = resolveAttackMods({ move: move({ typeId: 13 }), ability: null, itemEffect: magnet, typesById })
    expect(fracToNumber(elec.powerMult)).toBeCloseTo(1.2)
    expect(elec.labels.join()).toContain('电')
    // 非电招不加成
    expect(fracToNumber(resolveAttackMods({ move: move({ typeId: 1 }), ability: null, itemEffect: magnet, typesById }).powerMult)).toBe(1)

    const band = parseItemEffect(
      mkItem({ id: 220, identifier: 'choice-band', nameZh: '讲究头带', effectEn: 'Holder Physical attacks do 50% more damage.' }),
      typesById,
    )!
    expect(fracToNumber(resolveAttackMods({ move: move({ damageClass: 'physical' }), ability: null, itemEffect: band, typesById }).attackMult)).toBe(1.5)

    const orb = parseItemEffect(
      mkItem({ id: 265, identifier: 'life-orb', nameZh: '生命宝珠', effectEn: "Holder's attacks inflict 30% extra damage." }),
      typesById,
    )!
    expect(fracToNumber(resolveAttackMods({ move: move(), ability: null, itemEffect: orb, typesById }).finalMult)).toBeCloseTo(1.3)
  })

  it('无特性无道具 → defaultMods', () => {
    const mods = resolveAttackMods({ move: move(), ability: null, typesById })
    expect(mods.labels).toEqual([])
    expect(fracToNumber(mods.powerMult)).toBe(1)
    expect(mods.stabOverride).toBeNull()
  })
})

describe('受击侧：回复与弱点果', () => {
  const leftovers = parseItemEffect(
    mkItem({ id: 234, identifier: 'leftovers', nameZh: '吃剩下的东西', effectEn: "Restores 1/16 (6.25%) holder's max HP at the end of each turn." }),
    typesById,
  )!
  const sitrus = parseItemEffect(
    mkItem({ id: 165, identifier: 'sitrus-berry', nameZh: '文柚果', effectEn: 'Consumed at 1/2 max HP to recover 1/4 max HP.' }),
    typesById,
  )!

  it('resolveHealProfile：剩饭 1/16、青草再叠 1/16、文柚果 sitrus 标记', () => {
    expect(resolveHealProfile(leftovers, 200, 'none')).toEqual({ perTurn: 12, sitrus: false })
    expect(resolveHealProfile(leftovers, 200, 'grassy')).toEqual({ perTurn: 24, sitrus: false })
    expect(resolveHealProfile(null, 200, 'grassy')).toEqual({ perTurn: 12, sitrus: false })
    expect(resolveHealProfile(sitrus, 200, 'none')).toEqual({ perTurn: 0, sitrus: true })
    expect(resolveHealProfile(null, 200, 'none')).toEqual({ perTurn: 0, sitrus: false })
  })

  it('firstHitMultiplier：克制 + 属性对上 → 1/2；不被克制/属性不对 → null', () => {
    const yache = parseItemEffect(
      mkItem({ id: 154, identifier: 'yache-berry', nameZh: '番荔果', effectEn: 'Held: Consumed when struck by a super-effective Ground-type attack to halve the damage.' }),
      typesById,
    )!
    // 地面打火（typesById 里 ground.doubleDamageTo 含 10）→ 克制
    expect(fracToNumber(firstHitMultiplier(yache, 5, [10], typesById)!)).toBe(0.5)
    // 地面打水 → 不克制
    expect(firstHitMultiplier(yache, 5, [11], typesById)).toBeNull()
    // 番荔果只挡地面招
    expect(firstHitMultiplier(yache, 10, [5], typesById)).toBeNull()
    expect(firstHitMultiplier(null, 5, [10], typesById)).toBeNull()
  })
})

describe('parseAbilityDefense（受击方减伤特性：英文 short_effect 解析）', () => {
  function ab(identifier: string, effectEn: string | null, nameZh: string | null = identifier) {
    return { identifier, nameZh, effectEn }
  }
  it('坚硬岩石 solid-rock：克制伤害 ×3/4', () => {
    const r = parseAbilityDefense(
      ab('solid-rock', 'Decreases damage taken from super-effective moves by 1/4.', '坚硬岩石'),
    )
    expect(r).not.toBeNull()
    expect(fracToNumber(r!.mult)).toBeCloseTo(0.75)
    expect(r!.label).toContain('坚硬岩石')
  })
  it('过滤 filter 同文案模式 ×3/4', () => {
    const r = parseAbilityDefense(ab('filter', 'Decreases damage taken from super-effective moves by 1/4.', '过滤'))
    expect(fracToNumber(r!.mult)).toBeCloseTo(0.75)
  })
  it('棱甲 prism-armor「Reduces super-effective damage to 0.75×」→ ×3/4', () => {
    const r = parseAbilityDefense(ab('prism-armor', 'Reduces super-effective damage to 0.75×.', '棱甲铠甲'))
    expect(fracToNumber(r!.mult)).toBeCloseTo(0.75)
  })
  it('非减伤特性/缺 effectEn → null（静默忽略）', () => {
    expect(parseAbilityDefense(ab('multiscale', 'Halves damage taken from full HP.'))).toBeNull()
    expect(parseAbilityDefense(ab('sturdy', 'Prevents being KOed from full HP, leaving 1 HP instead.'))).toBeNull()
    expect(parseAbilityDefense(ab('solid-rock', null))).toBeNull()
    expect(parseAbilityDefense(null)).toBeNull()
  })
})

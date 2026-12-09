/**
 * 伤害计算器白名单修正层：特性静态映射 + 道具从同步的英文 short_effect 解析。
 * 与 damage.ts 一样保持纯函数（只依赖行数据类型，不触 DB），便于单测。
 */
import {
  defaultMods,
  frac,
  fracToNumber,
  mulFrac,
  typeIdOfIdentifier,
  typeEffectiveness,
  type Frac,
  type HealProfile,
  type MoveInfo,
  type MoveMods,
  type Terrain,
} from './damage'
import type { ItemRow, TypeRow } from '@/db/schema'

export interface AbilityLike {
  identifier: string
  nameZh: string | null
}

/** /item 英文 short_effect 解析出的结构化道具修正；全空即 parseItemEffect 返回 null */
export interface ItemEffect {
  name: string
  /** 属性提升道具（magnet 等）：该属性招 ×(1+N/100) */
  powerTypeId?: number
  powerPct?: number
  /** 讲究系列：攻 / 特攻 ×(1+N/100) */
  attackPct?: number
  spAttackPct?: number
  /** 生命宝珠等：最终伤害 ×(1+N/100)（反噬不计） */
  finalPct?: number
  /** 吃剩的东西类：回合末 +floor(maxHp/16) */
  healPerTurn?: boolean
  /** 文柚果类：首次 ≤½ 一次性 +floor(maxHp/4) */
  sitrus?: boolean
  /** 减弱果类：首次受到该属性克制招 ×1/2 */
  protectTypeId?: number
}

const POWER_BY_TYPE = /([A-Za-z]+)-[Tt]ype moves .*?(\d+)% more damage/
const PROTECT = /super-effective ([A-Za-z]+)-type attack to halve/i
const LEFTOVERS = /Restores 1\/16/
const SITRUS = /Consumed at 1\/2 max HP to recover 1\/4/
const CHOICE_RULES: readonly [RegExp, 'attackPct' | 'spAttackPct'][] = [
  [/Holder Physical attacks do (\d+)% more damage/, 'attackPct'],
  [/Holder Special attacks do (\d+)% more damage/, 'spAttackPct'],
  [/Increases Attack by (\d+)%/, 'attackPct'],
  [/Increases Special Attack by (\d+)%/, 'spAttackPct'],
]
const EXTRA_DAMAGE = /(\d+)% extra damage/

function typeIdOfEnglishName(word: string, typesById: Map<number, TypeRow>): number | undefined {
  const lower = word.toLowerCase()
  for (const t of typesById.values()) if (t.identifier === lower) return t.id
  return undefined
}

/** 解析失败（文案不认识 / 属性名查不到）返回 null，调用侧静默忽略该道具 */
export function parseItemEffect(
  item: ItemRow,
  typesById: Map<number, TypeRow>,
): ItemEffect | null {
  const text = item.effectEn
  if (!text) return null
  const eff: ItemEffect = { name: item.nameZh ?? item.identifier.replace(/-/g, ' ') }

  const power = POWER_BY_TYPE.exec(text)
  if (power) {
    const typeId = typeIdOfEnglishName(power[1]!, typesById)
    if (typeId !== undefined) {
      eff.powerTypeId = typeId
      eff.powerPct = Number(power[2])
    }
  }
  const protect = PROTECT.exec(text)
  if (protect) {
    const typeId = typeIdOfEnglishName(protect[1]!, typesById)
    if (typeId !== undefined) eff.protectTypeId = typeId
  }
  if (LEFTOVERS.test(text)) eff.healPerTurn = true
  if (SITRUS.test(text)) eff.sitrus = true
  for (const [re, key] of CHOICE_RULES) {
    const m = re.exec(text)
    if (m) {
      eff[key] = Number(m[1])
      break
    }
  }
  const extra = EXTRA_DAMAGE.exec(text)
  if (extra) eff.finalPct = Number(extra[1])

  return Object.keys(eff).length > 1 ? eff : null
}

/** HP 条件类特性（六世代口径）：特性 → 生效属性 identifier */
const HP_ABILITY_TYPE: Record<string, string> = {
  overgrow: 'grass',
  blaze: 'fire',
  torrent: 'water',
  swarm: 'bug',
}

export interface AttackModsInput {
  /** 属性匹配按生效属性：调用前先经 resolveMoveType 替换 typeId */
  move: MoveInfo
  ability: AbilityLike | null
  itemEffect?: ItemEffect | null
  burned?: boolean
  /** 攻方中毒（中毒激升触发条件） */
  poisoned?: boolean
  /** 攻方当前 HP ≤ 1/3 */
  lowHp?: boolean
  typesById: Map<number, TypeRow>
}

export function resolveAttackMods(input: AttackModsInput): MoveMods {
  const mods = defaultMods()
  const { move, ability: ab } = input
  if (ab) {
    const zh = ab.nameZh ?? ab.identifier
    switch (ab.identifier) {
      case 'adaptability':
        mods.stabOverride = frac(2)
        mods.labels.push(`${zh}：STAB ×2`)
        break
      case 'sniper':
        // 引擎在暴击段自带「狙击手：暴击 ×2.25」徽标，此处只给倍率
        mods.critOverride = frac(9, 4)
        break
      case 'technician':
        if (move.power !== null && move.power > 0 && move.power <= 60) {
          mods.powerMult = mulFrac(mods.powerMult, frac(3, 2))
          mods.labels.push(`${zh}：威力≤60 ×1.5`)
        }
        break
      case 'huge-power':
      case 'pure-power':
        mods.attackMult = mulFrac(mods.attackMult, frac(2))
        mods.labels.push(`${zh}：攻击 ×2`)
        break
      case 'guts':
        if (input.burned) {
          mods.attackMult = mulFrac(mods.attackMult, frac(2))
          mods.burnImmune = true
          mods.labels.push(`${zh}：灼伤时攻击 ×2`)
        }
        break
      case 'poison-boost':
        // Champions M-D 起 +50%→+100%；接触限制未建模
        if (input.poisoned && move.damageClass === 'physical') {
          mods.powerMult = mulFrac(mods.powerMult, frac(2))
          mods.labels.push(`${zh}：中毒时物理招 ×2`)
        }
        break
      default: {
        const typeIdent = HP_ABILITY_TYPE[ab.identifier]
        if (typeIdent && input.lowHp) {
          const typeId = typeIdOfIdentifier(typeIdent, input.typesById)
          if (typeId !== null && move.typeId === typeId) {
            mods.powerMult = mulFrac(mods.powerMult, frac(3, 2))
            mods.labels.push(`${zh}已生效 ×1.5（HP≤1/3）`)
          }
        }
      }
    }
  }

  const item = input.itemEffect
  if (item) {
    const it = `道具：${item.name}`
    if (item.powerTypeId != null && item.powerTypeId === move.typeId && item.powerPct) {
      mods.powerMult = mulFrac(mods.powerMult, frac(100 + item.powerPct, 100))
      const zh = input.typesById.get(item.powerTypeId)?.nameZh ?? String(item.powerTypeId)
      mods.labels.push(`${it} ${zh}招 ×${1 + item.powerPct / 100}`)
    }
    if (item.attackPct) {
      mods.attackMult = mulFrac(mods.attackMult, frac(100 + item.attackPct, 100))
      mods.labels.push(`${it} 攻击 ×${1 + item.attackPct / 100}`)
    }
    if (item.spAttackPct) {
      mods.spAttackMult = mulFrac(mods.spAttackMult, frac(100 + item.spAttackPct, 100))
      mods.labels.push(`${it} 特攻 ×${1 + item.spAttackPct / 100}`)
    }
    if (item.finalPct) {
      mods.finalMult = mulFrac(mods.finalMult, frac(100 + item.finalPct, 100))
      mods.labels.push(`${it} 伤害 ×${1 + item.finalPct / 100}`)
    }
  }
  return mods
}

/** 受击方回复画像：吃剩的东西与青草场地各自 floor(maxHp/16)，可叠加 */
export function resolveHealProfile(
  itemEffect: ItemEffect | null,
  maxHp: number,
  terrain: Terrain,
): HealProfile {
  const sixteenth = Math.floor(maxHp / 16)
  let perTurn = terrain === 'grassy' ? sixteenth : 0
  if (itemEffect?.healPerTurn) perTurn += sixteenth
  return { perTurn, sitrus: itemEffect?.sitrus === true }
}

/** 减弱果：携带对应属性果且该招效果绝佳时，首击 ×1/2（一次性） */
export function firstHitMultiplier(
  itemEffect: ItemEffect | null,
  moveTypeId: number | null,
  defenderTypeIds: number[],
  typesById: Map<number, TypeRow>,
): Frac | null {
  const protectId = itemEffect?.protectTypeId
  if (protectId == null || moveTypeId !== protectId) return null
  const eff = typeEffectiveness(protectId, defenderTypeIds, typesById)
  if (eff.immune || fracToNumber(eff.multiplier) <= 1) return null
  return frac(1, 2)
}

/** 受击方减伤特性修正（坚硬岩石/过滤/棱甲类）：相性 >1 时乘 mult */
export interface DefenderAbilityMods {
  mult: Frac
  label: string
}

export interface AbilityDetailLike extends AbilityLike {
  effectEn?: string | null
}

// 实测 PokéAPI en short_effect 模式：solid-rock/filter「Decreases damage taken from super-effective moves by 1/4.」、
// prism-armor「Reduces super-effective damage to 0.75×.」；其余（多重鳞片等）不匹配 → 静默忽略
const SE_DECREASE_BY = /Decreases damage taken from super-effective moves by (\d+)\/(\d+)/
const SE_REDUCE_TO = /[Rr]educes super-effective damage to ([\d.]+)×/

export function parseAbilityDefense(ability: AbilityDetailLike | null): DefenderAbilityMods | null {
  const text = ability?.effectEn
  if (!text) return null
  const zh = ability!.nameZh ?? ability!.identifier
  const dec = SE_DECREASE_BY.exec(text)
  if (dec) {
    const a = Number(dec[1])
    const b = Number(dec[2])
    if (b > 0 && a >= 0 && a < b) {
      return { mult: frac(b - a, b), label: `${zh}：克制伤害 ×${(b - a) / b}` }
    }
  }
  const red = SE_REDUCE_TO.exec(text)
  if (red) {
    const v = Number(red[1])
    if (v > 0 && v < 1) return { mult: frac(Math.round(v * 100), 100), label: `${zh}：克制伤害 ×${v}` }
  }
  return null
}

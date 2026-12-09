import type { NatureRow, StatKey, TypeRow } from '@/db/schema'
import { championStat } from '@/lib/champions/stats'

/** 伤害管线全程整数分数运算，规避浮点误差 */
export interface Frac {
  n: number
  d: number
}

export function frac(n: number, d = 1): Frac {
  return { n, d }
}

export function mulFrac(a: Frac, b: Frac): Frac {
  return { n: a.n * b.n, d: a.d * b.d }
}

export function divFrac(a: Frac, b: Frac): Frac {
  return { n: a.n * b.d, d: a.d * b.n }
}

export function floorFrac(f: Frac): number {
  return Math.floor(f.n / f.d)
}

/** 五舍六入：小数 ≤0.5 舍去、≥0.6 进位（区别于四舍五入） */
export function halfDownFrac(f: Frac): number {
  return Math.floor((2 * f.n + f.d - 1) / (2 * f.d))
}

export function fracToNumber(f: Frac): number {
  return f.n / f.d
}

export type Weather =
  | 'none'
  | 'sun'
  | 'rain'
  | 'sand'
  | 'snow'
  | 'heavyRain'
  | 'harshSun'
  | 'strongWinds'

export type Terrain = 'none' | 'electric' | 'grassy' | 'misty' | 'psychic'

/** 影响伤害的四个段位；命中/闪避/速度仅供 UI 展示 */
export type DamageStageKey = 'attack' | 'defense' | 'special-attack' | 'special-defense'
export type StageKey7 = DamageStageKey | 'speed' | 'accuracy' | 'evasion'

export const WEATHER_ZH: Record<Weather, string> = {
  none: '无天气',
  sun: '大晴天',
  rain: '下雨',
  sand: '沙暴',
  snow: '下雪',
  heavyRain: '大雨',
  harshSun: '大日照',
  strongWinds: '乱流',
}

export const TERRAIN_ZH: Record<Terrain, string> = {
  none: '无场地',
  electric: '电气场地',
  grassy: '青草场地',
  misty: '薄雾场地',
  psychic: '精神场地',
}

export interface FinalStats {
  hp: number
  attack: number
  defense: number
  'special-attack': number
  'special-defense': number
  speed: number
}

const FINAL_KEYS: StatKey[] = ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed']

/** 冠军 50 级最终能力值（含 SP/性格），逐 key 复用 championStat */
export function finalStatsOf(
  stats: Record<StatKey, number>,
  sp: Record<StatKey, number>,
  nature: NatureRow | null,
): FinalStats {
  const out = {} as FinalStats
  for (const key of FINAL_KEYS) out[key] = championStat(key, stats[key], sp[key], nature)
  return out
}

/** 能力阶级倍率：正段 (2+s)/2、负段 2/(2-s)；暴击时攻方钳 ≥0、防方钳 ≤0 */
export function stageMultiplier(stage: number, role: 'atk' | 'def', crit: boolean): Frac {
  let s = Math.max(-6, Math.min(6, Math.trunc(stage)))
  if (crit) s = role === 'atk' ? Math.max(s, 0) : Math.min(s, 0)
  return s >= 0 ? frac(2 + s, 2) : frac(2, 2 - s)
}

/** 乱流：电/冰/岩不再克制飞行（该分量按 1× 计） */
export const WINDS_SUPPRESS_IDENTIFIERS = ['electric', 'ice', 'rock'] as const

export function typeIdOfIdentifier(identifier: string, typesById: Map<number, TypeRow>): number | null {
  for (const t of typesById.values()) if (t.identifier === identifier) return t.id
  return null
}

export function typeEffectiveness(
  moveTypeId: number | null,
  defenderTypeIds: number[],
  typesById: Map<number, TypeRow>,
  opts: { winds?: boolean } = {},
): { multiplier: Frac; immune: boolean } {
  if (moveTypeId == null) return { multiplier: frac(1), immune: false }
  const rel = typesById.get(moveTypeId)?.damageRelations
  if (!rel) return { multiplier: frac(1), immune: false }
  const moveIdentifier = typesById.get(moveTypeId)?.identifier ?? null
  let mult = frac(1)
  for (const defId of defenderTypeIds) {
    if (rel.noDamageTo.includes(defId)) return { multiplier: frac(0), immune: true }
    const suppressed =
      !!opts.winds &&
      typesById.get(defId)?.identifier === 'flying' &&
      moveIdentifier !== null &&
      (WINDS_SUPPRESS_IDENTIFIERS as readonly string[]).includes(moveIdentifier)
    if (suppressed) continue
    if (rel.doubleDamageTo.includes(defId)) mult = mulFrac(mult, frac(2))
    else if (rel.halfDamageTo.includes(defId)) mult = mulFrac(mult, frac(1, 2))
  }
  return { multiplier: mult, immune: false }
}

export interface MoveInfo {
  id: number
  identifier: string
  typeId: number | null
  damageClass: string | null
  power: number | null
  priority: number
  /** PokéAPI move target（如 all-other-pokemon）；决定双打范围加成是否生效 */
  target: string | null
}

/** 命中多个对手的范围招才吃双打 ×0.75（单体招在双打不减伤，参照计算器「招式范围：全体」下淘金潮 87~103 核实） */
const SPREAD_TARGETS: readonly string[] = ['all-other-pokemon', 'all-adjacent', 'all-opponents']

/** 青草场地只减半这三招（冠军口径：任何地面上的宝可梦受到地震、重踏及震级的伤害减半；十万马力等其他地面招不受影响） */
const GRASSY_HALVED_GROUND_MOVES: readonly string[] = ['earthquake', 'bulldoze', 'magnitude']

export function isSpreadTarget(target: string | null): boolean {
  return target !== null && SPREAD_TARGETS.includes(target)
}

export interface FighterInput {
  typeIds: number[]
  stats: FinalStats
  currentHp: number
  stages: Record<DamageStageKey, number>
}

export function zeroStages(): Record<DamageStageKey, number> {
  return { attack: 0, defense: 0, 'special-attack': 0, 'special-defense': 0 }
}

export interface Screens {
  reflect: boolean
  lightScreen: boolean
  auroraVeil: boolean
}

export function noScreens(): Screens {
  return { reflect: false, lightScreen: false, auroraVeil: false }
}

/** 特性/道具折算出的静默修正（damageMods.resolveMods 产出） */
export interface MoveMods {
  powerMult: Frac
  attackMult: Frac
  spAttackMult: Frac
  finalMult: Frac
  /** 适应力 = 2/1；null = 常规 3/2 */
  stabOverride: Frac | null
  /** 狙击手 = 9/4；null = 常规 3/2 */
  critOverride: Frac | null
  /** 毅力等：灼伤物理减半豁免 */
  burnImmune: boolean
  labels: string[]
}

export function defaultMods(): MoveMods {
  return {
    powerMult: frac(1),
    attackMult: frac(1),
    spAttackMult: frac(1),
    finalMult: frac(1),
    stabOverride: null,
    critOverride: null,
    burnImmune: false,
    labels: [],
  }
}

export interface CalcInput {
  move: MoveInfo
  attacker: FighterInput
  defender: FighterInput
  attackerMods: MoveMods
  /** 受击方减伤特性（坚硬岩石/过滤等）：效果绝佳时相性 ×mult */
  defenderAbility?: { mult: Frac; label: string } | null
  /** 攻方灼伤 / 帮助 */
  burn: boolean
  helping: boolean
  /** 受击方屏幕 */
  screens: Screens
  weather: Weather
  terrain: Terrain
  doubles: boolean
  typesById: Map<number, TypeRow>
}

export interface MoveDamage {
  blocked: 'weather' | 'psychic-terrain' | null
  immune: boolean
  status: boolean
  /** 16 档随机数（85..100）最终伤害，升序 */
  rolls: number[]
  minDamage: number
  maxDamage: number
  /** 占受击方当前 HP 百分比（0-100） */
  hpPctMin: number
  hpPctMax: number
  typeMultiplier: number
  factors: string[]
}

const WEATHER_BALL_IDENTIFIER = 'weather-ball'
const TERRAIN_PULSE_IDENTIFIER = 'terrain-pulse'
const EXPANDING_FORCE_IDENTIFIER = 'expanding-force'

const WEATHER_BALL_TYPE: Record<Weather, string | null> = {
  none: null,
  sun: 'fire',
  rain: 'water',
  sand: 'rock',
  snow: 'ice',
  heavyRain: 'water',
  harshSun: 'fire',
  strongWinds: null,
}

const TERRAIN_PULSE_TYPE: Record<Terrain, string> = {
  none: 'normal',
  electric: 'electric',
  grassy: 'grass',
  misty: 'fairy',
  psychic: 'psychic',
}

/** 随天气/场地变属性的招式取生效属性；裁决、科技加农炮等不在赛制，不处理 */
export function resolveMoveType(
  move: MoveInfo,
  weather: Weather,
  terrain: Terrain,
  typesById: Map<number, TypeRow>,
): number | null {
  if (move.identifier === WEATHER_BALL_IDENTIFIER) {
    const id = WEATHER_BALL_TYPE[weather]
    return (id != null ? typeIdOfIdentifier(id, typesById) : null) ?? move.typeId
  }
  if (move.identifier === TERRAIN_PULSE_IDENTIFIER) {
    const id = TERRAIN_PULSE_TYPE[terrain]
    return typeIdOfIdentifier(id, typesById) ?? move.typeId
  }
  return move.typeId
}

interface Prepared {
  blocked: 'weather' | 'psychic-terrain' | null
  immune: boolean
  status: boolean
  /** 其余修正连乘、五舍六入一次后的基础伤害 */
  preRandom: number
  stab: Frac | null
  typeMultiplier: Frac
  /** 道具增伤（生命宝珠等）：末段（STAB/克制之后）五舍六入 */
  finalMult: Frac
  factors: string[]
}

function damaging(move: MoveInfo): boolean {
  return move.power !== null && move.power > 0
}

function prepare(input: CalcInput, crit: boolean): Prepared {
  const { move, attacker, defender, attackerMods: mods } = input
  const effTypeId = resolveMoveType(move, input.weather, input.terrain, input.typesById)
  const effIdentifier =
    effTypeId != null ? input.typesById.get(effTypeId)?.identifier ?? null : null
  const factors: string[] = [...mods.labels]
  if (effTypeId != null && effTypeId !== move.typeId) {
    const name = input.typesById.get(effTypeId)?.nameZh ?? null
    if (name) factors.push(`变为${name}属性`)
  }

  if (input.terrain === 'psychic' && move.priority > 0) {
    return { blocked: 'psychic-terrain', immune: false, status: false, preRandom: 0, stab: null, typeMultiplier: frac(1), finalMult: frac(1), factors: [] }
  }
  if (!damaging(move)) {
    return { blocked: null, immune: false, status: true, preRandom: 0, stab: null, typeMultiplier: frac(1), finalMult: frac(1), factors }
  }
  if (input.weather === 'heavyRain' && effIdentifier === 'fire') {
    return { blocked: 'weather', immune: false, status: false, preRandom: 0, stab: null, typeMultiplier: frac(1), finalMult: frac(1), factors: [] }
  }
  if (input.weather === 'harshSun' && effIdentifier === 'water') {
    return { blocked: 'weather', immune: false, status: false, preRandom: 0, stab: null, typeMultiplier: frac(1), finalMult: frac(1), factors: [] }
  }

  const isPhysical = move.damageClass === 'physical'
  let F = frac(1)
  const addF = (mult: Frac, label: string) => {
    F = mulFrac(F, mult)
    factors.push(label)
  }

  // 天气威力修正（失败分支已短路）
  if (effIdentifier === 'fire') {
    if (input.weather === 'sun' || input.weather === 'harshSun') addF(frac(3, 2), '天气：火 ×1.5')
    else if (input.weather === 'rain') addF(frac(1, 2), '天气：火 ×0.5')
  } else if (effIdentifier === 'water') {
    if (input.weather === 'rain' || input.weather === 'heavyRain') addF(frac(3, 2), '天气：水 ×1.5')
    else if (input.weather === 'sun') addF(frac(1, 2), '天气：水 ×0.5')
  }
  // 场地威力修正（默认双方在地面）
  if (
    (input.terrain === 'electric' && effIdentifier === 'electric') ||
    (input.terrain === 'grassy' && effIdentifier === 'grass') ||
    (input.terrain === 'psychic' && effIdentifier === 'psychic')
  ) {
    addF(frac(13, 10), `${TERRAIN_ZH[input.terrain]} ×1.3`)
  }
  if (input.terrain === 'misty' && effIdentifier === 'dragon') {
    addF(frac(1, 2), '薄雾场地：龙 ×0.5')
  }
  if (input.terrain === 'grassy' && GRASSY_HALVED_GROUND_MOVES.includes(move.identifier)) {
    addF(frac(1, 2), '青草场地：地震/重踏/震级 ×0.5')
  }
  if (crit) addF(mods.critOverride ?? frac(3, 2), mods.critOverride ? '狙击手：暴击 ×2.25' : '击中要害 ×1.5')
  if (isPhysical && input.burn && !mods.burnImmune) addF(frac(1, 2), '灼伤 ×0.5')
  if (input.helping) addF(frac(3, 2), '帮助 ×1.5')
  if (input.doubles && isSpreadTarget(move.target)) addF(frac(3, 4), '双打范围招 ×0.75')
  // 精神场地增强后的广域战力命中对手全体，双打同样吃多目标 ×0.75（正作 target→allAdjacentFoes；PS champions mod modifyDamage 保留 spreadHit×0.75 段）
  if (
    input.doubles &&
    move.identifier === EXPANDING_FORCE_IDENTIFIER &&
    input.terrain === 'psychic'
  ) {
    addF(frac(3, 4), '双打范围减伤（精神场地广域战力打全体）×0.75')
  }
  const screenActive = isPhysical
    ? input.screens.reflect || input.screens.auroraVeil
    : input.screens.lightScreen || input.screens.auroraVeil
  // Champions 口径：急所无视反射壁/光墙/极光幕（与正作不同）
  if (screenActive && !crit) {
    const label = isPhysical
      ? input.screens.reflect
        ? '反射壁'
        : '极光幕'
      : input.screens.lightScreen
        ? '光墙'
        : '极光幕'
    addF(input.doubles ? frac(2, 3) : frac(1, 2), `${label} ${input.doubles ? '×2/3' : '×0.5'}`)
  }

  const atkStageKey: DamageStageKey = isPhysical ? 'attack' : 'special-attack'
  const atkStat = mulFrac(
    frac(isPhysical ? attacker.stats.attack : attacker.stats['special-attack']),
    mulFrac(isPhysical ? mods.attackMult : mods.spAttackMult, stageMultiplier(attacker.stages[atkStageKey], 'atk', crit)),
  )
  const defStageKey: DamageStageKey = isPhysical ? 'defense' : 'special-defense'
  let defStat = frac(isPhysical ? defender.stats.defense : defender.stats['special-defense'])
  if (input.weather === 'sand' && !isPhysical) {
    const rockId = typeIdOfIdentifier('rock', input.typesById)
    if (rockId != null && defender.typeIds.includes(rockId)) {
      defStat = mulFrac(defStat, frac(3, 2))
      factors.push('沙暴：岩石特防 ×1.5')
    }
  }
  if (input.weather === 'snow' && isPhysical) {
    const iceId = typeIdOfIdentifier('ice', input.typesById)
    if (iceId != null && defender.typeIds.includes(iceId)) {
      defStat = mulFrac(defStat, frac(3, 2))
      factors.push('下雪：冰防御 ×1.5')
    }
  }
  defStat = mulFrac(defStat, stageMultiplier(defender.stages[defStageKey], 'def', crit))

  // 标准公式（L50 → 2L/5+2 = 22）：先 floor(22×P×Atk/Def)，再 floor(÷50)+2
  let power = mulFrac(frac(move.power ?? 0), mods.powerMult)
  // 气象球：除乱流外的天气下变属性且威力加倍（52poke 招式页；乱流下保持普通 50）
  if (
    move.identifier === WEATHER_BALL_IDENTIFIER &&
    input.weather !== 'none' &&
    input.weather !== 'strongWinds'
  ) {
    power = mulFrac(power, frac(2))
    factors.push('气象球：天气中威力 ×2')
  }
  // 广域战力：精神场地上地面使用时威力 ×1.5（与场地本身 ×1.3 叠乘；grounded 前提沿用 P4 默认简化）
  if (move.identifier === EXPANDING_FORCE_IDENTIFIER && input.terrain === 'psychic') {
    power = mulFrac(power, frac(3, 2))
    factors.push('精神场地：广域战力威力 ×1.5')
  }
  const inner = floorFrac(divFrac(mulFrac(mulFrac(frac(22), power), atkStat), defStat))
  const bd = Math.floor(inner / 50) + 2
  const preRandom = halfDownFrac(mulFrac(frac(bd), F))

  const hasStab = effTypeId != null && attacker.typeIds.includes(effTypeId)
  const eff = typeEffectiveness(effTypeId, defender.typeIds, input.typesById, {
    winds: input.weather === 'strongWinds',
  })
  // 减伤特性只作用于效果绝佳（>1×）且非免疫的相性分量
  let typeMultiplier = eff.multiplier
  if (input.defenderAbility && !eff.immune && eff.multiplier.n > eff.multiplier.d) {
    typeMultiplier = mulFrac(typeMultiplier, input.defenderAbility.mult)
    factors.push(input.defenderAbility.label)
  }
  return {
    blocked: null,
    immune: eff.immune,
    status: false,
    preRandom,
    stab: hasStab ? mods.stabOverride ?? frac(3, 2) : null,
    typeMultiplier,
    finalMult: mods.finalMult,
    factors,
  }
}

function finalizeRoll(pre: Prepared, pct: number): number {
  let dmg = Math.floor((pre.preRandom * pct) / 100)
  if (pre.stab) dmg = halfDownFrac(mulFrac(frac(dmg), pre.stab))
  dmg = floorFrac(mulFrac(frac(dmg), pre.typeMultiplier))
  // 道具增伤（生命宝珠等）末段生效：克制之后再五舍六入 ×finalMult（参照计算器核实）
  dmg = halfDownFrac(mulFrac(frac(dmg), pre.finalMult))
  return Math.max(1, dmg)
}

function damageOf(pre: Prepared, defenderCurrentHp: number): MoveDamage {
  if (pre.blocked || pre.status || pre.immune) {
    return {
      blocked: pre.blocked,
      immune: pre.immune,
      status: pre.status,
      rolls: [],
      minDamage: 0,
      maxDamage: 0,
      hpPctMin: 0,
      hpPctMax: 0,
      typeMultiplier: pre.immune ? 0 : 1,
      factors: pre.factors,
    }
  }
  const rolls: number[] = []
  for (let pct = 85; pct <= 100; pct++) rolls.push(finalizeRoll(pre, pct))
  return {
    blocked: null,
    immune: false,
    status: false,
    rolls,
    minDamage: rolls[0] ?? 0,
    maxDamage: rolls[15] ?? 0,
    hpPctMin: defenderCurrentHp > 0 ? ((rolls[0] ?? 0) / defenderCurrentHp) * 100 : 0,
    hpPctMax: defenderCurrentHp > 0 ? ((rolls[15] ?? 0) / defenderCurrentHp) * 100 : 0,
    typeMultiplier: fracToNumber(pre.typeMultiplier),
    factors: pre.factors,
  }
}

/** 单招对算：普通与暴击两条结果（取整顺序：其余修正五舍六入 → 随机 floor → STAB 五舍六入 → 属性 floor → 道具五舍六入） */
export function calcMoveDamage(input: CalcInput): { normal: MoveDamage; crit: MoveDamage } {
  const normalPre = prepare(input, false)
  const critPre = prepare(input, true)
  return {
    normal: damageOf(normalPre, input.defender.currentHp),
    crit: damageOf(critPre, input.defender.currentHp),
  }
}

export interface HealProfile {
  /** 回合末固定回复（吃剩的东西 + 青草场地，各自 floor(maxHp/16)） */
  perTurn: number
  /** 文柚果：首次 ≤½ 时一次性 +floor(maxHp/4) */
  sitrus: boolean
}

export function noHeal(): HealProfile {
  return { perTurn: 0, sitrus: false }
}

/** 从当前 HP 起算的击倒回合数；回复 ≥ 伤害 → null（30 回合上限） */
export function turnsToKo(
  startHp: number,
  maxHp: number,
  dmgPerHit: number,
  heal: HealProfile,
  firstHitMult: Frac | null = null,
): number | null {
  if (startHp <= 0) return 1
  let hp = startHp
  let sitrusUsed = !heal.sitrus
  const sitrusThreshold = Math.floor(maxHp / 2)
  for (let turn = 1; turn <= 30; turn++) {
    const dmg =
      turn === 1 && firstHitMult ? floorFrac(mulFrac(frac(dmgPerHit), firstHitMult)) : dmgPerHit
    hp -= dmg
    if (hp <= 0) return turn
    if (sitrusUsed === false && hp <= sitrusThreshold) {
      hp += Math.floor(maxHp / 4)
      sitrusUsed = true
    }
    hp = Math.min(maxHp, hp + heal.perTurn)
  }
  return null
}

export interface VerdictContext {
  startHp: number
  maxHp: number
  heal: HealProfile
  firstHitMult: Frac | null
  /** 回复来源中文名，如「青草场地回复」「吃剩的东西回复」 */
  healSources: string[]
  /** 天气封杀文案（含属性名），如「火属性攻击招式在大日照下使用失败」 */
  weatherFailText?: string
}

export function verdictText(d: MoveDamage, ctx: VerdictContext): string {
  if (d.blocked === 'psychic-terrain') return '被精神场地无效'
  if (d.blocked === 'weather') return ctx.weatherFailText ?? '因天气使用失败'
  if (d.status) return '变化招式'
  if (d.immune) return '免疫'
  const notes: string[] = []
  if (ctx.firstHitMult) notes.push('弱点果首击减半')
  if (ctx.healSources.length) notes.push(`在${ctx.healSources.join('、')}后`)
  const suffix = notes.length ? `（${notes.join('，')}）` : ''
  const turns = turnsToKo(ctx.startHp, ctx.maxHp, d.minDamage, ctx.heal, ctx.firstHitMult)
  if (turns === 1) return '确定击杀！'
  if (turns !== null) return `确定${turns}次攻击击倒${suffix}`
  const killable = d.rolls.filter((r) => r >= ctx.startHp).length
  if (killable > 0) return `可能击杀（${killable}/16）`
  return '无法击倒'
}

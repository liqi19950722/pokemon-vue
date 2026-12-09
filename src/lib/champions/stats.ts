import type { NatureRow, StatKey } from '@/db/schema'

/** 冠军培育规则：每只合计 66 点，单项 ≤32（50 级标准战） */
export const SP_TOTAL = 66
export const SP_CAP = 32

/**
 * 冠军 50 级标准能力值（对齐 Pokémon Showdown champions mod）：
 * HP = 种族值 + SP + 75，性格不修正 HP；
 * 其余 = floor((种族值 + 20 + SP) × 修正)，加成 ×1.1、减益 ×0.9。
 * 乘法用整数 (×110 / ×90)÷100 后向下取整，规避浮点误差。
 */
export function championStat(
  key: StatKey,
  base: number,
  sp: number,
  nature: NatureRow | null,
): number {
  if (key === 'hp') return base + sp + 75
  const pre = base + 20 + sp
  if (nature?.increasedStat === key) return Math.floor((pre * 110) / 100)
  if (nature?.decreasedStat === key) return Math.floor((pre * 90) / 100)
  return pre
}

export function spentSp(sp: Record<StatKey, number>): number {
  return (
    sp.hp + sp.attack + sp.defense + sp['special-attack'] + sp['special-defense'] + sp.speed
  )
}

export function remainingSp(sp: Record<StatKey, number>): number {
  return SP_TOTAL - spentSp(sp)
}

export function zeroSp(): Record<StatKey, number> {
  return { hp: 0, attack: 0, defense: 0, 'special-attack': 0, 'special-defense': 0, speed: 0 }
}

/** 某项还能加几点：单项上限与剩余额度取小 */
export function canBump(sp: Record<StatKey, number>, key: StatKey): boolean {
  return sp[key] < SP_CAP && remainingSp(sp) > 0
}

/** InputNumber 直输收敛：夹到 [0, min(32, 该项现值+剩余)] */
export function clampSpInput(sp: Record<StatKey, number>, key: StatKey, value: number): number {
  const v = Math.trunc(value)
  if (Number.isNaN(v) || v < 0) return 0
  return Math.min(v, sp[key] + remainingSp(sp), SP_CAP)
}

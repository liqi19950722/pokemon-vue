import type { StatKey } from '@/db/schema'

export interface StatRange {
  min: number
  max: number
}

/** 表格行序与附图一致：HP → 攻击 → 防御 → 特攻 → 特防 → 速度 */
export const STAT_ORDER: StatKey[] = [
  'hp',
  'attack',
  'defense',
  'special-attack',
  'special-defense',
  'speed',
]

/**
 * 官方能力值公式：
 *   HP  = floor((2*base + IV + EV/4) * L / 100) + L + 10（无性格修正）
 *   其他 = floor((floor((2*base + IV + EV/4) * L / 100) + L + 5) * 性格)
 * min 取 IV0/EV0 + 减益性格(×0.9)，max 取 IV31/EV252(+94) + 增益性格(×1.1)。
 * 注意：参考图非 HP 列漏了 +L 项（攻击49 Lv50 印成 48–111），本实现按正确公式（93–166）。
 */
export function statRange(base: number, isHp: boolean, level: number): StatRange {
  const rawMin = Math.floor((2 * base * level) / 100) + level + (isHp ? 10 : 5)
  const rawMax = Math.floor(((2 * base + 31 + 63) * level) / 100) + level + (isHp ? 10 : 5)
  if (isHp) return { min: rawMin, max: rawMax }
  return { min: Math.floor(rawMin * 0.9), max: Math.floor(rawMax * 1.1) }
}

export function rangeText(range: StatRange): string {
  return `${range.min}–${range.max}`
}

export function bst(stats: Record<StatKey, number>): number {
  return STAT_ORDER.reduce((sum, key) => sum + stats[key], 0)
}

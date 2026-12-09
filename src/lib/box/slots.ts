import type { StatKey } from '@/db/schema'
import { SP_CAP, SP_TOTAL, spentSp } from '@/lib/champions/stats'

/** 一页 5 列 × 6 行 = 30 格 */
export const BOX_PAGE_SIZE = 30
/** 分页上限 30 页 = 900 格 */
export const BOX_MAX_PAGES = 30
/** 条目招式格数 */
export const MOVE_SLOTS = 4

export interface BoxSlot {
  page: number
  slot: number
}

/** 全局格位 cell = (page-1)*30 + slot；越界抛错由调用方收敛 */
export function cellToPageSlot(cell: number): BoxSlot {
  if (!Number.isInteger(cell) || cell < 0 || cell >= BOX_PAGE_SIZE * BOX_MAX_PAGES) {
    throw new RangeError(`cell 越界：${cell}`)
  }
  return { page: Math.floor(cell / BOX_PAGE_SIZE) + 1, slot: cell % BOX_PAGE_SIZE }
}

export function pageSlotToCell(page: number, slot: number): number {
  if (!Number.isInteger(page) || page < 1 || page > BOX_MAX_PAGES) {
    throw new RangeError(`page 越界：${page}`)
  }
  if (!Number.isInteger(slot) || slot < 0 || slot >= BOX_PAGE_SIZE) {
    throw new RangeError(`slot 越界：${slot}`)
  }
  return (page - 1) * BOX_PAGE_SIZE + slot
}

/** 最后一个有条目的页码；空盒子为 0 */
export function lastOccupiedPage(
  occupancy: { page: number }[],
): number {
  let last = 0
  for (const row of occupancy) if (row.page > last) last = row.page
  return last
}

/** 分页下拉选项：1..max(3, 最后占用页)，后半段全空页不铺满 30 项 */
export function pageOptions(occupancy: { page: number }[]): number[] {
  const max = Math.min(BOX_MAX_PAGES, Math.max(3, lastOccupiedPage(occupancy)))
  return Array.from({ length: max }, (_, i) => i + 1)
}

/** SP 记录完整性防御：六维齐全、单项 ≤32、合计 ≤66 */
export function isSpValid(sp: Record<StatKey, number>): boolean {
  const keys: StatKey[] = ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed']
  return (
    keys.every((k) => Number.isInteger(sp[k]) && sp[k] >= 0 && sp[k] <= SP_CAP) &&
    spentSp(sp) <= SP_TOTAL
  )
}

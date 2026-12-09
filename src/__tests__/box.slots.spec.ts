import { describe, expect, it } from 'vitest'

import {
  BOX_MAX_PAGES,
  BOX_PAGE_SIZE,
  cellToPageSlot,
  isSpValid,
  lastOccupiedPage,
  pageOptions,
  pageSlotToCell,
} from '@/lib/box/slots'
import { zeroSp } from '@/lib/champions/stats'

describe('box slots 纯函数', () => {
  it('cell ↔ page/slot 换算边界：0 / 29 / 30 / 899', () => {
    expect(cellToPageSlot(0)).toEqual({ page: 1, slot: 0 })
    expect(cellToPageSlot(29)).toEqual({ page: 1, slot: 29 })
    expect(cellToPageSlot(30)).toEqual({ page: 2, slot: 0 })
    expect(cellToPageSlot(899)).toEqual({ page: 30, slot: 29 })
    expect(pageSlotToCell(1, 0)).toBe(0)
    expect(pageSlotToCell(2, 5)).toBe(35)
    expect(pageSlotToCell(30, 29)).toBe(899)
  })

  it('越界抛 RangeError', () => {
    expect(() => cellToPageSlot(-1)).toThrow(RangeError)
    expect(() => cellToPageSlot(BOX_PAGE_SIZE * BOX_MAX_PAGES)).toThrow(RangeError)
    expect(() => cellToPageSlot(1.5)).toThrow(RangeError)
    expect(() => pageSlotToCell(0, 0)).toThrow(RangeError)
    expect(() => pageSlotToCell(31, 0)).toThrow(RangeError)
    expect(() => pageSlotToCell(1, 30)).toThrow(RangeError)
  })

  it('lastOccupiedPage：空=0，取最大页', () => {
    expect(lastOccupiedPage([])).toBe(0)
    expect(lastOccupiedPage([{ page: 2 }, { page: 7 }, { page: 5 }])).toBe(7)
  })

  it('pageOptions：空盒子也给 3 页，超 3 到最后占用页，封顶 30', () => {
    expect(pageOptions([])).toEqual([1, 2, 3])
    expect(pageOptions([{ page: 5 }])).toEqual([1, 2, 3, 4, 5])
    const many = Array.from({ length: 40 }, (_, i) => ({ page: (i % 30) + 1 }))
    expect(pageOptions(many)).toHaveLength(BOX_MAX_PAGES)
  })

  it('isSpValid：合计 ≤66、单项 ≤32、六维齐全', () => {
    expect(isSpValid(zeroSp())).toBe(true)
    expect(isSpValid({ ...zeroSp(), speed: 32, attack: 32, defense: 2 })).toBe(true)
    // 单项超 32
    expect(isSpValid({ ...zeroSp(), speed: 33 })).toBe(false)
    // 合计超 66
    expect(isSpValid({ ...zeroSp(), speed: 32, attack: 32, defense: 3 })).toBe(false)
    // 缺维/负数/小数
    expect(isSpValid({ ...zeroSp(), hp: undefined as unknown as number })).toBe(false)
    expect(isSpValid({ ...zeroSp(), hp: -1 })).toBe(false)
    expect(isSpValid({ ...zeroSp(), hp: 1.5 })).toBe(false)
  })
})

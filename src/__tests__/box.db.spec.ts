import { beforeEach, describe, expect, it } from 'vitest'

import { db, type BoxEntryRow } from '@/db/schema'
import {
  countBoxEntries,
  deleteBoxEntry,
  findFreeSlot,
  insertBoxEntry,
  listBoxOccupancy,
  listBoxPage,
  updateBoxEntry,
} from '@/db/box'
import { zeroSp } from '@/lib/champions/stats'

function entry(over: Partial<BoxEntryRow> = {}): Omit<BoxEntryRow, 'id' | 'createdAt' | 'updatedAt'> {
  return {
    page: 1,
    slot: 0,
    pokemonId: 445,
    natureId: 25,
    sp: { ...zeroSp(), speed: 32 },
    abilityId: null,
    itemId: null,
    moveIds: [],
    ...over,
  }
}

describe('boxEntries CRUD', () => {
  beforeEach(async () => {
    await db.boxEntries.clear()
  })

  it('insert 返回自增 id 并带时间戳；roundtrip 保真', async () => {
    const id = await insertBoxEntry(entry())
    expect(id).toBeGreaterThan(0)
    const loaded = await db.boxEntries.get(id)
    expect(loaded?.pokemonId).toBe(445)
    expect(loaded?.sp.speed).toBe(32)
    expect(loaded?.createdAt).toBeGreaterThan(0)
    expect(loaded?.updatedAt).toBe(loaded?.createdAt as number)
  })

  it('同 [page+slot] 重复写入抛 ConstraintError，跨页同 slot 合法', async () => {
    await insertBoxEntry(entry({ page: 1, slot: 7 }))
    await expect(insertBoxEntry(entry({ page: 1, slot: 7 }))).rejects.toThrow(/Constraint/)
    await expect(insertBoxEntry(entry({ page: 2, slot: 7 }))).resolves.toBeGreaterThan(0)
  })

  it('listBoxPage 按 slot 升序，只含该页', async () => {
    await insertBoxEntry(entry({ page: 1, slot: 12 }))
    await insertBoxEntry(entry({ page: 1, slot: 3 }))
    await insertBoxEntry(entry({ page: 2, slot: 0 }))
    const page1 = await listBoxPage(1)
    expect(page1.map((r) => r.slot)).toEqual([3, 12])
    expect(await listBoxPage(3)).toEqual([])
  })

  it('findFreeSlot：从第 1 页第 0 格起扫；前页占满跨到下一页', async () => {
    expect(await findFreeSlot()).toEqual({ page: 1, slot: 0 })
    for (let slot = 0; slot < 3; slot++) await insertBoxEntry(entry({ page: 1, slot }))
    expect(await findFreeSlot()).toEqual({ page: 1, slot: 3 })
    for (let slot = 3; slot < 30; slot++) await insertBoxEntry(entry({ page: 1, slot }))
    expect(await findFreeSlot()).toEqual({ page: 2, slot: 0 })
    expect(await countBoxEntries()).toBe(30)
    const occ = await listBoxOccupancy()
    expect(occ).toHaveLength(30)
    expect(occ[0]!.id).toBeGreaterThan(0)
  })

  it('update 保 id 不变并回写 updatedAt；delete 释放格位', async () => {
    const id = await insertBoxEntry(entry({ page: 1, slot: 5 }))
    const row = (await db.boxEntries.get(id))!
    await new Promise((r) => setTimeout(r, 2))
    await updateBoxEntry({ ...row, moveIds: [1, 2, 3, 4], itemId: 269 })
    const after = (await db.boxEntries.get(id))!
    expect(after.id).toBe(id)
    expect(after.moveIds).toEqual([1, 2, 3, 4])
    expect(after.updatedAt).toBeGreaterThan(after.createdAt)
    await deleteBoxEntry(id)
    expect(await countBoxEntries()).toBe(0)
    // 全空后扫描回到第 1 页第 0 格
    expect(await findFreeSlot()).toEqual({ page: 1, slot: 0 })
  })
})

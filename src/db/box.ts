import { db, type BoxEntryRow } from './schema'
import { BOX_MAX_PAGES, BOX_PAGE_SIZE, cellToPageSlot, type BoxSlot } from '@/lib/box/slots'

/** 整页条目，按 slot 升序 */
export async function listBoxPage(page: number): Promise<BoxEntryRow[]> {
  const rows = await db.boxEntries.where('page').equals(page).toArray()
  return rows.sort((a, b) => a.slot - b.slot)
}

export interface BoxOccupancyRow {
  id: number
  page: number
  slot: number
}

/** 全量占用摘要：格位定位与总数用，一次读入内存 */
export async function listBoxOccupancy(): Promise<BoxOccupancyRow[]> {
  const rows = await db.boxEntries.toArray()
  return rows.map((r) => ({ id: r.id as number, page: r.page, slot: r.slot }))
}

export async function countBoxEntries(): Promise<number> {
  return db.boxEntries.count()
}

/** 全量条目（搜索用），按 page、slot 升序 */
export async function listAllBoxEntries(): Promise<BoxEntryRow[]> {
  const rows = await db.boxEntries.toArray()
  return rows.sort((a, b) => a.page - b.page || a.slot - b.slot)
}

/** 从第 1 页起逐格扫第一个空格；900 格全满返回 null */
export async function findFreeSlot(): Promise<BoxSlot | null> {
  const taken = new Set((await listBoxOccupancy()).map((r) => (r.page - 1) * BOX_PAGE_SIZE + r.slot))
  for (let cell = 0; cell < BOX_PAGE_SIZE * BOX_MAX_PAGES; cell++) {
    if (!taken.has(cell)) return cellToPageSlot(cell)
  }
  return null
}

/** 新增：page/slot 已占用时 Dexie 抛 ConstraintError，由调用方转提示 */
export async function insertBoxEntry(
  entry: Omit<BoxEntryRow, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<number> {
  const ts = Date.now()
  return db.boxEntries.add({ ...entry, createdAt: ts, updatedAt: ts })
}

/** 编辑保存：id 必须存在，回写 updatedAt */
export async function updateBoxEntry(entry: BoxEntryRow): Promise<void> {
  await db.boxEntries.put({ ...entry, updatedAt: Date.now() })
}

export async function deleteBoxEntry(id: number): Promise<void> {
  await db.boxEntries.delete(id)
}

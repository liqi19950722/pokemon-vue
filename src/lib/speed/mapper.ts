import type { PokemonRow } from '@/db/schema'
import { categoryOf, displayNameOf } from '@/lib/pokedex/formCategories'
import type { SpeedEntry } from './types'

/**
 * Dexie 行 → 视图条目。nameZh/formLabel/generation 已在同步的 finalize 阶段
 * 反范式化进 pokemon 表；形态可见性过滤在 store 的 speedlineVisibleRows 完成，
 * 这里只做字段挑拣 + rev5 显示名（超级化石翼龙等，chip 让位给名称）。
 */
export function toSpeedEntry(row: PokemonRow): SpeedEntry {
  const category = categoryOf(row)
  const megaNamed = category === 'mega' || category === 'primal'
  return {
    pokemonId: row.id,
    speciesId: row.speciesId,
    dexNumber: row.dexNumber,
    nameZh: row.nameZh,
    formLabel: megaNamed ? null : row.formLabel,
    display: displayNameOf(row),
    baseSpeed: row.baseSpeed,
    generation: row.generation,
    order: row.order,
  }
}

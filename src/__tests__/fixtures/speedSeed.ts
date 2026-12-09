import { db, SCHEMA_VERSION, type PokemonRow } from '@/db/schema'
import { SYNC_META_KEY } from '@/db/queries'
import { trimPokemonDto } from '@/lib/pokeapi/mappers'
import {
  apiPokemon1,
  apiPokemon10001,
  apiPokemon10042,
  apiPokemon3,
  apiPokemon898,
} from './pokeApi'

export const T0 = Date.now()

/** 与 sync.finalize 产物同形的行：中文名/世代来自 species，dex 号 = speciesId */
export function finalized(dto: typeof apiPokemon1, nameZh: string, generation: number): PokemonRow {
  const row = trimPokemonDto(dto, T0)!.row
  return { ...row, nameZh, generation, dexNumber: row.speciesId }
}

export const SEED_ROWS: PokemonRow[] = [
  finalized(apiPokemon1, '妙蛙种子', 1),
  finalized(apiPokemon3, '妙蛙花', 1),
  finalized(apiPokemon898, '雷吉艾勒奇', 8),
  finalized(apiPokemon10042, '化石翼龙', 1),
  finalized(apiPokemon10001, '代欧奇希斯', 3),
]

export async function seedSpeedDb(rows: PokemonRow[] = SEED_ROWS): Promise<void> {
  await db.pokemon.bulkPut(rows)
}

export async function markSpeedSynced(completedAt = Date.now()): Promise<void> {
  await db.meta.put({
    key: SYNC_META_KEY,
    value: {
      completed: true,
      completedAt,
      totals: { pokemon: SEED_ROWS.length },
      dataSchema: SCHEMA_VERSION,
      failures: {},
      partialDone: 0,
    },
  })
}

/** ensurePokemonSync 报告的测试替身：视图/ store 用例只关心状态机反应 */
export const fromCacheReport = {
  fromCache: true,
  incremental: false,
  added: 0,
  failed: 0,
  totals: { pokemon: SEED_ROWS.length },
}
export const syncedReport = { ...fromCacheReport, fromCache: false }

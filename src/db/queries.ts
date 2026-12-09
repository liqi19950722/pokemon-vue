import {
  db,
  SCHEMA_VERSION,
  type AbilityRow,
  type ChampionsRuleRow,
  type EggGroupRow,
  type EvolutionChainRow,
  type ItemRow,
  type MoveRow,
  type NatureRow,
  type PokemonRow,
  type SpeciesRow,
  type SyncMeta,
  type TypeRow,
} from './schema'
import { CHAMPIONS_RULE_SEEDS, CHAMPIONS_SEED_GENERATED_AT } from '@/data/championsRules'
import { listVisibleRows, speedlineVisibleRows, tabVisibleSiblings } from '@/lib/pokedex/formCategories'

export type { SyncMeta } from './schema'

export const SYNC_META_KEY = 'sync'
export const SYNC_LOCK_KEY = 'syncLock'

/** 读侧主路径：一行一个宝可梦，nameZh/formLabel/generation 已在 finalize 反范式化 */
export async function readPokemonRows(): Promise<PokemonRow[]> {
  return db.pokemon.toArray()
}

export async function getPokemonRow(id: number): Promise<PokemonRow | undefined> {
  return db.pokemon.get(id)
}

/** 盒子页批量取行：id → 行，缺行丢弃 */
export async function getPokemonRowsByIds(ids: number[]): Promise<Map<number, PokemonRow>> {
  const rows = await db.pokemon.bulkGet(ids)
  const map = new Map<number, PokemonRow>()
  for (const row of rows) if (row) map.set(row.id, row)
  return map
}

export async function getSpeciesRow(id: number): Promise<SpeciesRow | undefined> {
  return db.species.get(id)
}

export async function getMoveRow(id: number): Promise<MoveRow | undefined> {
  return db.moves.get(id)
}

/** items 主键是自增 pk，上游 id 只是普通索引；重复 id 时取最早入库的一条 */
export async function getItemRow(itemId: number): Promise<ItemRow | undefined> {
  return db.items.where('id').equals(itemId).first()
}

/** 冠军道具页批量取行：上游 id → 最早入库的一条 */
export async function getItemRowsByIds(ids: number[]): Promise<Map<number, ItemRow>> {
  const rows = await db.items.where('id').anyOf(ids).toArray()
  const map = new Map<number, ItemRow>()
  for (const row of rows) if (!map.has(row.id)) map.set(row.id, row)
  return map
}

export async function getTypeRows(): Promise<TypeRow[]> {
  return db.types.toArray()
}

export async function getAbilityRow(id: number): Promise<AbilityRow | undefined> {
  return db.abilities.get(id)
}

/** 冠军图鉴 SP 配点器：25 项性格按 id 升序 */
export async function listNatures(): Promise<NatureRow[]> {
  return db.natures.orderBy('id').toArray()
}

export async function getEvolutionChainBySpecies(speciesId: number): Promise<EvolutionChainRow | undefined> {
  return db.evolutionChains.where('speciesIds').equals(speciesId).first()
}

export async function getPokemonMoveRow(pokemonId: number): Promise<number[]> {
  const row = await db.pokemonMoves.get(pokemonId)
  return row?.moveIds ?? []
}

/** 各表已知主键全集，同步时与 list 的 id 做差集得到 missing */
export async function knownIds(table: 'pokemon' | 'species' | 'moves'): Promise<Set<number>> {
  const keys = await db[table].toCollection().primaryKeys()
  return new Set(keys as number[])
}

/** items 主键是自增 pk，与上游 id 差集要走 id 索引 */
export async function knownItemIds(): Promise<Set<number>> {
  return new Set((await db.items.orderBy('id').keys()) as number[])
}

export async function readSyncMeta(): Promise<SyncMeta | undefined> {
  const row = await db.meta.get(SYNC_META_KEY)
  const value = row?.value as SyncMeta | undefined
  if (!value || typeof value.completedAt !== 'number') return undefined
  if (value.dataSchema !== SCHEMA_VERSION) return undefined
  return value
}

export async function resetLocalDatabase(): Promise<void> {
  // Dexie 的 delete() 会关闭连接，模块级单例必须显式重开才能继续用
  await db.delete()
  await db.open()
}

/** 快速判断数据库可用性/规模（sync 秒开路径与降级兜底用） */
export async function countPokemon(): Promise<number> {
  return db.pokemon.count()
}

// ── 图鉴读侧 ────────────────────────────────────────────────────────────────

export interface PokedexFilters {
  /** 匹配 nameZh 或 identifier，忽略大小写与首尾空白 */
  text?: string
  typeId?: number | null
  generation?: number | null
  /** 冠军赛制过滤：只保留名单内行 id；不传 = 全国 */
  allowedIds?: Set<number> | null
  /** 冠军图鉴用：超级形态行也进列表（谓词同速度线） */
  includeMegaRows?: boolean
}

/**
 * 图鉴列表：全表读入内存过滤。1351 行规模下不必给 typeIds 建多值索引，
 * 排序钉死为 dexNumber → order（形态体与基础形态 dexNumber 相同，靠 order 分先后）。
 * Mega/极巨化/纯外观形态先被 listVisibleRows 折叠掉，不进列表。
 */
export async function searchPokemon(filters: PokedexFilters = {}): Promise<PokemonRow[]> {
  const all = await db.pokemon.toArray()
  const rows = filters.includeMegaRows ? speedlineVisibleRows(all) : listVisibleRows(all)
  const needle = (filters.text ?? '').trim().toLowerCase()
  return rows
    .filter((row) => {
      if (filters.allowedIds && !filters.allowedIds.has(row.id)) return false
      if (filters.generation != null && row.generation !== filters.generation) return false
      if (filters.typeId != null && !row.typeIds.includes(filters.typeId)) return false
      if (needle) {
        const haystack = `${row.nameZh.toLowerCase()}|${row.identifier.toLowerCase()}`
        if (!haystack.includes(needle)) return false
      }
      return true
    })
    .sort((a, b) => a.dexNumber - b.dexNumber || a.order - b.order)
}

/** 同物种可展示形态（详情页 tab）：默认行开头 */
export async function getPokemonSiblings(speciesId: number): Promise<PokemonRow[]> {
  const rows = await db.pokemon.where('speciesId').equals(speciesId).toArray()
  return tabVisibleSiblings(rows, speciesId)
}

export interface PokemonAbilityDetail {
  id: number
  slot: number
  hidden: boolean
  /** abilities 表缺行时为 null（页面回退展示英文 identifier） */
  row: AbilityRow | null
}

export interface PokemonDetailBundle {
  pokemon: PokemonRow
  species: SpeciesRow | null
  /** 己方属性（按 typeIds 顺序解析，缺行丢弃） */
  ownTypes: TypeRow[]
  /** 克制计算需要全表 */
  allTypes: TypeRow[]
  abilities: PokemonAbilityDetail[]
  heldItems: ItemRow[]
  eggGroups: EggGroupRow[]
  chain: EvolutionChainRow | null
  /** 链上全部物种行，供进化链渲染 */
  chainSpecies: Record<number, SpeciesRow>
  moveIds: number[]
}

/** 详情页一次性聚合；pokemon 不存在返回 null（页面走引导卡） */
export async function getPokemonDetailBundle(pokemonId: number): Promise<PokemonDetailBundle | null> {
  const pokemon = await db.pokemon.get(pokemonId)
  if (!pokemon) return null

  const [species, allTypes, abilityRows, heldItems, chain, moveIds] = await Promise.all([
    db.species.get(pokemon.speciesId),
    db.types.toArray(),
    db.abilities.bulkGet(pokemon.abilities.map((a) => a.id)),
    Promise.all(pokemon.heldItemIds.map((id) => db.items.where('id').equals(id).first())),
    getEvolutionChainBySpecies(pokemon.speciesId),
    getPokemonMoveRow(pokemonId),
  ])

  const typeById = new Map(allTypes.map((t) => [t.id, t]))
  const eggGroups = species ? await db.eggGroups.bulkGet(species.eggGroupIds) : []

  const chainSpecies: Record<number, SpeciesRow> = {}
  if (chain) {
    const rows = await db.species.bulkGet(chain.speciesIds)
    chain.speciesIds.forEach((id, index) => {
      const row = rows[index]
      if (row) chainSpecies[id] = row
    })
  }

  return {
    pokemon,
    species: species ?? null,
    ownTypes: pokemon.typeIds
      .map((id) => typeById.get(id))
      .filter((t): t is TypeRow => t !== undefined),
    allTypes,
    abilities: pokemon.abilities.map((ref, index) => ({ ...ref, row: abilityRows[index] ?? null })),
    heldItems: heldItems.filter((r): r is ItemRow => r !== undefined),
    eggGroups: eggGroups.filter((r): r is EggGroupRow => r !== undefined),
    chain: chain ?? null,
    chainSpecies,
    moveIds,
  }
}

/** 招式表批量读（惰性补名后重读用）；缺行静默跳过 */
export async function getMoveRows(moveIds: number[]): Promise<MoveRow[]> {
  const rows = await db.moves.bulkGet(moveIds)
  return rows.filter((r): r is MoveRow => r !== undefined)
}

// ── 冠军赛制读侧 ────────────────────────────────────────────────────────────

/** 幂等装载打包种子：表里缺哪个 code 补哪个，离线可用 */
export async function ensureChampionsSeed(): Promise<void> {
  const codes = CHAMPIONS_RULE_SEEDS.map((s) => s.code)
  const present = await db.championsRules.bulkGet(codes)
  for (const [i, seed] of CHAMPIONS_RULE_SEEDS.entries()) {
    if (present[i] !== undefined) continue
    const row: ChampionsRuleRow = { ...seed, syncedAt: CHAMPIONS_SEED_GENERATED_AT }
    await db.championsRules.put(row)
  }
}

/** 全部规则按使用期升序（选择框数据源） */
export async function getChampionsRules(): Promise<ChampionsRuleRow[]> {
  const rows = await db.championsRules.toArray()
  return rows.sort((a, b) => a.validFrom.localeCompare(b.validFrom))
}

/** 最新一条（道具页固定用它） */
export async function getActiveChampionsRule(): Promise<ChampionsRuleRow | undefined> {
  const rows = await getChampionsRules()
  return rows[rows.length - 1]
}

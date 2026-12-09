import type {
  AbilityRow,
  EggGroupRow,
  EvolutionChainRow,
  EvolutionChildNode,
  EvolutionNode,
  ItemCategoryRow,
  ItemRow,
  MoveRow,
  NatureRow,
  PokemonRow,
  SpeciesRow,
  StatKey,
  TypeRow,
} from '@/db/schema'
import { PLACEHOLDER_SUFFIXES } from '@/lib/pokedex/formCategories'
import { FORM_LABEL_ZH } from './formLabelsZh'
import type {
  ApiAbility,
  ApiEggGroup,
  ApiEvolutionChain,
  ApiEvolutionNode,
  ApiItem,
  ApiItemCategory,
  ApiLocalizedName,
  ApiMove,
  ApiNature,
  ApiPokemon,
  ApiPokemonSpecies,
  ApiType,
} from './dto'

/** `.../pokemon-species/142/` → 142 */
export function parseIdFromUrl(url: string | null | undefined): number | null {
  if (!url) return null
  const m = url.match(/\/(\d+)\/?$/)
  return m ? Number(m[1]) : null
}

export function readable(identifier: string): string {
  return identifier.replace(/-/g, ' ')
}

/** REST names[] 里语言名是小写 'zh-hans'；注意与 'zh-hant' 区分 */
export function pickZhName(names: ApiLocalizedName[] | undefined): string | null {
  if (!names) return null
  for (const n of names) {
    if (n.language?.name === 'zh-hans' && n.name) return n.name
  }
  return null
}

/**
 * 形态体的 pokemon identifier（'aerodactyl-mega'）去掉物种 identifier 前缀得到
 * form_identifier（'mega'），再查本地中文形态字典；未命中回退可读化后缀。
 * REST 的 /pokemon-form 不提供 zh-Hans 名，字典是唯一中文来源。
 */
export function deriveFormLabel(
  pokemonIdentifier: string,
  speciesIdentifier: string,
  isDefault = false,
): string | null {
  if (!pokemonIdentifier.startsWith(`${speciesIdentifier}-`)) return null
  const formIdentifier = pokemonIdentifier.slice(speciesIdentifier.length + 1)
  if (!formIdentifier) return null
  // isDefault 行的占位后缀（deoxys-normal）与 schema version(4) 迁移同规则：不落错标
  if (isDefault && PLACEHOLDER_SUFFIXES.has(formIdentifier)) return null
  return FORM_LABEL_ZH[formIdentifier] ?? readable(formIdentifier)
}

export function formIdentifierOf(
  pokemonIdentifier: string,
  speciesIdentifier: string,
): string | null {
  if (!pokemonIdentifier.startsWith(`${speciesIdentifier}-`)) return null
  return pokemonIdentifier.slice(speciesIdentifier.length + 1) || null
}

export interface TrimmedPokemon {
  row: PokemonRow
  moveIds: number[]
}

/** speed 种族值缺失时返回 null（与旧 CSV 通路「无速度行即跳过」同语义） */
export function trimPokemonDto(dto: ApiPokemon, now: number): TrimmedPokemon | null {
  const speed = dto.stats?.find((s) => s.stat?.name === 'speed')
  if (!speed || typeof speed.base_stat !== 'number') return null

  const speciesId = parseIdFromUrl(dto.species?.url) ?? dto.id
  const typeIds = (dto.types ?? [])
    .map((t) => parseIdFromUrl(t.type?.url))
    .filter((id): id is number => id !== null)
  const abilities = (dto.abilities ?? [])
    .map((a) => ({ id: parseIdFromUrl(a.ability?.url), slot: a.slot, hidden: a.is_hidden }))
    .filter((a) => a.id !== null)
    .map((a) => ({ ...a, id: a.id as number }))
  const heldItemIds = (dto.held_items ?? [])
    .map((h) => parseIdFromUrl(h.url))
    .filter((id): id is number => id !== null)
  const moveIds = (dto.moves ?? [])
    .map((m) => parseIdFromUrl(m.move?.url))
    .filter((id): id is number => id !== null)

  const stats = {
    hp: 0,
    attack: 0,
    defense: 0,
    'special-attack': 0,
    'special-defense': 0,
    speed: speed.base_stat,
  }
  for (const s of dto.stats ?? []) {
    const name = s.stat?.name
    if (name === 'hp' || name === 'attack' || name === 'defense' || name === 'special-attack' || name === 'special-defense') {
      stats[name] = s.base_stat
    }
  }

  const row: PokemonRow = {
    id: dto.id,
    speciesId,
    dexNumber: speciesId,
    identifier: dto.name,
    // 占位值，finalize 阶段用 species 表反范式化覆盖
    nameZh: readable(dto.name),
    formLabel: deriveFormLabel(dto.name, dto.species?.name ?? '', dto.is_default),
    generation: 0,
    order: dto.order ?? 0,
    isDefault: dto.is_default,
    baseSpeed: speed.base_stat,
    stats,
    height: dto.height ?? 0,
    weight: dto.weight ?? 0,
    typeIds,
    abilities,
    heldItemIds,
    formId: parseIdFromUrl(dto.forms?.[0]?.url) ?? dto.id,
    formIdentifier: formIdentifierOf(dto.name, dto.species?.name ?? ''),
    syncedAt: now,
  }
  return { row, moveIds }
}

export function trimSpeciesDto(dto: ApiPokemonSpecies, now: number): SpeciesRow {
  const zh = pickZhName(dto.names)
  return {
    id: dto.id,
    identifier: dto.name,
    nameZh: zh ?? readable(dto.name),
    generation: parseIdFromUrl(dto.generation?.url) ?? 0,
    isLegendary: dto.is_legendary,
    isMythical: dto.is_mythical,
    isBaby: dto.is_baby,
    captureRate: dto.capture_rate ?? null,
    genderRate: dto.gender_rate ?? null,
    baseHappiness: dto.base_happiness ?? null,
    growthRate: dto.growth_rate?.name ?? null,
    habitatId: parseIdFromUrl(dto.habitat?.url),
    colorId: parseIdFromUrl(dto.color?.url),
    eggGroupIds: (dto.egg_groups ?? [])
      .map((g) => parseIdFromUrl(g.url))
      .filter((id): id is number => id !== null),
    evolutionChainId: parseIdFromUrl(dto.evolution_chain?.url),
    syncedAt: now,
  }
}

export function trimTypeDto(dto: ApiType, now: number): TypeRow {
  const rel = dto.damage_relations ?? {}
  const ids = (list?: { url: string }[]) =>
    (list ?? []).map((r) => parseIdFromUrl(r.url)).filter((id): id is number => id !== null)
  return {
    id: dto.id,
    identifier: dto.name,
    nameZh: pickZhName(dto.names) ?? readable(dto.name),
    damageRelations: {
      doubleDamageTo: ids(rel.double_damage_to),
      halfDamageTo: ids(rel.half_damage_to),
      noDamageTo: ids(rel.no_damage_to),
      doubleDamageFrom: ids(rel.double_damage_from),
      halfDamageFrom: ids(rel.half_damage_from),
      noDamageFrom: ids(rel.no_damage_from),
    },
    moveDamageClass: dto.move_damage_class?.name ?? null,
    syncedAt: now,
  }
}

/** 特性效果中文：取最新（最后一条）zh-Hans flavor_text，effect_entries 不含中文 */
export function trimAbilityDto(dto: ApiAbility, now: number): AbilityRow {
  let effectZh: string | null = null
  for (const f of dto.flavor_text_entries ?? []) {
    if (f.language?.name === 'zh-hans' && f.flavor_text) {
      effectZh = f.flavor_text.replace(/\s+/g, ' ').trim()
    }
  }
  return {
    id: dto.id,
    identifier: dto.name,
    nameZh: pickZhName(dto.names) ?? readable(dto.name),
    effectZh,
    effectEn:
      (dto.effect_entries ?? []).find((entry) => entry.language?.name === 'en' || entry.language?.name === 'english')
        ?.short_effect ?? null,
    generationId: parseIdFromUrl(dto.generation?.url),
    isMainSeries: dto.is_main_series,
    syncedAt: now,
  }
}

export function trimEggGroupDto(dto: ApiEggGroup, now: number): EggGroupRow {
  return {
    id: dto.id,
    identifier: dto.name,
    nameZh: pickZhName(dto.names) ?? readable(dto.name),
    syncedAt: now,
  }
}

/** evolution_details 压缩：嵌套 {name,url} → id/name，null/false 丢弃 */
function compactDetails(details: Record<string, unknown>[] | undefined): Record<string, unknown>[] {
  if (!details) return []
  return details.map((d) => {
    const out: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(d)) {
      if (value === null || value === undefined || value === false) continue
      if (key === 'trigger' && typeof value === 'object') {
        out.trigger = (value as { name?: string }).name ?? null
        continue
      }
      if (typeof value === 'object' && 'url' in (value as object)) {
        const id = parseIdFromUrl((value as { url: string }).url)
        if (id !== null) out[`${key}Id`] = id
        continue
      }
      if (typeof value === 'object' && 'name' in (value as object)) {
        out[key] = (value as { name: string }).name
        continue
      }
      out[key] = value
    }
    return out
  })
}

function compactNode(node: ApiEvolutionNode): EvolutionChildNode[] {
  return (node.evolves_to ?? []).map((child) => ({
    speciesId: parseIdFromUrl(child.species?.url) ?? 0,
    details: compactDetails(child.evolution_details),
    children: compactNode(child),
  }))
}

export function trimChainDto(dto: ApiEvolutionChain, now: number): EvolutionChainRow {
  const rootSpeciesId = parseIdFromUrl(dto.chain?.species?.url) ?? 0
  const root: EvolutionNode = {
    speciesId: rootSpeciesId,
    children: compactNode(dto.chain ?? { species: { name: '', url: '' } }),
  }
  const speciesIds = new Set<number>()
  const walk = (n: EvolutionNode | EvolutionChildNode) => {
    if (n.speciesId > 0) speciesIds.add(n.speciesId)
    n.children.forEach(walk)
  }
  walk(root)
  return { id: dto.id, speciesIds: [...speciesIds], root, syncedAt: now }
}

export function trimMoveDto(dto: ApiMove, now: number): MoveRow {
  return {
    id: dto.id,
    identifier: dto.name,
    nameZh: pickZhName(dto.names),
    typeId: parseIdFromUrl(dto.type?.url),
    damageClass: dto.damage_class?.name ?? null,
    power: dto.power ?? null,
    pp: dto.pp ?? null,
    accuracy: dto.accuracy ?? null,
    priority: dto.priority ?? null,
    generation: parseIdFromUrl(dto.generation?.url),
    target: dto.target?.name ?? null,
    zhSyncedAt: now,
  }
}

export function trimItemDto(dto: ApiItem, now: number): ItemRow {
  return {
    id: dto.id,
    identifier: dto.name,
    nameZh: pickZhName(dto.names),
    cost: dto.cost ?? null,
    flingPower: dto.fling_power ?? null,
    isBattleItem: null,
    attributes: (dto.attributes ?? []).map((a) => a.name),
    zhSyncedAt: now,
    categoryIdentifier: dto.category?.name ?? null,
    flavorZh: (dto.flavor_text_entries ?? []).find((entry) => entry.language?.name === 'zh-hans')?.text ?? null,
    effectEn:
      (dto.effect_entries ?? []).find((entry) => entry.language?.name === 'en' || entry.language?.name === 'english')
        ?.short_effect ?? null,
  }
}

/** 道具分类实体：上游暂无 zh-hans 名，nameZh 保留接口，中文组名走本地词条表 */
export function trimItemCategoryDto(dto: ApiItemCategory, now: number): ItemCategoryRow {
  return {
    id: dto.id,
    identifier: dto.name,
    nameZh: pickZhName(dto.names),
    syncedAt: now,
  }
}

const STAT_KEYS: readonly string[] = [
  'hp',
  'attack',
  'defense',
  'special-attack',
  'special-defense',
  'speed',
]

function statKeyOf(ref: { name?: string } | null | undefined): StatKey | null {
  const name = ref?.name
  return name && STAT_KEYS.includes(name) ? (name as StatKey) : null
}

/** 性格实体：zh-hans 名上游齐全，缺失回退可读化 identifier */
export function trimNatureDto(dto: ApiNature, now: number): NatureRow {
  return {
    id: dto.id,
    identifier: dto.name,
    nameZh: pickZhName(dto.names) ?? readable(dto.name),
    increasedStat: statKeyOf(dto.increased_stat),
    decreasedStat: statKeyOf(dto.decreased_stat),
    syncedAt: now,
  }
}

/** 落盘前的行校验（升级自 store 的 isValidEntry：校验挪到写入侧，读侧不再逐条防御） */
export function isPokemonRow(value: unknown): value is PokemonRow {
  if (typeof value !== 'object' || value === null) return false
  const row = value as Partial<PokemonRow>
  return (
    typeof row.id === 'number' &&
    typeof row.speciesId === 'number' &&
    typeof row.nameZh === 'string' &&
    typeof row.baseSpeed === 'number' &&
    typeof row.generation === 'number' &&
    typeof row.order === 'number' &&
    (row.formLabel === null || typeof row.formLabel === 'string')
  )
}

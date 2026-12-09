/**
 * PokeAPI REST 响应的“用到的字段”声明。全部宽松：允许未知字段，
 * 需要容错的字段标可选（上游偶发 null/缺失时映射器兜底）。
 */

export interface ApiNamedRef {
  name: string
  url: string
}

export interface ApiNamedList<T extends ApiNamedRef = ApiNamedRef> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

export interface ApiLanguageRef {
  name: string
  url: string
}

export interface ApiLocalizedName {
  name: string
  language: ApiLanguageRef
}

export interface ApiFlavorText {
  flavor_text: string
  language: ApiLanguageRef
  version_group?: ApiNamedRef
}

export interface ApiStatDetail {
  base_stat: number
  effort?: number
  stat: ApiNamedRef
}

export interface ApiAbilityDetail {
  is_hidden: boolean
  slot: number
  ability: ApiNamedRef
}

export interface ApiTypeSlot {
  slot: number
  type: ApiNamedRef
}

export interface ApiMoveLearn {
  move: ApiNamedRef
  version_group_details: unknown[]
}

export interface ApiPokemon {
  id: number
  name: string
  order: number | null
  is_default: boolean
  height: number | null
  weight: number | null
  base_experience: number | null
  stats: ApiStatDetail[]
  abilities: ApiAbilityDetail[]
  types: ApiTypeSlot[]
  moves: ApiMoveLearn[]
  held_items: ApiNamedRef[]
  forms: ApiNamedRef[]
  species: ApiNamedRef
  sprites?: Record<string, unknown>
}

export interface ApiSpeciesName {
  name: string
  genus?: string
  language: ApiLanguageRef
}

export interface ApiPokemonSpecies {
  id: number
  name: string
  order: number | null
  generation: ApiNamedRef
  is_legendary: boolean
  is_mythical: boolean
  is_baby: boolean
  capture_rate: number | null
  gender_rate: number | null
  base_happiness: number | null
  hatch_counter: number | null
  has_gender_differences: boolean
  growth_rate: ApiNamedRef | null
  names: ApiSpeciesName[]
  egg_groups: ApiNamedRef[]
  color: ApiNamedRef | null
  habitat: ApiNamedRef | null
  evolution_chain: { url: string } | null
  varieties: ApiNamedRef[]
  flavor_text_entries?: ApiFlavorText[]
}

export interface ApiDamageRelationRef {
  name: string
  url: string
}

export interface ApiTypeRelations {
  no_damage_to?: ApiDamageRelationRef[]
  half_damage_to?: ApiDamageRelationRef[]
  double_damage_to?: ApiDamageRelationRef[]
  no_damage_from?: ApiDamageRelationRef[]
  half_damage_from?: ApiDamageRelationRef[]
  double_damage_from?: ApiDamageRelationRef[]
}

export interface ApiType {
  id: number
  name: string
  damage_relations: ApiTypeRelations
  move_damage_class: ApiNamedRef | null
  names: ApiLocalizedName[]
}

export interface ApiAbilityEffectEntry {
  effect: string
  short_effect: string
  language: ApiLanguageRef
}

export interface ApiAbility {
  id: number
  name: string
  is_main_series: boolean
  generation: ApiNamedRef | null
  names: ApiLocalizedName[]
  effect_entries?: ApiAbilityEffectEntry[]
  flavor_text_entries?: ApiFlavorText[]
}

export interface ApiEggGroup {
  id: number
  name: string
  names: ApiLocalizedName[]
}

export interface ApiEvolutionDetail {
  trigger: ApiNamedRef
  min_level?: number | null
  min_happiness?: number | null
  min_affection?: number | null
  item?: ApiNamedRef | null
  held_item?: ApiNamedRef | null
  known_move?: ApiNamedRef | null
  location?: ApiNamedRef | null
  trade?: boolean | null
  [key: string]: unknown
}

export interface ApiEvolutionNode {
  is_baby?: boolean
  min_level?: number | null
  trigger?: ApiNamedRef | null
  evolution_details?: ApiEvolutionDetail[]
  species: ApiNamedRef
  evolves_to?: ApiEvolutionNode[]
}

export interface ApiEvolutionChain {
  id: number
  baby_trigger_item?: ApiNamedRef | null
  chain: ApiEvolutionNode
}

export interface ApiMove {
  id: number
  name: string
  accuracy: number | null
  pp: number | null
  power: number | null
  priority: number | null
  type: ApiNamedRef | null
  damage_class: ApiNamedRef | null
  target: ApiNamedRef | null
  generation: ApiNamedRef | null
  names: ApiLocalizedName[]
}

export interface ApiItem {
  id: number
  name: string
  cost: number | null
  fling_power: number | null
  attributes: ApiNamedRef[]
  names: ApiLocalizedName[]
  /** 上游 item-category 名，超级石为 'mega-stones' */
  category?: ApiNamedRef | null
  flavor_text_entries?: { text: string; language: ApiNamedRef }[]
  /** 效果文案：short_effect 模式稳定，伤害计算器道具解析入库用 */
  effect_entries?: { short_effect: string; effect: string; language: ApiNamedRef }[]
  held_by_pokemon?: unknown[]
}

export interface ApiItemCategory {
  id: number
  name: string
  names: ApiLocalizedName[]
}

export interface ApiNature {
  id: number
  name: string
  /** 加成能力名（hp/attack/…），中性性格为 null */
  increased_stat: ApiNamedRef | null
  decreased_stat: ApiNamedRef | null
  names: ApiLocalizedName[]
}

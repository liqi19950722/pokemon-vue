/**
 * PokeAPI REST 响应夹具：实体集合 1/3/898/10042/10001，
 * 保证迁移后速度/档位/store 断言数值不变。键名与线上响应逐字对齐，
 * 但只保留映射器实际读取的字段。
 */
import type {
  ApiAbility,
  ApiEggGroup,
  ApiEvolutionChain,
  ApiItem,
  ApiItemCategory,
  ApiMove,
  ApiNamedList,
  ApiNature,
  ApiPokemon,
  ApiPokemonSpecies,
  ApiType,
} from '@/lib/pokeapi/dto'

const BASE = 'https://pokeapi.co/api/v2'

function ref(name: string, resource: string, id: number) {
  return { name, url: `${BASE}/${resource}/${id}/` }
}

function stat(name: string, base: number) {
  return { base_stat: base, effort: 0, stat: ref(name, 'stat', statId(name)) }
}

function statId(name: string): number {
  const order = ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed']
  return order.indexOf(name) + 1
}

function fullStats(speed: number, rest = 50) {
  return [
    stat('hp', rest),
    stat('attack', rest),
    stat('defense', rest),
    stat('special-attack', rest),
    stat('special-defense', rest),
    stat('speed', speed),
  ]
}

export const apiPokemonList: ApiNamedList = {
  count: 5,
  next: null,
  previous: null,
  results: [
    ref('bulbasaur', 'pokemon', 1),
    ref('venusaur', 'pokemon', 3),
    ref('regieleki', 'pokemon', 898),
    ref('aerodactyl-mega', 'pokemon', 10042),
    ref('deoxys-attack', 'pokemon', 10001),
  ],
}

export const apiSpeciesList: ApiNamedList = {
  count: 5,
  next: null,
  previous: null,
  results: [
    ref('bulbasaur', 'pokemon-species', 1),
    ref('venusaur', 'pokemon-species', 3),
    ref('aerodactyl', 'pokemon-species', 142),
    ref('deoxys', 'pokemon-species', 386),
    ref('regieleki', 'pokemon-species', 898),
  ],
}

export const apiTypeList: ApiNamedList = {
  count: 2,
  next: null,
  previous: null,
  results: [ref('grass', 'type', 12), ref('electric', 'type', 13)],
}

export const apiAbilityList: ApiNamedList = {
  count: 2,
  next: null,
  previous: null,
  results: [ref('overgrow', 'ability', 34), ref('static', 'ability', 9)],
}

export const apiEggGroupList: ApiNamedList = {
  count: 2,
  next: null,
  previous: null,
  results: [ref('monster', 'egg-group', 1), ref('grass', 'egg-group', 5)],
}

export const apiChainList: ApiNamedList = {
  count: 4,
  next: null,
  previous: null,
  results: [
    ref('bulbasaur', 'evolution-chain', 1),
    ref('aerodactyl', 'evolution-chain', 142),
    ref('deoxys', 'evolution-chain', 386),
    ref('regieleki', 'evolution-chain', 898),
  ],
}

export const apiMoveList: ApiNamedList = {
  count: 3,
  next: null,
  previous: null,
  results: [ref('pound', 'move', 1), ref('thunder', 'move', 71), ref('fly', 'move', 19)],
}

export const apiItemList: ApiNamedList = {
  count: 1,
  next: null,
  previous: null,
  results: [ref('leftovers', 'item', 234)],
}

export const apiNatureList: ApiNamedList = {
  count: 3,
  next: null,
  previous: null,
  results: [
    ref('hardy', 'nature', 1),
    ref('bold', 'nature', 2),
    ref('timid', 'nature', 3),
  ],
}

function natureNames(zh: string, en: string) {
  return [
    { name: en, language: ref('english', 'language', 9) },
    { name: zh, language: ref('zh-hans', 'language', 12) },
  ]
}

export const apiNature1: ApiNature = {
  id: 1,
  name: 'hardy',
  increased_stat: null,
  decreased_stat: null,
  names: natureNames('勤奋', 'Hardy'),
}

export const apiNature2: ApiNature = {
  id: 2,
  name: 'bold',
  increased_stat: ref('defense', 'stat', 3),
  decreased_stat: ref('attack', 'stat', 2),
  names: natureNames('大胆', 'Bold'),
}

export const apiNature3: ApiNature = {
  id: 3,
  name: 'timid',
  increased_stat: ref('speed', 'stat', 6),
  decreased_stat: ref('attack', 'stat', 2),
  names: natureNames('胆小', 'Timid'),
}

/** 缺 zh-hans 名的性格：测 trimNatureDto 的 readable 回退 */
export const apiNatureNoZh: ApiNature = {
  id: 24,
  name: 'serious',
  increased_stat: null,
  decreased_stat: null,
  names: [{ name: 'Serious', language: ref('english', 'language', 9) }],
}

export const apiPokemon1: ApiPokemon = {
  id: 1,
  name: 'bulbasaur',
  order: 1,
  is_default: true,
  height: 7,
  weight: 69,
  base_experience: 64,
  stats: fullStats(45),
  abilities: [{ is_hidden: false, slot: 1, ability: ref('overgrow', 'ability', 34) }],
  types: [
    { slot: 1, type: ref('grass', 'type', 12) },
    { slot: 2, type: ref('poison', 'type', 4) },
  ],
  moves: [
    { move: ref('pound', 'move', 1), version_group_details: [] },
    { move: ref('thunder', 'move', 71), version_group_details: [] },
  ],
  held_items: [],
  forms: [ref('bulbasaur', 'pokemon-form', 1)],
  species: ref('bulbasaur', 'pokemon-species', 1),
}

export const apiPokemon3: ApiPokemon = {
  id: 3,
  name: 'venusaur',
  order: 3,
  is_default: true,
  height: 20,
  weight: 1000,
  base_experience: 236,
  stats: fullStats(80),
  abilities: [{ is_hidden: false, slot: 1, ability: ref('overgrow', 'ability', 34) }],
  types: [{ slot: 1, type: ref('grass', 'type', 12) }],
  moves: [{ move: ref('pound', 'move', 1), version_group_details: [] }],
  held_items: [],
  forms: [ref('venusaur', 'pokemon-form', 3)],
  species: ref('venusaur', 'pokemon-species', 3),
}

export const apiPokemon898: ApiPokemon = {
  id: 898,
  name: 'regieleki',
  order: 952,
  is_default: true,
  height: 12,
  weight: 200,
  base_experience: 295,
  stats: fullStats(200),
  abilities: [{ is_hidden: false, slot: 1, ability: ref('static', 'ability', 9) }],
  types: [{ slot: 1, type: ref('electric', 'type', 13) }],
  moves: [{ move: ref('thunder', 'move', 71), version_group_details: [] }],
  held_items: [],
  forms: [ref('regieleki', 'pokemon-form', 898)],
  species: ref('regieleki', 'pokemon-species', 898),
}

export const apiPokemon10042: ApiPokemon = {
  id: 10042,
  name: 'aerodactyl-mega',
  order: 550,
  is_default: false,
  height: 21,
  weight: 1050,
  base_experience: 210,
  stats: fullStats(150),
  abilities: [{ is_hidden: false, slot: 1, ability: ref('rocky-payload', 'ability', 261) }],
  types: [
    { slot: 1, type: ref('rock', 'type', 6) },
    { slot: 2, type: ref('flying', 'type', 3) },
  ],
  moves: [{ move: ref('fly', 'move', 19), version_group_details: [] }],
  held_items: [],
  forms: [ref('aerodactyl-mega', 'pokemon-form', 10142)],
  species: ref('aerodactyl', 'pokemon-species', 142),
}

export const apiPokemon10001: ApiPokemon = {
  id: 10001,
  name: 'deoxys-attack',
  order: 560,
  is_default: false,
  height: 17,
  weight: 608,
  base_experience: 270,
  stats: fullStats(150),
  abilities: [{ is_hidden: false, slot: 1, ability: ref('pressure', 'ability', 46) }],
  types: [{ slot: 1, type: ref('psychic', 'type', 14) }],
  moves: [{ move: ref('pound', 'move', 1), version_group_details: [] }],
  held_items: [{ name: 'twisted-spoon', url: `${BASE}/item/222/` }],
  forms: [ref('deoxys-attack', 'pokemon-form', 10031)],
  species: ref('deoxys', 'pokemon-species', 386),
}

function speciesNames(zh: string, en: string) {
  return [
    { name: en, language: ref('english', 'language', 9) },
    { name: zh, language: ref('zh-hans', 'language', 12) },
    { name: `繁-${zh}`, language: ref('zh-hant', 'language', 4) },
  ]
}

export const apiSpecies1: ApiPokemonSpecies = {
  id: 1,
  name: 'bulbasaur',
  order: 1,
  generation: ref('generation-i', 'generation', 1),
  is_legendary: false,
  is_mythical: false,
  is_baby: false,
  capture_rate: 45,
  gender_rate: 1,
  base_happiness: 50,
  hatch_counter: 20,
  has_gender_differences: false,
  growth_rate: ref('erratic', 'growth-rate', 5),
  names: speciesNames('妙蛙种子', 'Bulbasaur'),
  egg_groups: [ref('monster', 'egg-group', 1), ref('grass', 'egg-group', 5)],
  color: ref('green', 'color', 5),
  habitat: ref('grassland', 'habitat', 1),
  evolution_chain: { url: `${BASE}/evolution-chain/1/` },
  varieties: [{ name: 'bulbasaur', url: `${BASE}/pokemon/1/` }],
}

export const apiSpecies3: ApiPokemonSpecies = {
  ...apiSpecies1,
  id: 3,
  name: 'venusaur',
  order: 3,
  names: speciesNames('妙蛙花', 'Venusaur'),
  evolution_chain: { url: `${BASE}/evolution-chain/1/` },
}

export const apiSpecies142: ApiPokemonSpecies = {
  ...apiSpecies1,
  id: 142,
  name: 'aerodactyl',
  order: 142,
  generation: ref('generation-i', 'generation', 1),
  names: speciesNames('化石翼龙', 'Aerodactyl'),
  egg_groups: [ref('flying', 'egg-group', 3)],
  evolution_chain: { url: `${BASE}/evolution-chain/142/` },
}

export const apiSpecies386: ApiPokemonSpecies = {
  ...apiSpecies1,
  id: 386,
  name: 'deoxys',
  order: 386,
  generation: ref('generation-iii', 'generation', 3),
  capture_rate: 3,
  gender_rate: -1,
  names: speciesNames('代欧奇希斯', 'Deoxys'),
  egg_groups: [],
  evolution_chain: { url: `${BASE}/evolution-chain/386/` },
}

export const apiSpecies898: ApiPokemonSpecies = {
  ...apiSpecies1,
  id: 898,
  name: 'regieleki',
  order: 898,
  generation: ref('generation-viii', 'generation', 8),
  capture_rate: 3,
  is_legendary: true,
  gender_rate: -1,
  names: speciesNames('雷吉艾勒奇', 'Regieleki'),
  evolution_chain: { url: `${BASE}/evolution-chain/898/` },
}

export const apiType3: ApiType = {
  id: 3,
  name: 'flying',
  move_damage_class: ref('physical', 'move-damage-class', 2),
  names: [
    { name: 'Flying', language: ref('english', 'language', 9) },
    { name: '飞行', language: ref('zh-hans', 'language', 12) },
    { name: '飛行', language: ref('zh-hant', 'language', 4) },
  ],
  damage_relations: {
    double_damage_to: [ref('fighting', 'type', 2), ref('bug', 'type', 7), ref('grass', 'type', 12)],
    half_damage_to: [ref('rock', 'type', 6), ref('steel', 'type', 9), ref('electric', 'type', 13)],
    no_damage_to: [],
    double_damage_from: [ref('rock', 'type', 6), ref('electric', 'type', 13), ref('ice', 'type', 15)],
    half_damage_from: [ref('fighting', 'type', 2), ref('bug', 'type', 7), ref('grass', 'type', 12)],
    no_damage_from: [ref('ground', 'type', 5)],
  },
}

export const apiType12: ApiType = {
  id: 12,
  name: 'grass',
  move_damage_class: ref('physical', 'move-damage-class', 2),
  names: [
    { name: 'Grass', language: ref('english', 'language', 9) },
    { name: '草', language: ref('zh-hans', 'language', 12) },
  ],
  damage_relations: {
    double_damage_to: [ref('ground', 'type', 5), ref('rock', 'type', 6), ref('water', 'type', 11)],
    half_damage_to: [ref('flying', 'type', 3), ref('grass', 'type', 12)],
    no_damage_to: [],
    double_damage_from: [ref('flying', 'type', 3), ref('fire', 'type', 10)],
    half_damage_from: [ref('electric', 'type', 13), ref('grass', 'type', 12)],
    no_damage_from: [],
  },
}

export const apiType13: ApiType = {
  id: 13,
  name: 'electric',
  move_damage_class: ref('physical', 'move-damage-class', 2),
  names: [{ name: 'Electric', language: ref('english', 'language', 9) }],
  damage_relations: {
    double_damage_to: [ref('flying', 'type', 3), ref('water', 'type', 11)],
    half_damage_to: [ref('grass', 'type', 12), ref('electric', 'type', 13)],
    no_damage_to: [],
    double_damage_from: [ref('ground', 'type', 5)],
    half_damage_from: [ref('flying', 'type', 3), ref('steel', 'type', 9), ref('electric', 'type', 13)],
    no_damage_from: [],
  },
}

export const apiAbility34: ApiAbility = {
  id: 34,
  name: 'overgrow',
  is_main_series: true,
  generation: ref('generation-iii', 'generation', 3),
  names: [
    { name: 'Overgrow', language: ref('english', 'language', 9) },
    { name: '茂盛', language: ref('zh-hans', 'language', 12) },
  ],
  effect_entries: [
    {
      effect: 'Boosts grass moves when HP low.',
      short_effect: 'Boosts grass moves.',
      language: ref('english', 'language', 9),
    },
  ],
  flavor_text_entries: [
    {
      flavor_text: '当HP缩短时，草属性招式的威力会提升。',
      language: ref('zh-hans', 'language', 12),
      version_group: ref('scarlet-violet', 'version-group', 25),
    },
  ],
}

export const apiAbility9: ApiAbility = {
  id: 9,
  name: 'static',
  is_main_series: true,
  generation: ref('generation-iii', 'generation', 3),
  names: [
    { name: 'Static', language: ref('english', 'language', 9) },
    { name: '静电', language: ref('zh-hans', 'language', 12) },
  ],
  effect_entries: [
    {
      effect: 'Has a 30% chance of paralyzing attacking Pokemon on contact.',
      short_effect: 'Has a 30% chance of paralysing attacking Pokemon on contact.',
      language: ref('english', 'language', 9),
    },
  ],
  flavor_text_entries: [
    {
      flavor_text: '身体带着静电，有时会麻痹接触自己的对手。',
      language: ref('zh-hans', 'language', 12),
      version_group: ref('scarlet-violet', 'version-group', 25),
    },
  ],
}

export const apiEggGroup1: ApiEggGroup = {
  id: 1,
  name: 'monster',
  names: [
    { name: 'Monster', language: ref('english', 'language', 9) },
    { name: '怪兽组', language: ref('zh-hans', 'language', 12) },
  ],
}

export const apiEggGroup5: ApiEggGroup = {
  id: 5,
  name: 'grass',
  names: [
    { name: 'Grass', language: ref('english', 'language', 9) },
    { name: '植物组', language: ref('zh-hans', 'language', 12) },
  ],
}

export const apiChain1: ApiEvolutionChain = {
  id: 1,
  baby_trigger_item: null,
  chain: {
    is_baby: false,
    species: ref('bulbasaur', 'pokemon-species', 1),
    evolution_details: [],
    evolves_to: [
      {
        is_baby: false,
        species: ref('ivysaur', 'pokemon-species', 2),
        evolves_to: [
          {
            is_baby: false,
            species: ref('venusaur', 'pokemon-species', 3),
            evolves_to: [],
            evolution_details: [
              { trigger: ref('level-up', 'evolution-trigger', 1), min_level: 32 },
            ],
          },
        ],
        evolution_details: [
          { trigger: ref('level-up', 'evolution-trigger', 1), min_level: 16 },
        ],
      },
    ],
  },
}

export const apiChain142: ApiEvolutionChain = {
  id: 142,
  chain: {
    species: ref('aerodactyl', 'pokemon-species', 142),
    evolves_to: [],
    evolution_details: [],
  },
}

export const apiChain386: ApiEvolutionChain = {
  id: 386,
  chain: {
    species: ref('deoxys', 'pokemon-species', 386),
    evolves_to: [],
    evolution_details: [],
  },
}

export const apiChain898: ApiEvolutionChain = {
  id: 898,
  chain: {
    species: ref('regieleki', 'pokemon-species', 898),
    evolves_to: [],
    evolution_details: [],
  },
}

export const apiMove1: ApiMove = {
  id: 1,
  name: 'pound',
  accuracy: 100,
  pp: 35,
  power: 40,
  priority: 0,
  type: ref('normal', 'type', 1),
  damage_class: ref('physical', 'move-damage-class', 2),
  target: ref('selected-pokemon', 'move-target', 10),
  generation: ref('generation-i', 'generation', 1),
  names: [
    { name: 'Pound', language: ref('english', 'language', 9) },
    { name: '拍打', language: ref('zh-hans', 'language', 12) },
  ],
}

export const apiMove71: ApiMove = {
  id: 71,
  name: 'thunder',
  accuracy: 70,
  pp: 15,
  power: 90,
  priority: 0,
  type: ref('electric', 'type', 13),
  damage_class: ref('special', 'move-damage-class', 3),
  target: ref('selected-pokemon', 'move-target', 10),
  generation: ref('generation-i', 'generation', 1),
  names: [
    { name: 'Thunder', language: ref('english', 'language', 9) },
    { name: '十万伏特', language: ref('zh-hans', 'language', 12) },
  ],
}

export const apiMove19: ApiMove = {
  id: 19,
  name: 'fly',
  accuracy: 95,
  pp: 15,
  power: 90,
  priority: 0,
  type: ref('flying', 'type', 3),
  damage_class: ref('physical', 'move-damage-class', 2),
  target: ref('selected-pokemon', 'move-target', 10),
  generation: ref('generation-i', 'generation', 1),
  names: [
    { name: 'Fly', language: ref('english', 'language', 9) },
    { name: '飞翔', language: ref('zh-hans', 'language', 12) },
  ],
}

export const apiItem234: ApiItem = {
  id: 234,
  name: 'leftovers',
  cost: null,
  fling_power: 10,
  attributes: [{ name: 'hold-effect', url: `${BASE}/item-attribute/10/` }],
  names: [
    { name: 'Leftovers', language: ref('english', 'language', 9) },
    { name: '吃剩下的东西', language: ref('zh-hans', 'language', 12) },
  ],
  category: ref('misc-usable-items', 'item-category', 37),
  effect_entries: [
    {
      effect: "At the end of each turn, the holder regains 1/16 of its max HP rounded down.",
      short_effect: "Restores 1/16 (6.25%) holder's max HP at the end of each turn.",
      language: ref('english', 'language', 9),
    },
  ],
  flavor_text_entries: [
    { text: 'At the end of each turn, the holder regains HP.', language: ref('english', 'language', 9) },
    { text: '在每一回合结束时，\n携带它的宝可梦会恢复一些体力。', language: ref('zh-hans', 'language', 12) },
  ],
}

export const apiItemCategory37: ApiItemCategory = {
  id: 37,
  name: 'misc-usable-items',
  names: [{ name: 'Other', language: ref('english', 'language', 9) }],
}

/** URL → 响应体路由表：sync.spec 用它在 fetch stub 上回放整个端点集合 */
export function apiRoutes(): Record<string, unknown> {
  return {
    '/pokemon?limit=50000': apiPokemonList,
    '/pokemon-species?limit=50000': apiSpeciesList,
    '/type?limit=50000': apiTypeList,
    '/ability?limit=50000': apiAbilityList,
    '/egg-group?limit=50000': apiEggGroupList,
    '/evolution-chain?limit=50000': apiChainList,
    '/move?limit=50000': apiMoveList,
    '/item?limit=50000': apiItemList,
    '/nature?limit=50000': apiNatureList,
    '/nature/1': apiNature1,
    '/nature/2': apiNature2,
    '/nature/3': apiNature3,
    '/pokemon/1': apiPokemon1,
    '/pokemon/3': apiPokemon3,
    '/pokemon/898': apiPokemon898,
    '/pokemon/10042': apiPokemon10042,
    '/pokemon/10001': apiPokemon10001,
    '/pokemon-species/1': apiSpecies1,
    '/pokemon-species/3': apiSpecies3,
    '/pokemon-species/142': apiSpecies142,
    '/pokemon-species/386': apiSpecies386,
    '/pokemon-species/898': apiSpecies898,
    '/type/3': apiType3,
    '/type/12': apiType12,
    '/type/13': apiType13,
    '/ability/34': apiAbility34,
    '/ability/9': apiAbility9,
    '/egg-group/1': apiEggGroup1,
    '/egg-group/5': apiEggGroup5,
    '/evolution-chain/1': apiChain1,
    '/evolution-chain/142': apiChain142,
    '/evolution-chain/386': apiChain386,
    '/evolution-chain/898': apiChain898,
    '/move/1': apiMove1,
    '/move/71': apiMove71,
    '/move/19': apiMove19,
    '/item/234': apiItem234,
    '/item-category/misc-usable-items': apiItemCategory37,
  }
}

export const expectedPokemonIds = [1, 3, 898, 10042, 10001]

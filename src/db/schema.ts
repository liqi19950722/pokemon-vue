import Dexie, { type Table } from 'dexie'
import { formLabelFromIdentifier } from '@/lib/pokedex/formCategories'

export type StatKey =
  | 'hp'
  | 'attack'
  | 'defense'
  | 'special-attack'
  | 'special-defense'
  | 'speed'

export interface PokemonAbilityRef {
  id: number
  slot: number
  hidden: boolean
}

/** 速度线读侧唯一需要的形状，一行 = 一个 pokemon（含形态体，如 10042）。 */
export interface PokemonRow {
  id: number
  /** species URL 解析出的 id，形态体也指向基础物种 */
  speciesId: number
  /** 全国图鉴编号（= speciesId），显式存储便于展示 `#142` */
  dexNumber: number
  identifier: string
  /** 反范式化：species 的 zh-Hans 名，缺失回退可读化 identifier */
  nameZh: string
  /** 反范式化：本地字典派生的形态标签（「超级」等）；普通形态为 null */
  formLabel: string | null
  /** 反范式化：species.generation URL 的 id，缺失为 0 */
  generation: number
  order: number
  isDefault: boolean
  baseSpeed: number
  stats: Record<StatKey, number>
  /** 单位 0.1 米 */
  height: number
  /** 单位 0.1 千克 */
  weight: number
  typeIds: number[]
  abilities: PokemonAbilityRef[]
  heldItemIds: number[]
  formId: number
  /** form_identifier（'mega' / 'attack'…），无形态时 null */
  formIdentifier: string | null
  syncedAt: number
}

export interface SpeciesRow {
  id: number
  identifier: string
  nameZh: string
  generation: number
  isLegendary: boolean
  isMythical: boolean
  isBaby: boolean
  /** 0..255 */
  captureRate: number | null
  /** 雄性比例 = (8 - genderRate) / 8；-1 无性别 */
  genderRate: number | null
  baseHappiness: number | null
  growthRate: string | null
  habitatId: number | null
  colorId: number | null
  eggGroupIds: number[]
  evolutionChainId: number | null
  syncedAt: number
}

export interface PokemonMoveRow {
  pokemonId: number
  moveIds: number[]
  syncedAt: number
}

export interface TypeDamageRelations {
  doubleDamageTo: number[]
  halfDamageTo: number[]
  noDamageTo: number[]
  doubleDamageFrom: number[]
  halfDamageFrom: number[]
  noDamageFrom: number[]
}

export interface TypeRow {
  id: number
  identifier: string
  nameZh: string
  damageRelations: TypeDamageRelations
  moveDamageClass: string | null
  syncedAt: number
}

export interface AbilityRow {
  id: number
  identifier: string
  nameZh: string
  /** 最新版本组的 zh-Hans 风味文本，缺失为 null */
  effectZh: string | null
  /** 英文 short_effect 原文，减伤特性解析用；老同步行缺该字段或为 null */
  effectEn?: string | null
  generationId: number | null
  isMainSeries: boolean
  syncedAt: number
}

export interface EggGroupRow {
  id: number
  identifier: string
  nameZh: string
  syncedAt: number
}

export interface EvolutionNode {
  speciesId: number
  children: EvolutionChildNode[]
}

export interface EvolutionChildNode {
  speciesId: number
  details: Record<string, unknown>[]
  children: EvolutionChildNode[]
}

export interface EvolutionChainRow {
  /** chain id，等于链首 species id */
  id: number
  /** 链上全部物种 id，便于反查 */
  speciesIds: number[]
  root: EvolutionNode
  syncedAt: number
}

export interface MoveRow {
  id: number
  identifier: string
  nameZh: string | null
  typeId: number | null
  damageClass: string | null
  power: number | null
  pp: number | null
  accuracy: number | null
  priority: number | null
  generation: number | null
  target: string | null
  /** null = 仅有 list 预热的英文 identifier，明细未抓 */
  zhSyncedAt: number | null
}

export interface ItemRow {
  /** Dexie 自增主键：写入时省略，更新已有行时必须回填 */
  pk?: number
  /** 上游 item id（外键语义，heldItemIds 指向它）；不唯一索引，重复靠 pk 区分 */
  id: number
  /** 上游不保证唯一：实测 /item 列表 roseli-berry 有两条不同 id */
  identifier: string
  nameZh: string | null
  cost: number | null
  flingPower: number | null
  isBattleItem: boolean | null
  attributes: string[]
  zhSyncedAt: number | null
  /** 明细补抓后才有：上游 item-category 名（超级石 = 'mega-stones'）；undefined = 明细未含新字段 */
  categoryIdentifier?: string | null
  /** 简体中文 flavor 描述，无则 null */
  flavorZh?: string | null
  /** 英文 short_effect 原文（伤害计算器道具效果解析源），无则 null */
  effectEn?: string | null
}

/** Pokémon CHAMPIONS 赛制行：种子静态入库（data/championsRules.ts），与全国图鉴数据分表 */
export interface ChampionsRuleRow {
  /** 主键，如 'M-D' */
  code: string
  label: string
  /** 使用期，只到日期 */
  validFrom: string
  validTo: string
  sourceUrl: string
  pokemonSourceUrl: string
  itemSourceUrl: string | null
  /** 基础形态行 + 超级形态行 id（db.pokemon.id） */
  pokemonIds: number[]
  /** 可用道具上游 id（db.items.id）；历史赛制官方未发布，为空 */
  itemIds: number[]
  /** 道具上游 id → 冠军页官方中文名 */
  itemNames: Record<number, string>
  notes: string[]
  syncedAt: number
}

/** PokeAPI 道具分类实体：明细补抓时顺带入库，nameZh 上游暂无中文（留接口） */
export interface ItemCategoryRow {
  /** Dexie 自增主键 */
  pk?: number
  id: number
  identifier: string
  nameZh: string | null
  syncedAt: number
}

/** PokeAPI 性格实体：冠军图鉴 SP 配点器的增减项与中文名来源 */
export interface NatureRow {
  id: number
  identifier: string
  nameZh: string
  /** 加成项；HP 上游从不加成，中性性格为 null */
  increasedStat: StatKey | null
  decreasedStat: StatKey | null
  syncedAt: number
}

/** 宝可梦盒子条目：用户自产数据（非上游同步产物），一格一只 */
export interface BoxEntryRow {
  /** Dexie 自增主键：写入新条目时省略，更新时必须回填 */
  id?: number
  /** 页码 1..30 */
  page: number
  /** 页内格号 0..29，行优先 slot = row*5 + col */
  slot: number
  /** db.pokemon.id（含形态体行 id，如超级 10042） */
  pokemonId: number
  /** db.natures.id；null = 未选 */
  natureId: number | null
  /** 六维 SP 投点：合计 ≤66、单项 ≤32（lib/champions/stats 约束） */
  sp: Record<StatKey, number>
  /** db.abilities.id（上游 id）；null = 未选 */
  abilityId: number | null
  /** db.items.id（上游 id，非 pk）；null = 未选 */
  itemId: number | null
  /** 上游 move id，最多 4 个，按格序 */
  moveIds: number[]
  createdAt: number
  updatedAt: number
}

export interface SyncMeta {
  completed: boolean
  completedAt: number
  /** 各资源 list 端点的 count 水位线 */
  totals: Record<string, number>
  dataSchema: number
  /** 上次同步未成功的 id，按资源分组 */
  failures: Record<string, number[]>
  partialDone: number
}

export interface MetaRow {
  key: string
  value: unknown
}

export const DB_NAME = 'speedline-db'
/** 数据语义版本：formLabel 规则、字段含义变化时递增，读侧不一致即清库重同步 */
export const SCHEMA_VERSION = 1

class SpeedlineDB extends Dexie {
  pokemon!: Table<PokemonRow, number>
  species!: Table<SpeciesRow, number>
  pokemonMoves!: Table<PokemonMoveRow, number>
  types!: Table<TypeRow, number>
  abilities!: Table<AbilityRow, number>
  eggGroups!: Table<EggGroupRow, number>
  evolutionChains!: Table<EvolutionChainRow, number>
  moves!: Table<MoveRow, number>
  items!: Table<ItemRow, number>
  meta!: Table<MetaRow, string>
  championsRules!: Table<ChampionsRuleRow, string>
  itemCategories!: Table<ItemCategoryRow, number>
  natures!: Table<NatureRow, number>
  boxEntries!: Table<BoxEntryRow, number>

  constructor() {
    super(DB_NAME)
    this.version(1).stores({
      // 只有写进这里的键可被索引查询；未列出的字段仍会被存储
      pokemon: 'id, dexNumber, speciesId, generation, order, nameZh, [generation+order]',
      species: 'id, generation, nameZh',
      pokemonMoves: 'pokemonId',
      types: 'id, &identifier',
      abilities: 'id, &identifier',
      eggGroups: 'id, &identifier',
      evolutionChains: 'id, *speciesIds',
      moves: 'id, &identifier, generation',
      items: 'id, &identifier',
      meta: '&key',
    })
    // items 上游 identifier 不唯一（roseli-berry 实测两条），且主键换成自增 pk：
    // 改主键无法原地升级 → version(2) 删旧表（v1 下预热数据本就残缺），version(3) 重建。
    this.version(2).stores({ items: null })
    this.version(3).stores({ items: '++pk, id, identifier' })
    // v4：按存量 formIdentifier 原地重写 formLabel——补新字典键（极巨化等），
    // 并清掉默认行占位后缀的错标（deoxys-normal「属性：一般」）。索引不变、幂等。
    this.version(4).upgrade((tx) =>
      tx
        .table('pokemon')
        .toCollection()
        .modify((row: PokemonRow) => {
          const next = formLabelFromIdentifier(row)
          if (row.formLabel !== next) row.formLabel = next
        }),
    )
    // v5：冠军赛制表（数据全部来自打包种子，同步流程不碰）
    this.version(5).stores({ championsRules: 'code, validFrom' })
    // v6：PokeAPI 道具分类实体（冠军道具页按 item-category 分组）
    this.version(6).stores({ itemCategories: '++pk, id, &identifier' })
    // v7：性格实体（冠军图鉴 SP 配点：中文名 + 增减项）
    this.version(7).stores({ natures: 'id, &identifier' })
    // v8：宝可梦盒子（用户数据，同步流程不碰、不 bump 语义版本）。
    // 自增主键 + 唯一复合索引 &[page+slot]：一格一条由写入时 ConstraintError 兜底。
    this.version(8).stores({ boxEntries: '++id, &[page+slot], page, pokemonId' })
  }
}

export const db = new SpeedlineDB()

/** meta 表按 key 读写，SyncMeta 单独收窄 */
export async function getMeta<T>(key: string): Promise<T | undefined> {
  const row = (await db.meta.get(key)) as { key: string; value: T } | undefined
  return row?.value
}

export async function putMeta(key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value })
}

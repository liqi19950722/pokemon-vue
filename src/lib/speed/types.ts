export type Nature = 'boosted' | 'neutral' | 'hindered'

export interface SpeedEntry {
  /** REST pokemon id（含形态体，如 10042），同时是 sprite URL 的键 */
  pokemonId: number
  speciesId: number
  /** 全国图鉴编号（= speciesId，形态体指向基础物种），展示用 `#142` */
  dexNumber: number
  /** 物种中文名，缺失时回退可读化的英文 identifier */
  nameZh: string
  /** 「超级」/「攻击形态」等；普通形态为 null（mega/primal 行也置 null，名称已含前缀） */
  formLabel: string | null
  /** 展示名：mega/primal 行为「超级化石翼龙/原始固拉多」，其余同 nameZh */
  display: string
  baseSpeed: number
  /** 1..9，缺失为 0 */
  generation: number
  /** REST order，用于同档位内稳定排序 */
  order: number
}

/** 道具修正：无 / 黑色铁球 ×0.5 / 讲究围巾 ×1.5 */
export type SpeedItem = 'none' | 'iron_ball' | 'choice_scarf'

/** 状态修正：麻痹 ×0.5 与顺风 ×2 是两个独立开关，同时为真时净 ×1 */
export interface SpeedStatus {
  paralyzed: boolean
  tailwind: boolean
}

/** 除性格外的三层修正，全部逐只配置 */
export interface SpeedModifiers {
  item: SpeedItem
  status: SpeedStatus
  /** 能力变化等级 −6..+6 */
  stage: number
}

/**
 * 键为 pokemonId 的逐只配置，只存在于内存（不写 localStorage）。
 * natureOverride 用「字段存在与否」表达覆盖：顶部重新勾选铺档不会清掉它，
 * 撤回覆盖要走 delete 而不是写 null。evByNature 同款约定：键不存在 = 吃档位默认。
 */
export interface PokemonSpeedConfig extends SpeedModifiers {
  /** 每档独立努力值 0..32（钳制前原值）；未设置的档按默认：0速 0、其余 32 */
  evByNature: Partial<Record<Nature, number>>
  natureOverride?: Nature
}

/** 有理数倍率，避免 2/3、2/5、2/7 这类非二进制精确值在 floor 处掉 1 */
export interface Ratio {
  num: number
  den: number
}

export interface SpeedRowItem {
  entry: SpeedEntry
  /** 该行展示的性格：逐只覆盖值，或顶部铺档值 */
  nature: Nature
  /** 该行使用的努力值（已钳制；未设置时为档位默认值） */
  ev: number
  /** 含道具 / 状态 / 能力变化的最终速度，档位列显示的就是它 */
  speed: number
  /** 与上一行速度不同 → 本行是档位起点，负责显示档位值 */
  tierStart: boolean
  /** `${pokemonId}#${nature}`：铺档后同一只宝可梦会有多行，行复用与 v-for 只能靠它定身份 */
  rowKey: string
}

/** 虚拟列表展示行：同档 1..perRow 张卡；tierStart 行负责档位值与档间分隔线 */
export interface SpeedLine {
  /** 首项 rowKey：scroller / v-for 身份 */
  key: string
  speed: number
  tierStart: boolean
  items: SpeedRowItem[]
}

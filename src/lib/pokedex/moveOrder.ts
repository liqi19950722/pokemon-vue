import type { MoveRow } from '@/db/schema'

/** 用户指定属性序（第一世代标准表序）；未知/缺失 identifier 排最后 */
export const TYPE_ORDER_IDENTIFIERS = [
  'normal',
  'flying',
  'fire',
  'psychic',
  'water',
  'bug',
  'electric',
  'rock',
  'grass',
  'ghost',
  'ice',
  'dragon',
  'fighting',
  'dark',
  'poison',
  'steel',
  'ground',
  'fairy',
] as const

const TYPE_RANK = new Map<string, number>(TYPE_ORDER_IDENTIFIERS.map((id, i) => [id, i]))

export const TYPE_RANK_UNKNOWN = TYPE_ORDER_IDENTIFIERS.length

export function typeRank(identifier: string | null | undefined): number {
  if (!identifier) return TYPE_RANK_UNKNOWN
  return TYPE_RANK.get(identifier) ?? TYPE_RANK_UNKNOWN
}

/** 变化 < 物理 < 特殊；缺失排最后 */
export const DAMAGE_CLASS_ORDER = ['status', 'physical', 'special'] as const

const DAMAGE_CLASS_RANK = new Map<string, number>(DAMAGE_CLASS_ORDER.map((c, i) => [c, i]))

export const DAMAGE_CLASS_RANK_UNKNOWN = DAMAGE_CLASS_ORDER.length

export function damageClassRank(damageClass: string | null): number {
  if (!damageClass) return DAMAGE_CLASS_RANK_UNKNOWN
  return DAMAGE_CLASS_RANK.get(damageClass) ?? DAMAGE_CLASS_RANK_UNKNOWN
}

export function moveDisplayName(row: MoveRow): string {
  return row.nameZh ?? row.identifier
}

export interface MoveOrderContext {
  typeIdentifierOf: (typeId: number | null | undefined) => string | null
}

/** 属性 → 分类 → 中文名 三级比较器 */
export function compareMoveTypeClass(ctx: MoveOrderContext) {
  return (a: MoveRow, b: MoveRow): number => {
    const byType = typeRank(ctx.typeIdentifierOf(a.typeId)) - typeRank(ctx.typeIdentifierOf(b.typeId))
    if (byType !== 0) return byType
    const byClass = damageClassRank(a.damageClass) - damageClassRank(b.damageClass)
    if (byClass !== 0) return byClass
    return moveDisplayName(a).localeCompare(moveDisplayName(b), 'zh-Hans-CN')
  }
}

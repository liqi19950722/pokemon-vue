import { describe, expect, it } from 'vitest'

import type { MoveRow } from '@/db/schema'
import {
  compareMoveTypeClass,
  DAMAGE_CLASS_ORDER,
  DAMAGE_CLASS_RANK_UNKNOWN,
  damageClassRank,
  TYPE_ORDER_IDENTIFIERS,
  TYPE_RANK_UNKNOWN,
  typeRank,
} from '@/lib/pokedex/moveOrder'

function move(over: Partial<MoveRow> & Pick<MoveRow, 'id'>): MoveRow {
  return {
    identifier: `move-${over.id}`,
    nameZh: null,
    typeId: null,
    damageClass: null,
    power: null,
    pp: null,
    accuracy: null,
    priority: null,
    generation: null,
    target: null,
    zhSyncedAt: null,
    ...over,
  }
}

describe('moveOrder', () => {
  it('属性序为用户给定的 18 项标准表序', () => {
    expect(TYPE_ORDER_IDENTIFIERS).toEqual([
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
    ])
    expect(typeRank('normal')).toBe(0)
    expect(typeRank('fairy')).toBe(17)
    expect(typeRank('unknown-type')).toBe(TYPE_RANK_UNKNOWN)
    expect(typeRank(null)).toBe(TYPE_RANK_UNKNOWN)
  })

  it('分类序：变化 < 物理 < 特殊，缺失沉底', () => {
    expect(DAMAGE_CLASS_ORDER).toEqual(['status', 'physical', 'special'])
    expect(damageClassRank('status')).toBeLessThan(damageClassRank('physical'))
    expect(damageClassRank('physical')).toBeLessThan(damageClassRank('special'))
    expect(damageClassRank(null)).toBe(DAMAGE_CLASS_RANK_UNKNOWN)
  })

  it('比较器：先属性、再分类、并列按中文名', () => {
    const typeIdentifierOf = (typeId: number | null | undefined) =>
      ({ 1: 'normal', 2: 'fire', 3: 'water' })[typeId ?? 0] ?? null
    const cmp = compareMoveTypeClass({ typeIdentifierOf })
    const rows = [
      move({ id: 10, typeId: 3, damageClass: 'status', nameZh: '水之波动' }),
      move({ id: 11, typeId: 1, damageClass: 'special', nameZh: '爆炸' }),
      move({ id: 12, typeId: 1, damageClass: 'status', nameZh: '剑舞' }),
      move({ id: 13, typeId: 2, damageClass: 'physical', nameZh: '火焰牙' }),
      move({ id: 14, typeId: 1, damageClass: 'physical', nameZh: '瞪眼' }),
      move({ id: 15, typeId: null, damageClass: null, nameZh: '未知招式' }),
    ]
    expect(rows.sort(cmp).map((r) => r.id)).toEqual([12, 14, 11, 13, 10, 15])
  })

  it('缺中文名时按 identifier 兜底比较', () => {
    const cmp = compareMoveTypeClass({ typeIdentifierOf: () => 'normal' })
    const rows = [move({ id: 1, identifier: 'b-move' }), move({ id: 2, identifier: 'a-move' })]
    expect(rows.sort(cmp).map((r) => r.id)).toEqual([2, 1])
  })
})

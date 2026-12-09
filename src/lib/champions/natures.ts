import type { NatureRow, StatKey } from '@/db/schema'
import { STAT_LABEL_ZH } from '@/lib/pokedex/labels'
import { STAT_ORDER } from '@/lib/pokedex/statRanges'

export type SegmentTone = 'up' | 'down'

/** up=加成(红) down=减益(蓝)；无色段为普通文字 */
export interface SelectSegment {
  text: string
  tone?: SegmentTone
}

export interface GroupedSelectItem {
  value: number
  label: string
  segments: SelectSegment[]
}

export interface GroupedSelectGroup {
  label: string
  items: GroupedSelectItem[]
}

// 组序跟 STAT_ORDER 去掉 HP（上游性格永不加成 HP），中性置尾
const GROUP_ORDER: (StatKey | null)[] = [
  'attack',
  'defense',
  'special-attack',
  'special-defense',
  'speed',
  null,
]

function decreaseRank(n: NatureRow): number {
  const idx = n.decreasedStat ? STAT_ORDER.indexOf(n.decreasedStat) : -1
  return idx < 0 ? Number.MAX_SAFE_INTEGER : idx
}

function toItem(n: NatureRow): GroupedSelectItem {
  const mods: SelectSegment[] = []
  if (n.increasedStat) mods.push({ text: ` ${STAT_LABEL_ZH[n.increasedStat]}+`, tone: 'up' })
  if (n.decreasedStat) mods.push({ text: ` ${STAT_LABEL_ZH[n.decreasedStat]}−`, tone: 'down' })
  if (mods.length === 0) mods.push({ text: ' 无修正' })
  return {
    value: n.id,
    label: `${n.nameZh} ·${mods.map((m) => m.text).join('')}`,
    segments: [{ text: `${n.nameZh} ·` }, ...mods],
  }
}

/** 性格按加成属性分组（加攻击的放一起…），组内按减益属性再按 id 排序 */
export function groupNatures(natures: NatureRow[]): GroupedSelectGroup[] {
  return GROUP_ORDER.map((stat) => ({
    label: stat ? STAT_LABEL_ZH[stat] : '无修正',
    items: natures
      .filter((n) => (n.increasedStat ?? null) === stat)
      .sort((a, b) => decreaseRank(a) - decreaseRank(b) || a.id - b.id)
      .map(toItem),
  })).filter((g) => g.items.length > 0)
}

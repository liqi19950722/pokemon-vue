import { describe, expect, it } from 'vitest'

import type { NatureRow, StatKey } from '@/db/schema'
import { groupNatures } from '@/lib/champions/natures'

function nature(
  id: number,
  nameZh: string,
  increasedStat: NatureRow['increasedStat'],
  decreasedStat: NatureRow['decreasedStat'],
): NatureRow {
  return { id, identifier: nameZh, nameZh, increasedStat, decreasedStat, syncedAt: 0 }
}

// 与 fixtures 同形子集：中性 / 防+攻− / 速+攻− / 攻+防− / 攻+速−
const natures = [
  nature(1, '勤奋', null, null),
  nature(2, '大胆', 'defense', 'attack'),
  nature(3, '胆小', 'speed', 'attack'),
  nature(4, '孤僻', 'attack', 'defense'),
  nature(5, '固执', 'attack', 'speed'),
]

describe('groupNatures', () => {
  it('按加成属性分组，组序=攻击/防御/特攻/特防/速度，中性置尾', () => {
    const groups = groupNatures(natures)
    expect(groups.map((g) => g.label)).toEqual(['攻击', '防御', '速度', '无修正'])
    expect(groups.map((g) => g.items.map((i) => i.value))).toEqual([[4, 5], [2], [3], [1]])
  })

  it('组内按减益属性（跟 STAT_ORDER）再按 id 排序', () => {
    const groups = groupNatures(natures)
    const attack = groups[0]!
    // 孤僻 减防御(序2) 在 固执 减速度(序5) 前
    expect(attack.items.map((i) => i.label)).toEqual(['孤僻 · 攻击+ 防御−', '固执 · 攻击+ 速度−'])
  })

  it('segments：加成 tone=up、减益 tone=down、名字与无修正无色', () => {
    const groups = groupNatures(natures)
    const timid = groups.find((g) => g.label === '速度')!.items[0]!
    expect(timid.segments).toEqual([
      { text: '胆小 ·' },
      { text: ' 速度+', tone: 'up' },
      { text: ' 攻击−', tone: 'down' },
    ])
    const hardy = groups.find((g) => g.label === '无修正')!.items[0]!
    expect(hardy.label).toBe('勤奋 · 无修正')
    expect(hardy.segments.every((s) => !s.tone)).toBe(true)
  })

  it('空表返回空组；25 项全量性格全部入组不丢失', () => {
    expect(groupNatures([])).toEqual([])

    const upStats: StatKey[] = ['attack', 'defense', 'special-attack', 'special-defense', 'speed']
    const full: NatureRow[] = []
    let id = 1
    for (const inc of upStats) {
      for (const dec of upStats) {
        if (inc === dec) continue
        full.push(nature(id++, `n${id}`, inc, dec))
      }
    }
    for (let i = 0; i < 5; i++) full.push(nature(id++, `neutral${i}`, null, null))
    expect(full).toHaveLength(25)

    const groups = groupNatures(full)
    expect(groups.map((g) => g.label)).toEqual([
      '攻击',
      '防御',
      '特攻',
      '特防',
      '速度',
      '无修正',
    ])
    expect(groups.reduce((n, g) => n + g.items.length, 0)).toBe(25)
    expect(groups[0]!.items).toHaveLength(4)
    expect(groups[groups.length - 1]!.items).toHaveLength(5)
  })
})

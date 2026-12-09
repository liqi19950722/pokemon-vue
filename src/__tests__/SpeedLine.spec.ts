import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import SpeedLine from '@/components/speed/SpeedLine.vue'
import { buildSpeedLines } from '@/lib/speed/lines'
import type { SpeedEntry, SpeedLine as SpeedLineModel, SpeedRowItem } from '@/lib/speed/types'

const entry = (pokemonId: number, baseSpeed: number): SpeedEntry => ({
  pokemonId,
  speciesId: pokemonId,
  dexNumber: pokemonId,
  nameZh: `No.${pokemonId}`,
  formLabel: null,
  display: `No.${pokemonId}`,
  baseSpeed,
  generation: 1,
  order: pokemonId,
})

const row = (pokemonId: number, speed: number, tierStart: boolean): SpeedRowItem => ({
  entry: entry(pokemonId, 100),
  nature: 'neutral',
  ev: 32,
  speed,
  tierStart,
  rowKey: `${pokemonId}#neutral`,
})

describe('buildSpeedLines', () => {
  const rows = [row(1, 252, true), row(2, 202, true), row(3, 202, false), row(4, 132, true), row(5, 97, true)]

  it('按档分段后每 perRow 张切片；档位起点行另起新行', () => {
    const lines = buildSpeedLines(rows, 3)

    expect(lines.map((l) => l.items.map((i) => i.entry.pokemonId))).toEqual([[1], [2, 3], [4], [5]])
    expect(lines.map((l) => l.tierStart)).toEqual([true, true, true, true])
    expect(lines.map((l) => l.speed)).toEqual([252, 202, 132, 97])
    // 行身份 = 首项 rowKey
    expect(lines.map((l) => l.key)).toEqual(['1#neutral', '2#neutral', '4#neutral', '5#neutral'])
  })

  it('4 成员档在 perRow=3 时切成 3+1，续行不再标档首', () => {
    const four = [row(1, 200, true), row(2, 200, false), row(3, 200, false), row(4, 200, false)]
    const lines = buildSpeedLines(four, 3)

    expect(lines).toHaveLength(2)
    expect(lines[0]!.items).toHaveLength(3)
    expect(lines[0]!.tierStart).toBe(true)
    expect(lines[1]!.items.map((i) => i.entry.pokemonId)).toEqual([4])
    expect(lines[1]!.tierStart).toBe(false)
    expect(lines[1]!.speed).toBe(200)
  })

  it('perRow=2/1 整表重切', () => {
    expect(buildSpeedLines(rows, 2).map((l) => l.items.length)).toEqual([1, 2, 1, 1])
    expect(buildSpeedLines(rows, 1).map((l) => l.items.length)).toEqual([1, 1, 1, 1, 1])
  })

  it('空输入返回空行集', () => {
    expect(buildSpeedLines([], 3)).toEqual([])
  })
})

const model = (over: Partial<SpeedLineModel> = {}): SpeedLineModel => ({
  key: '1#neutral',
  speed: 252,
  tierStart: true,
  items: [row(1, 252, true), row(2, 252, false)],
  ...over,
})

describe('SpeedLine', () => {
  it('档首行显示大号档位值并带档间分隔线', () => {
    const wrapper = mount(SpeedLine, { props: { line: model(), cols: 3 } })

    expect(wrapper.get('[data-test="tier-value"]').text()).toBe('252')
    expect(wrapper.classes()).toContain('border-t')
    expect(wrapper.findAll('[data-test="speed-card"], [data-test="badge"]')).toHaveLength(2)
    // 数量显示整体移除
    expect(wrapper.text()).not.toContain('只')
  })

  it('同档续行左列留空、无分隔线', () => {
    const wrapper = mount(SpeedLine, {
      props: { line: model({ tierStart: false, items: [row(3, 252, false)] }), cols: 3 },
    })

    expect(wrapper.find('[data-test="tier-value"]').exists()).toBe(false)
    expect(wrapper.classes()).not.toContain('border-t')
  })

  it('列数 class 随 cols 切换', () => {
    const gridClass = (cols: number) =>
      mount(SpeedLine, { props: { line: model(), cols } }).get('.grid').classes()

    expect(gridClass(3)).toContain('grid-cols-3')
    expect(gridClass(2)).toContain('grid-cols-2')
    expect(gridClass(1)).toContain('grid-cols-1')
  })

  it('卡的上抛 configure 事件透传到行', async () => {
    const wrapper = mount(SpeedLine, { props: { line: model(), cols: 3 }, attachTo: document.body })

    await wrapper.get('[data-badge-for="2"]').trigger('click')

    const events = wrapper.emitted('configure')
    expect(events).toHaveLength(1)
    const payload = events?.[0]?.[0] as { item: SpeedRowItem }
    expect(payload.item.entry.pokemonId).toBe(2)

    wrapper.unmount()
  })
})

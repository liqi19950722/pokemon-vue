import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import SpeedCard from '@/components/speed/SpeedCard.vue'
import { spriteUrl } from '@/lib/pokeapi/sprites'
import type { Nature, SpeedEntry, SpeedRowItem } from '@/lib/speed/types'

const regieleki: SpeedEntry = {
  pokemonId: 898,
  speciesId: 898,
  dexNumber: 898,
  nameZh: '雷吉艾勒奇',
  formLabel: null,
  display: '雷吉艾勒奇',
  baseSpeed: 200,
  generation: 8,
  order: 952,
}

const item = (overrides: Partial<SpeedRowItem> = {}): SpeedRowItem => ({
  entry: regieleki,
  nature: 'boosted',
  ev: 32,
  speed: 277,
  tierStart: true,
  rowKey: `${regieleki.pokemonId}#${overrides.nature ?? 'boosted'}`,
  ...overrides,
})

describe('SpeedCard', () => {
  it('渲染精灵图、弱化图鉴编号（名字左边）、名称与显眼种族值', () => {
    const wrapper = mount(SpeedCard, { props: { item: item() } })

    expect(wrapper.text()).toContain('雷吉艾勒奇')
    expect(wrapper.get('[data-test="dex-number"]').text()).toBe('#898')
    expect(wrapper.get('[data-test="base-speed"]').text()).toBe('200')
    expect(wrapper.get('[data-test="badge"]').text()).toBe('32+')
    // 数量显示已整体移除
    expect(wrapper.text()).not.toContain('只')
  })

  it('徽章取本卡自己的努力值与性格，不再依赖全局配置', () => {
    const hindered = mount(SpeedCard, { props: { item: item({ nature: 'hindered', ev: 16 }) } })
    expect(hindered.get('[data-test="badge"]').text()).toBe('16-')

    const zero = mount(SpeedCard, { props: { item: item({ nature: 'neutral', ev: 0 }) } })
    expect(zero.get('[data-test="badge"]').text()).toBe('0')
  })

  it('有形态标签时渲染 chip，无标签时不渲染', () => {
    const withForm = mount(SpeedCard, {
      props: { item: item({ entry: { ...regieleki, formLabel: '超级' }, nature: 'hindered' }) },
    })
    expect(withForm.get('[data-test="form-label"]').text()).toBe('超级')

    const withoutForm = mount(SpeedCard, { props: { item: item({ nature: 'neutral' }) } })
    expect(withoutForm.find('[data-test="form-label"]').exists()).toBe(false)
  })

  it('sprite 用 lazy 加载并带替代文本', () => {
    const wrapper = mount(SpeedCard, { props: { item: item({ nature: 'neutral' }) } })
    const img = wrapper.get('img')

    expect(img.attributes('src')).toBe(spriteUrl(898))
    expect(img.attributes('loading')).toBe('lazy')
    expect(img.attributes('alt')).toBe('雷吉艾勒奇')
  })

  it('sprite 加载失败时用精灵球占位替代，卡内容仍完整', async () => {
    const wrapper = mount(SpeedCard, { props: { item: item({ nature: 'neutral' }) } })

    await wrapper.get('img').trigger('error')

    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('.pokeball-mark').exists()).toBe(true)
    expect(wrapper.get('[data-test="badge"]').text()).toBe('32')
    expect(wrapper.text()).toContain('雷吉艾勒奇')
  })

  it('徽章是按钮，点击上抛锚点元素与整行数据', async () => {
    const data = item({ nature: 'neutral' })
    const wrapper = mount(SpeedCard, { props: { item: data }, attachTo: document.body })
    const badge = wrapper.get('[data-test="badge"]')

    expect(badge.attributes('type')).toBe('button')
    expect(badge.attributes('aria-haspopup')).toBe('dialog')
    expect(badge.attributes('aria-label')).toBe('配置 雷吉艾勒奇 的速度细节')
    expect(badge.attributes('data-badge-for')).toBe('898')

    await badge.trigger('click')

    const events = wrapper.emitted('configure')
    expect(events).toHaveLength(1)
    const payload = events?.[0]?.[0] as { el: HTMLElement; item: SpeedRowItem }
    // 锚点必须是这个徽章自己：视图拿它给 Popover 定位
    expect(payload.el).toBe(badge.element)
    expect(payload.item).toBe(data)

    wrapper.unmount()
  })

  it('徽章按性格档着色：极速红 / 满速墨 / 0速蓝，互不串档', () => {
    const badgeOf = (nature: Nature) =>
      mount(SpeedCard, { props: { item: item({ nature }) } }).get('[data-test="badge"]')

    expect(badgeOf('boosted').classes()).toContain('text-pk-red-deep')
    expect(badgeOf('neutral').classes()).toContain('text-pk-ink')
    expect(badgeOf('hindered').classes()).toContain('text-sp-blue-deep')
    expect(badgeOf('neutral').classes().some((c) => c.includes('pk-red'))).toBe(false)
    expect(badgeOf('hindered').classes().some((c) => c.includes('pk-red'))).toBe(false)
  })

  it('rowKey 变化后重置失败状态，重新渲染精灵图', async () => {
    const wrapper = mount(SpeedCard, { props: { item: item() } })

    await wrapper.get('img').trigger('error')
    expect(wrapper.find('img').exists()).toBe(false)

    // 铺档后同一只会出现多卡，回收实例时身份看 rowKey：pokemonId 相同也要重置
    await wrapper.setProps({ item: item({ nature: 'neutral', speed: 252 }) })
    expect(wrapper.find('img').exists()).toBe(true)

    await wrapper.get('img').trigger('error')
    await wrapper.setProps({
      item: item({
        entry: { ...regieleki, pokemonId: 384, nameZh: '雷公', display: '雷公', baseSpeed: 115 },
        speed: 178,
        rowKey: '384#boosted',
      }),
    })

    const img = wrapper.get('img')
    expect(img.attributes('src')).toBe(spriteUrl(384))
    expect(img.attributes('alt')).toBe('雷公')
  })
})

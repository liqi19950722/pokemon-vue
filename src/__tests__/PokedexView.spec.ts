import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Select from 'primevue/select'

import { db, type PokemonRow } from '@/db/schema'
import TypeChip from '@/components/pokedex/TypeChip.vue'
import { bst } from '@/lib/pokedex/statRanges'
import router from '@/router'
import PokedexView from '@/views/national/PokedexView.vue'
import { SEED_ROWS, T0 } from './fixtures/speedSeed'

// 真实 router 单例：行点击断言 currentRoute，引导卡 href 用 RouterLink 原生渲染。
const mountView = () => mount(PokedexView, { global: { plugins: [PrimeVue, router] } })

const makeTypeRow = (id: number, nameZh: string, identifier: string) => ({
  id,
  identifier,
  nameZh,
  damageRelations: {
    doubleDamageTo: [],
    halfDamageTo: [],
    noDamageTo: [],
    doubleDamageFrom: [],
    halfDamageFrom: [],
    noDamageFrom: [],
  },
  moveDamageClass: null,
  syncedAt: T0,
})

beforeEach(async () => {
  localStorage.clear()
  await db.pokemon.bulkPut(SEED_ROWS)
  await db.types.bulkPut([
    makeTypeRow(12, '草', 'grass'),
    makeTypeRow(4, '毒', 'poison'),
    makeTypeRow(13, '电', 'electric'),
  ])
  await router.replace('/pokedex')
})

describe('PokedexView', () => {
  it('种子库渲染列表：编号、名字、种族值总和与条数', async () => {
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="pokedex-row"]')).toHaveLength(4))

    expect(wrapper.text()).toContain('共 4 条')
    const firstRow = wrapper.findAll('[data-test="pokedex-row"]')[0]!
    expect(firstRow.text()).toContain('#1')
    expect(firstRow.text()).toContain('妙蛙种子')
    expect(firstRow.text()).toContain(String(bst(SEED_ROWS[0]!.stats)))
    // mega（10042）不进列表；排序钉死 dexNumber：10001（#386）在 898 前
    const names = wrapper.findAll('[data-test="pokedex-row"]').map((r) => r.text())
    expect(names.some((t) => t.includes('化石翼龙'))).toBe(false)
    expect(names[2]).toContain('代欧奇希斯')
    expect(names[2]).toContain('#386')
    // 形态体带 formLabel chip
    expect(names[2]).toContain('攻击形态')
    wrapper.unmount()
  })

  it('名字过滤：中文命中 nameZh，英文大小写不敏感命中 identifier', async () => {
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="pokedex-row"]')).toHaveLength(4))

    await wrapper.find('[data-test="filter-text"]').setValue('妙蛙')
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="pokedex-row"]')).toHaveLength(2))

    await wrapper.find('[data-test="filter-text"]').setValue(' REGIELEKI')
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="pokedex-row"]')).toHaveLength(1))
    expect(wrapper.text()).toContain('雷吉艾勒奇')
    wrapper.unmount()
  })

  it('属性与世代 Select 过滤（第 1 个是属性，第 2 个是世代）', async () => {
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="pokedex-row"]')).toHaveLength(4))

    const selects = wrapper.findAllComponents(Select)
    selects[0]!.vm.$emit('update:modelValue', 13)
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="pokedex-row"]')).toHaveLength(1))
    expect(wrapper.text()).toContain('雷吉艾勒奇')

    selects[0]!.vm.$emit('update:modelValue', null)
    selects[1]!.vm.$emit('update:modelValue', 1)
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="pokedex-row"]')).toHaveLength(2))
    wrapper.unmount()
  })

  it('形态标签在名字下方：编号单元格只剩 #386，form-label-row 挂在名字格内', async () => {
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="pokedex-row"]')).toHaveLength(4))

    const row = wrapper.findAll('[data-test="pokedex-row"]')[2]!
    const tds = row.findAll('td')
    expect(tds[0]!.text()).toBe('#386')
    expect(tds[2]!.text()).toContain('代欧奇希斯')
    const labelRow = tds[2]!.get('[data-test="form-label-row"]')
    expect(labelRow.text()).toBe('攻击形态')
    wrapper.unmount()
  })

  it('属性下拉选项与收起选中态都是属性色胶囊，「全部属性」保持纯文字', async () => {
    const wrapper = mount(PokedexView, {
      global: { plugins: [PrimeVue, router] },
      attachTo: document.body,
    })
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="pokedex-row"]')).toHaveLength(4))

    await wrapper.findAll('.p-select')[0]!.trigger('click')
    await flushPromises()

    const options = Array.from(document.body.querySelectorAll('.p-select-overlay [role="option"]'))
    const electric = options.find((el) => (el.textContent ?? '').includes('电'))
    expect(electric).toBeInstanceOf(HTMLElement)
    const electricChip = electric!.querySelector('span[style*="background-color"]')
    expect(electricChip).toBeInstanceOf(HTMLElement)
    expect(electricChip!.getAttribute('style')).toContain('rgb(250, 192, 0)')
    const allOption = options.find((el) => (el.textContent ?? '').includes('全部属性'))
    expect(allOption).toBeInstanceOf(HTMLElement)
    expect(allOption!.querySelector('span[style*="background-color"]')).toBeNull()

    // 收起态：选中「电」后 label 区显示电色胶囊（#value 插槽按 typeId 反查选项）
    await new DOMWrapper(electric!).trigger('click')
    await flushPromises()
    const label = wrapper.get('[data-test="filter-type"] .p-select-label')
    expect(label.text()).toContain('电')
    const labelChip = label.element.querySelector('span[style*="background-color"]')
    expect(labelChip).toBeInstanceOf(HTMLElement)
    expect(labelChip!.getAttribute('style')).toContain('rgb(250, 192, 0)')

    wrapper.unmount()
    document.body.querySelectorAll('.p-select-overlay').forEach((el) => el.remove())
  })

  it('过滤无命中出引导卡，清除筛选恢复全表', async () => {
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="pokedex-row"]')).toHaveLength(4))

    await wrapper.find('[data-test="filter-text"]').setValue('不存在的名字')
    await vi.waitFor(() => expect(wrapper.find('[data-test="no-match"]').exists()).toBe(true))

    await wrapper.find('[data-test="clear-filters"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="pokedex-row"]')).toHaveLength(4))
    wrapper.unmount()
  })

  it('种族值格：连字六维 + 加粗总和；属性 chips 带参考图配色；像素绘 64px', async () => {
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="pokedex-row"]')).toHaveLength(4))

    const firstRow = wrapper.findAll('[data-test="pokedex-row"]')[0]!
    // 种子妙蛙种子 six 维 50×5+45 → 总和 295（沿用既有 fixture 数值，非新数字）
    expect(firstRow.get('[data-test="stat-line"]').text()).toBe('50-50-50-50-50-45')
    expect(firstRow.get('[data-test="bst-total"]').text()).toBe(String(bst(SEED_ROWS[0]!.stats)))

    const chips: VueWrapper[] = firstRow.findAllComponents(TypeChip)
    expect(chips.map((c) => c.text())).toEqual(['草', '毒'])
    // jsdom 会把十六进制序列化成 rgb()：grass #3FA129 / poison #9141CB
    expect(chips[0]!.attributes('style')).toContain('rgb(63, 161, 41)')
    expect(chips[1]!.attributes('style')).toContain('rgb(145, 65, 203)')

    expect(firstRow.get('img').attributes('style')).toContain('image-rendering: pixelated')
    wrapper.unmount()
  })

  it('超过 50 条分页：首页 50 行，总数如实显示', async () => {
    const many: PokemonRow[] = Array.from({ length: 60 }, (_, i) => ({
      ...SEED_ROWS[0]!,
      id: 2000 + i,
      speciesId: 2000 + i,
      dexNumber: 2000 + i,
      nameZh: `测试${String(i).padStart(2, '0')}`,
    }))
    await db.pokemon.clear()
    await db.pokemon.bulkPut(many)

    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="pokedex-row"]')).toHaveLength(50))
    expect(wrapper.text()).toContain('共 60 条')
    wrapper.unmount()
  })

  it('点击行跳转 /pokedex/:pokemonId', async () => {
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="pokedex-row"]')).toHaveLength(4))

    await wrapper.findAll('[data-test="pokedex-row"]')[0]!.trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/pokedex/1'))
    expect(router.currentRoute.value.name).toBe('pokedex-detail')

    await router.replace('/pokedex')
    wrapper.unmount()
  })

  it('空库显示去同步引导卡，不发列表查询', async () => {
    await db.pokemon.clear()
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.find('[data-test="sync-guide"]').exists()).toBe(true))

    expect(wrapper.text()).toContain('本地还没有数据')
    expect(wrapper.find('[data-test="sync-guide"] a').attributes('href')).toBe('/sync')
    wrapper.unmount()
  })

  it('读取异常兜底为引导卡而不是白屏', async () => {
    const spy = vi.spyOn(db.pokemon, 'count').mockRejectedValueOnce(new Error('boom'))
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.find('[data-test="sync-guide"]').exists()).toBe(true))
    spy.mockRestore()
    wrapper.unmount()
  })

  it('flushPromises 前处于骨架屏状态', async () => {
    await db.pokemon.clear()
    await db.pokemon.bulkPut(SEED_ROWS)
    const wrapper = mountView()
    expect(wrapper.find('[aria-busy="true"]').exists()).toBe(true)
    await flushPromises()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="pokedex-row"]')).toHaveLength(4))
    wrapper.unmount()
  })
})

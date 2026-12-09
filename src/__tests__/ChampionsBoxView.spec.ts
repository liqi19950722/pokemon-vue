import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import ConfirmationService from 'primevue/confirmationservice'
import ToastService from 'primevue/toastservice'

import { insertBoxEntry } from '@/db/box'
import { db } from '@/db/schema'
import router from '@/router'
import ChampionsBoxView from '@/views/champions/ChampionsBoxView.vue'
import { SEED_ROWS } from './fixtures/speedSeed'
import { zeroSp } from '@/lib/champions/stats'

const mountView = () =>
  mount(ChampionsBoxView, {
    global: {
      plugins: [PrimeVue, router, ConfirmationService, ToastService],
      stubs: { Dialog: true, ConfirmPopup: true },
    },
  })

beforeEach(async () => {
  localStorage.clear()
  await router.replace('/champions/box')
})

describe('ChampionsBoxView', () => {
  it('5×6 网格渲染占用格与空格，头部显示总数', async () => {
    await db.pokemon.bulkPut(SEED_ROWS)
    await insertBoxEntry({
      page: 1,
      slot: 0,
      pokemonId: 3,
      natureId: null,
      sp: zeroSp(),
      abilityId: null,
      itemId: null,
      moveIds: [],
    })
    await insertBoxEntry({
      page: 1,
      slot: 12,
      pokemonId: 1,
      natureId: null,
      sp: { ...zeroSp(), speed: 32 },
      abilityId: null,
      itemId: null,
      moveIds: [],
    })

    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.find('[data-test="box-total"]').text()).toBe('已存 2/900'))

    const cells = wrapper.findAll('[data-test^="box-cell-"]')
    expect(cells).toHaveLength(30)
    expect(cells[0]!.text()).toContain('妙蛙花')
    expect(cells[12]!.text()).toContain('妙蛙种子')
    // 空格：虚线 + 按钮
    expect(cells[1]!.text()).toContain('+')

    wrapper.unmount()
    await router.replace('/skill-stats')
  })

  it('翻页只换页内容，?page= 写入 query', async () => {
    await db.pokemon.bulkPut(SEED_ROWS)
    await insertBoxEntry({
      page: 1,
      slot: 0,
      pokemonId: 3,
      natureId: null,
      sp: zeroSp(),
      abilityId: null,
      itemId: null,
      moveIds: [],
    })
    await insertBoxEntry({
      page: 2,
      slot: 0,
      pokemonId: 898,
      natureId: null,
      sp: zeroSp(),
      abilityId: null,
      itemId: null,
      moveIds: [],
    })

    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.find('[data-test="box-total"]').text()).toBe('已存 2/900'))
    expect(wrapper.findAll('[data-test^="box-cell-"]')[0]!.text()).toContain('妙蛙花')

    await wrapper.find('[data-test="box-next"]').trigger('click')
    await vi.waitFor(() =>
      expect(wrapper.findAll('[data-test^="box-cell-"]')[0]!.text()).toContain('雷吉艾勒奇'),
    )
    expect(router.currentRoute.value.query.page).toBe('2')
    // 第 1 页时上一页禁用；第 2 页可回退
    expect(wrapper.find('[data-test="box-prev"]').attributes('disabled')).toBeUndefined()
    await wrapper.find('[data-test="box-prev"]').trigger('click')
    await vi.waitFor(() =>
      expect(wrapper.findAll('[data-test^="box-cell-"]')[0]!.text()).toContain('妙蛙花'),
    )

    wrapper.unmount()
    await router.replace('/skill-stats')
  })

  it('页码输入框跳转：回车生效、越界钳制、非法回落、prev/next 回填', async () => {
    await db.pokemon.bulkPut(SEED_ROWS)
    await insertBoxEntry({ page: 1, slot: 0, pokemonId: 3, natureId: null, sp: zeroSp(), abilityId: null, itemId: null, moveIds: [] })
    await insertBoxEntry({ page: 3, slot: 0, pokemonId: 898, natureId: null, sp: zeroSp(), abilityId: null, itemId: null, moveIds: [] })

    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.find('[data-test="box-total"]').text()).toBe('已存 2/900'))
    // 不再有分页下拉
    expect(wrapper.find('[data-test="box-page-select"]').exists()).toBe(false)
    const inputValue = () =>
      (wrapper.find('[data-test="box-page-input"]').element as HTMLInputElement).value
    const input = wrapper.get('[data-test="box-page-input"]')
    expect(inputValue()).toBe('1')

    await input.setValue('3')
    await input.trigger('keyup.enter')
    await vi.waitFor(() =>
      expect(wrapper.findAll('[data-test^="box-cell-"]')[0]!.text()).toContain('雷吉艾勒奇'),
    )
    expect(router.currentRoute.value.query.page).toBe('3')
    expect(inputValue()).toBe('3')

    // 越界钳制到 30（空页，格位全空但页码回落为钳制值）
    await input.setValue('99')
    await input.trigger('keyup.enter')
    await vi.waitFor(() => expect(inputValue()).toBe('30'))
    expect(wrapper.findAll('[data-test^="box-cell-"]')[0]!.text()).not.toContain('妙蛙')

    // 非法输入回落当前页
    await input.setValue('abc')
    await input.trigger('blur')
    expect(inputValue()).toBe('30')

    // prev 回填输入框
    await wrapper.find('[data-test="box-prev"]').trigger('click')
    await vi.waitFor(() => expect(inputValue()).toBe('29'))
    // 等 goPage 尾部的 syncQuery 落定再清，否则延迟写入把 ?page=29 带回后续用例
    await vi.waitFor(() => expect(router.currentRoute.value.query.page).toBe('29'))
    wrapper.unmount()
    await router.replace({ path: '/champions/box', query: {} })
  })

  it('点空格打开编辑器并把格位写进 ?cell=', async () => {
    await db.pokemon.bulkPut(SEED_ROWS)
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.find('[data-test="box-total"]').exists()).toBe(true))

    await wrapper.findAll('[data-test^="box-cell-"]')[4]!.trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.query.cell).toBe('4'))
    // Dialog 被 stub：编辑器不渲染，但格位状态已写入
    expect(wrapper.find('[data-test="box-editor"]').exists()).toBe(false)

    wrapper.unmount()
    await router.replace('/skill-stats')
  })

  it('按名字搜索：跨页命中列表与格位标注，点击跳页开编辑并写 ?cell=，清空回网格', async () => {
    await db.pokemon.bulkPut(SEED_ROWS)
    await insertBoxEntry({
      page: 1,
      slot: 0,
      pokemonId: 3,
      natureId: null,
      sp: zeroSp(),
      abilityId: null,
      itemId: null,
      moveIds: [],
    })
    await insertBoxEntry({
      page: 2,
      slot: 4,
      pokemonId: 1,
      natureId: null,
      sp: zeroSp(),
      abilityId: null,
      itemId: null,
      moveIds: [],
    })

    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.find('[data-test="box-total"]').text()).toBe('已存 2/900'))

    const search = wrapper.find('[data-test="box-search"]')
    await search.setValue('妙蛙')
    await vi.waitFor(() =>
      expect(wrapper.findAll('[data-test="box-search-item"]')).toHaveLength(2),
    )
    // 网格被结果列表替换
    expect(wrapper.findAll('[data-test^="box-cell-"]')).toHaveLength(0)
    const items = wrapper.findAll('[data-test="box-search-item"]')
    expect(items[0]!.text()).toContain('妙蛙花')
    expect(items[0]!.get('[data-test="box-search-slot-note"]').text()).toContain('第 1 页 · 第 1 格')
    expect(items[1]!.get('[data-test="box-search-slot-note"]').text()).toContain('第 2 页 · 第 5 格')

    // 点第 2 页命中：跳页 + 打开编辑器（cell=(2-1)*30+4=34）
    await items[1]!.trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.query.cell).toBe('34'))
    expect(router.currentRoute.value.query.page).toBe('2')

    await search.setValue('不存在的名字')
    await vi.waitFor(() => expect(wrapper.find('[data-test="box-search-empty"]').exists()).toBe(true))

    await wrapper.find('[data-test="box-search-clear"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.findAll('[data-test^="box-cell-"]')).toHaveLength(30))

    wrapper.unmount()
    await router.replace('/skill-stats')
  })

  it('图鉴未同步：空态引导去数据同步页', async () => {
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.find('[data-test="sync-guide"]').exists()).toBe(true))
    wrapper.unmount()
    await router.replace('/skill-stats')
  })
})

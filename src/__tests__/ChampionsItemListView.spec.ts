import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import type { Directive } from 'vue'

import { db, type ChampionsRuleRow, type ItemRow } from '@/db/schema'
import router from '@/router'
import ChampionsItemListView from '@/views/champions/ChampionsItemListView.vue'
import { T0 } from './fixtures/speedSeed'

vi.mock('@/lib/pokeapi/sync', () => ({
  ensureItemDetails: vi.fn<(ids: number[]) => Promise<void>>(),
}))
import { ensureItemDetails } from '@/lib/pokeapi/sync'

const ALL_IDS = [695, 211, 2262, 717, 900, 901, 902]

const makeRule = (over: Partial<ChampionsRuleRow>): ChampionsRuleRow => ({
  code: 'M-D',
  label: '规则M-D',
  validFrom: '2026-12-02',
  validTo: '2027-03-03',
  sourceUrl: 'https://example.com/878.html',
  pokemonSourceUrl: 'https://example.com/pokemon.html',
  itemSourceUrl: 'https://example.com/item.html',
  pokemonIds: [1, 3],
  itemIds: [],
  itemNames: {},
  notes: [],
  syncedAt: T0,
  ...over,
})

const makeItem = (over: Partial<ItemRow> & { id: number; identifier: string }): ItemRow => ({
  nameZh: null,
  cost: null,
  flingPower: null,
  isBattleItem: null,
  attributes: [],
  zhSyncedAt: null,
  ...over,
})

/** 替身 tooltip 指令：把绑定对象里的 value 写进 data-tooltip，便于断言 tooltip 文案 */
const tooltipStub: Directive = {
  mounted(el: HTMLElement, binding) {
    const raw = binding.value as unknown
    el.dataset.tooltip = String(typeof raw === 'object' && raw !== null && 'value' in raw ? (raw as { value: string }).value : raw ?? '')
  },
  updated(el: HTMLElement, binding) {
    const raw = binding.value as unknown
    el.dataset.tooltip = String(typeof raw === 'object' && raw !== null && 'value' in raw ? (raw as { value: string }).value : raw ?? '')
  },
}

const mountView = () =>
  mount(ChampionsItemListView, {
    global: { plugins: [PrimeVue, router], directives: { tooltip: tooltipStub } },
  })

const titles = (wrapper: ReturnType<typeof mountView>) =>
  wrapper.findAll('[data-test="category-title"]').map((t) => t.text())

const sectionOf = (wrapper: ReturnType<typeof mountView>, category: string) =>
  wrapper.findAll('[data-test="category-section"]').find((s) => s.attributes('data-category') === category)!

beforeEach(async () => {
  localStorage.clear()
  await db.itemCategories.clear()
  vi.mocked(ensureItemDetails).mockReset().mockResolvedValue(undefined)
  // M-C 在前、M-D 在后：验证视图固定取 validFrom 最新的规则行，而不是表序第一条
  await db.championsRules.bulkPut([
    makeRule({
      code: 'M-C',
      label: '规则M-C',
      validFrom: '2026-09-09',
      validTo: '2026-12-02',
      itemSourceUrl: null,
      itemIds: [777],
    }),
    makeRule({
      itemIds: ALL_IDS,
      itemNames: {
        695: '耿鬼进化石',
        211: '吃剩的东西',
        2262: '雷丘进化石Ｘ',
        717: '喷火龙进化石Ｙ',
        900: '奇异宝石',
        901: '谜之辉石',
        902: '怪异宝珠',
      },
      notes: ['特别要素：新增超级拉帝亚斯。'],
    }),
  ])
  await db.items.bulkPut([
    // 已同步行：category 权威分组
    makeItem({ id: 695, identifier: 'gengarite', nameZh: '耿鬼进化石', zhSyncedAt: T0, categoryIdentifier: 'mega-stones' }),
    makeItem({ id: 211, identifier: 'leftovers', nameZh: '吃剩的东西', zhSyncedAt: T0, categoryIdentifier: 'held-items', flavorZh: '回合结束时恢复体力。' }),
    makeItem({ id: 2262, identifier: 'raichunite-x', nameZh: '雷丘进化石Ｘ', zhSyncedAt: T0, categoryIdentifier: 'mega-stones' }),
    // 717 无行（未同步）→ 未分类；901 category=mega-stones 但 identifier 不像超级石
    makeItem({ id: 900, identifier: 'odd-ite', nameZh: '奇异宝石', zhSyncedAt: T0, categoryIdentifier: 'evolution', flavorZh: '进化用石头。' }),
    makeItem({ id: 901, identifier: 'weird-gem', nameZh: '谜之辉石', zhSyncedAt: T0, categoryIdentifier: 'mega-stones', flavorZh: '谜之描述。' }),
    makeItem({ id: 902, identifier: 'strange-orb', nameZh: '怪异宝珠' }),
  ])
  await router.replace('/champions/items')
})

describe('ChampionsItemListView', () => {
  it('按 item-category 全部分组：超级石最前、其余按数量降序、未分类垫底', async () => {
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="category-section"]')).toHaveLength(4))

    expect(titles(wrapper)).toEqual(['超级石（3）', '携带道具（1）', '进化道具（1）', '未分类（2）'])
    expect(sectionOf(wrapper, 'mega-stones').text()).toContain('雷丘进化石Ｘ')
    expect(sectionOf(wrapper, '__uncategorized__').text()).toContain('怪异宝珠')
    // 组内保持种子名单原序
    const megaItems = sectionOf(wrapper, 'mega-stones').findAll('[data-test="category-item"]')
    expect(megaItems.map((li) => li.text())).toEqual([
      expect.stringContaining('耿鬼进化石'),
      expect.stringContaining('雷丘进化石Ｘ'),
      expect.stringContaining('谜之辉石'),
    ])
    wrapper.unmount()
  })

  it('进页面批量补拉：ensureItemDetails 收到全量名单，落库后分组收敛、未分类消失', async () => {
    vi.mocked(ensureItemDetails).mockImplementation(async (ids: number[]) => {
      expect(ids).toEqual(ALL_IDS)
      const orb = (await db.items.where('id').equals(902).first())!
      await db.items.bulkPut([
        makeItem({ id: 717, identifier: 'charizardite-y', nameZh: '喷火龙进化石Ｙ', zhSyncedAt: T0, categoryIdentifier: 'mega-stones' }),
        { ...makeItem({ id: 902, identifier: 'strange-orb', nameZh: '怪异宝珠', zhSyncedAt: T0, categoryIdentifier: 'mega-stones', flavorZh: '携带后可超级进化。' }), pk: orb.pk },
      ])
    })
    const wrapper = mountView()
    await vi.waitFor(() => expect(ensureItemDetails).toHaveBeenCalledWith(ALL_IDS))

    await vi.waitFor(() => expect(wrapper.findAll('[data-test="category-section"]')).toHaveLength(3))
    expect(titles(wrapper)).toEqual(['超级石（5）', '携带道具（1）', '进化道具（1）'])
    const orb = sectionOf(wrapper, 'mega-stones')
      .findAll('[data-test="category-item"]')
      .find((li) => li.text().includes('怪异宝珠'))!
    expect(orb.attributes('data-tooltip')).toContain('超级进化')
    wrapper.unmount()
  })

  it('补拉期间 tooltip 提示加载中并标注进度，完成后落为暂无中文描述', async () => {
    let resolve!: () => void
    vi.mocked(ensureItemDetails).mockReturnValue(new Promise<void>((r) => (resolve = r)))
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="category-section"]')).toHaveLength(4))

    expect(wrapper.find('[data-test="backfill-hint"]').exists()).toBe(true)
    const orb = sectionOf(wrapper, '__uncategorized__')
      .findAll('[data-test="category-item"]')
      .find((li) => li.text().includes('怪异宝珠'))!
    expect(orb.attributes('data-tooltip')).toContain('详情加载中')

    resolve()
    await vi.waitFor(() => expect(wrapper.find('[data-test="backfill-hint"]').exists()).toBe(false))
    const settled = sectionOf(wrapper, '__uncategorized__')
      .findAll('[data-test="category-item"]')
      .find((li) => li.text().includes('怪异宝珠'))!
    expect(settled.attributes('data-tooltip')).toContain('暂无中文描述')
    wrapper.unmount()
  })

  it('组名优先级：本地词条表 → DB 上游中文名 → identifier 原样', async () => {
    await db.itemCategories.bulkPut([
      { id: 44, identifier: 'mega-stones', nameZh: '上游超级石', syncedAt: T0 },
      { id: 90, identifier: 'mystery-class', nameZh: '神秘分类', syncedAt: T0 },
    ])
    const odd = (await db.items.where('id').equals(900).first())!
    await db.items.put({
      ...makeItem({ id: 900, identifier: 'odd-ite', nameZh: '奇异宝石', zhSyncedAt: T0, categoryIdentifier: 'mystery-class' }),
      pk: odd.pk,
    })
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="category-section"]')).toHaveLength(4))

    // mega-stones 上游即便有中文名，仍优先本地词条
    expect(titles(wrapper)).toEqual(['超级石（3）', '携带道具（1）', '神秘分类（1）', '未分类（2）'])
    wrapper.unmount()
  })

  it('tooltip 直读已同步行：中文描述原样展示，无描述行落暂无中文描述', async () => {
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="category-section"]')).toHaveLength(4))

    const stone = sectionOf(wrapper, 'mega-stones')
      .findAll('[data-test="category-item"]')
      .find((li) => li.text().includes('谜之辉石'))!
    expect(stone.attributes('data-tooltip')).toBe('谜之辉石\n谜之描述。')
    const leftovers = sectionOf(wrapper, 'held-items').find('[data-test="category-item"]')!
    expect(leftovers.attributes('data-tooltip')).toBe('吃剩的东西\n回合结束时恢复体力。')
    const gengar = sectionOf(wrapper, 'mega-stones')
      .findAll('[data-test="category-item"]')
      .find((li) => li.text().includes('耿鬼进化石'))!
    expect(gengar.attributes('data-tooltip')).toContain('暂无中文描述')
    wrapper.unmount()
  })

  it('固定取最新规则的道具：规则 chip 标注 M-D，M-C 名单不参与', async () => {
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="category-section"]')).toHaveLength(4))

    expect(wrapper.text()).not.toContain('#777')
    const chips = wrapper.findAll('[data-test="rule-tag"]')
    expect(chips.length).toBeGreaterThan(0)
    expect(chips.every((c) => c.text() === '规则M-D')).toBe(true)
    wrapper.unmount()
  })

  it('页头给出使用期、特别要素与批量补拉说明', async () => {
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.text()).toContain('规则M-D'))

    expect(wrapper.text()).toContain('2026-12-02～2027-03-03')
    expect(wrapper.text()).toContain('特别要素：新增超级拉帝亚斯。')
    expect(wrapper.find('[data-test="item-scope-note"]').text()).toContain(
      '进入页面自动补拉明细与分类，已拉取的不重复请求',
    )
    wrapper.unmount()
  })

  it('无规则行时空态引导，不白屏', async () => {
    await db.championsRules.clear()
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.find('[data-test="empty-guide"]').exists()).toBe(true))
    expect(wrapper.text()).toContain('暂无道具名单')
    wrapper.unmount()
  })

  it('道具行前置图标：identifier 拼本地 /sprites/items/{identifier}.svg，缺明细不渲染，失败落占位', async () => {
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="category-section"]')).toHaveLength(4))

    const leftovers = sectionOf(wrapper, 'held-items').find('[data-test="category-item"]')!
    const icon = leftovers.get('[data-test="item-icon"]')
    expect(icon.attributes('src')).toContain('/sprites/items/leftovers.svg')
    expect(icon.attributes('alt')).toBe('吃剩的东西')

    // 717 首帧无 DB 行（identifier 未知）：不渲染图标位
    const fresh = sectionOf(wrapper, '__uncategorized__')
      .findAll('[data-test="category-item"]')
      .find((li) => li.text().includes('喷火龙进化石Ｙ'))!
    expect(fresh.find('[data-test="item-icon"]').exists()).toBe(false)

    await icon.trigger('error')
    expect(leftovers.find('[data-test="item-icon"]').exists()).toBe(false)
    expect(leftovers.find('.pokeball-mark').exists()).toBe(true)
    wrapper.unmount()
  })
})

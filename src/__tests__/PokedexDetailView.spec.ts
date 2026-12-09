import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'

// 惰性补明细是详情页唯一的网络出口，mock 掉编排层但保留「写回 db」语义，
// 让「补全后重读渲染」这条链路照常走 fake-indexeddb。
vi.mock('@/lib/pokeapi/sync', () => ({
  ensureMoveDetails: vi.fn<(ids: number[]) => Promise<void>>(),
  ensureItemDetail: vi.fn<(id: number) => Promise<void>>(),
}))

import { ensureItemDetail, ensureMoveDetails } from '@/lib/pokeapi/sync'
import { db, type PokemonRow, type TypeRow } from '@/db/schema'
import router from '@/router'
import PokedexDetailView from '@/views/national/PokedexDetailView.vue'
import { T0 } from './fixtures/speedSeed'

const ZH_MOVE: Record<number, string> = { 1: '拍击', 71: '十万伏特' }

function wireMocks(): void {
  vi.mocked(ensureMoveDetails).mockReset().mockImplementation(async (ids: number[]) => {
    for (const id of ids) {
      const row = await db.moves.get(id)
      // 与真实实现对齐：zhSyncedAt 非空的行跳过补名
      if (row && row.zhSyncedAt === null) {
        await db.moves.put({ ...row, nameZh: ZH_MOVE[id] ?? `招式${id}`, zhSyncedAt: T0 })
      }
    }
  })
  vi.mocked(ensureItemDetail).mockReset().mockImplementation(async (id: number) => {
    const row = await db.items.where('id').equals(id).first()
    if (row) await db.items.put({ ...row, nameZh: '香龙果', zhSyncedAt: T0 })
  })
}

function makeType(id: number, nameZh: string, relations: Partial<TypeRow['damageRelations']> = {}): TypeRow {
  return {
    id,
    identifier: `type-${id}`,
    nameZh,
    damageRelations: {
      doubleDamageTo: [],
      halfDamageTo: [],
      noDamageTo: [],
      doubleDamageFrom: [],
      halfDamageFrom: [],
      noDamageFrom: [],
      ...relations,
    },
    moveDamageClass: null,
    syncedAt: T0,
  }
}

// 附图锚点六维：45/49/49/65/65/45 → 总和 318
function baseRow(): PokemonRow {
  return {
    id: 1,
    speciesId: 1,
    dexNumber: 1,
    identifier: 'bulbasaur',
    nameZh: '妙蛙种子',
    formLabel: null,
    generation: 1,
    order: 1,
    isDefault: true,
    baseSpeed: 45,
    stats: { hp: 45, attack: 49, defense: 49, 'special-attack': 65, 'special-defense': 65, speed: 45 },
    height: 7,
    weight: 69,
    typeIds: [12, 4],
    abilities: [],
    heldItemIds: [],
    formId: 1,
    formIdentifier: null,
    syncedAt: T0,
  }
}

const DETAIL_ROW: PokemonRow = {
  ...baseRow(),
  abilities: [{ id: 34, slot: 1, hidden: false }],
  heldItemIds: [245],
}

async function seedDetailDb(): Promise<void> {
  await db.pokemon.bulkPut([DETAIL_ROW])
  await db.species.bulkPut([
    {
      id: 1,
      identifier: 'bulbasaur',
      nameZh: '妙蛙种子',
      generation: 1,
      isLegendary: false,
      isMythical: false,
      isBaby: false,
      captureRate: 45,
      genderRate: 1,
      baseHappiness: 70,
      growthRate: 'medium-slow',
      habitatId: null,
      colorId: null,
      eggGroupIds: [2],
      evolutionChainId: 1,
      syncedAt: T0,
    },
    { id: 2, identifier: 'ivysaur', nameZh: '妙蛙草', generation: 1, isLegendary: false, isMythical: false, isBaby: false, captureRate: 45, genderRate: 1, baseHappiness: 70, growthRate: 'medium-slow', habitatId: null, colorId: null, eggGroupIds: [], evolutionChainId: 1, syncedAt: T0 },
    { id: 3, identifier: 'venusaur', nameZh: '妙蛙花', generation: 1, isLegendary: false, isMythical: false, isBaby: false, captureRate: 45, genderRate: 1, baseHappiness: 70, growthRate: 'medium-slow', habitatId: null, colorId: null, eggGroupIds: [], evolutionChainId: 1, syncedAt: T0 },
  ])
  await db.types.bulkPut([
    makeType(12, '草', { doubleDamageFrom: [10], halfDamageFrom: [13] }),
    makeType(4, '毒', { doubleDamageFrom: [16] }),
    makeType(10, '火'),
    makeType(13, '电'),
    makeType(16, '地面', { halfDamageTo: [4] }),
  ])
  await db.abilities.put({
    id: 34,
    identifier: 'overgrow',
    nameZh: '茂盛',
    effectZh: 'HP 少时，草属性招式的威力提升。',
    generationId: 3,
    isMainSeries: true,
    syncedAt: T0,
  })
  await db.eggGroups.put({ id: 2, identifier: 'monster', nameZh: '怪物', syncedAt: T0 })
  await db.items.bulkPut([
    { pk: 1, id: 245, identifier: 'roseli-berry', nameZh: null, cost: null, flingPower: null, isBattleItem: null, attributes: [], zhSyncedAt: null },
    { pk: 2, id: 80, identifier: 'fire-stone', nameZh: '火之石', cost: 2100, flingPower: null, isBattleItem: null, attributes: [], zhSyncedAt: T0 },
  ])
  await db.evolutionChains.put({
    id: 1,
    speciesIds: [1, 2, 3],
    root: {
      speciesId: 1,
      children: [
        {
          speciesId: 2,
          details: [{ trigger: 'level-up', min_level: 16 }],
          children: [
            { speciesId: 3, details: [{ trigger: 'use-item', itemId: 80 }], children: [] },
          ],
        },
      ],
    },
    syncedAt: T0,
  })
  await db.pokemonMoves.put({ pokemonId: 1, moveIds: [1, 71], syncedAt: T0 })
  await db.moves.bulkPut([
    { id: 1, identifier: 'pound', nameZh: null, typeId: 1, damageClass: 'physical', power: 40, pp: 35, accuracy: 100, priority: 0, generation: 1, target: 'selected-pokemon', zhSyncedAt: null },
    { id: 71, identifier: 'thunder', nameZh: null, typeId: 13, damageClass: 'special', power: 110, pp: 10, accuracy: 70, priority: 0, generation: 1, target: 'selected-pokemon', zhSyncedAt: null },
  ])
}

const mountDetail = (pokemonId = 1) =>
  mount(PokedexDetailView, { props: { pokemonId }, global: { plugins: [PrimeVue, router, ToastService] } })

beforeEach(async () => {
  localStorage.clear()
  wireMocks()
  await seedDetailDb()
})

describe('PokedexDetailView', () => {
  it('能力值范围表钉死附图锚点：HP 105–152/200–294，攻击 93–166/182–326，总和 318', async () => {
    const wrapper = mountDetail()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="stat-row"]')).toHaveLength(6))

    const rows = wrapper.findAll('[data-test="stat-row"]').map((r) => r.text())
    expect(rows[0]).toContain('105–152')
    expect(rows[0]).toContain('200–294')
    expect(rows[1]).toContain('93–166')
    expect(rows[1]).toContain('182–326')
    expect(rows[5]).toContain('90–161')
    expect(wrapper.text()).toContain('318')
    wrapper.unmount()
  })

  it('头部：官方绘、编号、属性 chips 与生态卡（性别/捕获率/蛋组/生长率）', async () => {
    const wrapper = mountDetail()
    await vi.waitFor(() => expect(wrapper.find('[data-test="ecology-card"]').exists()).toBe(true))

    // 上下结构：图片在上（flex-col）、图片居中、文字左对齐
    const header = wrapper.get('[data-test="header-card"]')
    expect(header.classes()).toContain('flex-col')
    expect(header.classes()).toContain('items-center')
    expect(wrapper.get('[data-test="artwork-img"]').classes()).toContain('size-52')
    const textBlock = wrapper.get('[data-test="header-text"]')
    expect(textBlock.classes()).not.toContain('text-center')
    expect(textBlock.classes()).not.toContain('items-center')

    expect(wrapper.text()).toContain('#1')
    expect(wrapper.text()).toContain('bulbasaur')
    const chips = wrapper.findAll('[data-test="type-chip"]').map((c) => c.text())
    expect(chips).toEqual(['草', '毒'])
    expect(wrapper.text()).toContain('0.7 m')
    expect(wrapper.text()).toContain('6.9 kg')
    expect(wrapper.text()).toContain('♂ 87.5% / ♀ 12.5%')
    expect(wrapper.text()).toContain('17.6%')
    expect(wrapper.text()).toContain('怪物')
    expect(wrapper.text()).toContain('中慢')
    wrapper.unmount()
  })

  it('头部主图走 gh-proxy 官方绘，加载失败回退本地像素 SVG', async () => {
    const wrapper = mountDetail()
    await vi.waitFor(() => expect(wrapper.find('[data-test="ecology-card"]').exists()).toBe(true))

    const artwork = wrapper.get('[data-test="artwork-img"]')
    expect(artwork.attributes('src')).toContain('/official-artwork/1.png')
    expect(artwork.attributes('src')).toContain('gh-proxy.com')

    await artwork.trigger('error')
    expect(wrapper.find('[data-test="artwork-img"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="artwork-fallback"]').attributes('src')).toBe('/sprites/pokemon/1.svg')
    wrapper.unmount()
  })

  it('克制表：防守 ×2 含火（草弱火）与地面（毒弱地面），×½ 含电；防守/进攻左右并排；空倍率行不渲染', async () => {
    const wrapper = mountDetail()
    await vi.waitFor(() => expect(wrapper.find('[data-test="matchup-card"]').exists()).toBe(true))

    const card = wrapper.find('[data-test="matchup-card"]').text()
    expect(card).toContain('火')
    expect(card).toContain('地面')
    expect(card).toContain('电')

    const panes = wrapper.findAll('[data-test="matchup-pane"]')
    expect(panes).toHaveLength(2)
    expect(panes[0]!.text()).toContain('防守（受到攻击）')
    expect(panes[1]!.text()).toContain('进攻（打出攻击）')
    expect(panes[1]!.element.parentElement).toBe(panes[0]!.element.parentElement)
    expect(panes[0]!.element.parentElement?.className).toContain('sm:grid-cols-2')

    const rowLabels = (pane: (typeof panes)[number]) =>
      pane.findAll('[data-test="matchup-row"]').map((r) => r.findAll('span')[0]!.text())
    // 草/毒叠出来的倍率只有 ×2 与 ×½：×4 / ×¼ / ×0 没有属性落在里面，整行不渲染（原来是一根 — 占位）
    expect(rowLabels(panes[0]!)).toEqual(['×2', '×½'])
    // fixture 给进攻属性 [12, 4] 没种任何克制行，整栏退化成一句说明而不是五根 —
    expect(rowLabels(panes[1]!)).toEqual([])
    expect(panes[1]!.text()).toContain('全为 ×1，无克制关系')
    expect(card).not.toContain('—')
    wrapper.unmount()
  })

  it('特性卡展示中文名与效果文本', async () => {
    const wrapper = mountDetail()
    await vi.waitFor(() => expect(wrapper.find('[data-test="ability-card"]').exists()).toBe(true))

    expect(wrapper.text()).toContain('茂盛')
    expect(wrapper.text()).toContain('HP 少时，草属性招式的威力提升。')
    wrapper.unmount()
  })

  it('进化链渲染三级节点与条件文案，节点链接指向默认形态 id', async () => {
    const wrapper = mountDetail()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="evolution-node"]')).toHaveLength(3))

    const nodes = wrapper.findAll('[data-test="evolution-node"]')
    expect(nodes.map((n) => n.attributes('href'))).toEqual(['/pokedex/1', '/pokedex/2', '/pokedex/3'])
    expect(nodes[1]!.text()).toContain('妙蛙草')
    const treeText = () => wrapper.find('[data-test="evolution-card"]').text()
    expect(treeText()).toContain('Lv.16')
    // 道具名由 loadChainItemNames 异步回填，节点渲染 ≠ 名字就绪
    await vi.waitFor(() => expect(treeText()).toContain('火之石'))
    wrapper.unmount()
  })

  it('招式惰性补名：ensureMoveDetails 收到全量 id，完成后渲染中文名', async () => {
    const wrapper = mountDetail()
    await vi.waitFor(() => expect(ensureMoveDetails).toHaveBeenCalledWith([1, 71]))
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="move-row"]')).toHaveLength(2))

    const text = wrapper.find('[data-test="moves-card"]').text()
    expect(text).toContain('拍击')
    expect(text).toContain('十万伏特')
    expect(text).toContain('物理')
    expect(text).toContain('特殊')
    expect(text).toContain('共 2 条')
    wrapper.unmount()
  })

  it('v4 布局：上半区单一 2×2 grid，同排卡片默认等高（无 items-start），显式落位', async () => {
    const wrapper = mountDetail()
    await vi.waitFor(() => expect(wrapper.find('[data-test="ecology-card"]').exists()).toBe(true))

    const back = wrapper.get('[data-test="back-link"]')
    expect(back.attributes('href')).toBe('/pokedex')
    expect(back.attributes('aria-label')).toBe('返回图鉴')
    expect(back.find('.p-icon-chevron-left').exists()).toBe(true)

    const grid = wrapper.get('[data-test="detail-grid"]')
    const gridCls = grid.attributes('class') ?? ''
    expect(gridCls).toContain('grid')
    expect(gridCls).toContain('lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]')
    // 无 items-start → grid 子项默认 stretch，同排卡片上下边框对齐
    expect(gridCls).not.toContain('items-start')

    // 五张卡都是 detail-grid 的直接子元素（不再有中间 band）
    const cards = Array.from(grid.element.children)
    expect(cards.map((el) => el.getAttribute('data-test'))).toEqual([
      'header-card',
      'stat-table',
      'ability-card',
      'ecology-card',
      'held-item-card',
    ])
    const cls = (i: number) => cards[i]!.className
    expect(cls(0)).toContain('lg:col-start-1')
    expect(cls(0)).toContain('lg:row-start-1')
    expect(cls(1)).toContain('lg:col-start-2')
    expect(cls(1)).toContain('lg:row-start-1')
    expect(cls(2)).toContain('lg:col-start-1')
    expect(cls(2)).toContain('lg:row-start-2')
    expect(cls(3)).toContain('lg:col-start-2')
    expect(cls(3)).toContain('lg:row-start-2')
    expect(cls(4)).toContain('lg:col-start-2')
    expect(cls(4)).toContain('lg:row-start-3')

    // 克制表在双列主体之后、自身独立成段
    const body = wrapper.html()
    expect(body.indexOf('data-test="detail-grid"')).toBeLessThan(body.indexOf('data-test="matchup-card"'))
    expect(grid.element.contains(wrapper.get('[data-test="matchup-card"]').element)).toBe(false)
    wrapper.unmount()
  })

  it('进化链横向：箭头为节点兄弟且带条件文案，节点顺序不变', async () => {
    const wrapper = mountDetail()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="evolution-node"]')).toHaveLength(3))

    const arrows = wrapper.findAll('[data-test="evolution-arrow"]')
    expect(arrows).toHaveLength(2)
    expect(arrows[0]!.text()).toContain('Lv.16')
    // 进化道具名异步补全（道具行查询），先渲染占位「道具#80」再回填
    await vi.waitFor(() =>
      expect(wrapper.findAll('[data-test="evolution-arrow"]')[1]!.text()).toContain('火之石'),
    )
    expect(arrows[0]!.find('.pi-arrow-right').exists()).toBe(true)
    // 横向容器：节点与箭头同排（flex-row）
    expect(wrapper.find('[data-test="evolution-node"]').element.parentElement?.className).toContain(
      'flex-row',
    )
    wrapper.unmount()
  })

  it('招式表头排序：威力 升→降→取消，空值恒沉底，激活列有 aria-sort 与实心箭头', async () => {
    await db.moves.bulkPut([
      { id: 20, identifier: 'growth', nameZh: '生长', typeId: 12, damageClass: 'status', power: null, pp: 20, accuracy: null, priority: 0, generation: 1, target: 'users-team', zhSyncedAt: T0 },
      { id: 21, identifier: 'vine-whip', nameZh: '藤鞭', typeId: 12, damageClass: 'physical', power: 45, pp: 25, accuracy: 100, priority: 0, generation: 1, target: 'selected-pokemon', zhSyncedAt: T0 },
    ])
    await db.pokemonMoves.put({ pokemonId: 1, moveIds: [1, 71, 20, 21], syncedAt: T0 })
    const wrapper = mountDetail()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="move-row"]')).toHaveLength(4))

    const rows = () => wrapper.findAll('[data-test="move-row"]').map((r) => r.text())
    const powerTh = () =>
      wrapper.get('[data-test="sort-power"]').element.closest('th')?.getAttribute('aria-sort')
    const powerIcon = () => wrapper.get('[data-test="sort-power"] svg').attributes('class') ?? ''
    const powerBtnClass = () => wrapper.get('[data-test="sort-power"]').attributes('class') ?? ''

    expect(rows()[0]).toContain('生长') // 默认 = 属性→分类→名（fixture 属性全未知 → 变化先、物理并列按名）
    expect(rows()[3]).toContain('十万伏特')
    expect(powerTh()).toBe('none')
    expect(powerIcon()).toContain('p-icon-sort-alt')
    expect(powerBtnClass()).not.toContain('bg-pk-red/10')

    await wrapper.get('[data-test="sort-power"]').trigger('click')
    expect(rows()[0]).toContain('拍击') // 40 升序
    expect(rows()[1]).toContain('藤鞭') // 45
    expect(rows()[3]).toContain('生长') // null 沉底
    expect(powerTh()).toBe('ascending')
    expect(powerIcon()).toContain('p-icon-sort-amount-up')
    expect(powerBtnClass()).toContain('bg-pk-red/10')

    await wrapper.get('[data-test="sort-power"]').trigger('click')
    expect(rows()[0]).toContain('十万伏特') // 110 降序
    expect(rows()[3]).toContain('生长') // 与方向无关，仍沉底
    expect(powerTh()).toBe('descending')
    expect(powerIcon()).toContain('p-icon-sort-amount-down')

    await wrapper.get('[data-test="sort-power"]').trigger('click')
    expect(rows()[0]).toContain('生长') // 取消回默认序（属性→分类→名）
    expect(rows()[3]).toContain('十万伏特')
    expect(powerTh()).toBe('none')
    expect(powerIcon()).toContain('p-icon-sort-alt')
    expect(powerBtnClass()).not.toContain('bg-pk-red/10')
    wrapper.unmount()
  })

  it('携带道具惰性补名：ensureItemDetail 收到 245，补全后显示中文名', async () => {
    const wrapper = mountDetail()
    await vi.waitFor(() => expect(ensureItemDetail).toHaveBeenCalledWith(245))
    await vi.waitFor(() =>
      expect(wrapper.find('[data-test="held-item-card"]').text()).toContain('香龙果'),
    )
    // 图标按 identifier 拼本地 /sprites/items/{identifier}.svg，与冠军道具列表同策略
    expect(wrapper.find('[data-test="held-item-icon"]').attributes('src')).toContain(
      '/sprites/items/roseli-berry.svg',
    )
    wrapper.unmount()
  })

  it('无效 id 出「没有找到」引导，空库出「去同步」引导', async () => {
    const missing = mountDetail(99999)
    await vi.waitFor(() => expect(missing.find('[data-test="missing-guide"]').exists()).toBe(true))
    missing.unmount()

    await db.pokemon.clear()
    const empty = mountDetail(1)
    await vi.waitFor(() => expect(empty.find('[data-test="sync-guide"]').exists()).toBe(true))
    expect(empty.find('[data-test="sync-guide"] a').attributes('href')).toBe('/sync')
    empty.unmount()
  })

  it('切换 pokemonId prop 重新加载（进化链节点在应用内跳转不白屏）', async () => {
    await db.pokemon.put({ ...DETAIL_ROW, id: 4, speciesId: 4, dexNumber: 4, nameZh: '小火龙', heldItemIds: [], abilities: [] })
    const wrapper = mountDetail(1)
    await vi.waitFor(() => expect(wrapper.text()).toContain('妙蛙种子'))

    await wrapper.setProps({ pokemonId: 4 })
    await vi.waitFor(() => expect(wrapper.text()).toContain('小火龙'))
    // 上一只的招式/道具状态必须被清掉，不能串台
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="move-row"]')).toHaveLength(0))
    wrapper.unmount()
  })

  it('形态 tab：同物种 mega 行进详情页 pill，标题「超级化石翼龙」且不重复挂 formLabel chip', async () => {
    await db.pokemon.bulkPut([
      { ...DETAIL_ROW, id: 142, speciesId: 142, dexNumber: 142, identifier: 'aerodactyl', nameZh: '化石翼龙', abilities: [], heldItemIds: [] },
      {
        ...DETAIL_ROW,
        id: 10042,
        speciesId: 142,
        dexNumber: 142,
        identifier: 'aerodactyl-mega',
        nameZh: '化石翼龙',
        formLabel: '超级',
        formIdentifier: 'mega',
        isDefault: false,
        order: 2,
        abilities: [],
        heldItemIds: [],
        stats: { hp: 80, attack: 135, defense: 85, 'special-attack': 70, 'special-defense': 95, speed: 150 },
        baseSpeed: 150,
      },
    ])

    const base = mountDetail(142)
    await vi.waitFor(() => expect(base.findAll('[data-test="form-tab"]')).toHaveLength(2))
    expect(base.findAll('[data-test="form-tab"]').map((t) => t.text())).toEqual(['化石翼龙', '超级化石翼龙'])
    base.unmount()

    const mega = mountDetail(10042)
    await vi.waitFor(() => expect(mega.find('h2').text()).toContain('超级化石翼龙'))
    expect(mega.find('[data-test="form-label"]').exists()).toBe(false)
    mega.unmount()
  })

  it('徽章术语：传说宝可梦 / 幻之宝可梦', async () => {
    await db.species.put({
      id: 1,
      identifier: 'bulbasaur',
      nameZh: '妙蛙种子',
      generation: 1,
      isLegendary: true,
      isMythical: true,
      isBaby: false,
      captureRate: 45,
      genderRate: 1,
      baseHappiness: 70,
      growthRate: 'medium-slow',
      habitatId: null,
      colorId: null,
      eggGroupIds: [2],
      evolutionChainId: 1,
      syncedAt: T0,
    })
    const wrapper = mountDetail()
    await vi.waitFor(() => expect(wrapper.text()).toContain('传说宝可梦'))
    expect(wrapper.text()).toContain('幻之宝可梦')
    expect(wrapper.text()).not.toMatch(/(^|[^宝])传说(?!宝可梦)/)
    wrapper.unmount()
  })

  describe('冠军模式（mode=champions）', () => {
    const mountChampions = (pokemonId = 1) =>
      mount(PokedexDetailView, {
        props: { pokemonId, mode: 'champions' as const },
        global: { plugins: [PrimeVue, router, ToastService] },
      })

    it('有性格数据 → 能力值区渲染 SP 配点器，原范围表退场，返回链接指向冠军图鉴', async () => {
      await db.natures.bulkPut([
        { id: 1, identifier: 'hardy', nameZh: '勤奋', increasedStat: null, decreasedStat: null, syncedAt: T0 },
        { id: 3, identifier: 'timid', nameZh: '胆小', increasedStat: 'speed', decreasedStat: 'attack', syncedAt: T0 },
      ])
      const wrapper = mountChampions()
      await vi.waitFor(() => expect(wrapper.find('[data-test="sp-row-speed"]').exists()).toBe(true))
      expect(wrapper.find('[data-test="nature-sync-guide"]').exists()).toBe(false)
      expect(wrapper.findAll('[data-test="stat-row"]')).toHaveLength(0)
      // 妙蛙种子 speed 45 中性 0SP → 65；HP 45 → 120
      expect(wrapper.find('[data-test="sp-final-speed"]').text()).toBe('65')
      expect(wrapper.find('[data-test="sp-final-hp"]').text()).toBe('120')
      expect(wrapper.find('[data-test="sp-spent"]').text()).toBe('0')

      const back = wrapper.get('[data-test="back-link"]')
      expect(back.attributes('href')).toBe('/champions/pokedex')
      expect(back.attributes('aria-label')).toBe('返回冠军图鉴')
      wrapper.unmount()
      await db.natures.clear()
    })

    it('性格未同步（空表）→ 原范围表保留 + 去数据同步引导', async () => {
      await db.natures.clear()
      const wrapper = mountChampions()
      await vi.waitFor(() => expect(wrapper.findAll('[data-test="stat-row"]')).toHaveLength(6))
      const guide = wrapper.get('[data-test="nature-sync-guide"]')
      expect(guide.text()).toContain('性格数据')
      expect(guide.find('a').attributes('href')).toBe('/sync')
      expect(wrapper.find('[data-test="sp-row-speed"]').exists()).toBe(false)
      wrapper.unmount()
    })

    it('全国入口不回归：默认 mode 仍是范围表 + 返回图鉴', async () => {
      await db.natures.bulkPut([
        { id: 1, identifier: 'hardy', nameZh: '勤奋', increasedStat: null, decreasedStat: null, syncedAt: T0 },
      ])
      const wrapper = mountDetail()
      await vi.waitFor(() => expect(wrapper.findAll('[data-test="stat-row"]')).toHaveLength(6))
      expect(wrapper.find('[data-test="sp-row-speed"]').exists()).toBe(false)
      expect(wrapper.get('[data-test="back-link"]').attributes('href')).toBe('/pokedex')
      wrapper.unmount()
      await db.natures.clear()
    })

    it('存入盒子：点保存先弹配置弹窗并带草稿（空格位+宝可梦+性格+配点），保存前不写库', async () => {
      await db.natures.bulkPut([
        { id: 1, identifier: 'hardy', nameZh: '勤奋', increasedStat: null, decreasedStat: null, syncedAt: T0 },
      ])
      const wrapper = mount(PokedexDetailView, {
        props: { pokemonId: 1, mode: 'champions' as const },
        global: {
          plugins: [PrimeVue, router, ToastService],
          stubs: {
            // Dialog 默认 teleport 到 body，透传 stub 让内容留在 wrapper 树内可断言
            Dialog: {
              props: ['visible'],
              template: '<div v-if="visible" data-test="dialog-stub"><slot /></div>',
            },
            BoxEntryEditor: {
              name: 'BoxEntryEditor',
              props: ['page', 'cellSlot', 'entry'],
              emits: ['saved', 'cancel'],
              template:
                '<div data-test="editor-stub">{{ page }}|{{ cellSlot }}|{{ entry.pokemonId }}|{{ entry.natureId }}|{{ entry.moveIds.length }}</div>',
            },
          },
        },
      })
      await vi.waitFor(() => expect(wrapper.find('[data-test="sp-save"]').exists()).toBe(true))
      expect(wrapper.find('[data-test="editor-stub"]').exists()).toBe(false)

      await wrapper.find('[data-test="sp-save"]').trigger('click')
      await vi.waitFor(() => expect(wrapper.find('[data-test="editor-stub"]').exists()).toBe(true))
      // 第1页第0格空格 + 当前宝可梦 + builder 性格（默认中性勤奋）+ 空招式
      expect(wrapper.find('[data-test="editor-stub"]').text()).toBe('1|0|1|1|0')
      expect(await db.boxEntries.count()).toBe(0)

      // 编辑器 emit saved → 弹窗关闭（写入由编辑器负责）
      const emitEditor = (event: 'saved' | 'cancel') => {
        const comp = wrapper.findComponent('[data-test="editor-stub"]') as unknown as {
          vm: { $emit(name: string): void }
        }
        comp.vm.$emit(event)
      }
      emitEditor('saved')
      await wrapper.vm.$nextTick()
      expect(wrapper.find('[data-test="editor-stub"]').exists()).toBe(false)

      // 取消路径同样只关窗
      await wrapper.find('[data-test="sp-save"]').trigger('click')
      await vi.waitFor(() => expect(wrapper.find('[data-test="editor-stub"]').exists()).toBe(true))
      emitEditor('cancel')
      await wrapper.vm.$nextTick()
      expect(wrapper.find('[data-test="editor-stub"]').exists()).toBe(false)
      expect(await db.boxEntries.count()).toBe(0)
      wrapper.unmount()
      await db.natures.clear()
    })
  })
})

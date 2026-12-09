import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'

import { db, type BoxEntryRow, type NatureRow, type TypeRow } from '@/db/schema'
import BoxEntryEditor from '@/components/champions/BoxEntryEditor.vue'
import { T0, finalized } from './fixtures/speedSeed'
import { apiPokemon1, apiPokemon3 } from './fixtures/pokeApi'
import { zeroSp } from '@/lib/champions/stats'

vi.mock('@/lib/pokeapi/sync', () => ({
  ensureMoveDetails: vi.fn<(ids: number[]) => Promise<void>>(),
  ensureItemDetails: vi.fn<(ids: number[]) => Promise<void>>(),
}))
import { ensureItemDetails, ensureMoveDetails } from '@/lib/pokeapi/sync'

const rows = [finalized(apiPokemon1, '妙蛙种子', 1), finalized(apiPokemon3, '妙蛙花', 1)]

const emptyRelations = {
  doubleDamageTo: [],
  halfDamageTo: [],
  noDamageTo: [],
  doubleDamageFrom: [],
  halfDamageFrom: [],
  noDamageFrom: [],
}

function nature(id: number, nameZh: string, increasedStat: NatureRow['increasedStat']): NatureRow {
  return { id, identifier: `nature-${id}`, nameZh, increasedStat, decreasedStat: null, syncedAt: T0 }
}

function mountEditor(page: number, cellSlot: number, entry: BoxEntryRow | null = null) {
  return mount(BoxEntryEditor, {
    props: { page, cellSlot, entry },
    global: { plugins: [PrimeVue, ToastService] },
  })
}

interface EmitsModelValue {
  $emit(event: 'update:modelValue', value: unknown): void
}

async function select(wrapper: ReturnType<typeof mountEditor>, testId: string, value: unknown) {
  wrapper.findComponent<EmitsModelValue>(`[data-test="${testId}"]`).vm.$emit('update:modelValue', value)
  await nextTick()
}

/** Select 的 options prop 读取：findComponent 泛型面不带 $props，走未类型化桥 */
function optionsOf(wrapper: ReturnType<typeof mountEditor>, testId: string): Record<string, unknown>[] {
  const comp = wrapper.findComponent(`[data-test="${testId}"]`) as unknown as {
    props: (name: string) => Record<string, unknown>[]
  }
  return comp.props('options')
}

beforeEach(async () => {
  localStorage.clear()
  vi.mocked(ensureMoveDetails).mockReset().mockResolvedValue(undefined)
  vi.mocked(ensureItemDetails).mockReset().mockResolvedValue(undefined)

  await db.pokemon.bulkPut(rows)
  await db.types.bulkPut([
    { id: 1, identifier: 'grass', nameZh: '草', damageRelations: emptyRelations, moveDamageClass: null, syncedAt: T0 },
    { id: 2, identifier: 'poison', nameZh: '毒', damageRelations: emptyRelations, moveDamageClass: null, syncedAt: T0 },
  ] satisfies TypeRow[])
  await db.natures.bulkPut([nature(1, '勤奋', null), nature(2, '胆小', 'speed')])
  // M-D 最新赛制：只含妙蛙种子+妙蛙花；M-A 更早不参与
  await db.championsRules.bulkPut([
    {
      code: 'M-A',
      label: '规则M-A',
      validFrom: '2026-01-01',
      validTo: '2026-04-01',
      sourceUrl: 'https://example.com/a',
      pokemonSourceUrl: 'https://example.com/ap',
      itemSourceUrl: null,
      pokemonIds: [1],
      itemIds: [],
      itemNames: {},
      notes: [],
      syncedAt: T0,
    },
    {
      code: 'M-D',
      label: '规则M-D',
      validFrom: '2026-12-02',
      validTo: '2027-03-03',
      sourceUrl: 'https://example.com/d',
      pokemonSourceUrl: 'https://example.com/dp',
      itemSourceUrl: 'https://example.com/di',
      pokemonIds: [1, 3],
      itemIds: [211],
      itemNames: { 211: '吃剩的东西' },
      notes: [],
      syncedAt: T0,
    },
  ])
  await db.items.bulkPut([
    {
      pk: undefined,
      id: 211,
      identifier: 'leftovers',
      nameZh: '吃剩的东西',
      cost: null,
      flingPower: null,
      isBattleItem: null,
      attributes: [],
      zhSyncedAt: T0,
    },
  ])
  await db.pokemonMoves.put({ pokemonId: 1, moveIds: [1, 2, 3], syncedAt: T0 })
  await db.moves.bulkPut([
    { id: 1, identifier: 'pound', nameZh: '拍打', typeId: 1, damageClass: 'physical', power: 40, pp: 35, accuracy: 100, priority: null, generation: 1, target: null, zhSyncedAt: T0 },
    { id: 2, identifier: 'growl', nameZh: '叫声', typeId: 1, damageClass: 'status', power: null, pp: 20, accuracy: 100, priority: null, generation: 1, target: null, zhSyncedAt: T0 },
    { id: 3, identifier: 'razor-leaf', nameZh: '飞叶快刀', typeId: 1, damageClass: 'special', power: 55, pp: 25, accuracy: 95, priority: null, generation: 1, target: null, zhSyncedAt: T0 },
  ])
})

describe('BoxEntryEditor', () => {
  it('新条目：候选限当前赛制，选宝可梦后出详情卡并补拉招式明细', async () => {
    const wrapper = mountEditor(1, 0)
    await vi.waitFor(() => expect(wrapper.find('[data-test="editor-slot-note"]').exists()).toBe(true))

    const pokemonSelect = wrapper.findComponent<EmitsModelValue>('[data-test="editor-pokemon-select"]')
    await vi.waitFor(() =>
      expect(optionsOf(wrapper, 'editor-pokemon-select')).toEqual([
        { value: 1, label: '妙蛙种子' },
        { value: 3, label: '妙蛙花' },
      ]),
    )
    expect(pokemonSelect.exists()).toBe(true)

    await select(wrapper, 'editor-pokemon-select', 1)
    await vi.waitFor(() => expect(wrapper.find('[data-test="editor-pokemon-card"]').exists()).toBe(true))
    expect(wrapper.find('[data-test="editor-stat-line"]').text()).toMatch(/^\d+-\d+-\d+-\d+-\d+-\d+-\d+$/)
    await vi.waitFor(() => expect(ensureMoveDetails).toHaveBeenCalledWith([1, 2, 3]))

    // 特性默认选第一项
    await vi.waitFor(() =>
      expect(optionsOf(wrapper, 'editor-ability-select').length).toBeGreaterThan(0),
    )
    const firstAbility = optionsOf(wrapper, 'editor-ability-select')[0]!.value
    const abilityComp = wrapper.findComponent('[data-test="editor-ability-select"]') as unknown as {
      props: (name: string) => number | null
    }
    expect(abilityComp.props('modelValue')).toBe(firstAbility)

    // 招式选项序：同草属性按 变化→物理→特殊
    await vi.waitFor(() =>
      expect(optionsOf(wrapper, 'editor-move-0').map((o) => o.value)).toEqual([2, 1, 3]),
    )

    // 保存 → insertBoxEntry 落 1页0格
    await wrapper.find('[data-test="editor-save"]').trigger('click')
    await vi.waitFor(() => expect(db.boxEntries.count()).resolves.toBe(1))
    const saved = (await db.boxEntries.toArray())[0]!
    expect(saved).toMatchObject({ page: 1, slot: 0, pokemonId: 1, natureId: 1, moveIds: [] })
    expect(saved.abilityId).toBe(firstAbility)
    expect(saved.sp).toEqual(zeroSp())
    wrapper.unmount()
  })

  it('切换宝可梦：特性重置后自动补回第一项', async () => {
    const wrapper = mountEditor(1, 0)
    await vi.waitFor(() => expect(wrapper.find('[data-test="editor-slot-note"]').exists()).toBe(true))
    await select(wrapper, 'editor-pokemon-select', 1)
    await vi.waitFor(() => expect(optionsOf(wrapper, 'editor-ability-select').length).toBeGreaterThan(0))

    await select(wrapper, 'editor-pokemon-select', 3)
    await vi.waitFor(() => {
      const comp = wrapper.findComponent('[data-test="editor-ability-select"]') as unknown as {
        props: (name: string) => number | null
      }
      const opts = optionsOf(wrapper, 'editor-ability-select')
      expect(opts.length).toBeGreaterThan(0)
      expect(comp.props('modelValue')).toBe(opts[0]!.value)
    })
    wrapper.unmount()
  })

  it('未选宝可梦点保存：不写库', async () => {
    const wrapper = mountEditor(1, 4)
    await vi.waitFor(() => expect(wrapper.find('[data-test="editor-save"]').exists()).toBe(true))
    await wrapper.find('[data-test="editor-save"]').trigger('click')
    await nextTick()
    expect(await db.boxEntries.count()).toBe(0)
    wrapper.unmount()
  })

  it('招式格互斥：slot0 已选 id 在 slot1 选项中禁用', async () => {
    const wrapper = mountEditor(1, 0)
    await vi.waitFor(() => expect(wrapper.find('[data-test="editor-slot-note"]').exists()).toBe(true))
    await select(wrapper, 'editor-pokemon-select', 1)
    await vi.waitFor(() => expect(wrapper.find('[data-test="editor-move-0"]').exists()).toBe(true))

    await select(wrapper, 'editor-move-0', 3)
    await select(wrapper, 'editor-move-1', 2)
    const slot2Options = await vi.waitFor(() => {
      const opts = optionsOf(wrapper, 'editor-move-2') as { value: number; disabled: boolean }[]
      expect(opts).toHaveLength(3)
      return opts
    })
    expect(slot2Options.find((o) => o.value === 3)!.disabled).toBe(true)
    expect(slot2Options.find((o) => o.value === 2)!.disabled).toBe(true)
    expect(slot2Options.find((o) => o.value === 1)!.disabled).toBe(false)

    await wrapper.find('[data-test="editor-save"]').trigger('click')
    await vi.waitFor(() => expect(db.boxEntries.count()).resolves.toBe(1))
    const saved = (await db.boxEntries.toArray())[0]!
    expect(saved.moveIds).toEqual([3, 2])
    wrapper.unmount()
  })

  it('编辑已有条目：字段回填，保存走 update 保 id 与格位', async () => {
    const entry: BoxEntryRow = {
      id: 7,
      page: 2,
      slot: 11,
      pokemonId: 1,
      natureId: 2,
      sp: { ...zeroSp(), speed: 32 },
      abilityId: null,
      itemId: 211,
      moveIds: [1],
      createdAt: T0,
      updatedAt: T0,
    }
    await db.boxEntries.add(entry)

    const wrapper = mountEditor(2, 11, entry)
    await vi.waitFor(() => expect(wrapper.find('[data-test="editor-pokemon-card"]').exists()).toBe(true))
    expect(wrapper.find('[data-test="editor-remove"]').exists()).toBe(true)
    // 配点器按条目初值渲染：已投 32、胆小吃红
    await vi.waitFor(() => expect(wrapper.find('[data-test="sp-spent"]').text()).toBe('32'))
    expect(wrapper.find('[data-test="sp-final-speed"] b').classes()).toContain('text-pk-red')
    expect(wrapper.find('[data-test="editor-slot-note"]').text()).toContain('第 2 页 · 第 12 格')

    await select(wrapper, 'editor-move-1', 3)
    await wrapper.find('[data-test="editor-save"]').trigger('click')
    await vi.waitFor(() => expect(db.boxEntries.count()).resolves.toBe(1))
    const saved = (await db.boxEntries.toArray())[0]!
    expect(saved.id).toBe(7)
    expect(saved.page).toBe(2)
    expect(saved.slot).toBe(11)
    expect(saved.moveIds).toEqual([1, 3])
    expect(saved.natureId).toBe(2)
    wrapper.unmount()
  })

  it('旧条目宝可梦不在当前赛制：兜底展示并标「不在当前赛制」', async () => {
    const entry: BoxEntryRow = {
      id: 1,
      page: 1,
      slot: 0,
      pokemonId: 898,
      natureId: null,
      sp: zeroSp(),
      abilityId: null,
      itemId: null,
      moveIds: [],
      createdAt: T0,
      updatedAt: T0,
    }
    // 榜外行兜底：898 不在 M-D 名单，但选项与详情照常展示
    await db.pokemon.bulkPut([
      { ...finalized(apiPokemon3, '妙蛙花', 1), id: 898, speciesId: 898, dexNumber: 898 },
    ])
    const wrapper = mountEditor(1, 0, entry)
    await vi.waitFor(() => expect(wrapper.find('[data-test="editor-out-of-rule"]').exists()).toBe(true))
    expect(optionsOf(wrapper, 'editor-pokemon-select')).toContainEqual({
      value: 898,
      label: '妙蛙花',
    })
    wrapper.unmount()
  })
})

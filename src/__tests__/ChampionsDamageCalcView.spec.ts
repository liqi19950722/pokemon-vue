import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'

import { db, type BoxEntryRow, type NatureRow, type TypeRow } from '@/db/schema'
import ChampionsDamageCalcView from '@/views/champions/ChampionsDamageCalcView.vue'
import { T0, finalized } from './fixtures/speedSeed'
import { apiPokemon1, apiPokemon3 } from './fixtures/pokeApi'
import { zeroSp } from '@/lib/champions/stats'

vi.mock('@/lib/pokeapi/sync', () => ({
  ensureMoveDetails: vi.fn<(ids: number[]) => Promise<void>>(),
  ensureItemDetails: vi.fn<(ids: number[]) => Promise<void>>(),
  ensureAbilityDetail: vi.fn<(id: number) => Promise<void>>(),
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

const dialogStub = {
  props: ['visible'],
  template: '<div v-if="visible" data-test="dialog-stub"><slot /></div>',
}

function mountView() {
  return mount(ChampionsDamageCalcView, {
    global: { plugins: [PrimeVue, ToastService], stubs: { Dialog: dialogStub } },
  })
}

interface EmitsModelValue {
  $emit(event: 'update:modelValue', value: unknown): void
}

async function select(wrapper: ReturnType<typeof mountView>, testId: string, value: unknown) {
  wrapper.findComponent<EmitsModelValue>(`[data-test="${testId}"]`).vm.$emit('update:modelValue', value)
  await vi.waitFor(() => expect(modelValue(wrapper, testId)).toBe(value))
}

function modelValue(wrapper: ReturnType<typeof mountView>, testId: string): unknown {
  const comp = wrapper.findComponent(`[data-test="${testId}"]`) as unknown as {
    props: (name: string) => unknown
  }
  return comp.props('modelValue')
}

/** 当前血量数值输入框（无快捷钮，直接改值 + change 事件） */
async function setHp(wrapper: ReturnType<typeof mountView>, testId: string, frac: number) {
  const input = wrapper.find(`[data-test="${testId}"]`)
  const max = Number(input.attributes('max'))
  expect(max).toBeGreaterThan(0)
  await input.setValue(String(Math.floor(max * frac)))
  await input.trigger('change')
  await nextTick()
}

/** 百分比输入框当前显示值（整数） */
function pctValue(wrapper: ReturnType<typeof mountView>, side: 'left' | 'right'): string {
  const el = wrapper.find(`[data-test="panel-hp-pct-${side}"]`).element as HTMLInputElement
  return el.value
}

/** 直接输入百分比（change 触发换算） */
async function setPct(wrapper: ReturnType<typeof mountView>, side: 'left' | 'right', pct: number) {
  const input = wrapper.find(`[data-test="panel-hp-pct-${side}"]`)
  await input.setValue(String(pct))
  await input.trigger('change')
  await nextTick()
}

/** 从「普通 63~75（…）」文本提取伤害上限 */
function maxDamageOf(text: string): number {
  const m = text.match(/\d+~(\d+)/)
  expect(m).not.toBeNull()
  return Number(m?.[1])
}

beforeEach(async () => {
  localStorage.clear()
  vi.mocked(ensureMoveDetails).mockReset().mockResolvedValue(undefined)
  vi.mocked(ensureItemDetails).mockReset().mockResolvedValue(undefined)

  await db.pokemon.bulkPut(rows)
  await db.types.bulkPut([
    { id: 12, identifier: 'grass', nameZh: '草', damageRelations: emptyRelations, moveDamageClass: null, syncedAt: T0 },
    { id: 4, identifier: 'poison', nameZh: '毒', damageRelations: emptyRelations, moveDamageClass: null, syncedAt: T0 },
  ] satisfies TypeRow[])
  await db.abilities.bulkPut([
    { id: 34, identifier: 'overgrow', nameZh: '茂盛', effectZh: null, generationId: 1, isMainSeries: true, syncedAt: T0 },
  ])
  await db.natures.bulkPut([nature(1, '勤奋', null), nature(2, '胆小', 'speed')])
  await db.championsRules.bulkPut([
    {
      code: 'M-D',
      label: '规则M-D',
      validFrom: '2026-12-02',
      validTo: '2027-03-03',
      sourceUrl: 'https://example.com/d',
      pokemonSourceUrl: 'https://example.com/dp',
      itemSourceUrl: 'https://example.com/di',
      pokemonIds: [1, 3],
      itemIds: [211, 220],
      itemNames: { 211: '吃剩的东西', 220: '讲究头带' },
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
      categoryIdentifier: 'medicine',
      flavorZh: null,
      effectEn: "Restores 1/16 (6.25%) holder's max HP at the end of each turn.",
    },
    {
      pk: undefined,
      id: 220,
      identifier: 'choice-band',
      nameZh: '讲究头带',
      cost: null,
      flingPower: null,
      isBattleItem: null,
      attributes: [],
      zhSyncedAt: T0,
      categoryIdentifier: 'choice',
      flavorZh: null,
      effectEn: 'Holder Physical attacks do 50% more damage.',
    },
  ])
  await db.pokemonMoves.put({ pokemonId: 1, moveIds: [1, 2, 3, 4], syncedAt: T0 })
  await db.pokemonMoves.put({ pokemonId: 3, moveIds: [1, 3], syncedAt: T0 })
  await db.moves.bulkPut([
    { id: 1, identifier: 'pound', nameZh: '拍打', typeId: 12, damageClass: 'physical', power: 40, pp: 35, accuracy: 100, priority: null, generation: 1, target: 'selected-pokemon', zhSyncedAt: T0 },
    { id: 2, identifier: 'growl', nameZh: '叫声', typeId: 12, damageClass: 'status', power: null, pp: 20, accuracy: 100, priority: null, generation: 1, target: 'all-opponents', zhSyncedAt: T0 },
    { id: 3, identifier: 'razor-leaf', nameZh: '飞叶快刀', typeId: 12, damageClass: 'special', power: 55, pp: 25, accuracy: 95, priority: null, generation: 1, target: 'all-opponents', zhSyncedAt: T0 },
    { id: 4, identifier: 'quick-attack', nameZh: '电光一闪', typeId: 12, damageClass: 'physical', power: 40, pp: 30, accuracy: 100, priority: 1, generation: 1, target: 'selected-pokemon', zhSyncedAt: T0 },
  ])
})

async function setupFighters(wrapper: ReturnType<typeof mountView>) {
  await vi.waitFor(() => expect(wrapper.find('[data-test="damage-calc"]').exists()).toBe(true))
  await select(wrapper, 'panel-pokemon-select-left', 1)
  await select(wrapper, 'panel-pokemon-select-right', 3)
  await vi.waitFor(() =>
    expect(wrapper.findComponent('[data-test="left-move-0"]').exists()).toBe(true),
  )
}

describe('ChampionsDamageCalcView', () => {
  it('双方各 4 招式格；默认单行普通数值（范围+百分比+判定）', async () => {
    const wrapper = mountView()
    await setupFighters(wrapper)

    expect(wrapper.findAll('[data-test^="left-block-"]')).toHaveLength(4)
    expect(wrapper.findAll('[data-test^="right-block-"]')).toHaveLength(4)
    // 状态 chips：灼伤 / 中毒（中毒激升）复选框渲染
    expect(wrapper.find('[data-test="panel-burn-left"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="panel-poison-left"]').exists()).toBe(true)

    await select(wrapper, 'left-move-0', 3)
    await select(wrapper, 'right-move-0', 1)

    await vi.waitFor(() =>
      expect(wrapper.find('[data-test="left-calc-0"]').text()).toMatch(
        /^普通\s*\d+~\d+\s*（\d+\.\d%~\d+\.\d%）\s*\S+/,
      ),
    )
    // 暴击行不再默认渲染
    expect(wrapper.findAll('[data-test="left-calc-0"]')).toHaveLength(1)
    expect(wrapper.find('[data-test="left-calc-0"]').text()).not.toMatch(/^暴击/)
    expect(wrapper.find('[data-test="right-calc-0"]').text()).toMatch(/^普通/)
    expect(wrapper.find('[data-test="calc-summary"]').text()).toContain('对攻小结')
    wrapper.unmount()
  })

  it('侧内暴击开关：开启后该侧数值切为暴击（含击中要害徽标），另一侧不受影响', async () => {
    const wrapper = mountView()
    await setupFighters(wrapper)

    await select(wrapper, 'left-move-0', 3)
    await select(wrapper, 'right-move-0', 3)
    await vi.waitFor(() => expect(wrapper.find('[data-test="left-calc-0"]').exists()).toBe(true))
    const normalMax = maxDamageOf(wrapper.find('[data-test="left-calc-0"]').text())
    const rightBefore = wrapper.find('[data-test="right-calc-0"]').text()

    await select(wrapper, 'crit-left', true)
    await vi.waitFor(() => {
      const crit = wrapper.find('[data-test="left-calc-0"]').text()
      expect(crit).toMatch(/^暴击\s*\d+~\d+\s*（\d+\.\d%~\d+\.\d%）/)
      expect(maxDamageOf(crit)).toBeGreaterThan(normalMax)
    })
    // 右侧保持普通
    expect(wrapper.find('[data-test="right-calc-0"]').text()).toBe(rightBefore)
    wrapper.unmount()
  })

  it('威力可编辑：上调威力伤害增大；换招后恢复基础威力', async () => {
    const wrapper = mountView()
    await setupFighters(wrapper)

    await select(wrapper, 'left-move-0', 1) // 拍打 power 40
    await vi.waitFor(() => expect(wrapper.find('[data-test="left-calc-0"]').exists()).toBe(true))
    expect(modelValue(wrapper, 'left-power-0')).toBe(40)
    const baseMax = maxDamageOf(wrapper.find('[data-test="left-calc-0"]').text())

    wrapper
      .findComponent<EmitsModelValue>('[data-test="left-power-0"]')
      .vm.$emit('update:modelValue', 120)
    await vi.waitFor(() =>
      expect(maxDamageOf(wrapper.find('[data-test="left-calc-0"]').text())).toBeGreaterThan(baseMax),
    )
    expect(wrapper.find('[data-test="left-block-0"]').text()).toContain('基础 40')

    // 换招 → override 清空回基础威力
    await select(wrapper, 'left-move-0', 3)
    await vi.waitFor(() => expect(modelValue(wrapper, 'left-power-0')).toBe(55))
    wrapper.unmount()
  })

  it('变化招式：不渲染威力框，显示「变化」与变化招式判定', async () => {
    const wrapper = mountView()
    await setupFighters(wrapper)

    await select(wrapper, 'left-move-0', 2) // 叫声 status
    await vi.waitFor(() =>
      expect(wrapper.find('[data-test="left-verdict-0"]').text()).toContain('变化招式'),
    )
    expect(wrapper.find('[data-test="left-power-0"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="left-block-0"]').text()).toContain('变化')

    // 未选招的槽位不渲染威力行
    expect(wrapper.find('[data-test="left-power-1"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('双打默认开：范围招关后伤害提高；单体招不受双打影响', async () => {
    const wrapper = mountView()
    await setupFighters(wrapper)

    await select(wrapper, 'left-move-0', 3) // 飞叶快刀 all-opponents 范围招
    await vi.waitFor(() => expect(wrapper.find('[data-test="left-calc-0"]').exists()).toBe(true))
    expect(wrapper.find('label[for="doubles-toggle"]').text()).toBe('双打')
    const doublesMax = maxDamageOf(wrapper.find('[data-test="left-calc-0"]').text())

    // 先记下单体招（拍打）双打下的伤害，切单打后应不变
    await select(wrapper, 'left-move-1', 1)
    await vi.waitFor(() => expect(wrapper.find('[data-test="left-calc-1"]').exists()).toBe(true))
    const singleMax = maxDamageOf(wrapper.find('[data-test="left-calc-1"]').text())

    await select(wrapper, 'doubles-toggle', false)
    await vi.waitFor(() => {
      const text = wrapper.find('[data-test="left-calc-0"]').text()
      expect(maxDamageOf(text)).toBeGreaterThan(doublesMax)
      expect(wrapper.find('label[for="doubles-toggle"]').text()).toBe('单打')
      expect(maxDamageOf(wrapper.find('[data-test="left-calc-1"]').text())).toBe(singleMax)
    })
    wrapper.unmount()
  })

  it('精神场地先制招无效', async () => {
    const wrapper = mountView()
    await setupFighters(wrapper)

    await select(wrapper, 'left-move-0', 4) // 电光一闪 priority 1
    await vi.waitFor(() => expect(wrapper.find('[data-test="left-calc-0"]').exists()).toBe(true))
    await select(wrapper, 'terrain-select', 'psychic')
    await vi.waitFor(() =>
      expect(wrapper.find('[data-test="left-verdict-0"]').text()).toContain('被精神场地无效'),
    )
    wrapper.unmount()
  })

  it('手填 HP：降到 1/3 后茂盛静默增伤（伤害提高，不渲染徽标）', async () => {
    const wrapper = mountView()
    await setupFighters(wrapper)

    await select(wrapper, 'left-move-0', 3)
    await vi.waitFor(() => expect(wrapper.find('[data-test="left-calc-0"]').exists()).toBe(true))
    const before = wrapper.find('[data-test="left-calc-0"]').text()

    // 受击侧 ⅓ 血 → 百分比与判定变化
    await setHp(wrapper, 'panel-hp-input-right', 1 / 3)
    await vi.waitFor(() => {
      const after = wrapper.find('[data-test="left-calc-0"]').text()
      expect(after).not.toBe(before)
      expect(after).toMatch(/（\d+\.\d%~\d+\.\d%）/)
    })
    const defLowMax = maxDamageOf(wrapper.find('[data-test="left-calc-0"]').text())

    // 攻方自身 ⅓ 血 → 茂盛 ×1.5 静默生效：绝对伤害提高，但无任何徽标文本
    await setHp(wrapper, 'panel-hp-input-left', 1 / 3)
    await vi.waitFor(() => {
      const text = wrapper.find('[data-test="left-calc-0"]').text()
      expect(maxDamageOf(text)).toBeGreaterThan(defLowMax)
      expect(text).not.toContain('茂盛')
    })
    wrapper.unmount()
  })

  it('HP 联动：改 HP 点数按当前血量比例换算（满血恒满血）', async () => {
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.find('[data-test="damage-calc"]').exists()).toBe(true))
    await select(wrapper, 'panel-pokemon-select-left', 1)
    await vi.waitFor(() => expect(wrapper.find('[data-test="panel-hp-input-left"]').exists()).toBe(true))
    const hp = () => wrapper.find('[data-test="panel-hp-input-left"]')
    const hpVal = () => Number((hp().element as HTMLInputElement).value)
    const max0 = Number(hp().attributes('max'))
    expect(hpVal()).toBe(max0)

    // 满血投 HP 点数 → 上限升高且仍满血
    wrapper
      .findComponent<EmitsModelValue>('[data-test="sp-input-hp"]')
      .vm.$emit('update:modelValue', 32)
    await vi.waitFor(() => expect(Number(hp().attributes('max'))).toBeGreaterThan(max0))
    const max1 = Number(hp().attributes('max'))
    expect(hpVal()).toBe(max1)

    // 半血清点数 → 比例保持（≈50%）
    await setHp(wrapper, 'panel-hp-input-left', 0.5)
    const half1 = hpVal()
    wrapper
      .findComponent<EmitsModelValue>('[data-test="sp-input-hp"]')
      .vm.$emit('update:modelValue', 0)
    await vi.waitFor(() => expect(Number(hp().attributes('max'))).toBe(max0))
    const expectHalf = Math.round((half1 * max0) / max1)
    expect(Math.abs(hpVal() - expectHalf)).toBeLessThanOrEqual(1)
    wrapper.unmount()
  })

  it('HP 滑条：拖动改血量，百分比与伤害卡片即时更新', async () => {
    const wrapper = mountView()
    await setupFighters(wrapper)

    await select(wrapper, 'left-move-0', 3) // 飞叶快刀
    await vi.waitFor(() => expect(wrapper.find('[data-test="left-calc-0"]').exists()).toBe(true))
    const before = wrapper.find('[data-test="left-calc-0"]').text()
    expect(pctValue(wrapper, 'left')).toBe('100')

    // 我方拖到 ≈50% → currentHp 生效，数字框与整数百分比同步
    const maxHp = Number(wrapper.find('[data-test="panel-hp-input-left"]').attributes('max'))
    const half = Math.floor(maxHp * 0.5)
    wrapper
      .findComponent<EmitsModelValue>('[data-test="panel-hp-slider-left"]')
      .vm.$emit('update:modelValue', half)
    await vi.waitFor(() => {
      expect((wrapper.find('[data-test="panel-hp-input-left"]').element as HTMLInputElement).value).toBe(String(half))
      expect(pctValue(wrapper, 'left')).toBe(String(Math.round((half / maxHp) * 100)))
    })
    // 攻方半血不触发茂盛，伤害卡片不变
    expect(wrapper.find('[data-test="left-calc-0"]').text()).toBe(before)

    // 敌方拖到 ≈50% → 受击方血量变化，伤害卡片百分比即时更新
    const maxHpRight = Number(wrapper.find('[data-test="panel-hp-input-right"]').attributes('max'))
    wrapper
      .findComponent<EmitsModelValue>('[data-test="panel-hp-slider-right"]')
      .vm.$emit('update:modelValue', Math.floor(maxHpRight * 0.5))
    await vi.waitFor(() =>
      expect(wrapper.find('[data-test="left-calc-0"]').text()).not.toBe(before),
    )
    wrapper.unmount()
  })

  it('百分比可直接输入：整数换算 HP，越界钳位，0/100 边界精确', async () => {
    const wrapper = mountView()
    await setupFighters(wrapper)

    await select(wrapper, 'left-move-0', 3)
    await vi.waitFor(() => expect(wrapper.find('[data-test="left-calc-0"]').exists()).toBe(true))
    const maxHp = Number(wrapper.find('[data-test="panel-hp-input-left"]').attributes('max'))
    const before = wrapper.find('[data-test="left-calc-0"]').text()

    // 输入 40% → HP = round(maxHp×0.4)，显示回打为 40
    await setPct(wrapper, 'left', 40)
    await vi.waitFor(() =>
      expect((wrapper.find('[data-test="panel-hp-input-left"]').element as HTMLInputElement).value).toBe(
        String(Math.round(maxHp * 0.4)),
      ),
    )
    expect(pctValue(wrapper, 'left')).toBe('40')

    // 受击方输入 50% → 左侧伤害卡片即时更新
    await setPct(wrapper, 'right', 50)
    await vi.waitFor(() =>
      expect(wrapper.find('[data-test="left-calc-0"]').text()).not.toBe(before),
    )

    // 120 → 钳到 100% = 满血
    await setPct(wrapper, 'left', 120)
    await vi.waitFor(() =>
      expect((wrapper.find('[data-test="panel-hp-input-left"]').element as HTMLInputElement).value).toBe(
        String(maxHp),
      ),
    )
    expect(pctValue(wrapper, 'left')).toBe('100')

    // 0 → HP=0
    await setPct(wrapper, 'left', 0)
    await vi.waitFor(() =>
      expect((wrapper.find('[data-test="panel-hp-input-left"]').element as HTMLInputElement).value).toBe('0'),
    )
    expect(pctValue(wrapper, 'left')).toBe('0')
    wrapper.unmount()
  })

  it('道具增伤静默生效：伤害提高但不渲染「道具：」徽标', async () => {
    const wrapper = mountView()
    await setupFighters(wrapper)

    await select(wrapper, 'left-move-0', 1) // 拍打 物理
    await vi.waitFor(() => expect(wrapper.find('[data-test="left-calc-0"]').exists()).toBe(true))
    // 双打 ×0.75 下低威力会撞车取整，抬高威力拉开差值
    wrapper
      .findComponent<EmitsModelValue>('[data-test="left-power-0"]')
      .vm.$emit('update:modelValue', 250)
    await vi.waitFor(() => expect(wrapper.find('[data-test="left-calc-0"]').exists()).toBe(true))
    const plain = maxDamageOf(wrapper.find('[data-test="left-calc-0"]').text())
    expect(wrapper.find('[data-test="left-calc-0"]').text()).not.toContain('道具：')

    await select(wrapper, 'panel-item-select-left', 220) // 讲究头带 ×1.5
    await vi.waitFor(() =>
      expect(maxDamageOf(wrapper.find('[data-test="left-calc-0"]').text())).toBeGreaterThan(plain),
    )
    expect(wrapper.find('[data-test="left-calc-0"]').text()).not.toContain('道具：')
    wrapper.unmount()
  })

  it('从盒子载入：条目回填宝可梦/道具/招式', async () => {
    const entry: BoxEntryRow = {
      id: 9,
      page: 1,
      slot: 4,
      pokemonId: 3,
      natureId: 2,
      sp: { ...zeroSp(), speed: 10 },
      abilityId: 34,
      itemId: 211,
      moveIds: [3, 1],
      createdAt: T0,
      updatedAt: T0,
    }
    await db.boxEntries.add(entry)

    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.find('[data-test="damage-calc"]').exists()).toBe(true))

    await wrapper.find('[data-test="panel-pick-box-left"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[data-test="picker-entry"]').exists()).toBe(true))
    await wrapper.find('[data-test="picker-entry"]').trigger('click')

    await vi.waitFor(() => expect(modelValue(wrapper, 'panel-pokemon-select-left')).toBe(3))
    expect(modelValue(wrapper, 'panel-item-select-left')).toBe(211)
    expect(modelValue(wrapper, 'panel-ability-select-left')).toBe(34)
    // 已选道具回显带图标（#value 模板）：itemOptions 异步就绪后才渲染，需 waitFor
    await vi.waitFor(() =>
      expect(wrapper.find('[data-test="panel-item-select-left"] img').exists()).toBe(true),
    )
    const itemIcon = wrapper.get('[data-test="panel-item-select-left"] img')
    expect(itemIcon.attributes('src')).toContain('leftovers')
    expect(modelValue(wrapper, 'left-move-0')).toBe(3)
    expect(modelValue(wrapper, 'left-move-1')).toBe(1)
    wrapper.unmount()
  })

  it('从盒子载入：按名字过滤条目，清空恢复，无匹配给空态', async () => {
    await db.boxEntries.add({
      id: 19,
      page: 1,
      slot: 4,
      pokemonId: 3,
      natureId: null,
      sp: zeroSp(),
      abilityId: null,
      itemId: null,
      moveIds: [],
      createdAt: T0,
      updatedAt: T0,
    })
    await db.boxEntries.add({
      id: 20,
      page: 2,
      slot: 0,
      pokemonId: 1,
      natureId: null,
      sp: zeroSp(),
      abilityId: null,
      itemId: null,
      moveIds: [],
      createdAt: T0,
      updatedAt: T0,
    })

    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.find('[data-test="damage-calc"]').exists()).toBe(true))

    await wrapper.find('[data-test="panel-pick-box-left"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="picker-entry"]')).toHaveLength(2))

    await wrapper.find('[data-test="picker-search"]').setValue('种子')
    const hits = wrapper.findAll('[data-test="picker-entry"]')
    expect(hits).toHaveLength(1)
    expect(hits[0]!.text()).toContain('妙蛙种子')

    await wrapper.find('[data-test="picker-search"]').setValue('不存在的名字')
    expect(wrapper.findAll('[data-test="picker-entry"]')).toHaveLength(0)
    expect(wrapper.find('[data-test="picker-empty"]').exists()).toBe(true)

    await wrapper.find('[data-test="picker-search-clear"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="picker-entry"]')).toHaveLength(2))
    wrapper.unmount()
  })

  it('⇄ 交换双方：配置（含暴击开关）整体互换', async () => {
    const wrapper = mountView()
    await setupFighters(wrapper)

    await select(wrapper, 'crit-left', true)
    await wrapper.find('[data-test="swap-sides"]').trigger('click')
    await nextTick()
    await vi.waitFor(() => {
      expect(modelValue(wrapper, 'panel-pokemon-select-left')).toBe(3)
      expect(modelValue(wrapper, 'panel-pokemon-select-right')).toBe(1)
      expect(modelValue(wrapper, 'crit-right')).toBe(true)
      expect(modelValue(wrapper, 'crit-left')).toBe(false)
    })
    wrapper.unmount()
  })
})

import { afterEach, describe, expect, it } from 'vitest'
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import MultiSelect from 'primevue/multiselect'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import Slider from 'primevue/slider'

import SpeedControlBar from '@/components/speed/SpeedControlBar.vue'

// matchMedia 的 jsdom 兜底已提升到 src/__tests__/setup.ts（vitest.config.ts setupFiles），
// 与 SpeedLineView.spec.ts、App.spec.ts 共享，此处不再重复 stub。

const POKEMON = [
  { pokemonId: 898, label: '雷吉艾勒奇' },
  { pokemonId: 10042, label: '化石翼龙（超级化石翼龙）' },
  { pokemonId: 3, label: '妙蛙花' },
]

const mountBar = (props = {}, options = {}) =>
  mount(SpeedControlBar, {
    props: {
      pokemonOptions: POKEMON,
      natures: ['neutral'],
      selected: [],
      generation: null,
      ...props,
    },
    global: { plugins: [PrimeVue] },
    ...options,
  })

// tsconfig.vitest.json 的 lib: [] 未带 ES2022，Array.prototype.at 不可用，等价取末次事件
function lastEvent(wrapper: ReturnType<typeof mountBar>, name: string): unknown[] | undefined {
  const events = wrapper.emitted(name)
  return events?.[events.length - 1]
}

// PrimeVue 5 的 SelectButton multiple 模式渲染成一组 p-togglebutton（不是 p-selectbutton）
const natureButtons = (wrapper: ReturnType<typeof mountBar>) => wrapper.findAll('.p-togglebutton')

// 铺档按钮的档位文案（与 config.NATURE_OPTIONS.tierLabel 同源）
const TIER_BOOSTED = '极速'
const TIER_NEUTRAL = '满速'

const findByText = (
  nodes: ReturnType<typeof natureButtons>,
  text: string,
): (typeof nodes)[number] | undefined => nodes.find((n) => n.text() === text)

describe('SpeedControlBar', () => {
  afterEach(() => {
    // Select / MultiSelect 的浮层 Teleport 到 document.body。unmount 正常会带走它，
    // 这里再兜底清理残留节点，避免 overlay 泄漏进后续用例对 document.body 的查询。
    document.body
      .querySelectorAll('.p-select-overlay, .p-multiselect-overlay, .p-popover')
      .forEach((el) => el.remove())
  })

  it('渲染宝可梦多选、世代、性格铺档与刷新按钮，且不再有全局滑块', () => {
    const wrapper = mountBar()

    expect(wrapper.findComponent(MultiSelect).exists()).toBe(true)
    expect(wrapper.findComponent(SelectButton).exists()).toBe(true)
    expect(wrapper.findComponent(Select).exists()).toBe(true)
    // 努力值改成逐只配置后，全局滑块必须彻底消失
    expect(wrapper.findComponent(Slider).exists()).toBe(false)
    expect(wrapper.text()).toContain('宝可梦')
    expect(wrapper.text()).toContain('性格铺档')
  })

  it('性格铺档选项是极速/满速/0速，档位与修正双标签的值配对钉死', () => {
    const wrapper = mountBar()

    const selectButton = wrapper.findComponent(SelectButton)
    expect(selectButton.props('options')).toEqual([
      { label: '+速度', tierLabel: '极速', value: 'boosted' },
      { label: '无修正', tierLabel: '满速', value: 'neutral' },
      { label: '-速度', tierLabel: '0速', value: 'hindered' },
    ])
    // 按钮组消费档位文案，短 label 留给逐只面板下拉
    expect(selectButton.props('optionLabel')).toBe('tierLabel')
  })

  it('多选框用 pokemonId 作为值、label 作为显示文本', () => {
    const wrapper = mountBar()
    const multi = wrapper.findComponent(MultiSelect)

    expect(multi.props('options')).toEqual(POKEMON)
    expect(multi.props('optionValue')).toBe('pokemonId')
    expect(multi.props('optionLabel')).toBe('label')
    expect(multi.props('filter')).toBe(true)
  })

  it('候选不超过 200 条时不启用虚拟滚动（否则 jsdom 里下拉渲染不出可点行）', () => {
    const wrapper = mountBar()
    // 未传时 Vue 把对象型 prop 归一成 null，断言「falsy」而不是 undefined
    expect(wrapper.findComponent(MultiSelect).props('virtualScrollerOptions')).toBeFalsy()

    const many = Array.from({ length: 201 }, (_, i) => ({ pokemonId: i, label: `No.${i}` }))
    const big = mountBar({ pokemonOptions: many })
    expect(big.findComponent(MultiSelect).props('virtualScrollerOptions')).toEqual({ itemSize: 36 })
    big.unmount()
  })

  it('世代选择回传 update:generation，含“全部”选项', () => {
    const wrapper = mountBar()
    const select = wrapper.findComponent(Select)

    // 钉死全部 10 项的 label↔value 配对，防 value: index 的 1-9 偏移通过测试。
    expect(select.props('options')).toEqual([
      { label: '全部世代', value: null },
      { label: '第 1 世代', value: 1 },
      { label: '第 2 世代', value: 2 },
      { label: '第 3 世代', value: 3 },
      { label: '第 4 世代', value: 4 },
      { label: '第 5 世代', value: 5 },
      { label: '第 6 世代', value: 6 },
      { label: '第 7 世代', value: 7 },
      { label: '第 8 世代', value: 8 },
      { label: '第 9 世代', value: 9 },
    ])

    select.vm.$emit('update:modelValue', 3)
    expect(lastEvent(wrapper, 'update:generation')).toEqual([3])
  })

  // ── 以下为浏览器验收发现的 option-value 缺失回归测试 ──────────────────────
  // 上方 $emit 风格用例只测 SelectButton/Select/MultiSelect → 本组件的 v-model 转发，
  // 永远绕开「选项对象 → 原始值」映射层；真实 DOM 点击才会暴露缺失 option-value 时
  // 回传整个 {label,value} 对象、默认态 aria-pressed 全 false、标签渲染为空的问题。

  it('默认态在 DOM 中可见：满速选中、世代显示「全部世代」', () => {
    const wrapper = mountBar()

    expect(findByText(natureButtons(wrapper), TIER_NEUTRAL)?.attributes('aria-pressed')).toBe('true')
    expect(findByText(natureButtons(wrapper), TIER_BOOSTED)?.attributes('aria-pressed')).toBe('false')
    expect(wrapper.find('.p-select-label').text()).toBe('全部世代')

    wrapper.unmount()
  })

  it('真实点击极速得到原始值数组，父级更新后再点满速得到去掉它的数组', async () => {
    const wrapper = mountBar()

    await findByText(natureButtons(wrapper), TIER_BOOSTED)?.trigger('click')
    // SelectButton 在当前 model 尾部追加，勾选顺序决定数组顺序
    expect(lastEvent(wrapper, 'update:natures')).toEqual([['neutral', 'boosted']])

    // 受控组件：必须模拟父级回写，否则第二次点击看到的还是旧 model
    await wrapper.setProps({ natures: ['neutral', 'boosted'] })
    await findByText(natureButtons(wrapper), TIER_NEUTRAL)?.trigger('click')
    expect(lastEvent(wrapper, 'update:natures')).toEqual([['boosted']])

    // 回归护栏：元素必须是原始字符串，绝不能是 {label,value} 选项对象
    const value = lastEvent(wrapper, 'update:natures')?.[0] as unknown[]
    expect(value.every((item) => typeof item === 'string')).toBe(true)

    wrapper.unmount()
  })

  it('只剩一档时点它不会清空铺档（allow-empty=false 的护栏）', async () => {
    const wrapper = mountBar()

    await findByText(natureButtons(wrapper), TIER_NEUTRAL)?.trigger('click')
    expect(wrapper.emitted('update:natures')).toBeUndefined()

    wrapper.unmount()
  })

  it('打开浮层真实点击「第 1 世代」回传原始值 1（option-value 回归）', async () => {
    // Select 浮层 Teleport 到 document.body，必须 attachTo 并用 document 查询。
    const wrapper = mountBar({}, { attachTo: document.body })

    await wrapper.find('.p-select').trigger('click')
    await flushPromises()

    const option = Array.from(
      document.body.querySelectorAll('.p-select-overlay [role="option"]'),
    ).find((el) => (el.textContent ?? '').trim() === '第 1 世代')
    expect(option).toBeInstanceOf(HTMLElement)

    if (option) {
      await new DOMWrapper(option).trigger('click')
      await flushPromises()
    }

    expect(lastEvent(wrapper, 'update:generation')).toEqual([1])

    wrapper.unmount()
  })

  it('多选浮层真实点选宝可梦回传 pokemonId 数字（option-value 回归）', async () => {
    const wrapper = mountBar({}, { attachTo: document.body })

    await wrapper.find('.p-multiselect').trigger('click')
    await flushPromises()

    const option = Array.from(
      document.body.querySelectorAll('.p-multiselect-overlay [role="option"]'),
    ).find((el) => (el.textContent ?? '').includes('雷吉艾勒奇'))
    expect(option).toBeInstanceOf(HTMLElement)

    if (option) {
      await new DOMWrapper(option).trigger('click')
      await flushPromises()
    }

    expect(lastEvent(wrapper, 'update:selected')).toEqual([[898]])
    // 回归护栏：选中值必须是原始数字，缺失 option-value 时这里是整个选项对象
    const value = lastEvent(wrapper, 'update:selected')?.[0] as unknown[]
    expect(value.every((item) => typeof item === 'number')).toBe(true)

    wrapper.unmount()
  })

  it('多选浮层里打字过滤只剩目标项，仍可点选', async () => {
    const wrapper = mountBar({}, { attachTo: document.body })

    await wrapper.find('.p-multiselect').trigger('click')
    await flushPromises()

    // 过滤输入框在 teleport 出去的浮层 header 里，wrapper.find 取不到
    const filter = document.body.querySelector('.p-multiselect-filter')
    expect(filter).toBeInstanceOf(HTMLInputElement)
    if (filter) {
      await new DOMWrapper(filter).setValue('化石')
      await flushPromises()
    }

    const options = Array.from(
      document.body.querySelectorAll('.p-multiselect-overlay [role="option"]'),
    )
    expect(options.map((el) => (el.textContent ?? '').trim())).toEqual(['化石翼龙（超级化石翼龙）'])

    if (options[0]) {
      await new DOMWrapper(options[0]).trigger('click')
      await flushPromises()
    }

    expect(lastEvent(wrapper, 'update:selected')).toEqual([[10042]])

    wrapper.unmount()
  })
})

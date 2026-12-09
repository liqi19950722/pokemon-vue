import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'
import Select from 'primevue/select'
import Slider from 'primevue/slider'

import SpeedConfigPopover from '@/components/speed/SpeedConfigPopover.vue'
import { useSpeedLineStore } from '@/stores/speedline'
import {
  fromCacheReport,
  markSpeedSynced as markSynced,
  seedSpeedDb as seedDb,
} from './fixtures/speedSeed'
import type { Nature } from '@/lib/speed/types'

// ResizeObserver 的 jsdom 兜底在 src/__tests__/setup.ts（Popover.vue 无条件 new）。

// 与 SpeedLineView.spec.ts 同一策略：mock 同步编排，数据走 fake-indexeddb 种子库
vi.mock('@/lib/pokeapi/sync', () => ({
  ensurePokemonSync: vi.fn<(opts?: SyncOptions) => Promise<SyncReport>>(),
  abortSync: vi.fn<() => void>(),
  SyncIncompleteError: class extends Error {
    constructor(message: string, readonly failedIds: number[]) {
      super(message)
      this.name = 'SyncIncompleteError'
    }
  },
}))

import type { SyncOptions, SyncReport } from '@/lib/pokeapi/sync'
import { ensurePokemonSync } from '@/lib/pokeapi/sync'

// 898 = 雷吉艾勒奇，种族值 200；满速 + 32 努力 = 252，是全部断言的基准
function speedOf898(): number | undefined {
  return useSpeedLineStore()
    .speedRows.filter((r) => r.entry.pokemonId === 898)
    .map((r) => r.speed)[0]
}

// 铺档时同一只可能有多行，取它当前全部档位，用来验证「只出这一行」
function speedsOf(pokemonId: number): number[] {
  return useSpeedLineStore()
    .speedRows.filter((r) => r.entry.pokemonId === pokemonId)
    .map((r) => r.speed)
}

function mountPanel(pokemonId = 898, sourceNature: Nature = 'neutral') {
  // attachTo: Select 浮层 Teleport 到 body，必须挂上去才点得到 [role="option"]
  return mount(SpeedConfigPopover, {
    props: { pokemonId, sourceNature },
    global: { plugins: [PrimeVue] },
    attachTo: document.body,
  })
}

/** 后打开的浮层追加在 body 末尾，取最后一个即当前这个 Select 的 */
function lastOverlay(): HTMLElement {
  const overlays = document.body.querySelectorAll('.p-select-overlay')
  const overlay = overlays[overlays.length - 1]
  expect(overlay, '没有打开任何 Select 浮层').toBeInstanceOf(HTMLElement)
  return overlay as HTMLElement
}

/**
 * 真点 DOM 而不是 $emit：本项目踩过的坑是缺失 option-value 时整个 {label,value}
 * 对象进 model，$emit 风格测试结构上抓不到。
 */
async function pickOption(selects: VueWrapper[], index: number, label: string): Promise<void> {
  const target = selects[index]
  expect(target).toBeDefined()
  await target?.trigger('click')
  await flushPromises()

  const option = Array.from(lastOverlay().querySelectorAll('[role="option"]')).find((el) =>
    (el.textContent ?? '').trim().includes(label),
  )
  expect(option, `浮层里找不到选项「${label}」`).toBeInstanceOf(HTMLElement)

  if (option) {
    await new DOMWrapper(option).trigger('click')
    await flushPromises()
  }
}

async function clickButton(wrapper: VueWrapper, label: string): Promise<void> {
  const button = wrapper.findAll('button').find((b) => b.text().includes(label))
  expect(button, `找不到按钮「${label}」`).toBeDefined()
  await button?.trigger('click')
  await flushPromises()
}

describe('SpeedConfigPopover', () => {
  beforeEach(async () => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.mocked(ensurePokemonSync).mockReset().mockResolvedValue(fromCacheReport)
    await seedDb()
    await markSynced()
    // 加载是视图的职责（SpeedLineView 的 onMounted），面板组件本身不拉数据，
    // 所以单挂本组件的用例要先和视图一样把 store 喂满。
    await useSpeedLineStore().ensureLoaded()
  })

  afterEach(() => {
    document.body.querySelectorAll('.p-select-overlay').forEach((el) => el.remove())
  })

  async function mounted() {
    const wrapper = mountPanel()
    await flushPromises()
    // Select 的顺序即面板从上到下的顺序：性格 / 道具 / 能力变化
    const selects = wrapper.findAllComponents(Select)
    expect(selects).toHaveLength(3)
    return { wrapper, selects }
  }

  it('头部自解释：名字、种族值与当前速度', () => {
    const wrapper = mountPanel()

    expect(wrapper.text()).toContain('雷吉艾勒奇')
    expect(wrapper.text()).toContain('种族值 200')
    expect(wrapper.text()).toContain('当前速度 252')
    expect(wrapper.text()).not.toContain('预计')
    wrapper.unmount()
  })

  it('形态标签存在时渲染 chip，缺失数据也不报错', () => {
    const wrapper = mountPanel(10042)
    expect(wrapper.text()).toContain('化石翼龙')
    expect(wrapper.text()).toContain('超级')
    wrapper.unmount()
  })

  it('未配置时控件反映默认值 32 / 无道具 / 无状态 / 0 级', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.text()).toContain('32 / 32')
    const selects = wrapper.findAllComponents(Select)
    expect(selects).toHaveLength(3)
    expect(selects[0]?.text()).toContain('跟随顶部')
    expect(selects[1]?.text()).toBe('无')
    expect(selects[2]?.text()).toContain('0 2⁄2 (100%)')
    wrapper.unmount()
  })

  it('草稿制：选围巾只改预览，确定才写回 store 并 applied', async () => {
    const { wrapper, selects } = await mounted()

    await pickOption(selects, 1, '讲究围巾')

    // 确定之前：store 没有这份配置，列表档位也没动
    expect(useSpeedLineStore().configOf(898)).toBeUndefined()
    expect(speedsOf(898)).toEqual([252])
    expect(wrapper.text()).toContain('当前速度 252')
    expect(wrapper.text()).toContain('预计 378')
    expect(wrapper.emitted('applied')).toBeUndefined()

    // 浏览器验收要靠它定位按钮：PrimeVue Button 用 inheritAttrs:false + ptmi 转发 $attrs
    expect(wrapper.find('[data-test="config-confirm"]').exists()).toBe(true)
    await clickButton(wrapper, '确定')

    expect(useSpeedLineStore().configOf(898)?.item).toBe('choice_scarf')
    expect(speedOf898()).toBe(378)
    expect(wrapper.emitted('applied')).toHaveLength(1)
    wrapper.unmount()
  })

  it('取消：草稿丢掉、store 不动', async () => {
    const { wrapper, selects } = await mounted()

    await pickOption(selects, 1, '讲究围巾')
    await clickButton(wrapper, '取消')

    expect(useSpeedLineStore().configOf(898)).toBeUndefined()
    expect(speedsOf(898)).toEqual([252])
    expect(wrapper.emitted('cancel')).toHaveLength(1)
    expect(wrapper.emitted('applied')).toBeUndefined()
    wrapper.unmount()
  })

  it('不点确定直接收起（实例卸载）也不留痕', async () => {
    const { wrapper, selects } = await mounted()

    await pickOption(selects, 2, '-5 2⁄7 (29%)')
    wrapper.unmount()

    expect(useSpeedLineStore().configOf(898)).toBeUndefined()
    expect(speedsOf(898)).toEqual([252])
  })

  it('一次确定提交多项改动：努力值 0 + 围巾 → 330', async () => {
    const { wrapper, selects } = await mounted()

    wrapper.findComponent(Slider).vm.$emit('update:modelValue', 0)
    await flushPromises()
    await pickOption(selects, 1, '讲究围巾')

    expect(wrapper.text()).toContain('0 / 32')
    expect(wrapper.text()).toContain('预计 330')

    await clickButton(wrapper, '确定')

    expect(useSpeedLineStore().configOf(898)).toMatchObject({
      evByNature: { neutral: 0 },
      item: 'choice_scarf',
    })
    expect(speedOf898()).toBe(330)
    wrapper.unmount()
  })

  it('状态勾上顺风 → 预计 504，且不误伤麻痹开关', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.find('#speedline-tailwind').setValue(true)
    await flushPromises()

    expect(wrapper.text()).toContain('预计 504')
    expect(useSpeedLineStore().configOf(898)).toBeUndefined()

    await clickButton(wrapper, '确定')

    expect(useSpeedLineStore().configOf(898)?.status).toEqual({ paralyzed: false, tailwind: true })
    expect(speedOf898()).toBe(504)
    wrapper.unmount()
  })

  it('能力变化选 −5 → 确定后整数比给出 72 而不是 71', async () => {
    const { wrapper, selects } = await mounted()

    await pickOption(selects, 2, '-5 2⁄7 (29%)')
    await clickButton(wrapper, '确定')

    expect(useSpeedLineStore().configOf(898)?.stage).toBe(-5)
    expect(typeof useSpeedLineStore().configOf(898)?.stage).toBe('number')
    expect(speedOf898()).toBe(72)
    wrapper.unmount()
  })

  it('性格选极速 → 确定后逐只覆盖生效且只出这一行', async () => {
    const { wrapper, selects } = await mounted()

    await pickOption(selects, 0, '+速度')

    expect(useSpeedLineStore().configOf(898)).toBeUndefined()
    expect(wrapper.text()).toContain('预计 277')

    await clickButton(wrapper, '确定')

    expect(useSpeedLineStore().configOf(898)?.natureOverride).toBe('boosted')
    expect(speedsOf(898)).toEqual([277])
    wrapper.unmount()
  })

  it('性格设成 0速 后选「跟随顶部」撤回覆盖，确定后回到铺档', async () => {
    const { wrapper, selects } = await mounted()
    const store = useSpeedLineStore()

    await pickOption(selects, 0, '-速度')
    await clickButton(wrapper, '确定')
    expect(store.configOf(898)?.natureOverride).toBe('hindered')

    await pickOption(selects, 0, '跟随顶部')
    expect(store.configOf(898)?.natureOverride).toBe('hindered') // 未确定，store 保持
    await clickButton(wrapper, '确定')

    expect(store.configOf(898)?.natureOverride).toBeUndefined()
    expect(speedsOf(898)).toEqual([252])
    wrapper.unmount()
  })

  it('滑块双向绑定：拖动读数即变，但 store 要等确定', async () => {
    const wrapper = mountPanel()
    await flushPromises()
    const store = useSpeedLineStore()

    wrapper.findComponent(Slider).vm.$emit('update:modelValue', 0)
    await flushPromises()

    expect(wrapper.text()).toContain('0 / 32')
    expect(wrapper.text()).toContain('预计 220')
    expect(store.configOf(898)).toBeUndefined()

    await clickButton(wrapper, '确定')

    expect(store.configOf(898)?.evByNature.neutral).toBe(0)
    expect(speedOf898()).toBe(220)
    // 10042 仍是默认 32 努力 → 202
    expect(speedsOf(10042)[0]).toBe(202)
    wrapper.unmount()
  })

  it('sourceNature=hindered：未设置显示档位默认 0，不动滑块确定则不写键', async () => {
    const store = useSpeedLineStore()
    store.natures = ['neutral', 'hindered']
    const wrapper = mountPanel(898, 'hindered')
    await flushPromises()

    expect(wrapper.text()).toContain('0 / 32')

    await clickButton(wrapper, '确定')

    expect(store.configOf(898)?.evByNature).toEqual({})
    expect(
      store
        .speedRows.filter((r) => r.entry.pokemonId === 898)
        .map((r) => `${r.nature}:${r.speed}`),
    ).toEqual(['neutral:252', 'hindered:198'])
    wrapper.unmount()
  })

  it('每档独立：0速面板拖到 16，确定后只动 0速行', async () => {
    const store = useSpeedLineStore()
    store.natures = ['neutral', 'hindered']
    const wrapper = mountPanel(898, 'hindered')
    await flushPromises()

    wrapper.findComponent(Slider).vm.$emit('update:modelValue', 16)
    await flushPromises()
    expect(wrapper.text()).toContain('16 / 32')

    await clickButton(wrapper, '确定')

    expect(store.configOf(898)?.evByNature).toEqual({ hindered: 16 })
    expect(
      store
        .speedRows.filter((r) => r.entry.pokemonId === 898)
        .map((r) => `${r.nature}:${r.ev}:${r.speed}`),
    ).toEqual(['neutral:32:252', 'hindered:16:212'])
    wrapper.unmount()
  })

  it('恢复默认只复位草稿，仍需确定', async () => {
    const { wrapper, selects } = await mounted()
    const store = useSpeedLineStore()

    await pickOption(selects, 1, '黑色铁球')
    await clickButton(wrapper, '确定')
    expect(speedOf898()).toBe(126)

    await pickOption(selects, 1, '讲究围巾')
    await clickButton(wrapper, '恢复默认')

    // 已确定的是黑色铁球（126），草稿复位成默认 → 相对当前是 252，所以预览仍然出现
    expect(wrapper.text()).toContain('预计 252')
    await clickButton(wrapper, '确定')

    expect(store.configOf(898)?.item).toBe('none')
    expect(speedOf898()).toBe(252)
    wrapper.unmount()
  })

  it('面板实例复用（切换 pokemonId）时草稿重新初始化，不串台', async () => {
    const { wrapper, selects } = await mounted()

    await pickOption(selects, 1, '讲究围巾')
    expect(wrapper.text()).toContain('预计 378')

    await wrapper.setProps({ pokemonId: 10042 })
    await flushPromises()

    expect(wrapper.text()).toContain('化石翼龙')
    expect(wrapper.text()).toContain('32 / 32')
    expect(wrapper.text()).not.toContain('预计')

    await wrapper.setProps({ pokemonId: 898 })
    await flushPromises()
    expect(wrapper.text()).not.toContain('预计')

    wrapper.unmount()
  })

  it('面板只改被点开的这只，其余行不受影响', async () => {
    const { wrapper, selects } = await mounted()
    const store = useSpeedLineStore()
    const before = store.speedRows.map((r) => r.speed)

    await pickOption(selects, 1, '讲究围巾')
    await clickButton(wrapper, '确定')

    const after = store.speedRows.filter((r) => r.entry.pokemonId !== 898).map((r) => r.speed)
    expect(after).toEqual(before.filter((speed) => speed !== 252))
    wrapper.unmount()
  })

  it('能力变化浮层打开时把选中档滚到容器中央', async () => {
    const { wrapper, selects } = await mounted()

    await selects[2]?.trigger('click')
    await flushPromises()

    const overlay = lastOverlay()
    const container = overlay.querySelector<HTMLElement>('.p-select-list-container')
    const selected = container?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')
    expect(container, '浮层里没有 .p-select-list-container').toBeInstanceOf(HTMLElement)
    expect(selected, '选中项没有 aria-selected，选择器会失效').toBeInstanceOf(HTMLElement)
    if (!container || !selected) return

    // jsdom 无布局：容器看成 top 100 / 高 300，选中项看成 top 440 / 高 24，
    // 已有滚动量 50 → 目标 scrollTop = 50 + (452 - 250) = 252
    container.getBoundingClientRect = () => ({ top: 100, height: 300 }) as DOMRect
    selected.getBoundingClientRect = () => ({ top: 440, height: 24 }) as DOMRect
    const writes: number[] = []
    let scroll = 50
    Object.defineProperty(container, 'scrollTop', {
      configurable: true,
      get: () => scroll,
      set: (value: number) => {
        writes.push(value)
        scroll = value
      },
    })

    // show 挂在浮层 Transition 的 after-enter 上，而 jsdom 的 rAF 时钟压根不推进（实测回调
    // 永不执行）→ after-enter 不会触发。所以把 rAF 同步化后从事件入口驱动处理器：上面真实
    // 点开已经证明选择器对得上 PrimeVue 渲染出的结构，这里钉的只是偏移量算术。
    const originalRaf = globalThis.requestAnimationFrame
    globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => {
      cb(0)
      return 1
    }
    selects[2]?.vm.$emit('show')
    await flushPromises()
    globalThis.requestAnimationFrame = originalRaf

    expect(writes).toEqual([252])
    wrapper.unmount()
  })
})

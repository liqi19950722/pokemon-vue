import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'

import SpeedLineView from '@/views/national/SpeedLineView.vue'
import { db } from '@/db/schema'
import { useSpeedLineStore } from '@/stores/speedline'
import { seedSpeedDb as seedDb } from './fixtures/speedSeed'

// 速度线视图已是纯读本地库（网络语义整体挪到同步页 SyncView），
// 列表数据走 fake-indexeddb 种子库；同步编排由 sync.spec / sync.store.spec 覆盖。

// VirtualScroller 在 jsdom 中容器高度为 0、不会渲染任何行，所以用透传 stub 渲染全部
// items——这测的是我们的装配逻辑，不是虚拟化库本身。行 key 用 rowKey：铺档后同一只宝可梦
// 会出现多行，用 pokemonId 当 key 会触发 Vue 重复键告警并错用组件实例。
//
// stub 按组件名匹配，会把控制栏 MultiSelect 内部那个 VirtualScroller 一起换掉
// （multiselect/index.mjs:1451 无论是否虚拟化都渲染 VirtualScroller，靠 disabled 走
// content 插槽），所以这里必须同时实现 content 与 item 两个插槽，否则下拉里一个
// 可点的 [role="option"] 都没有。
const passthroughScroller = {
  name: 'VirtualScroller',
  props: { items: { type: Array, default: () => [] } },
  template: `
    <div class="scroller-stub">
      <slot
        name="content"
        :items="items"
        :getItemOptions="(index) => ({ index, item: items[index] })"
      >
        <div v-for="(item, index) in items" :key="item.key ?? index">
          <slot name="item" :item="item" :options="{ index }" />
        </div>
      </slot>
    </div>
  `,
}

// 允许外部传入 pinia：需要直接操纵 store 状态的用例必须和视图共享同一个实例。
// attachTo needed：MultiSelect / Popover 的浮层 Teleport 到 body，测试要点真实 option。
// RouterLink stub 成裸 <a>：视图没挂 router，引导卡的 href 断言也更好写。
const mountView = (pinia = createPinia(), options = {}) =>
  mount(SpeedLineView, {
    global: {
      plugins: [PrimeVue, pinia],
      stubs: {
        VirtualScroller: passthroughScroller,
        RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
      },
    },
    ...options,
  })

// Popover 的 onEnter（里面才绑定 Esc 的 document keydown）走 Vue Transition 的 nextFrame，
// 落在 requestAnimationFrame 上；jsdom 一帧约 16ms，单靠 flushPromises 推不到那里。
const settle = async (): Promise<void> => {
  await flushPromises()
  await new Promise((resolve) => setTimeout(resolve, 25))
  await flushPromises()
}

beforeEach(async () => {
  localStorage.clear()
  setActivePinia(createPinia())
  await seedDb()
})

describe('SpeedLineView', () => {
  afterEach(() => {
    // 浮层 Teleport 到 body，用例结束后兜底清理，避免泄漏进后续对 document.body 的查询
    document.body
      .querySelectorAll('.p-select-overlay, .p-multiselect-overlay, .p-popover')
      .forEach((el) => el.remove())
  })

  it('加载完成后按最终速度降序展示档位与徽章（默认只铺满速）', async () => {
    const wrapper = mountView()
    await flushPromises()

    expect(wrapper.text()).toContain('速度线')
    const tiers = wrapper.findAll('[data-test="tier-value"]').map((n) => n.text())
    expect(tiers).toEqual(['252', '202', '132', '97'])
    expect(wrapper.text()).toContain('雷吉艾勒奇')
    // rev5：mega 行以显示名呈现（不再单挂「超级」chip）
    expect(wrapper.text()).toContain('超级化石翼龙')
    expect(wrapper.text()).toContain('32')
  })

  it('真实点选极速后每只出现两行，档位重排（option-value 端到端回归）', async () => {
    const wrapper = mountView()
    await flushPromises()

    expect(wrapper.get('[data-test="tier-value"]').text()).toBe('252')

    // 必须点真实 DOM 按钮：$emit 风格用例绕开「选项对象→原始值」映射，
    // 缺失 option-value 时 store.natures 会被写成 {label,value} 对象，
    // 性格分支都不命中而静默落到中性值（浏览器验收实测）。
    const boosted = wrapper.findAll('.p-togglebutton').find((b) => b.text() === '极速')
    expect(boosted).toBeDefined()
    await boosted?.trigger('click')
    await flushPromises()

    // 满速 + 极速两档铺开：每只各出一行
    expect(wrapper.findAll('[data-test="tier-value"]')).toHaveLength(8)
    expect(wrapper.get('[data-test="tier-value"]').text()).toBe('277')
    const badges = wrapper.findAll('[data-test="badge"]').map((b) => b.text())
    expect(badges).toContain('32+')
    expect(badges).toContain('32')
  })

  it('点掉满速只留 0速后，整页按 0速档位重算', async () => {
    const wrapper = mountView()
    await flushPromises()

    const hindered = wrapper.findAll('.p-togglebutton').find((b) => b.text() === '0速')
    await hindered?.trigger('click')
    // 现在 model 是 ['neutral','hindered']，再点掉满速只剩 0速
    const neutral = wrapper.findAll('.p-togglebutton').find((b) => b.text() === '满速')
    await neutral?.trigger('click')
    await flushPromises()

    // 顶档 base 200：0速行钉死 0 努力 → floor((200+20)*0.9) = 198
    expect(wrapper.get('[data-test="tier-value"]').text()).toBe('198')
    expect(wrapper.findAll('[data-test="badge"]').map((b) => b.text())).toContain('0-')
  })

  it('多选浮层勾选宝可梦后，列表只保留这只', async () => {
    const wrapper = mountView(createPinia(), { attachTo: document.body })
    await flushPromises()
    expect(wrapper.findAll('[data-test="tier-value"]')).toHaveLength(4)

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

    const tiers = wrapper.findAll('[data-test="tier-value"]').map((n) => n.text())
    expect(tiers).toEqual(['252'])

    wrapper.unmount()
  })

  it('选中不在数据里的宝可梦时显示空状态与清除筛选', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mountView(pinia)
    await flushPromises()

    useSpeedLineStore().selected = [12345]
    await flushPromises()

    expect(wrapper.findAll('[data-test="tier-value"]')).toHaveLength(0)
    expect(wrapper.text()).toContain('没有匹配的宝可梦')
    expect(wrapper.text()).toContain('清除筛选')
  })

  it('空库渲染去同步页的引导卡，链接指向 /sync', async () => {
    await db.pokemon.clear()
    const wrapper = mountView()

    // 真实 Dexie 读要落宏任务，flushPromises 推不满
    await vi.waitFor(() => expect(wrapper.text()).toContain('本地还没有数据'))
    expect(wrapper.find('[data-test="sync-guide"]').exists()).toBe(true)
    expect(wrapper.get('[data-test="sync-guide"] a').attributes('href')).toBe('/sync')
    expect(wrapper.findAll('[data-test="tier-value"]')).toHaveLength(0)
  })

  it('ready 且 0 行但有筛选时仍走「没有匹配的宝可梦」分支', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mountView(pinia)
    await flushPromises()
    const store = useSpeedLineStore()

    store.entries = []
    store.selected = [898]
    await flushPromises()

    expect(wrapper.text()).toContain('没有匹配的宝可梦')
    expect(wrapper.text()).toContain('清除筛选')
    expect(wrapper.text()).not.toContain('速度数据为空')
    expect(wrapper.text()).not.toContain('重新拉取')
  })

  it('点行尾徽章弹出面板，头部写着这只的名字', async () => {
    const wrapper = mountView(createPinia(), { attachTo: document.body })
    await flushPromises()

    const badge = wrapper.find('[data-badge-for="898"]')
    expect(badge.exists()).toBe(true)
    await badge.trigger('click')
    await flushPromises()

    const panel = document.body.querySelector('.p-popover')
    expect(panel).toBeInstanceOf(HTMLElement)
    expect(panel?.textContent).toContain('雷吉艾勒奇')
    expect(panel?.textContent).toContain('当前速度 252')

    wrapper.unmount()
  })

  it('面板里选讲究围巾：确定前列表不动，确定后才升到 378 并收起', async () => {
    const wrapper = mountView(createPinia(), { attachTo: document.body })
    await flushPromises()

    await wrapper.find('[data-badge-for="898"]').trigger('click')
    await settle()

    // 面板内第一个 Select 是性格，第二个是道具；先点开道具再点它的浮层选项
    const itemSelect = document.body.querySelectorAll('.p-popover .p-select')
    expect(itemSelect).toHaveLength(3)
    await new DOMWrapper(itemSelect[1] as Element).trigger('click')
    await flushPromises()

    const overlays = document.body.querySelectorAll('.p-select-overlay')
    const overlay = overlays[overlays.length - 1]
    const option = Array.from(overlay?.querySelectorAll('[role="option"]') ?? []).find((el) =>
      (el.textContent ?? '').includes('讲究围巾'),
    )
    expect(option).toBeInstanceOf(HTMLElement)
    if (option) {
      await new DOMWrapper(option).trigger('click')
      await flushPromises()
    }

    // 草稿制：改动只进面板，档位仍是 252，面板也还开着（头部给出预计）
    expect(wrapper.findAll('[data-test="tier-value"]')[0]?.text()).toBe('252')
    expect(document.body.querySelector('.p-popover')?.textContent).toContain('预计 378')

    const confirm = document.body.querySelector('.p-popover [data-test="config-confirm"]')
    expect(confirm, '确定按钮没拿到 data-test').toBeInstanceOf(HTMLElement)
    if (confirm) {
      await new DOMWrapper(confirm).trigger('click')
      await settle()
    }

    expect(wrapper.findAll('[data-test="tier-value"]')[0]?.text()).toBe('378')
    // 确定即收起：重排后锚点会漂到别的行，常驻面板等于把编辑对象换成了另一只
    expect(document.body.querySelector('.p-popover')).toBeNull()

    wrapper.unmount()
  })

  it('面板收起后清空编辑对象，再点别只不会串台', async () => {
    const wrapper = mountView(createPinia(), { attachTo: document.body })
    await flushPromises()

    await wrapper.find('[data-badge-for="898"]').trigger('click')
    await settle()
    expect(document.body.querySelector('.p-popover')).toBeInstanceOf(HTMLElement)

    // 收起走 dismissable 的外部点击（Popover 在 document 上绑 click，jsdom 可复现）。
    // Esc 那条路径挂在 onEnter 末尾的 bindDocumentKeyDownListener，jsdom 里这个监听压根
    // 没注册（实测：外部点击能关、document 级 keydown 无效）。closeOnEscape 是库自身行为，
    // 由浏览器验收覆盖；这里钉的是自己写的 @hide → editingId = null。
    document.body.click()
    await settle()

    expect(document.body.querySelector('.p-popover')).toBeNull()

    // editingId 没清掉的话，SpeedConfigPopover 的 v-if 还指着上一只，头部会写错名字
    await wrapper.find('[data-badge-for="10042"]').trigger('click')
    await settle()
    const reopened = document.body.querySelector('.p-popover')
    expect(reopened).toBeInstanceOf(HTMLElement)
    expect(reopened?.textContent).toContain('化石翼龙')
    expect(reopened?.textContent).not.toContain('雷吉艾勒奇')

    wrapper.unmount()
  })

  it('点取消只收起面板，草稿不落地', async () => {
    const wrapper = mountView(createPinia(), { attachTo: document.body })
    await flushPromises()

    await wrapper.find('[data-badge-for="898"]').trigger('click')
    await settle()
    await new DOMWrapper(document.body.querySelectorAll('.p-popover .p-select')[0] as Element).trigger('click')
    await flushPromises()
    const boosted = Array.from(document.body.querySelectorAll('.p-select-overlay [role="option"]')).find((el) =>
      (el.textContent ?? '').includes('+速度'),
    )
    if (boosted) {
      await new DOMWrapper(boosted).trigger('click')
      await flushPromises()
    }
    expect(document.body.querySelector('.p-popover')?.textContent).toContain('预计 277')

    const cancel = Array.from(document.body.querySelectorAll('.p-popover button')).find((b) =>
      (b.textContent ?? '').includes('取消'),
    )
    expect(cancel, '找不到取消按钮').toBeInstanceOf(HTMLElement)
    if (cancel) {
      await new DOMWrapper(cancel).trigger('click')
      await settle()
    }

    expect(document.body.querySelector('.p-popover')).toBeNull()
    expect(wrapper.findAll('[data-test="tier-value"]')[0]?.text()).toBe('252')
    expect(wrapper.findAll('[data-test="badge"]')).toHaveLength(5)

    wrapper.unmount()
  })

  it('仅世代筛选命空时也算有筛选（不误报数据源异常）', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mountView(pinia)
    await flushPromises()
    const store = useSpeedLineStore()

    store.generation = 5 // 种子库里没有第 5 世代
    await flushPromises()

    expect(wrapper.text()).toContain('没有匹配的宝可梦')
    expect(wrapper.text()).not.toContain('速度数据为空')
  })
})

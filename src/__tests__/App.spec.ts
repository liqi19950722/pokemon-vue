import { describe, expect, it, vi } from 'vitest'

import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import ConfirmationService from 'primevue/confirmationservice'
import ToastService from 'primevue/toastservice'
import App from '@/App.vue'
import router from '@/router'

describe('App', () => {
  it('renders top nav with skill stats link', async () => {
    const wrapper = mount(App, {
      global: { plugins: [router, PrimeVue, ConfirmationService, ToastService] },
    })
    await router.push('/skill-stats')
    await router.isReady()
    expect(wrapper.text()).toContain('运气台账')
    expect(wrapper.find('h2').text()).toBe('运气台账')
    // router 是模块级单例：卸载并留在 skill-stats，别给后面的用例埋顺序依赖。
    wrapper.unmount()
  })

  it('nav links to speed line page', async () => {
    localStorage.clear()
    setActivePinia(createPinia())

    const wrapper = mount(App, {
      global: { plugins: [router, PrimeVue, ConfirmationService, ToastService, createPinia()] },
    })
    await router.push('/speed-line')
    await router.isReady()
    // 速度线纯读本地库：jsdom 全新空库 → 渲染去同步页的引导（Dexie 读走宏任务）
    await vi.waitFor(() => expect(wrapper.text()).toContain('本地还没有数据'))

    expect(wrapper.text()).toContain('速度线')
    // 光看「速度线」文案，导航项就能满足；断言视图自己的 h2 与引导卡才证明
    // 路由真的渲染了 SpeedLineView（写法对齐上面 skill-stats 用例的 h2 断言）。
    expect(wrapper.find('h2').text()).toBe('速度线')
    expect(wrapper.find('[data-test="sync-guide"]').exists()).toBe(true)
    // 折叠导航：品牌 + 运气台账 + 全国栏目名（选中展开）+ 子链 2 + 冠军栏目名（收起）+ 数据同步
    expect(wrapper.findAll('nav a')).toHaveLength(7)
    expect(wrapper.text()).toContain('宝可梦冠军')
    // 未选中栏目收起：冠军子链不渲染
    expect(wrapper.text()).not.toContain('道具列表')

    wrapper.unmount()
    await router.replace('/skill-stats')
  })

  it('champions box route expands champions group and collapses national group', async () => {
    localStorage.clear()
    setActivePinia(createPinia())

    const wrapper = mount(App, {
      global: { plugins: [router, PrimeVue, ConfirmationService, ToastService, createPinia()] },
    })
    await router.push('/champions/box')
    await router.isReady()
    await vi.waitFor(() => expect(wrapper.text()).toContain('本地还没有数据'))

    expect(wrapper.find('h2').text()).toBe('宝可梦冠军盒子')
    // 品牌 + 运气台账 + 全国栏目名（收起）+ 冠军栏目名 + 子链 5 + 数据同步
    expect(wrapper.findAll('nav a')).toHaveLength(10)
    expect(wrapper.text()).toContain('宝可梦盒子')
    // 全国组收起：其子链不渲染（「速度线」仅冠军组也有，改断言全国链接文案「图鉴」出现次数）
    const links = wrapper.find('[data-test="nav-group-links"]')
    expect(links.exists()).toBe(true)
    const expanded = wrapper.findAll('[data-test="nav-group"]')
    expect(expanded[0]!.text()).not.toContain('速度线')
    expect(expanded[1]!.text()).toContain('宝可梦盒子')

    wrapper.unmount()
    await router.replace('/skill-stats')
  })
})

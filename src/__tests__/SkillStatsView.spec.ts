import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import PrimeVue from 'primevue/config'
import AutoComplete from 'primevue/autocomplete'
import Dialog from 'primevue/dialog'

import { db, type MoveRow } from '@/db/schema'
import { summarizeLuck } from '@/lib/luck/summary'
import SkillStatsView from '@/views/national/SkillStatsView.vue'

// 捕获 ConfirmPopup 的 require 参数，测试里手动 accept，绕开 portal 渲染
const confirmCapture = vi.hoisted(() => ({
  last: null as null | { message: string; accept?: () => void },
}))
vi.mock('primevue/useconfirm', () => ({
  useConfirm: () => ({
    require: (opts: { message: string; accept?: () => void }) => {
      confirmCapture.last = opts
    },
  }),
}))

const move = (over: Partial<MoveRow> & { id: number; identifier: string }): MoveRow => ({
  nameZh: null,
  typeId: null,
  damageClass: null,
  power: null,
  pp: null,
  accuracy: null,
  priority: null,
  generation: null,
  target: null,
  zhSyncedAt: null,
  ...over,
})

const mountView = () =>
  mount(SkillStatsView, {
    global: { plugins: [PrimeVue], stubs: { ConfirmPopup: true, Dialog: true } },
  })

const statusCounts = () => JSON.parse(localStorage.getItem('luck-status-counts') ?? '{}')

// VueWrapper 默认 vm 类型不含可调用 $emit：字符串选择器 + 窄接口断言收敛
function emitInputNumber(
  wrapper: ReturnType<typeof mountView>,
  dataTest: string,
  value: number | null,
) {
  const comp = wrapper.findComponent(`[data-test="${dataTest}"]`) as unknown as {
    vm: { $emit: (event: string, value: number | null) => void }
  }
  comp.vm.$emit('update:modelValue', value)
}
const savedRecords = () => JSON.parse(localStorage.getItem('skill-hit-stats') ?? '[]')

beforeEach(async () => {
  localStorage.clear()
  confirmCapture.last = null
  await db.moves.clear()
  await db.moves.bulkPut([
    move({ id: 85, identifier: 'thunderbolt', nameZh: '十万伏特' }),
    move({ id: 1, identifier: 'pound' }),
  ])
})

describe('SkillStatsView', () => {
  it('标题为「运气台账」', () => {
    const wrapper = mountView()
    expect(wrapper.find('h2').text()).toBe('运气台账')
    wrapper.unmount()
  })

  it('技能下拉来自本地 moves 表：只显示名字，nameZh 优先、identifier 可读化回退', async () => {
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findComponent(AutoComplete).exists()).toBe(true))
    // 等 moves 缓存加载完（complete 过滤依赖它）；条件里必须 expect 抛错才会重试
    await vi.waitFor(() => {
      wrapper.findComponent(AutoComplete).vm.$emit('complete', { query: '十万' })
      expect(wrapper.findComponent(AutoComplete).props('suggestions')).toEqual(['十万伏特'])
    })

    wrapper.findComponent(AutoComplete).vm.$emit('complete', { query: 'POU' })
    await nextTick()
    expect(wrapper.findComponent(AutoComplete).props('suggestions')).toEqual(['pound'])
    wrapper.unmount()
  })

  it('输入名字提交即建档，命中/未命中按钮与空名单校验照旧', async () => {
    const wrapper = mountView()
    await wrapper.find('form input').setValue('十万伏特')
    await wrapper.find('form').trigger('submit')

    const rows = wrapper.findAll('tbody tr')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.text()).toContain('--')

    const buttons = rows[0]!.findAll('button')
    const hitBtn = buttons.find((b) => b.text() === '命中')!
    const missBtn = buttons.find((b) => b.text() === '未命中')!
    await hitBtn.trigger('click')
    await hitBtn.trigger('click')
    await missBtn.trigger('click')
    expect(wrapper.findAll('tbody tr')[0]!.text()).toContain('66.7%')
    expect(savedRecords()[0]).toMatchObject({ name: '十万伏特', hits: 2, casts: 3 })

    await wrapper.find('form input').setValue('  ')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.text()).toContain('请输入技能名字')
    wrapper.unmount()
  })

  it('命中/施放次数可直接改单元格，命中率与存储联动', async () => {
    localStorage.setItem(
      'skill-hit-stats',
      JSON.stringify([{ id: 1, name: '十万伏特', hits: 2, casts: 8 }]),
    )
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(1))
    expect(wrapper.findAll('tbody tr')[0]!.text()).toContain('25.0%')

    emitInputNumber(wrapper, 'casts-input', 10)
    await nextTick()
    expect(wrapper.findAll('tbody tr')[0]!.text()).toContain('20.0%')
    expect(savedRecords()[0]).toMatchObject({ hits: 2, casts: 10 })

    const remounted = mountView()
    await nextTick()
    expect(remounted.findAll('tbody tr')[0]!.text()).toContain('20.0%')
    remounted.unmount()

    emitInputNumber(wrapper, 'hits-input', null)
    await nextTick()
    expect(savedRecords()[0]).toMatchObject({ hits: 0 })
    wrapper.unmount()
  })

  it('异常状态：+1 累加、单元格直改、负数兜底为 0，并重挂载恢复', async () => {
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.find('[data-test="status-section"]').exists()).toBe(true))

    await wrapper.find('[data-test="bump-paralysis"]').trigger('click')
    await wrapper.find('[data-test="bump-paralysis"]').trigger('click')
    expect(statusCounts().paralysis).toBe(2)

    emitInputNumber(wrapper, 'status-input-burn', 5)
    await nextTick()
    expect(statusCounts().burn).toBe(5)

    emitInputNumber(wrapper, 'status-input-sleep', -3)
    await nextTick()
    expect(statusCounts().sleep).toBe(0)

    const remounted = mountView()
    await nextTick()
    const row = remounted.find('[data-test="status-row-burn"]')
    expect(row.find('input').element.value).toBe('5')
    wrapper.unmount()
    remounted.unmount()
  })

  it('分模块清空只清各自：技能清空保留异常计数，反之亦然', async () => {
    localStorage.setItem(
      'skill-hit-stats',
      JSON.stringify([{ id: 1, name: '十万伏特', hits: 1, casts: 1 }]),
    )
    localStorage.setItem('luck-status-counts', JSON.stringify({ paralysis: 3 }))
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(1))

    await wrapper.find('[data-test="clear-skills-btn"]').trigger('click')
    expect(confirmCapture.last!.message).toContain('清空全部技能记录')
    confirmCapture.last!.accept!()
    await nextTick()
    expect(savedRecords()).toEqual([])
    expect(statusCounts().paralysis).toBe(3)

    await wrapper.find('[data-test="clear-status-btn"]').trigger('click')
    confirmCapture.last!.accept!()
    await nextTick()
    expect(statusCounts().paralysis).toBe(0)
    wrapper.unmount()
  })

  it('全部清空同时清两个存储；无数据时按钮禁用', async () => {
    const empty = mountView()
    await vi.waitFor(() => expect(empty.find('[data-test="status-section"]').exists()).toBe(true))
    expect(empty.find('[data-test="clear-all-btn"]').attributes('disabled')).toBeDefined()
    empty.unmount()

    localStorage.setItem(
      'skill-hit-stats',
      JSON.stringify([{ id: 1, name: '十万伏特', hits: 1, casts: 1 }]),
    )
    const wrapper = mountView()
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(1))

    await wrapper.find('[data-test="clear-all-btn"]').trigger('click')
    expect(confirmCapture.last!.message).toContain('清空技能记录与异常次数')
    confirmCapture.last!.accept!()
    await nextTick()
    expect(savedRecords()).toEqual([])
    expect(statusCounts().paralysis ?? 0).toBe(0)
    wrapper.unmount()
  })

  it('「看总结」打开总结弹窗', async () => {
    const wrapper = mountView()
    expect(wrapper.findComponent(Dialog).props('visible')).toBe(false)
    await wrapper.find('[data-test="summary-btn"]').trigger('click')
    expect(wrapper.findComponent(Dialog).props('visible')).toBe(true)
    wrapper.unmount()
  })
})

describe('summarizeLuck', () => {
  it('无施放数据：rateText 为 -- 且无判定', () => {
    const s = summarizeLuck([{ hits: 0, casts: 0 }], [2, 0, 0, 0, 0])
    expect(s).toMatchObject({ totalCasts: 0, rateText: '--', rateValue: -1, statusTotal: 2, verdict: null })
  })

  it('按总体命中率分档：脸黑/正常/手欧', () => {
    expect(summarizeLuck([{ hits: 1, casts: 10 }], []).verdict?.label).toBe('脸黑')
    expect(summarizeLuck([{ hits: 5, casts: 10 }], []).verdict?.label).toBe('正常')
    expect(summarizeLuck([{ hits: 8, casts: 10 }], []).verdict?.label).toBe('手欧')
    expect(summarizeLuck([{ hits: 3, casts: 10 }], []).rateText).toBe('30.0%')
  })
})

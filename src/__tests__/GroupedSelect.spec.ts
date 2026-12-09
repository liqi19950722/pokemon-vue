import { afterEach, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import PrimeVue from 'primevue/config'
import Select from 'primevue/select'

import type { NatureRow } from '@/db/schema'
import GroupedSelect from '@/components/common/GroupedSelect.vue'
import { groupNatures } from '@/lib/champions/natures'

function nature(
  id: number,
  nameZh: string,
  increasedStat: NatureRow['increasedStat'],
  decreasedStat: NatureRow['decreasedStat'],
): NatureRow {
  return { id, identifier: nameZh, nameZh, increasedStat, decreasedStat, syncedAt: 0 }
}

// 攻击组(孤僻/固执)、防御组(大胆)、速度组(胆小)、无修正组(勤奋)
const groups = groupNatures([
  nature(1, '勤奋', null, null),
  nature(2, '大胆', 'defense', 'attack'),
  nature(3, '胆小', 'speed', 'attack'),
  nature(4, '孤僻', 'attack', 'defense'),
  nature(5, '固执', 'attack', 'speed'),
])

function mountSelect(modelValue = 3) {
  return mount(GroupedSelect, {
    props: { modelValue, groups },
    global: { plugins: [PrimeVue] },
  })
}

// 遮罩 Teleport 到 document.body，卸载后残留会串用例
let live: VueWrapper | null = null
afterEach(() => {
  live?.unmount()
  live = null
  document.body.innerHTML = ''
})

describe('GroupedSelect', () => {
  it('选中值按 tone 着色渲染 segments（不依赖下拉展开）', () => {
    const w = mountSelect()
    live = w
    expect(w.find('.p-select-label').text()).toBe('胆小 · 速度+ 攻击−')
    expect(w.get('.p-select-label .text-pk-red').text()).toBe('速度+')
    expect(w.get('.p-select-label .text-sp-blue-deep').text()).toBe('攻击−')
  })

  it('展开后按增加属性分组显示组头，组间有横线、首组没有', async () => {
    const w = mountSelect()
    live = w
    await w.find('.p-select').trigger('click')
    await nextTick()

    const headers = [...document.querySelectorAll('.p-select-option-group')]
    expect(headers.map((h) => h.textContent)).toEqual(['攻击', '防御', '速度', '无修正'])
    expect(headers[0]!.querySelector('span')!.className).not.toContain('border-t')
    expect(headers[1]!.querySelector('span')!.className).toContain('border-t')
  })

  it('选项内加成红、减益蓝，中性项不着色', async () => {
    const w = mountSelect()
    live = w
    await w.find('.p-select').trigger('click')
    await nextTick()

    const options = [...document.querySelectorAll('.p-select-option')]
    const timid = options.find((o) => o.textContent?.includes('胆小'))!
    expect(timid.querySelector('.text-pk-red')?.textContent).toBe(' 速度+')
    expect(timid.querySelector('.text-sp-blue-deep')?.textContent).toBe(' 攻击−')
    const hardy = options.find((o) => o.textContent?.includes('勤奋'))!
    expect(hardy.querySelector('.text-pk-red')).toBeNull()
    expect(hardy.querySelector('.text-sp-blue-deep')).toBeNull()
  })

  it('update:modelValue 从内层 Select 透传，attrs 落到根节点', () => {
    const w = mount(GroupedSelect, {
      props: { modelValue: 1, groups },
      attrs: { 'data-test': 'nature-select' },
      global: { plugins: [PrimeVue] },
    })
    live = w
    expect(w.find('[data-test="nature-select"]').exists()).toBe(true)
    w.findComponent(Select).vm.$emit('update:modelValue', 5)
    expect((w.emitted('update:modelValue') || [])[0]).toEqual([5])
  })
})

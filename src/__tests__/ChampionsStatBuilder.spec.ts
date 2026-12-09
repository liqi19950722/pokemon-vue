import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import PrimeVue from 'primevue/config'

import type { NatureRow, StatKey } from '@/db/schema'
import { zeroSp } from '@/lib/champions/stats'
import ChampionsStatBuilder from '@/components/champions/ChampionsStatBuilder.vue'

function nature(
  id: number,
  nameZh: string,
  increasedStat: NatureRow['increasedStat'],
  decreasedStat: NatureRow['decreasedStat'],
): NatureRow {
  return { id, identifier: nameZh, nameZh, increasedStat, decreasedStat, syncedAt: 0 }
}

// 与 fixtures 同步结果同形：勤奋中性 / 大胆防+攻− / 胆小速+攻−
const natures = [
  nature(1, '勤奋', null, null),
  nature(2, '大胆', 'defense', 'attack'),
  nature(3, '胆小', 'speed', 'attack'),
]

// 烈咬陆鲨式锚定数据：speed 102 → 32SP 胆小 169；attack 102 → 0SP 胆小 109
const stats: Record<StatKey, number> = {
  hp: 108,
  attack: 102,
  defense: 95,
  'special-attack': 80,
  'special-defense': 85,
  speed: 102,
}

function mountBuilder(pokemonId = 1) {
  return mount(ChampionsStatBuilder, {
    props: { pokemonId, stats, natures },
    global: { plugins: [PrimeVue] },
  })
}

type Wrapper = ReturnType<typeof mountBuilder>

function finalOf(wrapper: Wrapper, key: StatKey): string {
  return wrapper.find(`[data-test="sp-final-${key}"]`).text()
}

function spentOf(wrapper: Wrapper): string {
  return wrapper.find('[data-test="sp-spent"]').text()
}

// findComponent 选择器版返回 WrapperLike，泛型标注出发 $emit 的子组件实例面
interface EmitsModelValue {
  $emit(event: 'update:modelValue', value: number): void
}

async function setInput(wrapper: Wrapper, key: StatKey, value: number) {
  wrapper
    .findComponent<EmitsModelValue>(`[data-test="sp-input-${key}"]`)
    .vm.$emit('update:modelValue', value)
  await nextTick()
}

async function setNature(wrapper: Wrapper, id: number) {
  wrapper.findComponent<EmitsModelValue>('[data-test="sp-nature-select"]').vm.$emit('update:modelValue', id)
  await nextTick()
}

describe('ChampionsStatBuilder', () => {
  it('默认中性性格：实际值=种族值+20+SP（HP+75），已投 0，数字不着色', () => {
    const w = mountBuilder()
    expect(spentOf(w)).toBe('0')
    expect(finalOf(w, 'speed')).toBe('122')
    expect(finalOf(w, 'hp')).toBe('183')
    // 无修正：黑色，且不再有 ×1.1/×0.9 徽标
    expect(w.find('[data-test="sp-final-speed"] b').classes()).toContain('text-pk-ink')
    expect(finalOf(w, 'speed')).not.toContain('×')
    // 计数器位于总和行「加点」列（用户手调布局，测试随现状）
    expect(w.find('[data-test="sp-spent"]').exists()).toBe(true)
    // 清零按钮初始禁用
    expect(w.find('[data-test="sp-clear-speed"]').attributes('disabled')).toBeDefined()
  })

  it('» 一次投满（≤32），« 一次清零，计数按已投累加', async () => {
    const w = mountBuilder()
    await w.find('[data-test="sp-max-speed"]').trigger('click')
    expect(finalOf(w, 'speed')).toBe('154')
    expect(spentOf(w)).toBe('32')
    // 投满后 » 禁用、« 解禁
    expect(w.find('[data-test="sp-max-speed"]').attributes('disabled')).toBeDefined()
    expect(w.find('[data-test="sp-clear-speed"]').attributes('disabled')).toBeUndefined()
    // « 清零，额度回到 66
    await w.find('[data-test="sp-clear-speed"]').trigger('click')
    expect(finalOf(w, 'speed')).toBe('122')
    expect(spentOf(w)).toBe('0')
    expect(w.find('[data-test="sp-clear-speed"]').attributes('disabled')).toBeDefined()
  })

  it('剩余不足 32 时 » 只落到剩余额度；投满 66 后 » 全禁', async () => {
    const w = mountBuilder()
    await setInput(w, 'speed', 32)
    await setInput(w, 'attack', 32)
    expect(spentOf(w)).toBe('64')
    await w.find('[data-test="sp-max-defense"]').trigger('click')
    expect(finalOf(w, 'defense')).toBe(String(95 + 20 + 2))
    expect(spentOf(w)).toBe('66')
    for (const key of ['hp', 'speed', 'defense'] as StatKey[]) {
      expect(w.find(`[data-test="sp-max-${key}"]`).attributes('disabled')).toBeDefined()
    }
  })

  it('切胆小（速+ 攻−）：加成数字整体红、减益数字整体蓝，HP 不受影响', async () => {
    const w = mountBuilder()
    await setInput(w, 'speed', 32)
    await setInput(w, 'hp', 32)
    await setNature(w, 3)
    expect(finalOf(w, 'speed')).toBe('169')
    expect(w.find('[data-test="sp-final-speed"] b').classes()).toContain('text-pk-red')
    // 攻击锚定 0SP：floor(122×0.9)=109
    expect(finalOf(w, 'attack')).toBe('109')
    expect(w.find('[data-test="sp-final-attack"] b').classes()).toContain('text-sp-blue-deep')
    expect(finalOf(w, 'hp')).toBe('215')
    expect(w.find('[data-test="sp-final-hp"] b').classes()).toContain('text-pk-ink')
    // 中性→大胆：防御吃红、速度回落黑色（大胆不减速度）
    await setNature(w, 2)
    expect(w.find('[data-test="sp-final-defense"] b').classes()).toContain('text-pk-red')
    expect(w.find('[data-test="sp-final-speed"] b').classes()).toContain('text-pk-ink')
    expect(finalOf(w, 'speed')).toBe('154')
  })

  it('总和行：种族值总和 / 实际总和', async () => {
    const w = mountBuilder()
    await setInput(w, 'speed', 32)
    await setNature(w, 3)
    // 胆小：攻击 0SP 吃到 ×0.9 → 109
    expect(w.find('[data-test="sp-final-total"]').text()).toBe(
      String(183 + 109 + 115 + 100 + 105 + 169),
    )
  })

  it('重置配点：投点后按钮解禁，点击清零但保留性格', async () => {
    const w = mountBuilder()
    await setInput(w, 'speed', 10)
    await setNature(w, 3)
    const reset = w.find('[data-test="sp-reset"]')
    expect(reset.attributes('disabled')).toBeUndefined()
    await reset.trigger('click')
    expect(spentOf(w)).toBe('0')
    expect(finalOf(w, 'speed')).toBe('134') // 122×1.1 保留胆小修正
    expect(w.find('[data-test="sp-reset"]').attributes('disabled')).toBeDefined()
  })

  it('切宝可梦：配点归零、性格回默认中性', async () => {
    const w = mountBuilder()
    await setInput(w, 'speed', 32)
    await setNature(w, 3)
    await w.setProps({ pokemonId: 2 })
    expect(spentOf(w)).toBe('0')
    expect(finalOf(w, 'speed')).toBe('122')
    expect(w.find('[data-test="sp-final-speed"] b').classes()).toContain('text-pk-ink')
  })

  it('initialSp/initialNatureId：按传入值初始化（盒子编辑器复用）', () => {
    const w = mount(ChampionsStatBuilder, {
      props: {
        pokemonId: 1,
        stats,
        natures,
        initialSp: { ...zeroSp(), speed: 32 },
        initialNatureId: 3,
      },
      global: { plugins: [PrimeVue] },
    })
    expect(spentOf(w)).toBe('32')
    // 胆小 + 32SP 速度 = 169 红色
    expect(finalOf(w, 'speed')).toBe('169')
    expect(w.find('[data-test="sp-final-speed"] b').classes()).toContain('text-pk-red')
  })

  it('hideBase：隐藏种族值列（表头/bar/总和），点数与能力值两列正常（伤害计算器复用）', () => {
    const w = mount(ChampionsStatBuilder, {
      props: { pokemonId: 1, stats, natures, hideBase: true },
      global: { plugins: [PrimeVue] },
    })
    expect(w.text()).not.toContain('种族值')
    expect(w.find('[data-test="sp-final-speed"]').text()).toBe('122')
    expect(w.find('[data-test="sp-input-speed"]').exists()).toBe(true)
    expect(w.find('[data-test="sp-final-total"]').exists()).toBe(true)
    // 默认不传时三列保留
    const full = mountBuilder()
    expect(full.text()).toContain('种族值')
    full.unmount()
  })

  it('saveLabel：渲染保存按钮并 emit save 携带性格与配点；不传则无按钮', async () => {
    const plain = mountBuilder()
    expect(plain.find('[data-test="sp-save"]').exists()).toBe(false)
    plain.unmount()

    const w = mount(ChampionsStatBuilder, {
      props: { pokemonId: 1, stats, natures, saveLabel: '存入盒子' },
      global: { plugins: [PrimeVue] },
    })
    await setInput(w, 'speed', 32)
    await setNature(w, 3)
    await w.find('[data-test="sp-save"]').trigger('click')
    const payload = w.emitted('save')?.[0]?.[0] as { natureId: number | null; sp: Record<StatKey, number> }
    expect(payload.natureId).toBe(3)
    expect(payload.sp.speed).toBe(32)
    expect(payload.sp.hp).toBe(0)
  })
})

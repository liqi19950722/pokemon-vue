import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import type { PokemonRow } from '@/db/schema'
import FormTabs from '@/components/pokedex/FormTabs.vue'
import router from '@/router'

const T0 = 1_700_000_000_000

function mkRow(over: Partial<PokemonRow>): PokemonRow {
  return {
    id: 142,
    speciesId: 142,
    dexNumber: 142,
    identifier: 'aerodactyl',
    nameZh: '化石翼龙',
    formLabel: null,
    generation: 1,
    order: 1,
    isDefault: true,
    baseSpeed: 130,
    stats: { hp: 80, attack: 105, defense: 65, 'special-attack': 60, 'special-defense': 75, speed: 130 },
    height: 21,
    weight: 590,
    typeIds: [5, 2],
    abilities: [],
    heldItemIds: [],
    formId: 142,
    formIdentifier: null,
    syncedAt: T0,
    ...over,
  }
}

const SIBLINGS: PokemonRow[] = [
  mkRow({}),
  mkRow({
    id: 10042,
    identifier: 'aerodactyl-mega',
    isDefault: false,
    formIdentifier: 'mega',
    formLabel: '超级',
    order: 2,
  }),
  mkRow({
    id: 10201,
    identifier: 'aerodactyl-eternamax',
    isDefault: false,
    formIdentifier: 'gmax',
    formLabel: '极巨化',
    order: 3,
  }),
]

const mountTabs = (activeId: number) =>
  mount(FormTabs, { props: { siblings: SIBLINGS, activeId }, global: { plugins: [router] } })

describe('FormTabs', () => {
  it('pill 文案：宝可梦本名 / 超级化石翼龙 / 极巨化，链接指向各自 id', () => {
    const wrapper = mountTabs(142)
    const pills = wrapper.findAll('[data-test="form-tab"]')
    expect(pills.map((p) => p.text())).toEqual(['化石翼龙', '超级化石翼龙', '极巨化'])
    expect(pills.map((p) => p.attributes('href'))).toEqual(['/pokedex/142', '/pokedex/10042', '/pokedex/10201'])
    wrapper.unmount()
  })

  it('当前形态高亮并带 aria-current', () => {
    const wrapper = mountTabs(10042)
    const pills = wrapper.findAll('[data-test="form-tab"]')
    expect(pills[0]!.attributes('aria-current')).toBeUndefined()
    expect(pills[1]!.attributes('aria-current')).toBe('page')
    expect(pills[1]!.classes()).toContain('font-semibold')
    wrapper.unmount()
  })
})

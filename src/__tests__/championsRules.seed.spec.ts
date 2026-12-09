import { describe, expect, it } from 'vitest'

import { CHAMPIONS_RULE_SEEDS, CHAMPIONS_SEED_GENERATED_AT } from '@/data/championsRules'

const codes = CHAMPIONS_RULE_SEEDS.map((r) => r.code)

describe('championsRules 种子完整性', () => {
  it('四条规则齐全、code 唯一且按使用期升序', () => {
    expect(codes).toEqual(['M-A', 'M-B', 'M-C', 'M-D'])
    expect(new Set(codes).size).toBe(4)
    expect(CHAMPIONS_SEED_GENERATED_AT).toBeGreaterThan(0)
  })

  it('使用期只到日期、首尾正确且前后衔接', () => {
    for (const rule of CHAMPIONS_RULE_SEEDS) {
      expect(rule.validFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(rule.validTo).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(rule.validFrom < rule.validTo).toBe(true)
    }
    expect(CHAMPIONS_RULE_SEEDS[0]!.validFrom).toBe('2026-04-08')
    expect(CHAMPIONS_RULE_SEEDS[CHAMPIONS_RULE_SEEDS.length - 1]!.validTo).toBe('2027-03-03')
    for (let i = 1; i < CHAMPIONS_RULE_SEEDS.length; i++) {
      expect(CHAMPIONS_RULE_SEEDS[i]!.validFrom).toBe(CHAMPIONS_RULE_SEEDS[i - 1]!.validTo)
    }
  })

  it('pokemonIds 非空无重复，且规则间累进（名单只增不减）', () => {
    for (const rule of CHAMPIONS_RULE_SEEDS) {
      expect(rule.pokemonIds.length).toBeGreaterThan(0)
      expect(new Set(rule.pokemonIds).size).toBe(rule.pokemonIds.length)
      expect(rule.notes.length).toBeGreaterThan(0)
    }
    for (let i = 1; i < CHAMPIONS_RULE_SEEDS.length; i++) {
      const cur = new Set(CHAMPIONS_RULE_SEEDS[i]!.pokemonIds)
      expect(CHAMPIONS_RULE_SEEDS[i - 1]!.pokemonIds.every((id) => cur.has(id))).toBe(true)
    }
    const [ma, mb] = [CHAMPIONS_RULE_SEEDS[0]!, CHAMPIONS_RULE_SEEDS[1]!]
    expect(mb.pokemonIds.filter((id) => !ma.pokemonIds.includes(id)).length).toBeGreaterThan(0)
  })

  it('超级形态行（id ≥ 10000 的特化行）自 M-A 全量起点即并入', () => {
    const maSpecial = CHAMPIONS_RULE_SEEDS[0]!.pokemonIds.filter((id) => id >= 10000)
    expect(maSpecial.length).toBeGreaterThan(0)
    for (const rule of CHAMPIONS_RULE_SEEDS) {
      expect(maSpecial.every((id) => rule.pokemonIds.includes(id))).toBe(true)
    }
  })

  it('道具名单仅 M-D 发布：itemIds 去重非空且 itemNames 全覆盖；M-A/B/C 为空', () => {
    for (const rule of CHAMPIONS_RULE_SEEDS) {
      if (rule.code === 'M-D') continue
      expect(rule.itemIds).toEqual([])
      expect(rule.itemSourceUrl).toBeNull()
    }
    const md = CHAMPIONS_RULE_SEEDS.find((r) => r.code === 'M-D')!
    expect(md.itemSourceUrl).not.toBeNull()
    expect(md.itemIds.length).toBeGreaterThan(0)
    expect(new Set(md.itemIds).size).toBe(md.itemIds.length)
    expect(md.itemIds.every((id) => id in md.itemNames)).toBe(true)
  })
})

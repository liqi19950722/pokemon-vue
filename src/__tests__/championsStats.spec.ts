import { describe, expect, it } from 'vitest'

import type { NatureRow, StatKey } from '@/db/schema'
import {
  canBump,
  championStat,
  clampSpInput,
  remainingSp,
  SP_CAP,
  SP_TOTAL,
  spentSp,
  zeroSp,
} from '@/lib/champions/stats'

function nature(id: number, increasedStat: NatureRow['increasedStat'], decreasedStat: NatureRow['decreasedStat']): NatureRow {
  return { id, identifier: 'x', nameZh: 'x', increasedStat, decreasedStat, syncedAt: 0 }
}

const timid = nature(3, 'speed', 'attack')
const neutral = nature(1, null, null)

describe('championStat 锚定值（烈咬陆鲨 speed 102）', () => {
  it('中性：0SP→122、32SP→154', () => {
    expect(championStat('speed', 102, 0, neutral)).toBe(122)
    expect(championStat('speed', 102, 32, neutral)).toBe(154)
  })

  it('加成 ×1.1（32SP→169）、减益 ×0.9（0SP→109）', () => {
    expect(championStat('speed', 102, 32, timid)).toBe(169)
    expect(championStat('attack', 102, 0, timid)).toBe(109)
  })

  it('floor 取整：(45+20)×1.1=71.5→71', () => {
    expect(championStat('attack', 45, 0, nature(9, null, 'attack'))).toBe(58)
    expect(championStat('defense', 45, 0, nature(9, 'defense', null))).toBe(71)
  })

  it('HP = 种族值 + SP + 75，性格永不修正', () => {
    expect(championStat('hp', 108, 0, neutral)).toBe(183)
    expect(championStat('hp', 108, 32, timid)).toBe(215)
    expect(championStat('hp', 45, 0, nature(2, 'hp', 'attack'))).toBe(120)
    expect(championStat('hp', 45, 32, nature(2, 'hp', 'attack'))).toBe(152)
  })

  it('nature=null 等同中性', () => {
    expect(championStat('speed', 102, 32, null)).toBe(154)
  })
})

describe('点数额度', () => {
  it('spentSp / remainingSp / zeroSp', () => {
    expect(zeroSp()).toEqual({
      hp: 0,
      attack: 0,
      defense: 0,
      'special-attack': 0,
      'special-defense': 0,
      speed: 0,
    })
    const sp = { ...zeroSp(), speed: 32, attack: 4 }
    expect(spentSp(sp)).toBe(36)
    expect(remainingSp(sp)).toBe(SP_TOTAL - 36)
  })

  it('canBump：单项 32 上限与总额 66 双重闸', () => {
    expect(canBump(zeroSp(), 'hp')).toBe(true)
    expect(canBump({ ...zeroSp(), speed: SP_CAP }, 'speed')).toBe(false)
    const maxed = {
      hp: 32,
      attack: 32,
      defense: 2,
      'special-attack': 0,
      'special-defense': 0,
      speed: 0,
    }
    expect(remainingSp(maxed)).toBe(0)
    expect(canBump(maxed, 'defense')).toBe(false)
    expect(canBump(maxed, 'hp')).toBe(false)
  })

  it('clampSpInput：负数/NaN→0，小数截断，收敛到剩余与 32', () => {
    const sp = { ...zeroSp(), speed: 10 }
    expect(clampSpInput(sp, 'attack', -5)).toBe(0)
    expect(clampSpInput(sp, 'attack', Number.NaN)).toBe(0)
    expect(clampSpInput(sp, 'attack', 7.9)).toBe(7)
    expect(clampSpInput(sp, 'attack', 99)).toBe(SP_CAP)
    // 剩余 56 时把 10 改成 40 → 夹到 32；改成 60（超过现值+剩余）→ 落剩余额度
    const tight: Record<StatKey, number> = {
      hp: 32,
      attack: 32,
      defense: 0,
      'special-attack': 0,
      'special-defense': 0,
      speed: 0,
    }
    expect(clampSpInput(tight, 'defense', 60)).toBe(2)
    expect(clampSpInput(tight, 'defense', 2)).toBe(2)
  })
})

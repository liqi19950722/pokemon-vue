import { describe, expect, it, vi } from 'vitest'

import {
  badgeText,
  DEFAULT_STATUS,
  defaultEv,
  evForNature,
  finalSpeed,
  itemRatio,
  MAX_SPEED_EV,
  speedStat,
  stageRatio,
} from '@/lib/speed/stats'
import type { Nature, SpeedItem } from '@/lib/speed/types'

describe('speedStat', () => {
  // 基准值来自用户截图，任何改动都必须复现这四个数
  it.each([
    { baseSpeed: 200, nature: 'boosted' as const, expected: 277 },
    { baseSpeed: 151, nature: 'boosted' as const, expected: 223 },
    { baseSpeed: 150, nature: 'boosted' as const, expected: 222 },
    { baseSpeed: 145, nature: 'boosted' as const, expected: 216 },
  ])('满速努力值 + 加速性格：$baseSpeed → $expected', ({ baseSpeed, nature, expected }) => {
    expect(speedStat({ baseSpeed, ev: MAX_SPEED_EV, nature })).toBe(expected)
  })

  it('中性性格不乘修正', () => {
    expect(speedStat({ baseSpeed: 200, ev: 32, nature: 'neutral' })).toBe(252)
    expect(speedStat({ baseSpeed: 100, ev: 0, nature: 'neutral' })).toBe(120)
  })

  it('减速性格向下取整', () => {
    expect(speedStat({ baseSpeed: 200, ev: 32, nature: 'hindered' })).toBe(226)
    expect(speedStat({ baseSpeed: 101, ev: 32, nature: 'hindered' })).toBe(137)
  })

  it('每 1 点努力值加 1 点速度', () => {
    expect(speedStat({ baseSpeed: 100, ev: 16, nature: 'neutral' })).toBe(136)
    expect(speedStat({ baseSpeed: 101, ev: 32, nature: 'boosted' })).toBe(168)
  })

  it('努力值越界钳制、小数向下取整、NaN 归零', () => {
    expect(speedStat({ baseSpeed: 100, ev: 40, nature: 'neutral' })).toBe(152)
    expect(speedStat({ baseSpeed: 100, ev: -5, nature: 'neutral' })).toBe(120)
    expect(speedStat({ baseSpeed: 100, ev: 16.7, nature: 'neutral' })).toBe(136)
    expect(speedStat({ baseSpeed: 100, ev: Number.NaN, nature: 'neutral' })).toBe(120)
  })

  it('未知性格回退中性且 DEV 下告警（不再静默吞掉控制栏写坏的 model 值）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      // 中性回退是有意降级，行为不变：未知值必须得到与 neutral 相同的数字
      expect(speedStat({ baseSpeed: 200, ev: 32, nature: 'jolly' as Nature })).toBe(252)
      // 真实故障形态：SelectButton 缺 option-value 时把整个选项对象写进 v-model
      const broken = { label: '加速', value: 'boosted' } as unknown as Nature
      expect(speedStat({ baseSpeed: 200, ev: 32, nature: broken })).toBe(252)

      expect(warn).toHaveBeenCalledTimes(2)
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('jolly'))
    } finally {
      warn.mockRestore()
    }
  })
})

describe('evForNature（每档独立努力值口径）', () => {
  it('未设置吃档位默认：hindered 0、boosted / neutral 满档', () => {
    expect(defaultEv('hindered')).toBe(0)
    expect(defaultEv('boosted')).toBe(MAX_SPEED_EV)
    expect(defaultEv('neutral')).toBe(MAX_SPEED_EV)
    expect(evForNature('hindered', undefined)).toBe(0)
    expect(evForNature('boosted', undefined)).toBe(32)
    expect(evForNature('neutral', undefined)).toBe(32)
  })

  it('设置值优先，钳制取整语义不变；0速档也能吃非 0 滑块值', () => {
    expect(evForNature('boosted', 16)).toBe(16)
    expect(evForNature('hindered', 16)).toBe(16)
    expect(evForNature('neutral', 40)).toBe(32)
    expect(evForNature('neutral', 8.5)).toBe(8)
    expect(evForNature('boosted', Number.NaN)).toBe(0)
  })
})

describe('badgeText', () => {
  it('加速带 + 号、减速带 - 号、中性只有数字', () => {
    expect(badgeText(32, 'boosted')).toBe('32+')
    expect(badgeText(32, 'hindered')).toBe('32-')
    expect(badgeText(16, 'neutral')).toBe('16')
    expect(badgeText(0, 'boosted')).toBe('0+')
  })

  it('徽章数字与钳制后的努力值一致', () => {
    expect(badgeText(99, 'neutral')).toBe('32')
    expect(badgeText(8.5, 'neutral')).toBe('8')
  })
})

const NO_MODIFIERS = { item: 'none' as const, status: DEFAULT_STATUS, stage: 0 }

describe('stageRatio', () => {
  // 用户给定的能力变化表，逐档钉死：分数比百分比更精确，两处都不能漂
  it.each([
    { stage: -6, num: 2, den: 8 },
    { stage: -5, num: 2, den: 7 },
    { stage: -4, num: 2, den: 6 },
    { stage: -3, num: 2, den: 5 },
    { stage: -2, num: 2, den: 4 },
    { stage: -1, num: 2, den: 3 },
    { stage: 0, num: 2, den: 2 },
    { stage: 1, num: 3, den: 2 },
    { stage: 2, num: 4, den: 2 },
    { stage: 3, num: 5, den: 2 },
    { stage: 4, num: 6, den: 2 },
    { stage: 5, num: 7, den: 2 },
    { stage: 6, num: 8, den: 2 },
  ])('$stage → $num/$den', ({ stage, num, den }) => {
    expect(stageRatio(stage)).toEqual({ num, den })
  })

  it('越界钳到 ±6，小数向零取整，NaN 归零', () => {
    expect(stageRatio(-99)).toEqual({ num: 2, den: 8 })
    expect(stageRatio(99)).toEqual({ num: 8, den: 2 })
    expect(stageRatio(-0.5)).toEqual({ num: 2, den: 2 })
    expect(stageRatio(Number.NaN)).toEqual({ num: 2, den: 2 })
  })
})

describe('itemRatio', () => {
  it('黑色铁球 ×0.5、讲究围巾 ×1.5、无道具 ×1', () => {
    expect(itemRatio('iron_ball')).toEqual({ num: 1, den: 2 })
    expect(itemRatio('choice_scarf')).toEqual({ num: 3, den: 2 })
    expect(itemRatio('none')).toEqual({ num: 1, den: 1 })
  })

  it('未知道具回退「无道具」且 DEV 下告警（与性格同款哨兵）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const broken = { label: '讲究围巾', value: 'choice_scarf' } as unknown as SpeedItem
      expect(
        finalSpeed({ baseSpeed: 200, ev: 32, nature: 'neutral', ...NO_MODIFIERS, item: broken }),
      ).toBe(252)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('choice_scarf'))
    } finally {
      warn.mockRestore()
    }
  })
})

describe('finalSpeed', () => {
  it('无任何额外修正时与 speedStat 逐字节一致（既有基线的回归契约）', () => {
    const cases: { baseSpeed: number; nature: Nature }[] = [
      { baseSpeed: 200, nature: 'boosted' },
      { baseSpeed: 151, nature: 'boosted' },
      { baseSpeed: 150, nature: 'boosted' },
      { baseSpeed: 145, nature: 'boosted' },
      { baseSpeed: 200, nature: 'neutral' },
      { baseSpeed: 200, nature: 'hindered' },
      { baseSpeed: 100, nature: 'neutral' },
    ]
    for (const input of cases) {
      expect(finalSpeed({ ...input, ev: MAX_SPEED_EV, ...NO_MODIFIERS })).toBe(
        speedStat({ ...input, ev: MAX_SPEED_EV }),
      )
    }
  })

  it('道具：满速 252 → 围巾 378 / 铁球 126', () => {
    const base = { baseSpeed: 200, ev: 32, nature: 'neutral' as const }
    expect(finalSpeed({ ...base, item: 'choice_scarf', status: DEFAULT_STATUS, stage: 0 })).toBe(
      378,
    )
    expect(finalSpeed({ ...base, item: 'iron_ball', status: DEFAULT_STATUS, stage: 0 })).toBe(126)
  })

  it('状态：麻痹 126、顺风 504、同时为真净 ×1 回到 252', () => {
    const base = { baseSpeed: 200, ev: 32, nature: 'neutral' as const, item: 'none' as const }
    expect(finalSpeed({ ...base, status: { paralyzed: true, tailwind: false }, stage: 0 })).toBe(
      126,
    )
    expect(finalSpeed({ ...base, status: { paralyzed: false, tailwind: true }, stage: 0 })).toBe(
      504,
    )
    expect(finalSpeed({ ...base, status: { paralyzed: true, tailwind: true }, stage: 0 })).toBe(252)
  })

  it('能力变化：±档按分数放大/缩小', () => {
    const base = {
      baseSpeed: 200,
      ev: 32,
      nature: 'neutral' as const,
      item: 'none' as const,
      status: DEFAULT_STATUS,
    }
    expect(finalSpeed({ ...base, stage: 1 })).toBe(378)
    expect(finalSpeed({ ...base, stage: 2 })).toBe(504)
    expect(finalSpeed({ ...base, stage: 6 })).toBe(1008)
    expect(finalSpeed({ ...base, stage: -1 })).toBe(168)
    expect(finalSpeed({ ...base, stage: -2 })).toBe(126)
    expect(finalSpeed({ ...base, stage: -5 })).toBe(72)
    expect(finalSpeed({ ...base, stage: -6 })).toBe(63)
  })

  it('整数商不能被浮点误差抹掉（2/7 这类非二进制精确的倍率）', () => {
    // 252 = 200 + 52，正好是 7 的 36 倍；245 = 193 + 52 同理。floor(252 × (2/7)) 必须是 72 而不是 71。
    const base = { ev: 32, nature: 'neutral' as const, item: 'none' as const, stage: -5 }
    expect(finalSpeed({ ...base, status: DEFAULT_STATUS, baseSpeed: 200 })).toBe(72)
    expect(finalSpeed({ ...base, status: DEFAULT_STATUS, baseSpeed: 193 })).toBe(70)
  })

  it('多层相乘只在最终 floor 一次：围巾 × 麻痹 × +1 = floor(252 × 9/8) = 283', () => {
    expect(
      finalSpeed({
        baseSpeed: 200,
        ev: 32,
        nature: 'neutral',
        item: 'choice_scarf',
        status: { paralyzed: true, tailwind: false },
        stage: 1,
      }),
    ).toBe(283)
  })

  it('性格 floor 在前，档位倍率在后（极速 277 再吃顺风 = 554）', () => {
    expect(
      finalSpeed({
        baseSpeed: 200,
        ev: 32,
        nature: 'boosted',
        item: 'none',
        status: { paralyzed: false, tailwind: true },
        stage: 0,
      }),
    ).toBe(554)
  })
})

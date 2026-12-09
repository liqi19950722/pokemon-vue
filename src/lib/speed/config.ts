import { MAX_SPEED_STAGE, MIN_SPEED_STAGE, stageRatio } from './stats'
import type { Nature, PokemonSpeedConfig, SpeedItem } from './types'

/**
 * 三档倍率仍是纯性格轴（×1.1 / ×1.0 / ×0.9）；tierLabel 文案给出的是常见配置口径
 * （极速≈32努力+加速性格，满速≈32努力无修正，0速≈0努力减速性格），努力值本身逐只可调。
 * 文案与数值只在这里定义一次，控制栏与逐只面板共用，避免两处漂移。
 */
export const NATURE_OPTIONS: { label: string; tierLabel: string; value: Nature }[] = [
  { label: '+速度', tierLabel: '极速', value: 'boosted' },
  { label: '无修正', tierLabel: '满速', value: 'neutral' },
  { label: '-速度', tierLabel: '0速', value: 'hindered' },
]

/** 行尾徽章按性格档着色：极速红 / 满速墨 / 0速蓝（SpeedRow 消费，样式与文案同源） */
export const NATURE_BADGE_CLASS: Record<Nature, string> = {
  boosted: 'bg-pk-red/10 text-pk-red-deep hover:bg-pk-red/20 focus-visible:outline-pk-red',
  neutral: 'bg-pk-ink/10 text-pk-ink hover:bg-pk-ink/15 focus-visible:outline-pk-ink',
  hindered: 'bg-sp-blue/10 text-sp-blue-deep hover:bg-sp-blue/20 focus-visible:outline-sp-blue',
}

/** 排序用：同一只宝可梦铺开多个性格变体时，快的一方在前 */
export const NATURE_RANK: Record<Nature, number> = { boosted: 0, neutral: 1, hindered: 2 }

/** 顶部多选只勾满速：0速 是刻意反直觉的「最低一档」，不适合默认铺开 */
export const DEFAULT_NATURES: Nature[] = ['neutral']

export const ITEM_OPTIONS: { label: string; value: SpeedItem }[] = [
  { label: '无', value: 'none' },
  { label: '黑色铁球 ×0.5', value: 'iron_ball' },
  { label: '讲究围巾 ×1.5', value: 'choice_scarf' },
]

export interface StageOption {
  value: number
  /** 形如 +1 3⁄2 (150%)：等级、倍率分数、百分比一起给出，省得手算 */
  label: string
}

export const STAGE_OPTIONS: StageOption[] = Array.from(
  { length: MAX_SPEED_STAGE - MIN_SPEED_STAGE + 1 },
  (_, index) => {
    const value = MIN_SPEED_STAGE + index
    const { num, den } = stageRatio(value)
    const percent = Math.round((num / den) * 100)
    const sign = value > 0 ? `+${value}` : `${value}`
    return { value, label: `${sign} ${num}⁄${den} (${percent}%)` }
  },
)

/**
 * 逐只配置的默认值。调用方只能拿它做「缺省回退」，
 * 不要把返回的对象直接塞进 configs Map 后就地修改（那会污染所有未配置的行）。
 */
export function createDefaultConfig(): PokemonSpeedConfig {
  return {
    evByNature: {},
    item: 'none',
    status: { paralyzed: false, tailwind: false },
    stage: 0,
  }
}

import type { Nature, Ratio, SpeedItem, SpeedModifiers, SpeedStatus } from './types'

export const MAX_SPEED_EV = 32
export const MIN_SPEED_STAGE = -6
export const MAX_SPEED_STAGE = 6

/** 只读的空状态，供未配置与「恢复默认」复用；勿在原对象上改动 */
export const DEFAULT_STATUS: Readonly<SpeedStatus> = Object.freeze({
  paralyzed: false,
  tailwind: false,
})

export function clampEv(ev: number): number {
  if (!Number.isFinite(ev)) return 0
  return Math.min(MAX_SPEED_EV, Math.max(0, Math.floor(ev)))
}

function clampStage(stage: number): number {
  if (!Number.isFinite(stage)) return 0
  // 用 trunc 而不是 floor：能力等级有负数，floor(-0.5) = -1 会让 0 附近不对称。
  return Math.min(MAX_SPEED_STAGE, Math.max(MIN_SPEED_STAGE, Math.trunc(stage)))
}

/**
 * 主系列 50 级公式 floor((2*base + 31 + evMain) * 50 / 100) + 5 在冠军规则下的化简：
 * evMain=0  → base + 20；evMain=252（冠军 32 点）→ base + 52。
 * 因此冠军的每 1 点努力值 = 50 级下 1 点速度，化简为 base + 20 + ev。
 */
export function speedStat(input: { baseSpeed: number; ev: number; nature: Nature }): number {
  const neutral = input.baseSpeed + 20 + clampEv(input.ev)
  switch (input.nature) {
    case 'boosted':
      return Math.floor(neutral * 1.1)
    case 'hindered':
      return Math.floor(neutral * 0.9)
    case 'neutral':
      return neutral
    default: {
      // 穷尽性哨兵：将来给 Nature 新增成员而漏改这里时 pnpm type-check 直接报错。
      // 运行时不抛错（speedStat 在 speedRows computed 里跑，生产抛错=整页白屏），
      // 只在 DEV 下告警并降级为中性——中性回退本身是有意行为。
      const exhaustive: never = input.nature
      if (import.meta.env.DEV) {
        console.warn(
          `speedStat 收到未知的性格值（${String(exhaustive)}），已按中性处理；` +
            '请检查性格选择器是否把非 Nature 原始值写进了 v-model。',
        )
      }
      return neutral
    }
  }
}

export function badgeText(ev: number, nature: Nature): string {
  const sign = nature === 'boosted' ? '+' : nature === 'hindered' ? '-' : ''
  return `${clampEv(ev)}${sign}`
}

/** 该档未设努力值时的档位默认：0速 0、其余满档 */
export function defaultEv(nature: Nature): number {
  return nature === 'hindered' ? 0 : MAX_SPEED_EV
}

/** 行努力值：设置值优先（钳制取整），未设置吃档位默认 */
export function evForNature(nature: Nature, ev: number | undefined): number {
  return clampEv(ev ?? defaultEv(nature))
}

/**
 * 能力变化等级 → 倍率。用一条公式覆盖整张表而不是 13 个分支：
 * 令 a = 2 + |s|，非负取 a/2，负取 2/a，即 −6→2/8、0→2/2、+6→8/2。
 */
export function stageRatio(stage: number): Ratio {
  const s = clampStage(stage)
  const a = 2 + Math.abs(s)
  return s >= 0 ? { num: a, den: 2 } : { num: 2, den: a }
}

export function itemRatio(item: SpeedItem): Ratio {
  switch (item) {
    case 'iron_ball':
      return { num: 1, den: 2 }
    case 'choice_scarf':
      return { num: 3, den: 2 }
    case 'none':
      return { num: 1, den: 1 }
    default: {
      const exhaustive: never = item
      if (import.meta.env.DEV) {
        // 选项对象会被 String() 压成 [object Object]，正是要抓的那种故障形态，
        // 所以非原始值改打 JSON，让告警能直接看出是谁写坏了 model。
        const shown = typeof exhaustive === 'string' ? exhaustive : JSON.stringify(exhaustive)
        console.warn(
          `itemRatio 收到未知的道具值（${shown}），已按「无道具」处理；` +
            '请检查道具选择器是否把非 SpeedItem 原始值写进了 v-model。',
        )
      }
      return { num: 1, den: 1 }
    }
  }
}

export function statusRatio(status: SpeedStatus): Ratio {
  let num = 1
  let den = 1
  if (status.paralyzed) den *= 2
  if (status.tailwind) num *= 2
  return { num, den }
}

/**
 * 含全部修正的实战速度：先走 speedStat（性格 floor 留在原处，保证无额外修正时
 * 与既有基线逐字节一致），再乘道具 × 状态 × 能力变化，只在最终 floor 一次。
 * 乘的是整数比而不是小数：2/3、2/5、2/7 在二进制里不精确，先除再乘会在整数商
 * 处少 1（例如 252 × (2/7) 要得到 72 而不是 71）。
 */
export function finalSpeed(
  input: { baseSpeed: number; ev: number; nature: Nature } & SpeedModifiers,
): number {
  const afterNature = speedStat(input)
  const item = itemRatio(input.item)
  const status = statusRatio(input.status)
  const stage = stageRatio(input.stage)
  const num = item.num * status.num * stage.num
  const den = item.den * status.den * stage.den
  return Math.floor((afterNature * num) / den)
}

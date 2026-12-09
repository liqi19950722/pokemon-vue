import type { StatKey } from '@/db/schema'

export const STAT_LABEL_ZH: Record<StatKey, string> = {
  hp: 'HP',
  attack: '攻击',
  defense: '防御',
  'special-attack': '特攻',
  'special-defense': '特防',
  speed: '速度',
}

/** 列表页缩写体系：HP/Atk/Def/Spa/Spd/Spe（能力表仍用中文全称） */
export const STAT_ABBR: Record<StatKey, string> = {
  hp: 'HP',
  attack: 'Atk',
  defense: 'Def',
  'special-attack': 'Spa',
  'special-defense': 'Spd',
  speed: 'Spe',
}

/** 行色 token 见 main.css @theme（配色参考附图） */
export const STAT_COLOR_CLASS: Record<StatKey, string> = {
  hp: 'bg-stat-hp',
  attack: 'bg-stat-attack',
  defense: 'bg-stat-defense',
  'special-attack': 'bg-stat-sp-atk',
  'special-defense': 'bg-stat-sp-def',
  speed: 'bg-stat-speed',
}

/** 能力值范围两格的淡色底；必须写成字面量，Tailwind 扫描不到拼接出来的类名 */
export const STAT_TINT_CLASS: Record<StatKey, string> = {
  hp: 'bg-stat-hp/25',
  attack: 'bg-stat-attack/25',
  defense: 'bg-stat-defense/25',
  'special-attack': 'bg-stat-sp-atk/25',
  'special-defense': 'bg-stat-sp-def/25',
  speed: 'bg-stat-speed/25',
}

export const DAMAGE_CLASS_ZH: Record<string, string> = {
  physical: '物理',
  special: '特殊',
  status: '变化',
}

export function damageClassLabel(damageClass: string | null): string {
  if (!damageClass) return '--'
  return DAMAGE_CLASS_ZH[damageClass] ?? damageClass
}

export const GROWTH_RATE_ZH: Record<string, string> = {
  fast: '快速',
  'medium-fast': '中快',
  'medium-slow': '中慢',
  slow: '缓慢',
  erratic: '随机',
  fluctuating: '起伏不定',
}

/** PokeAPI habitat 无独立本地表（species 只存 habitatId），按上游固定 id 表配中文 */
export const HABITAT_ZH: Record<number, string> = {
  1: '森林',
  2: '草原',
  3: '山地',
  4: '都市',
  5: '稀有',
  6: '荒野',
  7: '海洋',
  8: '洞穴',
  9: '水边',
  10: '天空',
}

export function habitatLabel(habitatId: number | null): string | null {
  if (habitatId === null) return null
  return HABITAT_ZH[habitatId] ?? `栖息地#${habitatId}`
}

/** genderRate = 雄性概率分母 8 中的雌性份额；-1 无性别，null 未知（如未发现物种） */
export function genderText(genderRate: number | null): string {
  if (genderRate === null) return '未知'
  if (genderRate === -1) return '无性别'
  const female = (genderRate / 8) * 100
  return `♂ ${(100 - female).toFixed(1)}% / ♀ ${female.toFixed(1)}%`
}

export function capturePercent(captureRate: number | null): string {
  if (captureRate === null) return '--'
  return `${((captureRate / 255) * 100).toFixed(1)}%`
}

const TRIGGER_ZH: Record<string, string> = {
  'level-up': '升级',
  trade: '交换',
  'use-item': '使用道具',
  shed: '脱落',
  'happiness': '亲密',
  'friendly-level': '友好升级',
  'beauty': '美丽度',
  'cultural': '文化值',
  'geography': '地区',
  'mechanic': '机关',
  'mode': '形态切换',
  'other': '其他',
}

const TIME_ZH: Record<string, string> = { day: '白天', night: '夜晚' }

/**
 * 进化条件一句话文案。入参是 trimChainDto.compactDetails 的压缩产物：
 * trigger 已展平成字符串、嵌套 {url} 已变成 `${key}Id`（itemId/heldItemId…）。
 */
export function describeEvolutionDetails(
  details: Record<string, unknown>[],
  itemNameOf?: (id: number) => string | null,
): string {
  const detail = details[0]
  if (!detail) return ''
  const parts: string[] = []
  if (typeof detail.min_level === 'number') parts.push(`Lv.${detail.min_level}`)
  if (typeof detail.itemId === 'number') {
    parts.push(itemNameOf?.(detail.itemId) ?? `道具#${detail.itemId}`)
  }
  if (typeof detail.min_happiness === 'number') parts.push(`亲密度 ${detail.min_happiness}`)
  if (typeof detail.time === 'string') parts.push(TIME_ZH[detail.time] ?? detail.time)
  if (typeof detail.trigger === 'string') {
    const trigger = TRIGGER_ZH[detail.trigger] ?? detail.trigger
    const redundant = trigger === '升级' || (trigger === '使用道具' && typeof detail.itemId === 'number')
    if (!redundant) parts.push(trigger)
  }
  return parts.join(' · ')
}

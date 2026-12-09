import type { PokemonRow, StatKey } from '@/db/schema'
import { FORM_LABEL_ZH } from '@/lib/pokeapi/formLabelsZh'

export type FormCategory =
  | 'base'
  | 'regional'
  | 'mega'
  | 'primal'
  | 'gigantamax'
  | 'alternate'
  | 'cosmetic'

const STAT_KEYS: readonly StatKey[] = [
  'hp',
  'attack',
  'defense',
  'special-attack',
  'special-defense',
  'speed',
]

const REGIONAL_FORMS: ReadonlySet<string> = new Set([
  'alola',
  'galar',
  'galar-standard',
  'hisui',
  'paldea',
  'paldea-aqua-breed',
  'paldea-blaze-breed',
  'paldea-combat-breed',
])

/** 太晶化：对战外观切换，三档全隐藏 */
const COSMETIC_FORMS: ReadonlySet<string> = new Set(['terastal'])

/** 点名保留：与默认行同值同属性，但玩法/图鉴语义上必须区分 */
const FORCE_KEEP_FORMS: ReadonlySet<string> = new Set([
  'origin', // 帝牙卢卡/帕路奇亚/骑拉帝纳 起源
  'resolute', // 凯路迪欧 觉悟
  'single-strike', // 武道熊师 一击流
  'rapid-strike', // 武道熊师 连击流
  'midday',
  'midnight',
  'dusk', // 岩狗狗/鬃岩狼人 三形态
  'bloodmoon', // 熊宝宝(月月熊) 赫月
  'curly',
  'droopy',
  'stretchy', // 米立龙 三姿势
  'small',
  'large',
  'super', // 南瓜精/南瓜怪人 尺寸
  'battle-bond',
  'own-tempo',
])

/** 故勒顿/密勒顿移动形态 + 游戏限定变体（极巨招式冒险 totem、let's go starter）：全档隐藏 */
const FORCE_HIDE_FORMS: ReadonlySet<string> = new Set([
  'apex-build',
  'limited-build',
  'sprinting-build',
  'swimming-build',
  'gliding-build',
  'low-power-mode',
  'drive-mode',
  'aquatic-mode',
  'glide-mode',
  // totem/starter 是活动赠送/剧情变体，图鉴不收录；totem 种族值有加成，同值折叠兜不住
  'totem',
  'totem-alola',
  'starter',
])

/**
 * 小陨星（图鉴 774，非 707）：{color}-meteor 7 条 + 裸 {color} 核心 7 条，
 * 折叠为「流星的样子」+「核心」两行（pokeapi /pokemon-species/774 实测）。
 */
export const MINIOR_SPECIES_ID = 774
const MINIOR_CORES: ReadonlySet<string> = new Set([
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'indigo',
  'violet',
])

/** isDefault 行的占位后缀（代欧奇希斯 normal 等）：标签清空避免「属性：一般」错标；写入路径与迁移共用 */
export const PLACEHOLDER_SUFFIXES: ReadonlySet<string> = new Set(['normal', 'standard'])

export function categoryOf(row: PokemonRow): FormCategory {
  if (row.isDefault || !row.formIdentifier) return 'base'
  const fi = row.formIdentifier
  const tokens = fi.split('-')
  if (tokens.includes('mega')) return 'mega'
  if (tokens.includes('primal')) return 'primal'
  if (tokens.includes('gmax') || fi === 'eternamax') return 'gigantamax'
  if (REGIONAL_FORMS.has(fi)) return 'regional'
  if (COSMETIC_FORMS.has(fi)) return 'cosmetic'
  return 'alternate'
}

/** 形态后缀 → 中文标签；isDefault 占位后缀（normal/standard）视为无标签 */
export function formLabelFromIdentifier(row: PokemonRow): string | null {
  const fi = row.formIdentifier
  if (!fi) return null
  if (row.isDefault && PLACEHOLDER_SUFFIXES.has(fi)) return null
  return FORM_LABEL_ZH[fi] ?? fi.replace(/-/g, ' ')
}

export function differsFromDefault(row: PokemonRow, def: PokemonRow): boolean {
  const statSig = (r: PokemonRow) => STAT_KEYS.map((k) => r.stats?.[k] ?? 0).join(',')
  const typeSig = (r: PokemonRow) => [...r.typeIds].sort((a, b) => a - b).join(',')
  return statSig(row) !== statSig(def) || typeSig(row) !== typeSig(def)
}

/** 默认行缺失时 fail-open：异值判断无从进行，保守保留 alternate */
function alternateVisible(row: PokemonRow, def: PokemonRow | undefined): boolean {
  const fi = row.formIdentifier ?? ''
  if (FORCE_HIDE_FORMS.has(fi)) return false
  if (FORCE_KEEP_FORMS.has(fi)) return true
  if (!def) return true
  return differsFromDefault(row, def)
}

export function isListVisible(row: PokemonRow, def: PokemonRow | undefined): boolean {
  switch (categoryOf(row)) {
    case 'base':
    case 'regional':
      return true
    case 'alternate':
      return alternateVisible(row, def)
    default:
      return false
  }
}

export function isSpeedlineVisible(row: PokemonRow, def: PokemonRow | undefined): boolean {
  switch (categoryOf(row)) {
    case 'base':
    case 'regional':
    case 'mega':
    case 'primal':
      return true
    case 'alternate':
      return alternateVisible(row, def)
    default:
      return false
  }
}

/** 详情页 tab：mega/极巨化/原始/地区/保留的异值形态；纯外观全隐 */
export function isTabVisible(row: PokemonRow, def: PokemonRow | undefined): boolean {
  switch (categoryOf(row)) {
    case 'base':
    case 'regional':
    case 'mega':
    case 'primal':
    case 'gigantamax':
      return true
    case 'alternate':
      return alternateVisible(row, def)
    case 'cosmetic':
      return false
  }
}

/** rev5 命名：超级化石翼龙 / 超级喷火龙Ｘ / 原始固拉多；其余形态名不变 */
export function displayNameOf(row: PokemonRow): string {
  const category = categoryOf(row)
  const fi = row.formIdentifier ?? ''
  if (category === 'primal') return `原始${row.nameZh}`
  if (category !== 'mega') return row.nameZh
  const letters: Record<string, string> = { x: 'Ｘ', y: 'Ｙ', z: 'Ｚ' }
  const tokens = fi.split('-')
  const megaIndex = tokens.indexOf('mega')
  const letter = letters[tokens[megaIndex + 1] ?? ''] ?? ''
  return `超级${row.nameZh}${letter}`
}

function groupBySpecies(rows: PokemonRow[]): Map<number, PokemonRow[]> {
  const map = new Map<number, PokemonRow[]>()
  for (const row of rows) {
    const list = map.get(row.speciesId)
    if (list) list.push(row)
    else map.set(row.speciesId, [row])
  }
  return map
}

function defaultOf(group: PokemonRow[]): PokemonRow | undefined {
  return group.find((r) => r.isDefault)
}

/** 小陨星折叠：保留默认流星期一行 + 一条核心（最小 id），核心标签覆写「核心」 */
function collapseMinior(group: PokemonRow[]): PokemonRow[] {
  const def = defaultOf(group)
  const cores = group
    .filter((r) => r.formIdentifier && MINIOR_CORES.has(r.formIdentifier))
    .sort((a, b) => a.id - b.id)
  const out: PokemonRow[] = []
  if (def) out.push(def)
  const core = cores[0]
  if (core) out.push({ ...core, formLabel: '核心' })
  return out
}

function filterVisible(
  rows: PokemonRow[],
  predicate: (row: PokemonRow, def: PokemonRow | undefined) => boolean,
): PokemonRow[] {
  const out: PokemonRow[] = []
  for (const [, group] of groupBySpecies(rows)) {
    // 小陨星核心与流星期同值，常规谓词会把核心折叠掉，直接走特例
    if (group[0]?.speciesId === MINIOR_SPECIES_ID) {
      out.push(...collapseMinior(group))
      continue
    }
    const def = defaultOf(group)
    for (const row of group) {
      if (predicate(row, def)) out.push(row)
    }
  }
  return out
}

export function listVisibleRows(rows: PokemonRow[]): PokemonRow[] {
  return filterVisible(rows, isListVisible)
}

export function speedlineVisibleRows(rows: PokemonRow[]): PokemonRow[] {
  return filterVisible(rows, isSpeedlineVisible)
}

/** 同物种可展示形态（详情页 tab）：默认行开头，其余按 order */
export function tabVisibleSiblings(rows: PokemonRow[], speciesId: number): PokemonRow[] {
  const group = rows.filter((r) => r.speciesId === speciesId)
  const visible = filterVisible(group, isTabVisible)
  return visible.sort(
    (a, b) => Number(b.isDefault) - Number(a.isDefault) || a.order - b.order,
  )
}

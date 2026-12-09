# 宝可梦速度线 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `pokemon-vue` 中新增 `/speed-line` 页面，运行时拉取 PokeAPI 公开 CSV，把全部宝可梦形态按 50 级实战速度值从高到低分档展示，努力值与性格可调。

**Architecture:** 纯函数分层（CSV 解析 → 速度算法 → 速度表构建）+ 一个 Pinia store 独占网络与 localStorage + 三个视图组件（控制条 / 行 / 页面）。速度值不入库，由 store 的 `speedRows` computed 按当前 EV/性格即时派生。列表用 PrimeVue `VirtualScroller` 虚拟化（固定行高 64px，档位值只在档首行渲染）。

**Tech Stack:** Vue 3.5 `<script setup lang="ts">`、Pinia 4 setup store、PrimeVue 5.0.6（SelectButton / Slider / Select / VirtualScroller / Skeleton / Button / InputText）、Tailwind CSS 4.3（`--color-pk-*` 令牌）、Vitest 4 + @vue/test-utils（jsdom）。

**Spec:** [docs/superpowers/specs/2026-12-06-pokemon-speed-line-design.md](../specs/2026-12-06-pokemon-speed-line-design.md)

## Global Constraints

- 速度算法固定：`neutral = baseSpeed + 20 + ev`（50 级、31 个体值），`boosted = floor(neutral * 1.1)`，`hindered = floor(neutral * 0.9)`；`ev ∈ [0, 32]`，越界钳制并向下取整。
- 基准值必须复现（来自用户截图）：200/32/加速 = **277**、151/32/加速 = **223**、150/32/加速 = **222**、145/32/加速 = **216**。
- CSV 基址固定：`https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv`；sprite 基址固定：`https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/{pokemonId}.png`。
- 速度取 `pokemon_stats.csv` 的 `stat_id = 6`；中文取 `local_language_id = 12`。共 **6 个** CSV 请求。
- 缓存 key `speedline-entries-v1`，TTL 7 天（`7 * 24 * 60 * 60 * 1000` ms），存派生后的 `SpeedEntry[]`，不存原始 CSV 文本。
- TypeScript 严格模式已开启 **`noUncheckedIndexedAccess: true`** 与 **`verbatimModuleSyntax: true`**：所有下标访问必须显式处理 `undefined`；类型导入必须写成 `import type { X } from '...'`。
- 代码风格跟随 `.prettierrc.json`：无分号、单引号、`printWidth: 100`。
- 颜色只用 `--color-pk-*` 令牌（`bg-pk-surface` / `border-pk-line` / `text-pk-muted` / `text-pk-red` 等），不写硬编码色值；UI 文案一律中文。
- 测试文件放在 `src/__tests__/`，单文件运行命令：`pnpm exec vitest run src/__tests__/<name>.spec.ts`。
- 不新增任何运行时依赖（PokeAPI 走 CDN，CSV 自行解析）。
- **本工作区不是 git 仓库。** 每个任务末尾的 Commit 步骤先执行 `git rev-parse --is-inside-work-tree`：若不是仓库，跳过提交并在执行报告中记录「检查点：<任务名> 已完成，未提交（无 git）」。不要为了执行本计划擅自 `git init`。

---

### Task 1: CSV 解析器

**Files:**
- Create: `src/lib/pokeapi/csv.ts`
- Test: `src/__tests__/csv.spec.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  - `type CsvRow = Record<string, string | undefined>`
  - `parseCsv(text: string): CsvRow[]`
  - `field(row: CsvRow, key: string): string`（缺失列返回 `''`）
  - `numberField(row: CsvRow, key: string, fallback?: number): number`（空值/非数字返回 `fallback`，默认 `0`）

- [ ] **Step 1: 写失败测试**

创建 `src/__tests__/csv.spec.ts`：

```ts
import { describe, expect, it } from 'vitest'

import { field, numberField, parseCsv } from '../lib/pokeapi/csv'

describe('parseCsv', () => {
  it('按表头把每行解析成对象', () => {
    expect(parseCsv('id,name\n1,妙蛙种子\n2,小火龙\n')).toEqual([
      { id: '1', name: '妙蛙种子' },
      { id: '2', name: '小火龙' },
    ])
  })

  it('兼容 CRLF 换行', () => {
    expect(parseCsv('a,b\r\n1,2\r\n')).toEqual([{ a: '1', b: '2' }])
  })

  it('处理引号包裹的内嵌逗号与转义双引号', () => {
    expect(parseCsv('a,b\n"x,y","he said ""hi"""')).toEqual([{ a: 'x,y', b: 'he said "hi"' }])
  })

  it('跳过空行并把缺失列留空', () => {
    expect(parseCsv('a,b,c\n1,2\n\n3,4,5')).toEqual([
      { a: '1', b: '2', c: undefined },
      { a: '3', b: '4', c: '5' },
    ])
  })

  it('最后一行没有换行符也能解析', () => {
    expect(parseCsv('a,b\n1,2')).toEqual([{ a: '1', b: '2' }])
  })

  it('空输入与只有表头都返回空数组', () => {
    expect(parseCsv('')).toEqual([])
    expect(parseCsv('a,b')).toEqual([])
  })
})

describe('field / numberField', () => {
  const row = { id: '12', empty: '', text: 'abc' }

  it('缺失列返回空字符串', () => {
    expect(field(row, 'missing')).toBe('')
    expect(field(row, 'id')).toBe('12')
  })

  it('numberField 转换数字，空值与非法值回退', () => {
    expect(numberField(row, 'id')).toBe(12)
    expect(numberField(row, 'empty', 7)).toBe(7)
    expect(numberField(row, 'text', -1)).toBe(-1)
    expect(numberField(row, 'missing')).toBe(0)
  })
})
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `pnpm exec vitest run src/__tests__/csv.spec.ts`
Expected: FAIL —— `Failed to resolve import "../lib/pokeapi/csv"`（模块不存在）

- [ ] **Step 3: 写实现**

创建 `src/lib/pokeapi/csv.ts`：

```ts
export type CsvRow = Record<string, string | undefined>

/**
 * 状态机切分 CSV：支持引号包裹、内嵌逗号、"" 转义、CRLF、引号内换行。
 * 不用 split，因为引号字段里可能含换行与逗号。
 */
function splitRows(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  let sawQuote = false

  for (const ch of text) {
    if (sawQuote) {
      sawQuote = false
      if (inQuotes) {
        if (ch === '"') {
          field += '"'
          continue
        }
        inQuotes = false
      }
    }
    if (inQuotes) {
      if (ch === '"') {
        sawQuote = true
        continue
      }
      field += ch
      continue
    }
    if (ch === '"') {
      inQuotes = true
      continue
    }
    if (ch === ',') {
      row.push(field)
      field = ''
      continue
    }
    if (ch === '\r') continue
    if (ch === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
      continue
    }
    field += ch
  }

  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((cells) => cells.length > 1 || cells[0] !== '')
}

export function parseCsv(text: string): CsvRow[] {
  const rows = splitRows(text)
  const header = rows[0]
  if (!header || rows.length < 2) return []

  return rows.slice(1).map((cells) => {
    const record: CsvRow = {}
    header.forEach((key, index) => {
      record[key] = cells[index]
    })
    return record
  })
}

export function field(row: CsvRow, key: string): string {
  return row[key] ?? ''
}

export function numberField(row: CsvRow, key: string, fallback = 0): number {
  const raw = field(row, key)
  if (raw === '') return fallback
  const value = Number(raw)
  return Number.isFinite(value) ? value : fallback
}
```

- [ ] **Step 4: 运行测试，确认通过**

Run: `pnpm exec vitest run src/__tests__/csv.spec.ts`
Expected: PASS（8 个用例）

- [ ] **Step 5: 提交**

```bash
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || echo "非 git 仓库：跳过提交，记录检查点"
git add src/lib/pokeapi/csv.ts src/__tests__/csv.spec.ts
git commit -m "feat(speed-line): add csv parser with quoted field support"
```

---

### Task 2: 速度算法与共享类型

**Files:**
- Create: `src/lib/speed/types.ts`
- Create: `src/lib/speed/stats.ts`
- Test: `src/__tests__/stats.spec.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  - `type Nature = 'boosted' | 'neutral' | 'hindered'`
  - `interface SpeedEntry { pokemonId: number; speciesId: number; nameZh: string; formLabel: string | null; baseSpeed: number; generation: number; order: number }`
  - `interface SpeedRowItem { entry: SpeedEntry; speed: number; tierStart: boolean; tierCount: number }`
  - `const MAX_SPEED_EV = 32`
  - `speedStat(input: { baseSpeed: number; ev: number; nature: Nature }): number`
  - `badgeText(ev: number, nature: Nature): string`

- [ ] **Step 1: 写失败测试**

创建 `src/__tests__/stats.spec.ts`：

```ts
import { describe, expect, it } from 'vitest'

import { badgeText, MAX_SPEED_EV, speedStat } from '../lib/speed/stats'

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
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `pnpm exec vitest run src/__tests__/stats.spec.ts`
Expected: FAIL —— 无法解析 `../lib/speed/stats`

- [ ] **Step 3: 写类型文件**

创建 `src/lib/speed/types.ts`：

```ts
export type Nature = 'boosted' | 'neutral' | 'hindered'

export interface SpeedEntry {
  /** pokemon.csv 的 id，同时是 sprite URL 的键 */
  pokemonId: number
  speciesId: number
  /** 物种中文名，缺失时回退可读化的英文 identifier */
  nameZh: string
  /** 「超级」/「攻击形态」等；普通形态为 null */
  formLabel: string | null
  baseSpeed: number
  /** 1..9，缺失为 0 */
  generation: number
  /** pokemon.csv 的 order，用于同档位内稳定排序 */
  order: number
}

export interface SpeedRowItem {
  entry: SpeedEntry
  speed: number
  /** 与上一行速度不同 → 本行是档位起点，负责显示档位值 */
  tierStart: boolean
  /** 仅档首有意义：该档成员数；非档首为 0 */
  tierCount: number
}
```

- [ ] **Step 4: 写实现**

创建 `src/lib/speed/stats.ts`：

```ts
import type { Nature } from './types'

export const MAX_SPEED_EV = 32

function clampEv(ev: number): number {
  if (!Number.isFinite(ev)) return 0
  return Math.min(MAX_SPEED_EV, Math.max(0, Math.floor(ev)))
}

/**
 * 主系列 50 级公式 floor((2*base + 31 + evMain) * 50 / 100) + 5 在冠军规则下的化简：
 * evMain=0  → base + 20；evMain=252（冠军 32 点）→ base + 52。
 * 因此冠军的每 1 点努力值 = 50 级下 1 点速度，化简为 base + 20 + ev。
 */
export function speedStat(input: { baseSpeed: number; ev: number; nature: Nature }): number {
  const neutral = input.baseSpeed + 20 + clampEv(input.ev)
  if (input.nature === 'boosted') return Math.floor(neutral * 1.1)
  if (input.nature === 'hindered') return Math.floor(neutral * 0.9)
  return neutral
}

export function badgeText(ev: number, nature: Nature): string {
  const sign = nature === 'boosted' ? '+' : nature === 'hindered' ? '-' : ''
  return `${clampEv(ev)}${sign}`
}
```

- [ ] **Step 5: 运行测试，确认通过**

Run: `pnpm exec vitest run src/__tests__/stats.spec.ts`
Expected: PASS（10 个用例：`it.each` 展开 4 个基准值 + 其余 6 个，含截图四个基准值）

- [ ] **Step 6: 提交**

```bash
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || echo "非 git 仓库：跳过提交，记录检查点"
git add src/lib/speed/types.ts src/lib/speed/stats.ts src/__tests__/stats.spec.ts
git commit -m "feat(speed-line): add level-50 speed stat math and badge text"
```

---

### Task 3: PokeAPI 资源 URL 与并发拉取

**Files:**
- Create: `src/lib/pokeapi/sources.ts`
- Test: `src/__tests__/sources.spec.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  - `interface RawCsvSet { pokemon: string; stats: string; species: string; speciesNames: string; forms: string; formNames: string }`
  - `fetchCsvFiles(): Promise<RawCsvSet>`
  - `spriteUrl(pokemonId: number): string`

- [ ] **Step 1: 写失败测试**

创建 `src/__tests__/sources.spec.ts`：

```ts
import { afterEach, describe, expect, it, vi } from 'vitest'

import { fetchCsvFiles, spriteUrl } from '../lib/pokeapi/sources'

const okResponse = (body: string) => ({ ok: true, status: 200, text: async () => body })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchCsvFiles', () => {
  it('并发拉取 6 个 CSV 并按 key 返回原始文本', async () => {
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        urls.push(input)
        return okResponse(input)
      }),
    )

    const raw = await fetchCsvFiles()

    expect(urls).toHaveLength(6)
    expect(urls.sort()).toEqual(
      [
        'pokemon.csv',
        'pokemon_form_names.csv',
        'pokemon_forms.csv',
        'pokemon_species.csv',
        'pokemon_species_names.csv',
        'pokemon_stats.csv',
      ].map((name) => `https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/${name}`),
    )
    expect(raw.pokemon).toContain('pokemon.csv')
    expect(raw.formNames).toContain('pokemon_form_names.csv')
  })

  it('响应非 2xx 时抛错并带上文件名与状态码', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) =>
        input.endsWith('pokemon_stats.csv')
          ? { ok: false, status: 404, text: async () => '' }
          : okResponse('a,b'),
      ),
    )

    await expect(fetchCsvFiles()).rejects.toThrow('拉取 pokemon_stats.csv 失败：HTTP 404')
  })
})

describe('spriteUrl', () => {
  it('按 pokemon id 拼 sprites CDN 地址', () => {
    expect(spriteUrl(10042)).toBe(
      'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/10042.png',
    )
  })
})
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `pnpm exec vitest run src/__tests__/sources.spec.ts`
Expected: FAIL —— 无法解析 `../lib/pokeapi/sources`

- [ ] **Step 3: 写实现**

创建 `src/lib/pokeapi/sources.ts`：

```ts
const CSV_BASE = 'https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv'
const SPRITE_BASE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon'

export interface RawCsvSet {
  pokemon: string
  stats: string
  species: string
  speciesNames: string
  forms: string
  formNames: string
}

async function fetchText(name: string): Promise<string> {
  const res = await fetch(`${CSV_BASE}/${name}`)
  if (!res.ok) throw new Error(`拉取 ${name} 失败：HTTP ${res.status}`)
  return res.text()
}

export async function fetchCsvFiles(): Promise<RawCsvSet> {
  const [pokemon, stats, species, speciesNames, forms, formNames] = await Promise.all([
    fetchText('pokemon.csv'),
    fetchText('pokemon_stats.csv'),
    fetchText('pokemon_species.csv'),
    fetchText('pokemon_species_names.csv'),
    fetchText('pokemon_forms.csv'),
    fetchText('pokemon_form_names.csv'),
  ])
  return { pokemon, stats, species, speciesNames, forms, formNames }
}

export function spriteUrl(pokemonId: number): string {
  return `${SPRITE_BASE}/${pokemonId}.png`
}
```

- [ ] **Step 4: 运行测试，确认通过**

Run: `pnpm exec vitest run src/__tests__/sources.spec.ts`
Expected: PASS（3 个用例）

- [ ] **Step 5: 确认浏览器侧网络可达（一次性人工核验，非阻塞）**

Run: `node -e "fetch('https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/pokemon.csv').then(r=>console.log('HTTP',r.status)).catch(e=>console.log('ERR',e.cause?.code||e.message))"`
Expected: `HTTP 200`。若超时（设计期间本机出现过间歇性 `UND_ERR_CONNECT_TIMEOUT`），改在 Qoder 内置浏览器里打开该 URL 确认；浏览器可达即可继续，本任务不因此阻塞。

- [ ] **Step 6: 提交**

```bash
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || echo "非 git 仓库：跳过提交，记录检查点"
git add src/lib/pokeapi/sources.ts src/__tests__/sources.spec.ts
git commit -m "feat(speed-line): add pokeapi csv fetcher and sprite url helper"
```

---

### Task 4: 速度表构建（含形态标签归一化）

**Files:**
- Create: `src/lib/speed/buildSpeedTable.ts`
- Create: `src/__tests__/fixtures/pokeCsv.ts`
- Test: `src/__tests__/buildSpeedTable.spec.ts`

**Interfaces:**
- Consumes: `parseCsv` / `field` / `numberField`（Task 1）、`RawCsvSet`（Task 3）、`SpeedEntry`（Task 2）
- Produces:
  - `buildSpeedTable(raw: RawCsvSet): SpeedEntry[]`
  - `normalizeFormLabel(formNameZh: string, speciesZh: string, formIdentifier: string): string`
  - `src/__tests__/fixtures/pokeCsv.ts` 导出 `minimalCsv(): RawCsvSet`（Task 5、Task 8 复用）

- [ ] **Step 1: 写共享 fixture**

创建 `src/__tests__/fixtures/pokeCsv.ts`。数据形状按真实 CSV 列序，只保留用到的列，并特意覆盖：一个无速度行的形态（应被过滤）、一个中文名缺失的物种（妙蛙花）、两个速度相同但 `order` 不同的形态（测稳定排序与 tierCount）。

```ts
import type { RawCsvSet } from '../../lib/pokeapi/sources'

export function minimalCsv(): RawCsvSet {
  return {
    pokemon: [
      'id,identifier,species_id,height,weight,base_experience,order,is_default',
      '1,bulbasaur,1,7,69,64,1,1',
      '3,venusaur,3,20,100,236,3,1',
      '898,regieleki,898,12,20,295,952,1',
      '10042,aerodactyl-mega,142,21,105,210,550,0',
      '10001,deoxys-attack,386,17,60.8,270,560,0',
      '9999,unknown-no-stats,777,1,1,50,900,1',
    ].join('\n'),
    stats: [
      'pokemon_id,stat_id,base_stat,effort',
      '1,1,45,0',
      '1,6,45,0',
      '3,6,80,3',
      '898,6,200,3',
      '10042,6,150,2',
      '10001,6,150,0',
      '9999,1,10,0',
    ].join('\n'),
    species: [
      'id,identifier,generation_id',
      '1,bulbasaur,1',
      '3,venusaur,1',
      '142,aerodactyl,1',
      '386,deoxys,3',
      '898,regieleki,8',
    ].join('\n'),
    speciesNames: [
      'pokemon_species_id,local_language_id,name',
      '1,9,Bulbasaur',
      '1,12,妙蛙种子',
      '142,12,化石翼龙',
      '386,12,代欧奇希斯',
      '898,12,雷吉艾勒奇',
    ].join('\n'),
    forms: [
      'id,identifier,form_identifier,pokemon_id,is_default',
      '1,bulbasaur,,1,1',
      '10142,aerodactyl-mega,mega,10042,0',
      '10031,deoxys-attack,attack,10001,0',
    ].join('\n'),
    formNames: [
      'pokemon_form_id,local_language_id,form_name,pokemon_name',
      '10142,9,Mega Aerodactyl,',
      '10142,12,超级化石翼龙,',
      '10031,12,攻击形态,',
    ].join('\n'),
  }
}
```

派生结果（默认 `ev = 32`、`nature = 'boosted'`）供后续任务断言时复用：

| pokemonId | nameZh | formLabel | base | speed | order |
| --- | --- | --- | --- | --- | --- |
| 898 | 雷吉艾勒奇 | null | 200 | 277 | 952 |
| 10042 | 化石翼龙 | 超级 | 150 | 222 | 550 |
| 10001 | 代欧奇希斯 | 攻击形态 | 150 | 222 | 560 |
| 3 | venusaur（无中文名） | null | 80 | 145 | 3 |
| 1 | 妙蛙种子 | null | 45 | 106 | 1 |
| 9999 | — 被过滤（无 stat_id=6） | | | | |

- [ ] **Step 2: 写失败测试**

创建 `src/__tests__/buildSpeedTable.spec.ts`：

```ts
import { describe, expect, it } from 'vitest'

import { buildSpeedTable, normalizeFormLabel } from '../lib/speed/buildSpeedTable'
import { minimalCsv } from './fixtures/pokeCsv'

describe('buildSpeedTable', () => {
  const entries = buildSpeedTable(minimalCsv())

  it('过滤掉没有速度行的 pokemon，其余按 CSV 原序返回', () => {
    expect(entries.map((e) => e.pokemonId)).toEqual([1, 3, 898, 10042, 10001])
  })

  it('只取 stat_id=6 的 base_stat 作为速度种族值', () => {
    expect(entries.find((e) => e.pokemonId === 1)?.baseSpeed).toBe(45)
    expect(entries.find((e) => e.pokemonId === 898)?.baseSpeed).toBe(200)
  })

  it('中文名按 species_id 关联，并忽略其他语言', () => {
    expect(entries.find((e) => e.pokemonId === 1)?.nameZh).toBe('妙蛙种子')
    expect(entries.find((e) => e.pokemonId === 898)?.nameZh).toBe('雷吉艾勒奇')
  })

  it('中文名缺失时回退可读化的 identifier', () => {
    // species 3 在 speciesNames 里没有任何 zh-hans 行
    expect(entries.find((e) => e.pokemonId === 3)?.nameZh).toBe('venusaur')
  })

  it('form_identifier 为空的普通形态不给标签', () => {
    expect(entries.find((e) => e.pokemonId === 1)?.formLabel).toBeNull()
    expect(entries.find((e) => e.pokemonId === 898)?.formLabel).toBeNull()
  })

  it('形态标签来自官方中文名，并去掉物种名前后缀', () => {
    expect(entries.find((e) => e.pokemonId === 10042)?.formLabel).toBe('超级')
    expect(entries.find((e) => e.pokemonId === 10001)?.formLabel).toBe('攻击形态')
  })

  it('形态缺中文名时回退 form_identifier', () => {
    const raw = minimalCsv()
    raw.formNames = ['pokemon_form_id,local_language_id,form_name,pokemon_name', '10031,9,Attack Forme,'].join(
      '\n',
    )
    expect(buildSpeedTable(raw).find((e) => e.pokemonId === 10001)?.formLabel).toBe('attack')
  })

  it('世代缺失时为 0', () => {
    expect(entries.find((e) => e.pokemonId === 1)?.generation).toBe(1)
    expect(entries.find((e) => e.pokemonId === 898)?.generation).toBe(8)
    expect(entries.find((e) => e.pokemonId === 10042)?.generation).toBe(1)
  })

  it('保留 order 供同档位稳定排序', () => {
    expect(entries.find((e) => e.pokemonId === 10042)?.order).toBe(550)
    expect(entries.find((e) => e.pokemonId === 10001)?.order).toBe(560)
  })
})

describe('normalizeFormLabel', () => {
  it('去掉物种名后剩余即标签', () => {
    expect(normalizeFormLabel('超级化石翼龙', '化石翼龙', 'mega')).toBe('超级')
    expect(normalizeFormLabel('清洗洛托姆', '洛托姆', 'wash')).toBe('清洗')
  })

  it('不含物种名时原样保留', () => {
    expect(normalizeFormLabel('攻击形态', '代欧奇希斯', 'attack')).toBe('攻击形态')
  })

  it('去完为空则回退原文', () => {
    expect(normalizeFormLabel('化石翼龙', '化石翼龙', 'mega')).toBe('化石翼龙')
  })

  it('没有中文形态名时回退 identifier 的可读形式', () => {
    expect(normalizeFormLabel('', '洛托姆', 'rotom-wash')).toBe('rotom wash')
  })

  it('物种名为空时不做剥离，避免逐字符切分', () => {
    expect(normalizeFormLabel('攻击形态', '', 'attack')).toBe('攻击形态')
  })
})
```

- [ ] **Step 3: 运行测试，确认失败**

Run: `pnpm exec vitest run src/__tests__/buildSpeedTable.spec.ts`
Expected: FAIL —— 无法解析 `../lib/speed/buildSpeedTable`

- [ ] **Step 4: 写实现**

创建 `src/lib/speed/buildSpeedTable.ts`：

```ts
import { parseCsv, field, numberField } from '../pokeapi/csv'
import type { RawCsvSet } from '../pokeapi/sources'
import type { SpeedEntry } from './types'

const SPEED_STAT_ID = '6'
const ZH_HANS = '12'

function readable(identifier: string): string {
  return identifier.replace(/-/g, ' ')
}

/**
 * PokeAPI 的中文形态名风格不一：有的是「攻击形态」，有的是完整名「超级化石翼龙」。
 * 去掉物种名子串即可归一化成标签。用 split/join 而不是 RegExp，避免中文名里的
 * 特殊字符被当成模式，也避免 speciesZh 为空串时逐字符切分。
 */
export function normalizeFormLabel(
  formNameZh: string,
  speciesZh: string,
  formIdentifier: string,
): string {
  if (formNameZh) {
    const stripped = speciesZh ? formNameZh.split(speciesZh).join('').trim() : formNameZh.trim()
    return stripped || formNameZh.trim()
  }
  return readable(formIdentifier)
}

interface FormInfo {
  formId: string
  formIdentifier: string
}

export function buildSpeedTable(raw: RawCsvSet): SpeedEntry[] {
  const speedById = new Map<string, number>()
  for (const row of parseCsv(raw.stats)) {
    const pokemonId = field(row, 'pokemon_id')
    if (!pokemonId || field(row, 'stat_id') !== SPEED_STAT_ID) continue
    speedById.set(pokemonId, numberField(row, 'base_stat'))
  }

  const speciesZhById = new Map<string, string>()
  for (const row of parseCsv(raw.speciesNames)) {
    if (field(row, 'local_language_id') !== ZH_HANS) continue
    const name = field(row, 'name')
    const speciesId = field(row, 'pokemon_species_id')
    if (name && speciesId) speciesZhById.set(speciesId, name)
  }

  const generationById = new Map<string, number>()
  for (const row of parseCsv(raw.species)) {
    const speciesId = field(row, 'id')
    if (speciesId) generationById.set(speciesId, numberField(row, 'generation_id'))
  }

  const formNameByFormId = new Map<string, string>()
  for (const row of parseCsv(raw.formNames)) {
    if (field(row, 'local_language_id') !== ZH_HANS) continue
    const name = field(row, 'form_name')
    const formId = field(row, 'pokemon_form_id')
    if (name && formId) formNameByFormId.set(formId, name)
  }

  const formByPokemonId = new Map<string, FormInfo>()
  for (const row of parseCsv(raw.forms)) {
    const formIdentifier = field(row, 'form_identifier')
    const pokemonId = field(row, 'pokemon_id')
    if (!formIdentifier || !pokemonId) continue
    if (!formByPokemonId.has(pokemonId)) {
      formByPokemonId.set(pokemonId, { formId: field(row, 'id'), formIdentifier })
    }
  }

  const entries: SpeedEntry[] = []
  for (const row of parseCsv(raw.pokemon)) {
    const pokemonId = field(row, 'id')
    if (!pokemonId) continue
    const baseSpeed = speedById.get(pokemonId)
    if (baseSpeed === undefined) continue

    const speciesId = field(row, 'species_id')
    const speciesZh = speciesZhById.get(speciesId) ?? readable(field(row, 'identifier'))
    const form = formByPokemonId.get(pokemonId)

    entries.push({
      pokemonId: numberField(row, 'id'),
      speciesId: numberField(row, 'species_id'),
      nameZh: speciesZh,
      formLabel: form
        ? normalizeFormLabel(formNameByFormId.get(form.formId) ?? '', speciesZh, form.formIdentifier)
        : null,
      baseSpeed,
      generation: generationById.get(speciesId) ?? 0,
      order: numberField(row, 'order'),
    })
  }
  return entries
}
```

关联键说明：`pokemon_forms.pokemon_id` 指向 `pokemon.csv.id`（实测 `/pokemon-form/deoxys-attack` → form id 10031、pokemon id 10001），形态中文名再用 `pokemon_forms.id` 去 `pokemon_form_names.pokemon_form_id` 取。

- [ ] **Step 5: 运行测试，确认通过**

Run: `pnpm exec vitest run src/__tests__/buildSpeedTable.spec.ts`
Expected: PASS（14 个用例）

- [ ] **Step 6: 提交**

```bash
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || echo "非 git 仓库：跳过提交，记录检查点"
git add src/lib/speed/buildSpeedTable.ts src/__tests__/fixtures/pokeCsv.ts src/__tests__/buildSpeedTable.spec.ts
git commit -m "feat(speed-line): build speed table from pokeapi csv"
```

---

### Task 5: Pinia store（加载状态机 + 缓存 + 派生档位）

**Files:**
- Create: `src/stores/speedline.ts`
- Test: `src/__tests__/speedline.store.spec.ts`

**Interfaces:**
- Consumes: `fetchCsvFiles`（Task 3）、`buildSpeedTable`（Task 4）、`speedStat` / `MAX_SPEED_EV`（Task 2）、`Nature` / `SpeedEntry` / `SpeedRowItem`（Task 2）
- Produces:
  - `const CACHE_KEY = 'speedline-entries-v1'`
  - `const CACHE_TTL_MS: number`（7 天）
  - `type LoadStatus = 'idle' | 'loading' | 'ready' | 'error'`
  - `useSpeedLineStore()` → `{ status, degraded, errorMessage, entries, ev, nature, query, generation, visibleCount, speedRows, load, ensureLoaded, clearFilters }`
    - `load(force?: boolean): Promise<void>`
    - `ensureLoaded(): Promise<void>`
    - `clearFilters(): void`

- [ ] **Step 1: 写失败测试**

创建 `src/__tests__/speedline.store.spec.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

import { CACHE_KEY, CACHE_TTL_MS, useSpeedLineStore } from '../stores/speedline'
import { minimalCsv } from './fixtures/pokeCsv'

const okResponse = (body: string) => ({ ok: true, status: 200, text: async () => body })

function stubFetchSuccess() {
  const fetchMock = vi.fn(async (input: string) => {
    const raw = minimalCsv()
    const text = input.endsWith('pokemon.csv')
      ? raw.pokemon
      : input.endsWith('pokemon_stats.csv')
        ? raw.stats
        : input.endsWith('pokemon_species.csv')
          ? raw.species
          : input.endsWith('pokemon_species_names.csv')
            ? raw.speciesNames
            : input.endsWith('pokemon_forms.csv')
              ? raw.forms
              : raw.formNames
    return okResponse(text)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function seedCache(entries: unknown[], fetchedAt = Date.now()) {
  localStorage.setItem(CACHE_KEY, JSON.stringify({ fetchedAt, entries }))
}

beforeEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
  setActivePinia(createPinia())
})

describe('加载状态机', () => {
  it('首次加载成功后写入缓存并置为 ready', async () => {
    stubFetchSuccess()
    const store = useSpeedLineStore()

    await store.ensureLoaded()

    expect(store.status).toBe('ready')
    expect(store.entries).toHaveLength(5)
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null')
    expect(cached.entries).toHaveLength(5)
    expect(typeof cached.fetchedAt).toBe('number')
  })

  it('缓存未过期时不再发请求', async () => {
    const fetchMock = stubFetchSuccess()
    seedCache([
      {
        pokemonId: 898,
        speciesId: 898,
        nameZh: '雷吉艾勒奇',
        formLabel: null,
        baseSpeed: 200,
        generation: 8,
        order: 952,
      },
    ])
    const store = useSpeedLineStore()

    await store.ensureLoaded()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(store.status).toBe('ready')
    expect(store.entries[0]?.nameZh).toBe('雷吉艾勒奇')
    expect(store.degraded).toBe(false)
  })

  it('缓存过期时重新拉取', async () => {
    const fetchMock = stubFetchSuccess()
    seedCache([], Date.now() - CACHE_TTL_MS - 1000)
    const store = useSpeedLineStore()

    await store.ensureLoaded()

    expect(fetchMock).toHaveBeenCalledTimes(6)
    expect(store.entries).toHaveLength(5)
  })

  it('拉取失败但有缓存时降级使用旧数据', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, text: async () => '' })))
    // 缓存须已过期，否则 ensureLoaded() 会短路跳过网络，永远不会进入降级分支
    seedCache(
      [
        {
          pokemonId: 1,
          speciesId: 1,
          nameZh: '妙蛙种子',
          formLabel: null,
          baseSpeed: 45,
          generation: 1,
          order: 1,
        },
      ],
      Date.now() - CACHE_TTL_MS - 1000,
    )
    const store = useSpeedLineStore()

    await store.ensureLoaded()

    expect(store.status).toBe('ready')
    expect(store.degraded).toBe(true)
    expect(store.errorMessage).toContain('503')
    expect(store.entries[0]?.nameZh).toBe('妙蛙种子')
  })

  it('拉取失败且无缓存时置为 error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }))
    const store = useSpeedLineStore()

    await store.ensureLoaded()

    expect(store.status).toBe('error')
    expect(store.errorMessage).toContain('Failed to fetch')
    expect(store.entries).toEqual([])
  })

  it('并发调用只发一次请求', async () => {
    const fetchMock = stubFetchSuccess()
    const store = useSpeedLineStore()

    await Promise.all([store.ensureLoaded(), store.ensureLoaded()])

    expect(fetchMock).toHaveBeenCalledTimes(6)
  })

  it('load(true) 忽略缓存强制重拉', async () => {
    const fetchMock = stubFetchSuccess()
    seedCache([])
    const store = useSpeedLineStore()

    await store.load(true)

    expect(fetchMock).toHaveBeenCalledTimes(6)
  })
})

describe('speedRows 派生', () => {
  beforeEach(() => {
    stubFetchSuccess()
  })

  it('默认满速努力值 + 加速性格，按速度降序并标记档位', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()

    expect(store.speedRows.map((r) => r.speed)).toEqual([277, 222, 222, 145, 106])
    expect(store.speedRows.map((r) => r.tierStart)).toEqual([true, true, false, true, true])
    expect(store.speedRows.map((r) => r.tierCount)).toEqual([1, 2, 0, 1, 1])
  })

  it('同档位内按 order 稳定排序', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()

    expect(store.speedRows[1]?.entry.pokemonId).toBe(10042)
    expect(store.speedRows[2]?.entry.pokemonId).toBe(10001)
  })

  it('努力值改为 0 时全部重算并重排（性格仍为加速）', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()
    store.ev = 0

    expect(store.speedRows.map((r) => r.speed)).toEqual([242, 187, 187, 110, 71])
    expect(store.speedRows.map((r) => r.tierCount)).toEqual([1, 2, 0, 1, 1])
  })

  it('加速性格用 1.1 系数（默认状态即加速）', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()

    expect(store.nature).toBe('boosted')
    expect(store.speedRows[0]?.speed).toBe(277)
  })

  it('中性与减速性格分别用 1.0 / 0.9 系数', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()

    store.nature = 'neutral'
    expect(store.speedRows[0]?.speed).toBe(252)

    store.nature = 'hindered'
    expect(store.speedRows[0]?.speed).toBe(226)
  })

  it('搜索命中中文名或形态标签', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()

    store.query = '化石'
    expect(store.speedRows.map((r) => r.entry.pokemonId)).toEqual([10042])

    store.query = '攻击'
    expect(store.speedRows.map((r) => r.entry.pokemonId)).toEqual([10001])

    store.query = '不存在'
    expect(store.speedRows).toEqual([])
    expect(store.visibleCount).toBe(0)
  })

  it('按世代筛选，clearFilters 复位搜索与世代', async () => {
    const store = useSpeedLineStore()
    await store.ensureLoaded()

    store.generation = 3
    expect(store.speedRows.map((r) => r.entry.pokemonId)).toEqual([10001])

    store.query = 'x'
    store.clearFilters()

    expect(store.query).toBe('')
    expect(store.generation).toBeNull()
    expect(store.visibleCount).toBe(5)
  })
})

describe('缓存健壮性', () => {
  it('缓存内容损坏时按无缓存处理并重新拉取', async () => {
    const fetchMock = stubFetchSuccess()
    localStorage.setItem(CACHE_KEY, '{not json')
    const store = useSpeedLineStore()

    await store.ensureLoaded()

    expect(fetchMock).toHaveBeenCalledTimes(6)
    expect(store.status).toBe('ready')
    expect(store.entries).toHaveLength(5)
  })

  it('缓存结构不合法（缺 entries）时忽略缓存', async () => {
    const fetchMock = stubFetchSuccess()
    localStorage.setItem(CACHE_KEY, JSON.stringify({ fetchedAt: Date.now(), payload: [] }))
    const store = useSpeedLineStore()

    await store.ensureLoaded()

    expect(fetchMock).toHaveBeenCalledTimes(6)
  })

  it('localStorage 写入抛错时不影响数据可用', async () => {
    stubFetchSuccess()
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    const store = useSpeedLineStore()

    await store.ensureLoaded()

    expect(store.status).toBe('ready')
    expect(store.entries).toHaveLength(5)
    setItem.mockRestore()
  })
})
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `pnpm exec vitest run src/__tests__/speedline.store.spec.ts`
Expected: FAIL —— 无法解析 `../stores/speedline`

- [ ] **Step 3: 写实现**

创建 `src/stores/speedline.ts`：

```ts
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

import { buildSpeedTable } from '../lib/speed/buildSpeedTable'
import { MAX_SPEED_EV, speedStat } from '../lib/speed/stats'
import { fetchCsvFiles } from '../lib/pokeapi/sources'
import type { Nature, SpeedEntry, SpeedRowItem } from '../lib/speed/types'

export const CACHE_KEY = 'speedline-entries-v1'
export const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error'

interface CachedPayload {
  fetchedAt: number
  entries: SpeedEntry[]
}

function isValidEntry(value: unknown): value is SpeedEntry {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Partial<SpeedEntry>
  if (typeof entry.pokemonId !== 'number') return false
  if (typeof entry.nameZh !== 'string') return false
  if (typeof entry.baseSpeed !== 'number') return false
  if (typeof entry.generation !== 'number') return false
  if (typeof entry.order !== 'number') return false
  const formLabel = entry.formLabel
  return formLabel === null || formLabel === undefined || typeof formLabel === 'string'
}

function readCache(): CachedPayload | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !Array.isArray((parsed as CachedPayload).entries) ||
      typeof (parsed as CachedPayload).fetchedAt !== 'number'
    ) {
      return null
    }
    const payload = parsed as CachedPayload
    // 逐条校验：脏条目会让 filtered/speedRows 在渲染期抛错，剔除后若无有效数据则按缓存未命中处理
    const entries = (payload.entries as unknown[]).filter(isValidEntry)
    if (entries.length === 0) return null
    return { fetchedAt: payload.fetchedAt, entries }
  } catch {
    return null
  }
}

function writeCache(entries: SpeedEntry[]): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ fetchedAt: Date.now(), entries }))
  } catch {
    // 配额不足或隐私模式：忽略，仅保留内存态
  }
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export const useSpeedLineStore = defineStore('speedline', () => {
  const status = ref<LoadStatus>('idle')
  const degraded = ref(false)
  const errorMessage = ref('')
  const entries = ref<SpeedEntry[]>([])

  const ev = ref<number>(MAX_SPEED_EV)
  const nature = ref<Nature>('boosted')
  const query = ref('')
  const generation = ref<number | null>(null)

  let inflight: Promise<void> | null = null

  async function load(force = false): Promise<void> {
    if (inflight) return inflight

    const cached = readCache()
    if (!force && cached && Date.now() - cached.fetchedAt <= CACHE_TTL_MS) {
      entries.value = cached.entries
      status.value = 'ready'
      degraded.value = false
      errorMessage.value = ''
      return
    }

    inflight = (async () => {
      status.value = 'loading'
      try {
        const built = buildSpeedTable(await fetchCsvFiles())
        entries.value = built
        writeCache(built)
        degraded.value = false
        errorMessage.value = ''
        status.value = 'ready'
      } catch (err) {
        errorMessage.value = messageOf(err)
        if (cached && cached.entries.length > 0) {
          entries.value = cached.entries
          degraded.value = true
          status.value = 'ready'
        } else {
          entries.value = []
          status.value = 'error'
        }
      } finally {
        inflight = null
      }
    })()

    return inflight
  }

  function ensureLoaded(): Promise<void> {
    if (status.value === 'loading') return inflight ?? Promise.resolve()
    if (status.value === 'ready' && entries.value.length > 0) return Promise.resolve()
    if (status.value === 'error') return Promise.resolve()
    return load()
  }

  const filtered = computed(() => {
    const needle = query.value.trim().toLowerCase()
    return entries.value.filter((entry) => {
      if (generation.value !== null && entry.generation !== generation.value) return false
      if (!needle) return true
      return (
        entry.nameZh.toLowerCase().includes(needle) ||
        (entry.formLabel?.toLowerCase().includes(needle) ?? false)
      )
    })
  })

  const visibleCount = computed(() => filtered.value.length)

  const speedRows = computed<SpeedRowItem[]>(() => {
    const items = filtered.value
      .map((entry) => ({
        entry,
        speed: speedStat({ baseSpeed: entry.baseSpeed, ev: ev.value, nature: nature.value }),
      }))
      .sort((a, b) => b.speed - a.speed || a.entry.order - b.entry.order)

    const sizes = new Map<number, number>()
    for (const item of items) sizes.set(item.speed, (sizes.get(item.speed) ?? 0) + 1)

    let previous: number | null = null
    return items.map((item) => {
      const tierStart = previous === null || previous !== item.speed
      previous = item.speed
      return { ...item, tierStart, tierCount: tierStart ? (sizes.get(item.speed) ?? 1) : 0 }
    })
  })

  function clearFilters(): void {
    query.value = ''
    generation.value = null
  }

  return {
    status,
    degraded,
    errorMessage,
    entries,
    ev,
    nature,
    query,
    generation,
    visibleCount,
    speedRows,
    load,
    ensureLoaded,
    clearFilters,
  }
})
```

- [ ] **Step 4: 运行测试，确认通过**

Run: `pnpm exec vitest run src/__tests__/speedline.store.spec.ts`
Expected: PASS（21 个用例：加载状态机 7 + speedRows 派生 7 + 缓存健壮性 7）

- [ ] **Step 5: 类型检查**

Run: `pnpm type-check`
Expected: 无错误（若有 `ref` 解包或 `SpeedEntry[]` 推断问题，用 `entries.value = built` 保持原样，不要加 `as` 断言绕过）

- [ ] **Step 6: 提交**

```bash
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || echo "非 git 仓库：跳过提交，记录检查点"
git add src/stores/speedline.ts src/__tests__/speedline.store.spec.ts
git commit -m "feat(speed-line): add speedline store with csv loading and cache"
```

---

### Task 6: SpeedRow 组件

**Files:**
- Create: `src/components/speed/SpeedRow.vue`
- Test: `src/__tests__/SpeedRow.spec.ts`

**Interfaces:**
- Consumes: `spriteUrl`（Task 3）、`badgeText`（Task 2）、`SpeedRowItem` / `Nature`（Task 2）
- Produces: `SpeedRow.vue`，props `{ item: SpeedRowItem; ev: number; nature: Nature }`；固定行高 `h-16`（64px，与 Task 8 的 `VirtualScroller :item-size="64"` 必须一致）；测试锚点 `data-test="tier-value"` / `data-test="tier-count"` / `data-test="badge"` / `data-test="form-label"`

- [ ] **Step 1: 写失败测试**

创建 `src/__tests__/SpeedRow.spec.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import SpeedRow from '../components/speed/SpeedRow.vue'
import type { SpeedEntry, SpeedRowItem } from '../lib/speed/types'

const regieleki: SpeedEntry = {
  pokemonId: 898,
  speciesId: 898,
  nameZh: '雷吉艾勒奇',
  formLabel: null,
  baseSpeed: 200,
  generation: 8,
  order: 952,
}

const row = (overrides: Partial<SpeedRowItem> = {}): SpeedRowItem => ({
  entry: regieleki,
  speed: 277,
  tierStart: true,
  tierCount: 1,
  ...overrides,
})

describe('SpeedRow', () => {
  it('渲染档位值、种族值、中文名与徽章', () => {
    const wrapper = mount(SpeedRow, { props: { item: row(), ev: 32, nature: 'boosted' } })

    expect(wrapper.get('[data-test="tier-value"]').text()).toBe('277')
    expect(wrapper.text()).toContain('雷吉艾勒奇')
    expect(wrapper.text()).toContain('200')
    expect(wrapper.get('[data-test="badge"]').text()).toBe('32+')
  })

  it('非档首行不显示速度值', () => {
    const wrapper = mount(SpeedRow, {
      props: { item: row({ tierStart: false, tierCount: 0, speed: 222 }), ev: 32, nature: 'boosted' },
    })

    expect(wrapper.get('[data-test="tier-value"]').text()).toBe('')
    expect(wrapper.find('[data-test="tier-count"]').exists()).toBe(false)
  })

  it('档首且成员多于 1 时显示成员数', () => {
    const wrapper = mount(SpeedRow, { props: { item: row({ tierCount: 2 }), ev: 32, nature: 'neutral' } })

    expect(wrapper.get('[data-test="tier-count"]').text()).toBe('2')
    expect(wrapper.get('[data-test="badge"]').text()).toBe('32')
  })

  it('有形态标签时渲染 chip，无标签时不渲染', () => {
    const withForm = mount(SpeedRow, {
      props: {
        item: row({ entry: { ...regieleki, formLabel: '超级' } }),
        ev: 16,
        nature: 'hindered',
      },
    })
    expect(withForm.get('[data-test="form-label"]').text()).toBe('超级')
    expect(withForm.get('[data-test="badge"]').text()).toBe('16-')

    const withoutForm = mount(SpeedRow, { props: { item: row(), ev: 32, nature: 'neutral' } })
    expect(withoutForm.find('[data-test="form-label"]').exists()).toBe(false)
  })

  it('sprite 用 lazy 加载并带替代文本', () => {
    const wrapper = mount(SpeedRow, { props: { item: row(), ev: 32, nature: 'neutral' } })
    const img = wrapper.get('img')

    expect(img.attributes('src')).toBe(
      'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/898.png',
    )
    expect(img.attributes('loading')).toBe('lazy')
    expect(img.attributes('alt')).toBe('雷吉艾勒奇')
  })

  it('sprite 加载失败时用精灵球占位替代，行内容仍完整', async () => {
    const wrapper = mount(SpeedRow, { props: { item: row(), ev: 32, nature: 'neutral' } })

    await wrapper.get('img').trigger('error')

    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.get('[data-test="badge"]').text()).toBe('32')
    expect(wrapper.text()).toContain('雷吉艾勒奇')
  })
})
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `pnpm exec vitest run src/__tests__/SpeedRow.spec.ts`
Expected: FAIL —— 无法解析 `../components/speed/SpeedRow.vue`

- [ ] **Step 3: 写实现**

创建 `src/components/speed/SpeedRow.vue`：

```vue
<script setup lang="ts">
import { computed, ref } from 'vue'

import { spriteUrl } from '../../lib/pokeapi/sources'
import { badgeText } from '../../lib/speed/stats'
import type { Nature, SpeedRowItem } from '../../lib/speed/types'

const props = defineProps<{ item: SpeedRowItem; ev: number; nature: Nature }>()

const sprite = computed(() => spriteUrl(props.item.entry.pokemonId))
const badge = computed(() => badgeText(props.ev, props.nature))
const imageFailed = ref(false)
</script>

<template>
  <div class="flex h-16 items-center gap-3 border-t border-pk-line px-4">
    <span class="flex w-16 shrink-0 flex-col items-end">
      <span
        data-test="tier-value"
        class="text-lg font-bold leading-tight tabular-nums text-pk-ink"
        >{{ item.tierStart ? item.speed : '' }}</span
      >
      <span
        v-if="item.tierCount > 1"
        class="text-[11px] leading-none tabular-nums text-pk-muted"
        ><span data-test="tier-count">{{ item.tierCount }}</span> 只</span
      >
    </span>

    <img
      v-if="!imageFailed"
      :src="sprite"
      :alt="item.entry.nameZh"
      loading="lazy"
      decoding="async"
      class="size-9 shrink-0"
      @error="imageFailed = true"
    />
    <span v-else class="pokeball-mark size-9 shrink-0 rounded-full opacity-40"></span>

    <span class="flex min-w-0 flex-1 items-center gap-2">
      <span class="truncate font-medium">{{ item.entry.nameZh }}</span>
      <span
        v-if="item.entry.formLabel"
        data-test="form-label"
        class="shrink-0 rounded-full bg-pk-red/10 px-2 py-0.5 text-[11px] font-medium text-pk-red-deep"
        >{{ item.entry.formLabel }}</span
      >
      <span class="shrink-0 text-xs tabular-nums text-pk-muted">{{ item.entry.baseSpeed }}</span>
    </span>

    <span
      data-test="badge"
      class="shrink-0 rounded-md bg-pk-red/10 px-2 py-1 text-xs font-semibold tabular-nums text-pk-red-deep"
      >{{ badge }}</span
    >
  </div>
</template>
```

- [ ] **Step 4: 运行测试，确认通过**

Run: `pnpm exec vitest run src/__tests__/SpeedRow.spec.ts`
Expected: PASS（6 个用例）

- [ ] **Step 5: 提交**

```bash
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || echo "非 git 仓库：跳过提交，记录检查点"
git add src/components/speed/SpeedRow.vue src/__tests__/SpeedRow.spec.ts
git commit -m "feat(speed-line): add speed row component with tier marker and badge"
```

---

### Task 7: SpeedControlBar 组件

**Files:**
- Create: `src/components/speed/SpeedControlBar.vue`
- Test: `src/__tests__/SpeedControlBar.spec.ts`

**Interfaces:**
- Consumes: PrimeVue `InputText` / `Select` / `Slider` / `SelectButton` / `Button`、`Nature`（Task 2）
- Produces: `SpeedControlBar.vue`
  - `v-model:ev`（`number`）、`v-model:nature`（`Nature`）、`v-model:query`（`string`）、`v-model:generation`（`number | null`）
  - emits `refresh: []`
  - 导出常量数组不在组件内共享：世代选项与性格选项在本文件内定义

- [ ] **Step 1: 写失败测试**

创建 `src/__tests__/SpeedControlBar.spec.ts`：

```ts
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import Slider from 'primevue/slider'

import SpeedControlBar from '../components/speed/SpeedControlBar.vue'

// jsdom 30 没有实现 window.matchMedia，而 PrimeVue 5 的 Select 在 mounted 里会调用全局
// matchMedia 绑定横竖屏监听，缺失会让整棵组件树挂载即抛错。仅补齐监听器契约，不改变断言。
beforeAll(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }))
})

const mountBar = (props = {}) =>
  mount(SpeedControlBar, {
    props: { ev: 32, nature: 'boosted', query: '', generation: null, ...props },
    global: { plugins: [PrimeVue] },
  })

describe('SpeedControlBar', () => {
  it('渲染四个控件与刷新按钮', () => {
    const wrapper = mountBar()

    expect(wrapper.find('input.p-inputtext').exists()).toBe(true)
    expect(wrapper.findComponent(Slider).exists()).toBe(true)
    expect(wrapper.findComponent(SelectButton).exists()).toBe(true)
    expect(wrapper.findComponent(Select).exists()).toBe(true)
    expect(wrapper.text()).toContain('速度努力值')
    expect(wrapper.text()).toContain('性格')
  })

  it('滑块范围 0-32 且反映当前努力值', () => {
    const wrapper = mountBar({ ev: 16 })
    const slider = wrapper.findComponent(Slider)

    expect(slider.props('min')).toBe(0)
    expect(slider.props('max')).toBe(32)
    expect(slider.props('modelValue')).toBe(16)

    // v-model 双向绑定契约：滑块的 update:modelValue 必须回传为 update:ev，
    // 否则 Task 8 的 v-model:ev 会被单向绑定悄悄打断。
    slider.vm.$emit('update:modelValue', 8)
    expect(wrapper.emitted('update:ev')?.[0]).toEqual([8])
  })

  it('性格切换回传 update:nature', () => {
    const wrapper = mountBar()
    const selectButton = wrapper.findComponent(SelectButton)

    expect(selectButton.props('options')!.map((o: { value: string }) => o.value)).toEqual([
      'boosted',
      'neutral',
      'hindered',
    ])
    // 标签与值的配对也要钉死：交换 加速/减速 标签会让页面上的 EV 语义反转。
    expect(selectButton.props('options')).toEqual([
      { label: '加速', value: 'boosted' },
      { label: '中性', value: 'neutral' },
      { label: '减速', value: 'hindered' },
    ])

    selectButton.vm.$emit('update:modelValue', 'hindered')
    expect(wrapper.emitted('update:nature')?.[0]).toEqual(['hindered'])
  })

  it('世代选择回传 update:generation，含“全部”选项', () => {
    const wrapper = mountBar()
    const select = wrapper.findComponent(Select)

    expect(select.props('options')![0]).toEqual({ label: '全部世代', value: null })
    expect(select.props('options')).toHaveLength(10)
    // 钉死全部 10 项的 label↔value 配对，防 value: index 的 1-9 偏移通过测试。
    expect(select.props('options')).toEqual([
      { label: '全部世代', value: null },
      { label: '第 1 世代', value: 1 },
      { label: '第 2 世代', value: 2 },
      { label: '第 3 世代', value: 3 },
      { label: '第 4 世代', value: 4 },
      { label: '第 5 世代', value: 5 },
      { label: '第 6 世代', value: 6 },
      { label: '第 7 世代', value: 7 },
      { label: '第 8 世代', value: 8 },
      { label: '第 9 世代', value: 9 },
    ])

    select.vm.$emit('update:modelValue', 3)
    expect(wrapper.emitted('update:generation')?.[0]).toEqual([3])
  })

  it('搜索框输入后回传 update:query', async () => {
    const wrapper = mountBar()

    await wrapper.find('input.p-inputtext').setValue('化石')

    // tsconfig.vitest.json 的 lib: [] 未带 ES2022，Array.prototype.at 不可用，等价取末次事件
    const queryEvents = wrapper.emitted('update:query')
    expect(queryEvents?.[queryEvents.length - 1]).toEqual(['化石'])
  })

  it('点击刷新按钮回传 refresh', async () => {
    const wrapper = mountBar()
    const refresh = wrapper.findAll('button').find((b) => b.text().includes('刷新'))

    expect(refresh).toBeDefined()
    await refresh?.trigger('click')
    expect(wrapper.emitted('refresh')).toHaveLength(1)
  })
})
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `pnpm exec vitest run src/__tests__/SpeedControlBar.spec.ts`
Expected: FAIL —— 无法解析 `../components/speed/SpeedControlBar.vue`

- [ ] **Step 3: 写实现**

创建 `src/components/speed/SpeedControlBar.vue`：

```vue
<script setup lang="ts">
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import Slider from 'primevue/slider'

import { MAX_SPEED_EV } from '../../lib/speed/stats'
import type { Nature } from '../../lib/speed/types'

const ev = defineModel<number>('ev', { required: true })
const nature = defineModel<Nature>('nature', { required: true })
const query = defineModel<string>('query', { required: true })
const generation = defineModel<number | null>('generation', { required: true })

const emit = defineEmits<{ refresh: [] }>()

const natureOptions: { label: string; value: Nature }[] = [
  { label: '加速', value: 'boosted' },
  { label: '中性', value: 'neutral' },
  { label: '减速', value: 'hindered' },
]

const generationOptions: { label: string; value: number | null }[] = [
  { label: '全部世代', value: null },
  ...Array.from({ length: 9 }, (_, index) => ({ label: `第 ${index + 1} 世代`, value: index + 1 })),
]
</script>

<template>
  <section
    class="animate-rise flex flex-wrap items-end gap-x-6 gap-y-4 rounded-xl border border-pk-line bg-white p-4 shadow-sm"
    aria-label="速度线筛选"
  >
    <label class="flex flex-col gap-1.5 text-xs font-medium text-pk-muted">
      <span>搜索</span>
      <InputText
        v-model="query"
        placeholder="宝可梦中文名"
        class="w-56"
        aria-label="搜索宝可梦"
      />
    </label>

    <label class="flex flex-col gap-1.5 text-xs font-medium text-pk-muted">
      <span>世代</span>
      <Select
        v-model="generation"
        :options="generationOptions"
        option-label="label"
        option-value="value"
        class="w-40"
        aria-label="按世代筛选"
      />
    </label>

    <div class="flex min-w-52 flex-col gap-1.5 text-xs font-medium text-pk-muted">
      <span
        >速度努力值 <span class="tabular-nums text-pk-ink">{{ ev }}</span> /
        {{ MAX_SPEED_EV }}</span
      >
      <Slider
        v-model="ev"
        :min="0"
        :max="MAX_SPEED_EV"
        :step="1"
        aria-label="速度努力值"
        class="w-full"
      />
    </div>

    <div class="flex flex-col gap-1.5 text-xs font-medium text-pk-muted">
      <span>性格</span>
      <SelectButton
        v-model="nature"
        :options="natureOptions"
        option-label="label"
        option-value="value"
        aria-label="性格"
      />
    </div>

    <Button
      label="刷新数据"
      icon="pi pi-refresh"
      severity="secondary"
      text
      size="small"
      class="mb-1 ml-auto"
      @click="emit('refresh')"
    />
  </section>
</template>
```

> **实测补充（Task 9 浏览器验收发现的 Critical 缺陷）：`option-value="value"` 不可省略。**
> `Select` / `SelectButton` 绑定的 `v-model` 是原始值（`Nature` 字符串、`number | null`），而选项是
> `{ label, value }` 对象。只写 `option-label` 时，PrimeVue 会把**整个选项对象**写进 model，
> 于是 `nature` 变成 `{ label: '减速', value: 'hindered' }`，`speedStat` 走不进 boosted/hindered
> 分支而静默落回中性（首档 277→252、徽章 `32+`→`32`），`generation` 同理永远匹配不到条目（列表清空）。
> `Select` 上的 `:show-clear` 一并移除：`null` 已经是「全部世代」选项的 value，清除图标是同一状态转换的重复可供性。
> **为什么单元测试抓不到：** 既有用例直接 `slider.vm.$emit('update:modelValue', …)` 投递原始值，
> 绕过了选项→值的映射层。回归用例必须驱动真实 DOM（`trigger('click')` 点渲染出的按钮、
> 打开浮层点 `[role="option"]`）并断言 emit 的是原始值。

- [ ] **Step 4: 运行测试，确认通过**

Run: `pnpm exec vitest run src/__tests__/SpeedControlBar.spec.ts`
Expected: PASS（6 个用例）。若「点击刷新」用例找不到按钮，检查 `label` 是否渲染为按钮文本（PrimeVue Button 的 `label` prop 会渲染进 `<span class="p-button-label">`）——不要改测试断言成 `find('button')` 通配。

- [ ] **Step 5: 提交**

```bash
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || echo "非 git 仓库：跳过提交，记录检查点"
git add src/components/speed/SpeedControlBar.vue src/__tests__/SpeedControlBar.spec.ts
git commit -m "feat(speed-line): add control bar for ev, nature and filters"
```

---

### Task 8: 页面、路由与导航

**Files:**
- Create: `src/views/SpeedLineView.vue`
- Create: `src/__tests__/setup.ts`（共享 `matchMedia` stub，从 Task 7 spec 上提）
- Modify: `vitest.config.ts`（加 `setupFiles`）
- Modify: `src/router/index.ts`
- Modify: `src/components/TopNavBar.vue`
- Modify: `src/__tests__/App.spec.ts`
- Modify: `src/__tests__/SpeedControlBar.spec.ts`（删局部 `beforeAll` stub）
- Test: `src/__tests__/SpeedLineView.spec.ts`

**Interfaces:**
- Consumes: `useSpeedLineStore`（Task 5）、`SpeedControlBar`（Task 7）、`SpeedRow`（Task 6）、`src/assets/images/banner.png`、`src/assets/images/pokeball-empty.png`
- Produces: 路由 `{ path: '/speed-line', name: 'speed-line' }`；导航第二项「速度线」

- [ ] **Step 1: 写页面失败测试**

创建 `src/__tests__/SpeedLineView.spec.ts`。`VirtualScroller` 在 jsdom 中容器高度为 0、不会渲染任何行，所以用透传 stub 渲染全部 `items`——这测的是我们的装配逻辑，不是虚拟化库本身。

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'

import SpeedLineView from '../views/SpeedLineView.vue'
import { minimalCsv } from './fixtures/pokeCsv'

const okResponse = (body: string) => ({ ok: true, status: 200, text: async () => body })

function stubFetch() {
  const raw = minimalCsv()
  const byName: Record<string, string> = {
    'pokemon.csv': raw.pokemon,
    'pokemon_stats.csv': raw.stats,
    'pokemon_species.csv': raw.species,
    'pokemon_species_names.csv': raw.speciesNames,
    'pokemon_forms.csv': raw.forms,
    'pokemon_form_names.csv': raw.formNames,
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const name = input.split('/').pop() ?? ''
      return okResponse(byName[name] ?? '')
    }),
  )
}

const passthroughScroller = {
  name: 'VirtualScroller',
  props: { items: { type: Array, default: () => [] } },
  template: `
    <div class="scroller-stub">
      <div v-for="(item, index) in items" :key="item.entry.pokemonId">
        <slot name="item" :item="item" :options="{ index }" />
      </div>
    </div>
  `,
}

const mountView = () =>
  mount(SpeedLineView, {
    global: {
      plugins: [PrimeVue, createPinia()],
      stubs: { VirtualScroller: passthroughScroller },
    },
  })

beforeEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
  setActivePinia(createPinia())
})

describe('SpeedLineView', () => {
  it('加载完成后按速度降序展示档位与徽章', async () => {
    stubFetch()
    const wrapper = mountView()
    await flushPromises()

    expect(wrapper.text()).toContain('速度线')
    const tiers = wrapper.findAll('[data-test="tier-value"]').map((n) => n.text())
    expect(tiers).toEqual(['277', '222', '', '145', '106'])
    expect(wrapper.text()).toContain('雷吉艾勒奇')
    expect(wrapper.text()).toContain('超级')
    expect(wrapper.text()).toContain('32+')
  })

  it('拖动努力值滑块后数值同步下降', async () => {
    stubFetch()
    const wrapper = mountView()
    await flushPromises()

    expect(wrapper.get('[data-test="tier-value"]').text()).toBe('277')

    wrapper.findComponent({ name: 'Slider' }).vm.$emit('update:modelValue', 0)
    await flushPromises()

    expect(wrapper.get('[data-test="tier-value"]').text()).toBe('242')
    expect(wrapper.findAll('[data-test="badge"]').map((b) => b.text())).toContain('0+')
  })

  it('搜索无结果时显示空状态与清除筛选', async () => {
    stubFetch()
    const wrapper = mountView()
    await flushPromises()

    await wrapper.find('input.p-inputtext').setValue('不存在的名字')
    await flushPromises()

    expect(wrapper.findAll('[data-test="tier-value"]')).toHaveLength(0)
    expect(wrapper.text()).toContain('没有匹配的宝可梦')
    expect(wrapper.text()).toContain('清除筛选')
  })

  it('拉取失败且无缓存时显示错误卡与重试', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, text: async () => '' })))
    const wrapper = mountView()
    await flushPromises()

    expect(wrapper.text()).toContain('数据加载失败')
    expect(wrapper.text()).toContain('重试')
  })
})
```

> **实测补充（Task 8 评审 + Task 9 验收后的最终形态，落地文件为准）：**
> 1. **不能用 `vi.unstubAllGlobals()`。** stub 登记表按 worker 共享，它会把 Task 7 为 PrimeVue
>    `Select` 注册的 `matchMedia` stub 一起清掉，后续挂载抛 `matchMedia is not a function`。
>    最终实现改为在文件顶部捕获 `const originalFetch = globalThis.fetch`，并在 **`afterEach`**
>    （不是 `beforeEach`）里 `vi.stubGlobal('fetch', originalFetch)`——放 `beforeEach` 会让文件
>    出口残留最后一个用例的失败态 stub。`matchMedia` stub 也因此从各 spec 内联上提到共享的
>    `src/__tests__/setup.ts`，经 `vitest.config.ts` 的 `setupFiles` 注册。
> 2. **错误卡用例必须真的点「重试」。** 只断言文案渲染的话，把 `@click="store.load(true)"` 退化成
>    `store.ensureLoaded()` 也全绿——而 `ensureLoaded()` 在 `status === 'error'` 时直接 return
>    （`src/stores/speedline.ts:121`），重试就是死按钮。最终用例把失败 stub 换成成功 stub，
>    点真实按钮，断言「再次发请求 + 错误卡消失 + 档位重新出现」。
> 3. **补一个 refresh 用例钉死 force 语义。** 首轮成功已写入 7 天内缓存，所以 `@refresh` 若写成
>    `store.load()` 会被新鲜缓存短路、写成 `ensureLoaded()` 会在 ready 态直接 return——两者都是
>    0 次请求。断言「新 mock 被调用」即锁住 `load(true)`。
> 4. **透传 stub 的行 key 用 `item.entry.pokemonId`**（不是 `index`），与页面依赖的身份语义一致。
> 5. **`option-value` 端到端回归用例**（Task 9）：在本文件点 `.p-selectbutton` 里真实的「减速」DOM
>    按钮，断言首档 `226` 与 `32-` 徽章。控制栏单测只能证明组件 emit 了原始值，页面装配是否真的
>    接住要在这里测。
> 6. `vi.fn` 需要显式类型参数 `<input: string) => Promise<…>`，否则 oxlint
>    `vitest/require-mock-type-parameters` 报错。
> 7. 用例数因此是 **6 个**（不是原稿的 4 个）；全量 `vitest run` 为 **10 files / 81 passed**。

- [ ] **Step 2: 运行测试，确认失败**

Run: `pnpm exec vitest run src/__tests__/SpeedLineView.spec.ts`
Expected: FAIL —— 无法解析 `../views/SpeedLineView.vue`

- [ ] **Step 3: 写页面**

创建 `src/views/SpeedLineView.vue`：

```vue
<script setup lang="ts">
import { onMounted } from 'vue'

import Button from 'primevue/button'
import Skeleton from 'primevue/skeleton'
import VirtualScroller from 'primevue/virtualscroller'

import bannerImg from '../assets/images/banner.png'
import pokeballEmpty from '../assets/images/pokeball-empty.png'
import SpeedControlBar from '../components/speed/SpeedControlBar.vue'
import SpeedRow from '../components/speed/SpeedRow.vue'
import { useSpeedLineStore } from '../stores/speedline'

const store = useSpeedLineStore()

onMounted(() => {
  void store.ensureLoaded()
})
</script>

<template>
  <div>
    <section
      class="animate-fade-in relative overflow-hidden rounded-2xl border border-pk-line bg-cover bg-right"
      :style="{ backgroundImage: `url(${bannerImg})` }"
    >
      <div class="bg-gradient-to-r from-pk-surface via-pk-surface/90 to-transparent px-8 py-12 sm:px-10">
        <h2 class="text-3xl font-bold tracking-tight">速度线</h2>
        <p class="mt-2 max-w-md text-sm leading-relaxed text-pk-muted">
          50 级实战速度值从高到低分档，调整努力值与性格看看谁还能再快一点。
        </p>
      </div>
    </section>

    <SpeedControlBar
      class="mt-6"
      v-model:ev="store.ev"
      v-model:nature="store.nature"
      v-model:query="store.query"
      v-model:generation="store.generation"
      @refresh="store.load(true)"
    />

    <p
      v-if="store.degraded"
      class="mt-4 rounded-lg bg-pk-red/10 px-4 py-2.5 text-sm text-pk-red-deep"
    >
      当前展示的是本地缓存数据（离线），最近一次拉取失败：{{ store.errorMessage }}
    </p>

    <section
      v-if="store.status === 'error'"
      class="animate-fade-in mt-6 rounded-xl border border-pk-line bg-white p-8 text-center shadow-sm"
    >
      <p class="font-medium text-pk-red-deep">数据加载失败</p>
      <p class="mt-1 text-sm text-pk-muted">{{ store.errorMessage }}</p>
      <Button label="重试" icon="pi pi-refresh" class="mt-4" @click="store.load(true)" />
    </section>

    <section
      v-else-if="store.status === 'loading' || store.status === 'idle'"
      class="mt-6 overflow-hidden rounded-xl border border-pk-line bg-white p-4 shadow-sm"
      aria-busy="true"
    >
      <div v-for="i in 8" :key="i" class="flex h-16 items-center gap-3">
        <Skeleton width="3rem" height="1.25rem" />
        <Skeleton width="2.25rem" height="2.25rem" borderRadius="50%" />
        <Skeleton height="1rem" />
        <Skeleton width="5rem" height="1rem" />
      </div>
    </section>

    <section
      v-else-if="store.visibleCount === 0"
      class="animate-fade-in mt-10 flex flex-col items-center py-10 text-center"
    >
      <img :src="pokeballEmpty" alt="" class="w-30 opacity-80" />
      <p class="mt-4 font-medium">没有匹配的宝可梦</p>
      <p class="mt-1 text-sm text-pk-muted">换个关键词，或者把筛选条件清掉看看完整速度线。</p>
      <Button label="清除筛选" text severity="secondary" class="mt-4" @click="store.clearFilters()" />
    </section>

    <section
      v-else
      class="mt-6 overflow-hidden rounded-xl border border-pk-line bg-white shadow-sm"
    >
      <VirtualScroller :items="store.speedRows" :item-size="64" scroll-height="65vh">
        <template #item="{ item }">
          <SpeedRow :item="item" :ev="store.ev" :nature="store.nature" />
        </template>
      </VirtualScroller>
    </section>
  </div>
</template>
```

分支顺序即状态机映射：`error` → 错误卡；`loading` / `idle` → 骨架（`idle` 也算骨架，避免挂载到 `onMounted` 生效之间闪一下空状态）；`ready` 且 `visibleCount === 0` → 空状态插画；否则 → 虚拟化列表。`SpeedRow` 的根元素高度是 `h-16`（64px），与 `:item-size="64"` 必须保持一致，改行高要同时改两处。

- [ ] **Step 4: 运行页面测试，确认通过**

Run: `pnpm exec vitest run src/__tests__/SpeedLineView.spec.ts`
Expected: PASS（4 个用例）

- [ ] **Step 5: 加路由**

修改 `src/router/index.ts`，在 `skill-stats` 路由对象之后插入：

```ts
    {
      path: '/speed-line',
      name: 'speed-line',
      component: () => import('../views/SpeedLineView.vue'),
    },
```

`/` 仍然 `redirect: '/skill-stats'`，不要改动。

- [ ] **Step 6: 导航改成链接数组**

修改 `src/components/TopNavBar.vue`：`<script setup>` 目前为空，替换为：

```vue
<script setup lang="ts">
const links = [
  { to: '/skill-stats', label: '技能命中统计' },
  { to: '/speed-line', label: '速度线' },
]
</script>
```

并把模板中那一段单独的 `<RouterLink to="/skill-stats" ...>`（`<div class="flex items-center gap-1">` 里的那个）替换为：

```vue
        <RouterLink
          v-for="link in links"
          :key="link.to"
          :to="link.to"
          class="rounded-lg px-3 py-2 text-sm font-medium text-pk-muted transition-colors hover:bg-pk-surface hover:text-pk-ink"
          active-class="!text-pk-red hover:!text-pk-red"
        >
          <template #default="{ isActive }">
            <span :class="isActive ? 'border-b-2 border-pk-red pb-0.5' : ''">{{ link.label }}</span>
          </template>
        </RouterLink>
```

左侧品牌 `RouterLink to="/skill-stats"` 保持不变。

- [ ] **Step 7: 补 App.spec 导航断言**

修改 `src/__tests__/App.spec.ts`，把首行 import 换成 `import { describe, it, expect, vi } from 'vitest'`，并新增一行 `import { createPinia } from 'pinia'`，然后追加：

```ts
  it('nav links to speed line page', async () => {
    // SpeedLineView 是懒加载的真实组件，会立刻 ensureLoaded()；
    // 这里让它走 error 分支，避免 jsdom 发真网络请求。
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, text: async () => '' })))
    localStorage.clear()
    setActivePinia(createPinia())

    const wrapper = mount(App, { global: { plugins: [router, PrimeVue, createPinia()] } })
    await router.push('/speed-line')
    await router.isReady()

    expect(wrapper.text()).toContain('速度线')
    // 品牌链接 + 两个页面链接
    expect(wrapper.findAll('nav a')).toHaveLength(3)

    vi.unstubAllGlobals()
  })
```

同时在文件顶部 import 区补 `import { setActivePinia } from 'pinia'`（与 `createPinia` 同一行即可：`import { createPinia, setActivePinia } from 'pinia'`）。

原有那个 `renders top nav with skill stats link` 用例不要改动——它挂载的是 `SkillStatsView`，不依赖 pinia。

- [ ] **Step 8: 跑全量测试**

Run: `pnpm exec vitest run`
Expected: 全部 PASS（原有 2 个 spec + 新增 8 个 spec）

- [ ] **Step 9: 类型检查与构建**

Run: `pnpm type-check`
Expected: 无错误

Run: `pnpm build`
Expected: 构建成功；新增 `SpeedLineView` chunk（不含图片，bundle 内已有 `banner.png` 的引用）。

- [ ] **Step 10: 提交**

```bash
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || echo "非 git 仓库：跳过提交，记录检查点"
git add src/views/SpeedLineView.vue src/router/index.ts src/components/TopNavBar.vue src/__tests__/SpeedLineView.spec.ts src/__tests__/App.spec.ts
git commit -m "feat(speed-line): add speed line page with route and nav entry"
```

---

### Task 9: 真实数据浏览器验收

**Files:**
- 无新增文件；如发现问题，回到对应任务修复并补测试。

**Interfaces:**
- Consumes: Task 1–8 的全部产物
- Produces: 验收结论（通过 / 待修列表）

- [ ] **Step 1: 启动开发服务器**

Run（后台）：`pnpm dev`
Expected: 输出 `Local: http://localhost:5173/`

- [ ] **Step 2: 首屏与默认档位**

用内置浏览器打开 `http://localhost:5173/speed-line`，等待加载骨架消失。检查：

- 列表首行档位值为 **277**、名字「雷吉艾勒奇」、徽章 `32+`
- 前几个档位依次出现 223 / 222 / 216 等（与截图对齐；同档多只时后续行左列留空）
- Network 面板看到 6 个 `raw.githubusercontent.com` CSV 请求全部 200

若 CSV 超时导致错误卡：点击「重试」；仍失败则记录为环境网络问题并告知用户，不要为此改成构建期预生成方案（该方案已被用户否决）。

- [ ] **Step 3: 交互用户故事**

依次验证并记录结果：

1. 拖动「速度努力值」滑块到 16 → 首行变 **259**（236×1.1 向下取整）、徽章变 `16+`、档位边界重新划分
2. 性格切到「减速」→ 首行变 **212**（236×0.9=212.4）、徽章变 `16-`
3. 搜索「化石翼龙」→ 只剩相关行，且超级化石翼龙的「超级」chip 可见
4. 世代切到「第 1 世代」→ 列表只剩一代
5. 刷新页面 → Network 无 CSV 请求（走缓存），列表仍完整
6. 点「刷新数据」→ 重新发出 6 个 CSV 请求

- [ ] **Step 4: 边界与视觉**

- 清空 localStorage 后断网（或把 fetch 打不通的 URL 记为已知）→ 显示错误卡，「重试」按钮可点
- 搜索无结果 → 空状态插画 + 「清除筛选」按钮可用且确实复位
- 行高统一、无错位；sprite 懒加载；控制台无未捕获错误
- 主题：红色只出现在强调位（档首数字、chip、徽章、active 导航），正文对比度足够

- [ ] **Step 5: 收尾校验**

Run: `pnpm exec vitest run && pnpm type-check && pnpm lint`
Expected: 全绿（lint 若报格式问题，`pnpm format` 后重跑）

- [ ] **Step 6: 提交**

```bash
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || echo "非 git 仓库：跳过提交，记录检查点"
git add -u
git commit -m "chore(speed-line): verify against live pokeapi data"
```

---

## 已知遗留（不在本计划范围内，交付时告知用户）

- `VITE_PRIMEVUE_LICENSE_KEY` 仍为空，页面右下角会显示 PrimeUI 授权提示横幅，需用户到 primeui.dev 注册社区版授权后填入 `.env`。
- `banner.png` / `pokeball-empty.png` 合计约 3.5MB，可后续转 WebP 减重。
- PokeAPI 数据每天变化极小；7 天 TTL + 手动刷新足够，无需增量同步。
- **sprite 图依赖到 `raw.githubusercontent.com` 的可达性。** 验收中途本机对该域名整体不可达
  （`curl` 返回 `000`、浏览器内 `Failed to fetch`），列表当时全部走 `.pokeball-mark` 占位降级。
  降级路径本身正确（无未捕获错误、布局不塌）。网络恢复后复测：`sprites/pokemon/{id}.png` 对
  普通 id 与形态 id（10307 / 10308 / 10320）**均返回 200**，`SPRITE_BASE + pokemonId + '.png'`
  这个拼法对形态条目也成立（PokeAPI sprites 仓库顶层目录确实收录了 ≥10001 的形态图，
  `sprites/versions/...` 是备选画风而非唯一路径）。**先前「形态 sprite 即使联网也会 404」的判断
  是把传输失败（`000`）误读成 404，已作废。**
- PokeAPI 现已收录带全角「Ｚ」后缀的 Z-A 超级形态（种族值速度 151，如「烈咬陆鲨 超级Ｚ」），
  所以**线上首屏档位与 2024 年那张参考截图不完全一致**（截图的 223/216 会被新数据挤下去）。
  算法基线（200→277、151→223、150→222、145→216）仍与 spec §3 完全对齐，这是验收判据。

---

## Task 9 验收结论（已执行）

**判定：功能验收通过**——数据侧全部按 spec §3 对齐；交互侧发现 1 个 Critical 缺陷（已修复并复验）。

- **Step 2 首屏：** 缓存 1351 条；首档 **277**「雷吉艾勒奇」徽章 `32+`；同档后续行左列留空
  （spacer 高度 = 可见行数 × 64px，实测 128px = 2×64）；控制台 0 错误。CSV 请求数受本机网络限制，
  改由「缓存命中刷新为 0 请求 / 强制刷新重发 6 请求」两条路径间接验证。
- **Step 3 交互：** 努力值 16 → **259**、减速 → **212**、ev0 → **242**（均与计划基线一致）；
  搜索「化石翼龙」→ 只剩相关行且「超级」chip 可见；世代分布 1:238 … 9:149；
  刷新页面走缓存（0 网络请求）；断网点「刷新数据」→ 约 0.5s 内出现离线缓存提示条且列表保留。
- **Step 4 边界：** 空结果显示插画 + 「清除筛选」可点并确实复位；行高统一无错位；
  红色仅出现在强调位。
- **Critical 缺陷（唯一）：** `SpeedControlBar` 的 `Select` / `SelectButton` 缺 `option-value="value"`，
  导致 `nature` / `generation` 被写成 `{label,value}` 对象——点「减速」首档变 252（中性）徽章变 `32`，
  选「第 1 世代」列表清空。**修复见 Task 7 的实测补充框**；复验：减速 → 档位
  `[226,208,190,184,182]` 且徽章 `32-`；第 1 世代 → spacer 15232px（= 238×64）首档 222。
- **Step 5 门禁：** `pnpm exec vitest run` → 10 files / **81 passed**；`pnpm type-check` 干净；
  `pnpm lint` exit 0（`SkillStatsView.vue` 有 1 个**先于本功能存在**的 prettier 警告，
  为保持本次 diff 干净未顺手格式化）。
- **Step 6 提交：** 工作区非 git 仓库 → 跳过提交。检查点：Task 9 已完成，未提交（无 git）。
- **执行环境备注：** `pnpm dev` 会拒绝第二个 Vite 实例（本机已有 PID 占用 5173），复用现有服务即可；
  内置浏览器需要先展开会话的 Browser 面板，否则视口高度为 0，`VirtualScroller` 测得容器 0px 而
  **渲染 0 行**（不是缺陷，是虚拟滚动的正确行为）。

---

## 最终整支评审 + 修复批次（已执行）

Task 1–9 逐个评审通过后，又跑了一次**整支评审**（基线快照 → 最终树，2069 行 diff）与一轮批量修复。
结论：无 Critical；两条 Important + 九条 Minor 已修，全量测试从 81 例增至 **96 例**（只增不减），
`pnpm type-check` / `pnpm lint` / `pnpm build` 全绿，`package.json` 与开工前**逐字节相同**（零新增依赖）。

### 修了什么（按文件）

- `src/stores/speedline.ts` —— 三条状态机缺口：
  1. **2xx 但正文不可用**（认证门户 / 代理拦截页 / 截断响应）会被当成功：`buildSpeedTable` 得空表 →
     `writeCache([])` **覆盖掉健康的离线缓存**，且 `ready`+0 行渲染出「没有匹配的宝可梦 / 清除筛选」这种
     自相矛盾的假就绪态。改法：赋值前 `if (built.length === 0) throw`，让它落到既有的失败分类里。
  2. **降级兜底只看 localStorage**：当 `writeCache` 被配额/隐私模式静默吞掉（这是 spec §6/§8 承诺要
     「仅保留内存态」的场景），原实现会清空一份完全可用的内存列表并落 `error`。改法：在缓存分支之后、
     error 分支之前加 `else if (entries.value.length > 0)`。
  3. **手动刷新把已渲染列表顶成骨架屏**（且「离线」提示条还挂着）。改法：仅当内存无数据时才进
     `loading`，并立即复位 `degraded`；`error` 分支补 `degraded = false`。
     `inflight` 复用逻辑**保持不动**（它是连点「刷新数据」安全的原因），只加了一行注释说明。
- `src/views/SpeedLineView.vue` —— ready 且 0 行按**有无筛选**分叉：有筛选保持原文案 +「清除筛选」；
  无筛选改为「速度数据为空」+「重新拉取」（接 `load(true)`），不再提供无效操作。
- `src/lib/speed/stats.ts` —— 未知 `nature` 不再静默按中性算：加 `switch` + `never` 穷尽哨兵
  （将来新增 `Nature` 成员而漏改时 `pnpm type-check` 直接报错）与 DEV 期 `console.warn`。
  **故意不 throw**：`speedStat` 跑在 `speedRows` computed 里，生产抛错等于整页白屏。
  这一条是 Task 9 那个 Critical 缺陷（控制栏把 `{label,value}` 对象塞进 model）的根因放大器。
- `src/lib/speed/buildSpeedTable.ts` —— `base_stat` 存在但为空串时被 `numberField` 归成 `0`，
  绕过「缺速度种族值就跳过」的判据，让畸形行渲染成「种族值 0 / 速度 57」这种看似合理的错数字；
  改为空串即跳过（spec §8）。
- `src/lib/pokeapi/sources.ts` —— `fetch` reject（区别于非 2xx）原先裸冒 `TypeError: Failed to fetch`，
  用户与开发者都分不清是 CDN 挂了还是代码挂了；现在包成「拉取 &lt;文件名&gt; 失败：&lt;原因&gt;」。
- `src/lib/pokeapi/csv.ts` —— 局部变量 `field` 遮蔽同名导出函数，改名 `cell`；补「引号内含换行」用例
  （JSDoc 一直宣称支持却无测试锁定）。
- `src/assets/main.css` —— **Tailwind v4 扫描范围**，见下。
- 测试：`speedline.store.spec.ts`（新 7 例 + spy 还原挪到根 `afterEach`）、`SpeedLineView.spec.ts`（新 3 例）、
  `stats.spec.ts` / `buildSpeedTable.spec.ts` / `csv.spec.ts` / `sources.spec.ts` / `App.spec.ts` 各补对应回归；
  两处注释原先把「不能用 `vi.unstubAllGlobals()`」的原因写成「stub 登记表按 worker 共享」，
  实际 Vitest 默认 `isolate: true`（每文件独立环境），真因是 `setupFiles` 注入的 matchMedia stub
  被同文件内的 unstub 清掉——精确还原 `fetch` 的写法保留，注释已改正。

### 计划自身需要修正的两处（brief 写法被实测推翻）

1. **`@source` 单加没用，必须 `source(none)`。** 计划/评审原本建议
   `@source './src/**/*.{vue,ts,css}'` 来挡住「文档正文里的 class 名被编进产物 CSS」。
   复审者读已安装的 `@tailwindcss/vite/dist/index.mjs` 并用 `@tailwindcss/node` 的 `compile()` 实测：
   `@source` 是 **`.concat()` 追加**到自动扫描之上而非替换，且该相对路径会按 CSS 文件自身目录
   （`src/assets/`）解析成 `src/assets/src/**`，**匹配不到任何文件**——原写法双重失效。
   正确写法（已落地）：
   ```css
   @import 'tailwindcss' source(none);
   @source '../**/*.{vue,ts,css}';   /* 相对 src/assets/main.css，覆盖整个 src */
   ```
   安全性已核：`index.html` 无 class 属性、`public/` 只有 favicon、`tailwindcss-primeui` 的
   `@utility`/`@variant` 走 CSS 侧不受 source 范围影响、动态 `:class` 绑定的字面量都在被扫描的源文件里。
   产物 CSS 复核：`.bg-amber-50{` 已消失，`.bg-amber-500{`（`SkillStatsView.vue` 确有消费者）与
   `bg-pk-surface` / `animate-rise` / `pokeball-mark` / `w-30` 等全部在位。
2. **两条不变量重申在合并前先跑测试**：error 分支的 `degraded = false` 与成功分支的
   `degraded = false` 在当前控制流下都是 no-op（因为进 `load()` 起点就复位了一次）。
   **裁定保留**：它们编码的是分支级不变量（「error 态不带离线横幅」「成功即清 degraded」），
   起点复位将来若被移除仍能守住；幂等的不变量重申不属于必须删除的死代码。代价：单条删除
   不会让测试变红，只有复合变异才 RED，看守粒度已在 ledger 记录。

### 明确没做（交回用户决定的遗留）

- 不给仓库加 `format:check` 脚本（保持 `package.json` 零改动）；本轮为守住 diff 手工回退过
  `SkillStatsView.vue` 的 prettier 重排，该文件仍带 1 个既有格式警告。
- 不引入 `--color-pk-card`、不清理 `bg-white` 与 baseline 既有的 `bg-green-500` / `bg-amber-500` 裸色值
  ——统一设计令牌是独立评审，不塞进本功能。
- 不改同档 `order` 排序（`order=0` 稳定排在同档最前，加 `pokemonId` 无观察差异）、不改 sprite URL、
  不抽 `第 N 世代` 文案常量、不处理 CR-only 行尾、不删零消费者的 `speciesId` 字段。

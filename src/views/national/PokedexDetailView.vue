<script setup lang="ts">
import { computed, onMounted, ref, watch, type Component } from 'vue'
import { useRouter } from 'vue-router'

import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Skeleton from 'primevue/skeleton'
import { useToast } from 'primevue/usetoast'
import ArrowLeft from '@primeicons/vue/arrow-left'
import ChevronLeft from '@primeicons/vue/chevron-left'
import SortAmountDown from '@primeicons/vue/sort-amount-down'
import SortAmountUp from '@primeicons/vue/sort-amount-up'
import SortAlt from '@primeicons/vue/sort-alt'

import PokedexEvolutionTree from '@/components/pokedex/PokedexEvolutionTree.vue'
import BoxEntryEditor from '@/components/champions/BoxEntryEditor.vue'
import ChampionsStatBuilder from '@/components/champions/ChampionsStatBuilder.vue'
import FormTabs from '@/components/pokedex/FormTabs.vue'
import TypeChip from '@/components/pokedex/TypeChip.vue'
import {
  countPokemon,
  getItemRow,
  getPokemonDetailBundle,
  getPokemonSiblings,
  getMoveRows,
  listNatures,
  type PokemonAbilityDetail,
  type PokemonDetailBundle,
} from '@/db/queries'
import type { BoxEntryRow, EvolutionChildNode, EvolutionNode, ItemRow, MoveRow, NatureRow, PokemonRow, StatKey, TypeRow } from '@/db/schema'
import { findFreeSlot } from '@/db/box'
import { categoryOf, displayNameOf } from '@/lib/pokedex/formCategories'
import { compareMoveTypeClass, damageClassRank, typeRank } from '@/lib/pokedex/moveOrder'
import { readable } from '@/lib/pokeapi/mappers'
import { itemIconUrl, officialArtworkUrl, spriteUrl } from '@/lib/pokeapi/sprites'
import { ensureItemDetail, ensureMoveDetails } from '@/lib/pokeapi/sync'
import {
  capturePercent,
  damageClassLabel,
  genderText,
  GROWTH_RATE_ZH,
  habitatLabel,
  STAT_COLOR_CLASS,
  STAT_LABEL_ZH,
  STAT_TINT_CLASS,
} from '@/lib/pokedex/labels'
import { defensiveMatchups, offensiveMatchups, type MatchupResult } from '@/lib/pokedex/relations'
import { bst, rangeText, statRange, STAT_ORDER } from '@/lib/pokedex/statRanges'

const props = defineProps<{ pokemonId: number; mode?: 'national' | 'champions' }>()

type DetailStatus = 'loading' | 'ready' | 'missing' | 'empty-db'

// 冠军入口（?mode=champions）：能力值区换成 SP 配点器，性格只读本地表
const championsMode = props.mode === 'champions'
const natures = ref<NatureRow[]>([])
if (championsMode) {
  void listNatures()
    .then((rows) => {
      natures.value = rows
    })
    .catch(() => undefined)
}

const status = ref<DetailStatus>('loading')
const bundle = ref<PokemonDetailBundle | null>(null)
const moveRows = ref<MoveRow[]>([])
const movesBusy = ref(false)
const heldItems = ref<ItemRow[]>([])
const itemNames = ref<Record<number, string>>({})
const artworkFailed = ref(false)

const pokemon = computed(() => bundle.value?.pokemon ?? null)
const species = computed(() => bundle.value?.species ?? null)
const siblings = ref<PokemonRow[]>([])

const router = useRouter()
const toast = useToast()

const boxDialogVisible = ref(false)
const draftEntry = ref<BoxEntryRow | null>(null)

/** 冠军配点器「存入盒子」：先落空格定位，再弹条目编辑器补特性/道具/招式，保存才写入 */
async function onSaveToBox(payload: {
  natureId: number | null
  sp: Record<StatKey, number>
}): Promise<void> {
  const row = pokemon.value
  if (!row) return
  const free = await findFreeSlot().catch(() => null)
  if (!free) {
    toast.add({ severity: 'error', summary: '盒子已满（900 格），请先到宝可梦盒子整理', life: 4000 })
    return
  }
  draftEntry.value = {
    ...free,
    pokemonId: row.id,
    natureId: payload.natureId,
    sp: payload.sp,
    abilityId: null,
    itemId: null,
    moveIds: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
  boxDialogVisible.value = true
}

function onBoxSaved(): void {
  const draft = draftEntry.value
  boxDialogVisible.value = false
  draftEntry.value = null
  if (!draft) return
  toast.add({
    severity: 'success',
    summary: `已存入 第${draft.page}页 第${draft.slot + 1}格`,
    detail: pokemon.value ? displayNameOf(pokemon.value) : null,
    life: 4000,
    actionLabel: '查看',
    action: () => void router.push(`/champions/box?page=${draft.page}`),
  } as Parameters<typeof toast.add>[0])
}

function onBoxCancel(): void {
  boxDialogVisible.value = false
  draftEntry.value = null
}

// rev5 命名：mega/原始行标题带「超级/原始」前缀，且不再重复渲染 formLabel chip
const titleName = computed(() => (pokemon.value ? displayNameOf(pokemon.value) : ''))
const showFormChip = computed(() => {
  const p = pokemon.value
  if (!p?.formLabel) return false
  const category = categoryOf(p)
  return category !== 'mega' && category !== 'primal'
})

const typeRowById = computed(
  () => new Map((bundle.value?.allTypes ?? []).map((t) => [t.id, t])),
)

function typeRow(id: number | null): TypeRow | null {
  if (id === null) return null
  return typeRowById.value.get(id) ?? null
}

const statRows = computed(() => {
  const p = pokemon.value
  if (!p) return []
  return STAT_ORDER.map((key) => {
    const base = p.stats[key]
    const isHp = key === 'hp'
    return { key, base, lv50: statRange(base, isHp, 50), lv100: statRange(base, isHp, 100) }
  })
})

const defensive = computed(() =>
  bundle.value ? defensiveMatchups(bundle.value.pokemon.typeIds, bundle.value.allTypes) : null,
)
const offensive = computed(() =>
  bundle.value ? offensiveMatchups(bundle.value.pokemon.typeIds, bundle.value.allTypes) : null,
)

const matchupColumns: { key: keyof MatchupResult; label: string }[] = [
  { key: 'x4', label: '×4' },
  { key: 'x2', label: '×2' },
  { key: 'half', label: '×½' },
  { key: 'quarter', label: '×¼' },
  { key: 'immune', label: '×0' },
]

function matchupRows(result: MatchupResult | null) {
  if (!result) return []
  return matchupColumns.map((column) => ({
    label: column.label,
    types: result[column.key],
  }))
}

// 只渲染真有属性落在里面的倍率行，空行（×1）整行不出现
const matchupPanes = computed(() => [
  {
    key: 'defensive',
    title: '防守（受到攻击）',
    rows: matchupRows(defensive.value).filter((row) => row.types.length > 0),
  },
  {
    key: 'offensive',
    title: '进攻（打出攻击）',
    rows: matchupRows(offensive.value).filter((row) => row.types.length > 0),
  },
])

function barWidth(base: number): string {
  return `${Math.min((base / 255) * 100, 100)}%`
}

function moveName(row: MoveRow): string {
  return row.nameZh ?? readable(row.identifier)
}

function abilityName(ability: PokemonAbilityDetail): string {
  if (!ability.row) return `特性#${ability.id}`
  return ability.row.nameZh ?? readable(ability.row.identifier)
}

// 携带道具图标加载失败集合（键 item.pk ?? item.id）：失败换 pokeball-mark 占位
const heldIconFailed = ref(new Set<string>())

function itemNameOf(id: number): string | null {
  return itemNames.value[id] ?? null
}

type MoveSortKey = 'name' | 'type' | 'class' | 'power' | 'accuracy' | 'pp'

// null → 升序 → 降序 → 回 DB 顺序（moveIds 原序）
const moveSort = ref<{ key: MoveSortKey; dir: 1 | -1 } | null>(null)

function toggleMoveSort(key: MoveSortKey): void {
  const current = moveSort.value
  if (!current || current.key !== key) moveSort.value = { key, dir: 1 }
  else if (current.dir === 1) moveSort.value = { key, dir: -1 }
  else moveSort.value = null
}

function moveSortIcon(key: MoveSortKey): Component {
  const current = moveSort.value
  if (!current || current.key !== key) return SortAlt
  return current.dir === 1 ? SortAmountUp : SortAmountDown
}

// idle 态弱化处理写在类里；active 态颜色随表头 chip 的 currentColor 继承
function moveSortIconClass(key: MoveSortKey): string {
  const current = moveSort.value
  return !current || current.key !== key ? 'text-pk-muted opacity-40 group-hover:opacity-100' : ''
}

function isSorted(key: MoveSortKey): boolean {
  return moveSort.value?.key === key
}

function ariaSort(key: MoveSortKey): 'ascending' | 'descending' | 'none' {
  const current = moveSort.value
  if (!current || current.key !== key) return 'none'
  return current.dir === 1 ? 'ascending' : 'descending'
}

function moveSortValue(row: MoveRow, key: MoveSortKey): string | number | null {
  switch (key) {
    case 'name':
      return moveName(row)
    case 'type':
      // 用户指定属性序（一般→妖精），未知排最后；同级并列由比较器按名兜底
      return typeRank(typeRow(row.typeId)?.identifier)
    case 'class':
      return damageClassRank(row.damageClass)
    case 'power':
      return row.power
    case 'accuracy':
      return row.accuracy
    case 'pp':
      return row.pp
  }
}

const sortedMoveRows = computed(() => {
  const sort = moveSort.value
  if (!sort) return moveRows.value
  return [...moveRows.value].sort((a, b) => {
    const va = moveSortValue(a, sort.key)
    const vb = moveSortValue(b, sort.key)
    // 空值恒沉底，与升降序无关
    if (va === null && vb === null) return 0
    if (va === null) return 1
    if (vb === null) return -1
    if (typeof va === 'number' && typeof vb === 'number') {
      const diff = (va - vb) * sort.dir
      if (diff !== 0) return diff
      // 属性/分类 rank 相同：按招式名升序兜底
      if (sort.key === 'type' || sort.key === 'class') {
        return moveName(a).localeCompare(moveName(b), 'zh-Hans-CN')
      }
      return 0
    }
    return String(va).localeCompare(String(vb), 'zh-Hans-CN') * sort.dir
  })
})

/** 切 prop 重进 load() 时，旧的 fillMoves 等异步续体必须作废，否则上一只的招式行会晚到并串台 */
let loadSeq = 0

async function load(id: number): Promise<void> {
  const seq = ++loadSeq
  status.value = 'loading'
  bundle.value = null
  siblings.value = []
  moveRows.value = []
  movesBusy.value = false
  heldItems.value = []
  artworkFailed.value = false
  moveSort.value = null
  try {
    const loaded = await getPokemonDetailBundle(id)
    if (seq !== loadSeq) return
    if (!loaded) {
      status.value = (await countPokemon()) === 0 ? 'empty-db' : 'missing'
      return
    }
    bundle.value = loaded
    heldItems.value = loaded.heldItems
    status.value = 'ready'
    void loadSiblings(loaded.pokemon.speciesId, seq)
    void fillMoves(loaded.moveIds, seq)
    void fillHeldItems(loaded.heldItems, seq)
    void loadChainItemNames(loaded, seq)
  } catch {
    if (seq === loadSeq) status.value = 'missing'
  }
}

async function loadSiblings(speciesId: number, seq: number): Promise<void> {
  try {
    const rows = await getPokemonSiblings(speciesId)
    if (seq !== loadSeq) return
    siblings.value = rows
  } catch {
    if (seq === loadSeq) siblings.value = []
  }
}

async function fillMoves(moveIds: number[], seq: number): Promise<void> {
  if (moveIds.length === 0) return
  movesBusy.value = true
  try {
    await ensureMoveDetails(moveIds)
  } catch {
    // 部分成功即可：已落库的行照常渲染，缺明细的行回退英文 identifier
  }
  const rows = await getMoveRows(moveIds)
  if (seq !== loadSeq) return
  // 默认序：属性→分类→名字（表头未点排序时即此序）
  rows.sort(
    compareMoveTypeClass({
      typeIdentifierOf: (id) => typeRow(id ?? null)?.identifier ?? null,
    }),
  )
  moveRows.value = rows
  movesBusy.value = false
}

async function fillHeldItems(items: ItemRow[], seq: number): Promise<void> {
  let refreshed = false
  for (const item of items) {
    if (item.zhSyncedAt !== null) continue
    try {
      await ensureItemDetail(item.id)
      refreshed = true
    } catch {
      // 补抓失败保留预热行（英文名）
    }
  }
  if (refreshed && seq === loadSeq) {
    const fresh = await Promise.all(items.map((item) => getItemRow(item.id)))
    if (seq !== loadSeq) return
    heldItems.value = fresh.filter((r): r is ItemRow => r !== undefined)
  }
}

async function loadChainItemNames(loaded: PokemonDetailBundle, seq: number): Promise<void> {
  if (!loaded.chain) return
  const ids = new Set<number>()
  const walk = (node: EvolutionNode | EvolutionChildNode): void => {
    for (const child of node.children) {
      for (const detail of child.details) {
        if (typeof detail.itemId === 'number') ids.add(detail.itemId)
        if (typeof detail.heldItemId === 'number') ids.add(detail.heldItemId)
      }
      walk(child)
    }
  }
  walk(loaded.chain.root)
  const map: Record<number, string> = {}
  for (const id of ids) {
    const row = await getItemRow(id)
    if (row) map[id] = row.nameZh ?? readable(row.identifier)
  }
  if (seq !== loadSeq) return
  itemNames.value = map
}

onMounted(() => {
  void load(props.pokemonId)
})
watch(
  () => props.pokemonId,
  (id) => {
    void load(id)
  },
)
</script>

<template>
  <div class="pb-10">
    <section
      v-if="status === 'loading'"
      class="mt-6 flex flex-col gap-6"
      aria-busy="true"
    >
      <div class="flex items-center gap-6 rounded-xl border border-pk-line bg-white p-6 shadow-sm">
        <Skeleton width="10rem" height="10rem" borderRadius="16%" />
        <div class="flex-1 space-y-3">
          <Skeleton width="40%" height="1.5rem" />
          <Skeleton width="25%" />
        </div>
      </div>
      <Skeleton height="16rem" borderRadius="0.75rem" />
    </section>

    <section
      v-else-if="status === 'empty-db'"
      class="animate-fade-in mt-10 flex flex-col items-center py-10 text-center"
      data-test="sync-guide"
    >
      <p class="font-medium">本地还没有数据</p>
      <p class="mt-1 text-sm text-pk-muted">去「数据同步」页拉取一次，之后断网也能翻图鉴。</p>
      <RouterLink to="/sync" class="mt-4">
        <Button label="去同步数据" icon="pi pi-download" />
      </RouterLink>
    </section>

    <section
      v-else-if="status === 'missing'"
      class="animate-fade-in mt-10 flex flex-col items-center py-10 text-center"
      data-test="missing-guide"
    >
      <p class="font-medium">没有找到这只宝可梦</p>
      <p class="mt-1 text-sm text-pk-muted">编号 {{ pokemonId }} 不在本地库里，回图鉴列表看看。</p>
      <RouterLink to="/pokedex" class="mt-4">
        <Button label="返回图鉴" severity="secondary" text>
          <template #icon><ArrowLeft :size="16" /></template>
        </Button>
      </RouterLink>
    </section>

    <template v-else-if="bundle && pokemon">
      <RouterLink
        :to="championsMode ? '/champions/pokedex' : '/pokedex'"
        :aria-label="championsMode ? '返回冠军图鉴' : '返回图鉴'"
        data-test="back-link"
        class="animate-fade-in mt-2 flex size-9 items-center justify-center rounded-full border border-pk-line bg-white text-pk-muted shadow-sm transition-colors hover:text-pk-ink"
      >
        <ChevronLeft :size="16" aria-hidden="true" />
      </RouterLink>

      <!-- 上半区单一 2×2 grid：子项默认 stretch，同排卡片上下边框对齐；显式落位防条件渲染缺卡串列 -->
      <div class="mt-4 grid min-w-0 gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]" data-test="detail-grid">
          <!-- 头部 -->
          <section
            class="animate-fade-in flex flex-col items-center gap-4 rounded-xl border border-pk-line bg-white p-6 shadow-sm lg:col-start-1 lg:row-start-1"
            data-test="header-card"
          >
            <img
              v-if="!artworkFailed"
              :src="officialArtworkUrl(pokemon.id)"
              :alt="titleName"
              class="size-52"
              data-test="artwork-img"
              @error="artworkFailed = true"
            />
            <img
              v-else
              :src="spriteUrl(pokemon.id)"
              :alt="titleName"
              class="size-52"
              data-test="artwork-fallback"
            />
            <div class="flex w-full min-w-0 flex-col" data-test="header-text">
              <p class="text-xs tabular-nums text-pk-muted">
                #{{ pokemon.dexNumber }}
                <span v-if="showFormChip" data-test="form-label" class="ml-1 rounded-full bg-pk-red/10 px-2 py-0.5 text-[11px] font-medium text-pk-red-deep">{{ pokemon.formLabel }}</span>
              </p>
              <h2 class="mt-1 text-3xl font-bold tracking-tight">
                {{ titleName }}
                <span class="ml-1 text-sm font-normal text-pk-muted">{{ pokemon.identifier }}</span>
              </h2>
              <div class="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                <TypeChip
                  v-for="t in bundle.ownTypes"
                  :key="t.id"
                  data-test="type-chip"
                  :name="t.nameZh"
                  :identifier="t.identifier"
                />
                <span v-if="pokemon.generation > 0" class="rounded-full bg-pk-surface px-2.5 py-1 text-pk-muted ring-1 ring-pk-line">
                  第 {{ pokemon.generation }} 世代</span
                >
                <span v-if="species?.isLegendary" class="rounded-full bg-stat-attack/30 px-2.5 py-1 font-medium text-pk-ink">传说宝可梦</span>
                <span v-if="species?.isMythical" class="rounded-full bg-stat-sp-def/30 px-2.5 py-1 font-medium text-pk-ink">幻之宝可梦</span>
                <span v-if="species?.isBaby" class="rounded-full bg-stat-hp/30 px-2.5 py-1 font-medium text-pk-ink">宝宝</span>
              </div>
              <FormTabs v-if="siblings.length >= 2" :siblings="siblings" :active-id="pokemon.id" />
            </div>
          </section>

          <!-- 种族值 + 能力值范围（配色参考经典图鉴能力值表） -->
          <section
            class="animate-rise overflow-hidden rounded-xl border border-pk-line bg-white shadow-sm lg:col-start-2 lg:row-start-1"
            data-test="stat-table"
          >
            <ChampionsStatBuilder
              v-if="championsMode && natures.length"
              :pokemon-id="pokemon.id"
              :stats="pokemon.stats"
              :natures="natures"
              save-label="存入盒子"
              @save="onSaveToBox"
            />
            <template v-else>
              <p
                v-if="championsMode"
                data-test="nature-sync-guide"
                class="flex flex-wrap items-center gap-2 border-b border-pk-line/70 bg-pk-surface px-4 py-2.5 text-xs text-pk-muted"
              >
                本地还没有性格数据，冠军配点器需要先去同步一次。
                <RouterLink to="/sync" class="font-medium text-pk-red-deep hover:underline">去数据同步</RouterLink>
              </p>
              <table class="w-full text-sm">
              <thead>
                <tr class="bg-pokedex-head text-pk-ink">
                  <th rowspan="2" class="w-24 px-4 py-2 text-left font-semibold">能力值</th>
                  <th rowspan="2" class="w-44 px-3 py-2 text-left font-semibold">种族值</th>
                  <th colspan="2" class="border-l border-pk-line/60 px-3 py-1 text-center font-semibold">
                    能力值范围
                  </th>
                </tr>
                <tr class="bg-pokedex-head/70 text-xs text-pk-ink">
                  <th class="border-l border-pk-line/60 px-4 py-1 text-left font-medium">Lv.50</th>
                  <th class="px-4 py-1 text-left font-medium">Lv.100</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in statRows" :key="row.key" data-test="stat-row" class="border-b border-pk-line/70">
                  <td class="px-4 py-2 font-bold" :class="STAT_COLOR_CLASS[row.key]">
                    {{ STAT_LABEL_ZH[row.key] }}
                  </td>
                  <td class="px-3 py-2">
                    <span class="flex items-center gap-2">
                      <span class="w-8 text-right font-semibold tabular-nums">{{ row.base }}</span>
                      <span class="h-2.5 w-28 overflow-hidden rounded-sm bg-pk-line/60">
                        <span class="block h-full rounded-sm" :class="STAT_COLOR_CLASS[row.key]" :style="{ width: barWidth(row.base) }"></span>
                      </span>
                    </span>
                  </td>
                  <td class="px-4 py-2 tabular-nums" :class="STAT_TINT_CLASS[row.key]">{{ rangeText(row.lv50) }}</td>
                  <td class="px-4 py-2 tabular-nums" :class="STAT_TINT_CLASS[row.key]">{{ rangeText(row.lv100) }}</td>
                </tr>
                <tr>
                  <td class="px-4 py-2 font-bold">总和</td>
                  <td class="px-3 py-2 font-bold tabular-nums">{{ bst(pokemon.stats) }}</td>
                  <td colspan="2"></td>
                </tr>
              </tbody>
              </table>
            </template>
          </section>

          <!-- 特性 -->
          <section
            v-if="bundle.abilities.length"
            class="animate-rise rounded-xl border border-pk-line bg-white p-5 shadow-sm lg:col-start-1 lg:row-start-2"
            data-test="ability-card"
          >
            <h3 class="text-sm font-semibold text-pk-muted">特性</h3>
            <div class="mt-3 space-y-4">
              <div v-for="(ability, index) in bundle.abilities" :key="ability.id">
                <p class="text-sm font-semibold">
                  {{ abilityName(ability) }}
                  <span
                    v-if="ability.hidden"
                    class="ml-1.5 rounded-full bg-stat-sp-atk/30 px-2 py-0.5 text-[11px] font-medium text-pk-ink"
                    >隐藏特性</span
                  >
                  <span v-else-if="index === 1" class="ml-1.5 text-[11px] font-normal text-pk-muted">特性 2</span>
                </p>
                <p v-if="ability.row?.effectZh" class="mt-1 text-xs leading-relaxed text-pk-muted">
                  {{ ability.row.effectZh }}
                </p>
              </div>
            </div>
          </section>

          <!-- 物理与生态 -->
          <section
            v-if="species"
            class="animate-rise rounded-xl border border-pk-line bg-white p-5 shadow-sm lg:col-start-2 lg:row-start-2"
            data-test="ecology-card"
          >
            <h3 class="text-sm font-semibold text-pk-muted">物理与生态</h3>
            <dl class="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <dt class="text-pk-muted">身高</dt>
              <dd class="text-right tabular-nums">{{ (pokemon.height / 10).toFixed(1) }} m</dd>
              <dt class="text-pk-muted">体重</dt>
              <dd class="text-right tabular-nums">{{ (pokemon.weight / 10).toFixed(1) }} kg</dd>
              <dt class="text-pk-muted">性别比例</dt>
              <dd class="text-right tabular-nums">{{ genderText(species.genderRate) }}</dd>
              <dt class="text-pk-muted">捕获率</dt>
              <dd class="text-right tabular-nums">{{ capturePercent(species.captureRate) }}</dd>
              <dt class="text-pk-muted">基础亲密度</dt>
              <dd class="text-right tabular-nums">{{ species.baseHappiness ?? '--' }}</dd>
              <dt class="text-pk-muted">生长率</dt>
              <dd class="text-right">{{ species.growthRate ? GROWTH_RATE_ZH[species.growthRate] ?? species.growthRate : '--' }}</dd>
              <template v-if="bundle.eggGroups.length">
                <dt class="text-pk-muted">蛋组</dt>
                <dd class="text-right">{{ bundle.eggGroups.map((g) => g.nameZh).join('、') }}</dd>
              </template>
              <template v-if="habitatLabel(species.habitatId)">
                <dt class="text-pk-muted">栖息地</dt>
                <dd class="text-right">{{ habitatLabel(species.habitatId) }}</dd>
              </template>
            </dl>
          </section>

          <!-- 携带道具 -->
          <section
            v-if="heldItems.length"
            class="animate-rise rounded-xl border border-pk-line bg-white p-5 shadow-sm lg:col-start-2 lg:row-start-3"
            data-test="held-item-card"
          >
            <h3 class="text-sm font-semibold text-pk-muted">常见携带道具</h3>
            <ul class="mt-3 space-y-1.5 text-sm">
              <li v-for="item in heldItems" :key="item.pk ?? item.id" class="flex items-center justify-between gap-2">
                <span class="flex min-w-0 items-center gap-2">
                  <img
                    v-if="!heldIconFailed.has(String(item.pk ?? item.id))"
                    :src="itemIconUrl(item.identifier)"
                    :alt="item.nameZh ?? readable(item.identifier)"
                    loading="lazy"
                    class="size-6 shrink-0"
                    data-test="held-item-icon"
                    @error="heldIconFailed.add(String(item.pk ?? item.id))"
                  />
                  <span v-else class="pokeball-mark size-6 shrink-0 opacity-40"></span>
                  <span class="truncate font-medium">{{ item.nameZh ?? readable(item.identifier) }}</span>
                </span>
                <span v-if="item.cost !== null" class="text-xs tabular-nums text-pk-muted">{{ item.cost }} 金币</span>
              </li>
            </ul>
          </section>
      </div>

      <!-- 属性克制表（撑满一行，防守 | 进攻 左右两栏，每栏倍率行 × 配色 chips） -->
      <section
        class="animate-rise mt-6 rounded-xl border border-pk-line bg-white p-5 shadow-sm"
        data-test="matchup-card"
      >
        <h3 class="text-sm font-semibold text-pk-muted">属性克制</h3>
        <div class="mt-3 grid gap-4 text-xs sm:grid-cols-2">
          <div v-for="pane in matchupPanes" :key="pane.key" data-test="matchup-pane" class="min-w-0">
            <p class="mb-1.5 font-semibold text-pk-ink">{{ pane.title }}</p>
            <p v-if="!pane.rows.length" class="py-1 text-pk-muted">全为 ×1，无克制关系</p>
            <div v-for="row in pane.rows" :key="row.label" data-test="matchup-row" class="flex items-start gap-2 py-1">
              <span class="w-8 shrink-0 text-right font-bold tabular-nums text-pk-muted">{{ row.label }}</span>
              <span class="flex flex-wrap gap-1">
                <TypeChip v-for="t in row.types" :key="t.id" :name="t.nameZh" :identifier="t.identifier" />
              </span>
            </div>
          </div>
        </div>
      </section>

      <!-- 进化链（横向、整卡居中） -->
      <section
        v-if="bundle.chain"
        class="animate-rise mt-6 rounded-xl border border-pk-line bg-white p-5 shadow-sm"
        data-test="evolution-card"
      >
        <h3 class="text-sm font-semibold text-pk-muted">进化链</h3>
        <div class="mt-4 overflow-x-auto pb-2">
          <PokedexEvolutionTree
            :node="bundle.chain.root"
            :chain-species="bundle.chainSpecies"
            :current-species-id="pokemon.speciesId"
            :item-name-of="itemNameOf"
          />
        </div>
      </section>

      <!-- 招式 -->
      <section
        class="animate-rise mt-6 rounded-xl border border-pk-line bg-white p-5 shadow-sm"
        data-test="moves-card"
      >
        <div class="flex items-baseline justify-between">
          <h3 class="text-sm font-semibold text-pk-muted">可学招式</h3>
          <span v-if="movesBusy" class="text-xs text-pk-muted">正在补全招式名…</span>
          <span v-else-if="moveRows.length" class="text-xs tabular-nums text-pk-muted">共 {{ moveRows.length }} 条</span>
        </div>

        <div v-if="movesBusy && moveRows.length === 0" class="mt-4 space-y-2" aria-busy="true">
          <Skeleton v-for="i in 6" :key="i" height="1.1rem" />
        </div>

        <div v-else-if="moveRows.length" class="mt-3 max-h-[28rem] overflow-y-auto">
          <table class="w-full text-left text-sm">
            <thead class="sticky top-0 bg-pk-surface/95 text-xs tracking-wide text-pk-muted backdrop-blur">
              <tr class="border-b border-pk-line">
                <th class="px-3 py-2 font-medium" :aria-sort="ariaSort('name')">
                  <button
                    type="button"
                    data-test="sort-name"
                    class="group -ml-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors"
                    :class="isSorted('name') ? 'bg-pk-red/10 font-semibold text-pk-red-deep' : 'hover:text-pk-ink'"
                    @click="toggleMoveSort('name')"
                  >
                    名字 <component
                      :is="moveSortIcon('name')"
                      :size="15"
                      class="transition-opacity"
                      :class="moveSortIconClass('name')"
                      aria-hidden="true"
                    />
                  </button>
                </th>
                <th class="px-3 py-2 font-medium" :aria-sort="ariaSort('type')">
                  <button
                    type="button"
                    data-test="sort-type"
                    class="group -ml-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors"
                    :class="isSorted('type') ? 'bg-pk-red/10 font-semibold text-pk-red-deep' : 'hover:text-pk-ink'"
                    @click="toggleMoveSort('type')"
                  >
                    属性 <component
                      :is="moveSortIcon('type')"
                      :size="15"
                      class="transition-opacity"
                      :class="moveSortIconClass('type')"
                      aria-hidden="true"
                    />
                  </button>
                </th>
                <th class="px-3 py-2 font-medium" :aria-sort="ariaSort('class')">
                  <button
                    type="button"
                    data-test="sort-class"
                    class="group -ml-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors"
                    :class="isSorted('class') ? 'bg-pk-red/10 font-semibold text-pk-red-deep' : 'hover:text-pk-ink'"
                    @click="toggleMoveSort('class')"
                  >
                    分类 <component
                      :is="moveSortIcon('class')"
                      :size="15"
                      class="transition-opacity"
                      :class="moveSortIconClass('class')"
                      aria-hidden="true"
                    />
                  </button>
                </th>
                <th class="px-3 py-2 text-right font-medium" :aria-sort="ariaSort('power')">
                  <button
                    type="button"
                    data-test="sort-power"
                    class="group -mr-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors"
                    :class="isSorted('power') ? 'bg-pk-red/10 font-semibold text-pk-red-deep' : 'hover:text-pk-ink'"
                    @click="toggleMoveSort('power')"
                  >
                    威力 <component
                      :is="moveSortIcon('power')"
                      :size="15"
                      class="transition-opacity"
                      :class="moveSortIconClass('power')"
                      aria-hidden="true"
                    />
                  </button>
                </th>
                <th class="px-3 py-2 text-right font-medium" :aria-sort="ariaSort('accuracy')">
                  <button
                    type="button"
                    data-test="sort-accuracy"
                    class="group -mr-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors"
                    :class="isSorted('accuracy') ? 'bg-pk-red/10 font-semibold text-pk-red-deep' : 'hover:text-pk-ink'"
                    @click="toggleMoveSort('accuracy')"
                  >
                    命中 <component
                      :is="moveSortIcon('accuracy')"
                      :size="15"
                      class="transition-opacity"
                      :class="moveSortIconClass('accuracy')"
                      aria-hidden="true"
                    />
                  </button>
                </th>
                <th class="px-3 py-2 text-right font-medium" :aria-sort="ariaSort('pp')">
                  <button
                    type="button"
                    data-test="sort-pp"
                    class="group -mr-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors"
                    :class="isSorted('pp') ? 'bg-pk-red/10 font-semibold text-pk-red-deep' : 'hover:text-pk-ink'"
                    @click="toggleMoveSort('pp')"
                  >
                    PP <component
                      :is="moveSortIcon('pp')"
                      :size="15"
                      class="transition-opacity"
                      :class="moveSortIconClass('pp')"
                      aria-hidden="true"
                    />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in sortedMoveRows"
                :key="row.id"
                data-test="move-row"
                class="border-b border-pk-line/70 last:border-0"
              >
                <td class="px-3 py-1.5 font-medium">{{ moveName(row) }}</td>
                <td class="px-3 py-1.5">
                  <TypeChip
                    v-if="typeRow(row.typeId)"
                    :name="typeRow(row.typeId)!.nameZh"
                    :identifier="typeRow(row.typeId)!.identifier"
                  />
                  <span v-else class="text-pk-muted">--</span>
                </td>
                <td class="px-3 py-1.5 text-pk-muted">{{ damageClassLabel(row.damageClass) }}</td>
                <td class="px-3 py-1.5 text-right tabular-nums">{{ row.power ?? '--' }}</td>
                <td class="px-3 py-1.5 text-right tabular-nums">{{ row.accuracy ?? '--' }}</td>
                <td class="px-3 py-1.5 text-right tabular-nums">{{ row.pp ?? '--' }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <p v-else-if="!bundle.moveIds.length" class="mt-3 text-sm text-pk-muted">
          本地没有这只的招式记录。
        </p>
      </section>
    </template>

    <!-- 存入盒子：先配置特性/道具/招式再落格 -->
    <Dialog
      :visible="boxDialogVisible"
      modal
      header="盒子条目"
      :style="{ width: 'min(94vw, 46rem)' }"
      :pt="{ root: { 'data-test': 'box-editor-dialog' } }"
      @update:visible="(v: boolean) => !v && onBoxCancel()"
    >
      <BoxEntryEditor
        v-if="draftEntry"
        :key="`draft-${draftEntry.pokemonId}`"
        :page="draftEntry.page"
        :cell-slot="draftEntry.slot"
        :entry="draftEntry"
        @saved="onBoxSaved"
        @cancel="onBoxCancel"
      />
    </Dialog>
  </div>
</template>

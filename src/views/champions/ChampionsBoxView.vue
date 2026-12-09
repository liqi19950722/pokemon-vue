<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import ChevronLeft from '@primeicons/vue/chevron-left'
import ChevronRight from '@primeicons/vue/chevron-right'
import Button from 'primevue/button'
import ConfirmPopup from 'primevue/confirmpopup'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Skeleton from 'primevue/skeleton'
import { useConfirm } from 'primevue/useconfirm'
import { useToast } from 'primevue/usetoast'

import bannerImg from '@/assets/images/banner.png'
import pokeballEmpty from '@/assets/images/pokeball-empty.png'
import BoxEntryEditor from '@/components/champions/BoxEntryEditor.vue'
import { countBoxEntries, deleteBoxEntry, listAllBoxEntries, listBoxPage } from '@/db/box'
import { getPokemonRowsByIds, getTypeRows, countPokemon } from '@/db/queries'
import { type BoxEntryRow, type PokemonRow, type TypeRow } from '@/db/schema'
import {
  BOX_MAX_PAGES,
  BOX_PAGE_SIZE,
  cellToPageSlot,
  pageSlotToCell,
} from '@/lib/box/slots'
import { displayNameOf } from '@/lib/pokedex/formCategories'
import { typeColor } from '@/lib/pokedex/typeColors'
import { spriteUrl } from '@/lib/pokeapi/sprites'

type LoadStatus = 'idle' | 'loading' | 'ready' | 'empty'

const route = useRoute()
const router = useRouter()
const confirm = useConfirm()
const toast = useToast()

const status = ref<LoadStatus>('idle')
const page = ref(1)
const pageInput = ref('1')
const total = ref(0)
const entries = ref<BoxEntryRow[]>([])
const pokemonById = ref(new Map<number, PokemonRow>())
const types = ref<TypeRow[]>([])
const spriteFailed = ref<Record<number, boolean>>({})

/** 跨页搜索：query 非空时懒加载全量条目缓存，保存/移除后置 null 失效 */
const searchQuery = ref('')
const allEntries = ref<BoxEntryRow[] | null>(null)
const allPokemonById = ref(new Map<number, PokemonRow>())

/** 打开的格位（cell 全局编号）；null = 未编辑 */
const openCell = ref<number | null>(null)
const openEntry = ref<BoxEntryRow | null>(null)

const typeById = computed(() => new Map(types.value.map((t) => [t.id, t])))

const entryBySlot = computed(() => new Map(entries.value.map((e) => [e.slot, e])))

/** 30 格渲染序列：slot 行优先 */
const cells = computed(() =>
  Array.from({ length: BOX_PAGE_SIZE }, (_, slot) => entryBySlot.value.get(slot) ?? null),
)

function slotPokemon(entry: BoxEntryRow): PokemonRow | undefined {
  return pokemonById.value.get(entry.pokemonId)
}

function dotsOf(row: PokemonRow | undefined): string[] {
  if (!row) return []
  return row.typeIds
    .slice(0, 2)
    .map((id) => typeColor(typeById.value.get(id)?.identifier ?? null))
}

function slotDots(entry: BoxEntryRow): string[] {
  return dotsOf(slotPokemon(entry))
}

async function reloadPage(): Promise<void> {
  allEntries.value = null
  const rows = await listBoxPage(page.value)
  entries.value = rows
  const [byId, count] = await Promise.all([
    getPokemonRowsByIds(rows.map((r) => r.pokemonId)),
    countBoxEntries(),
  ])
  pokemonById.value = byId
  total.value = count
  // 搜索激活时重载页/保存/移除后重取全量缓存，避免结果列表滞留空态
  if (searchQuery.value.trim()) void ensureAllLoaded().catch(() => {})
}

function syncQuery(): void {
  const query: Record<string, string> = { ...route.query, page: String(page.value) }
  if (openCell.value !== null) query.cell = String(openCell.value)
  else delete query.cell
  void router.replace({ query })
}

async function goPage(next: number): Promise<void> {
  if (next < 1 || next > BOX_MAX_PAGES || next === page.value) return
  page.value = next
  await reloadPage()
  syncQuery()
}

// prev/next、深链、输入跳转统一回填输入框
watch(page, (p) => {
  pageInput.value = String(p)
})

/** 键入页码回车/失焦提交：取整钳制 1..30，非法输入回落当前页 */
function commitPage(): void {
  const n = Math.floor(Number(pageInput.value))
  if (!Number.isFinite(n) || pageInput.value.trim() === '') {
    pageInput.value = String(page.value)
    return
  }
  void goPage(Math.min(BOX_MAX_PAGES, Math.max(1, n)))
  pageInput.value = String(page.value)
}

async function openEditor(cell: number, entry: BoxEntryRow | null): Promise<void> {
  openCell.value = cell
  openEntry.value = entry
  syncQuery()
}

function closeEditor(): void {
  if (openCell.value === null) return
  openCell.value = null
  openEntry.value = null
  syncQuery()
}

async function onSaved(): Promise<void> {
  closeEditor()
  await reloadPage()
  toast.add({ severity: 'success', summary: '已保存到盒子', life: 2500 })
}

function requestRemove(entry: BoxEntryRow): void {
  confirm.require({
    message: '确定移除这只宝可梦？该格将被清空。',
    acceptLabel: '移除',
    acceptClass: 'p-button-danger',
    rejectLabel: '取消',
    accept: async () => {
      await deleteBoxEntry(entry.id as number)
      closeEditor()
      await reloadPage()
      toast.add({ severity: 'success', summary: '已移除条目', life: 2500 })
    },
  })
}

async function ensureAllLoaded(): Promise<void> {
  if (allEntries.value !== null) return
  const rows = await listAllBoxEntries()
  allPokemonById.value = await getPokemonRowsByIds(rows.map((r) => r.pokemonId))
  allEntries.value = rows
}

watch(searchQuery, (q) => {
  if (q.trim()) void ensureAllLoaded().catch(() => {})
})

interface SearchHit {
  entry: BoxEntryRow
  row: PokemonRow | undefined
}

const searchHits = computed<SearchHit[]>(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q || allEntries.value === null) return []
  const hits: SearchHit[] = []
  for (const entry of allEntries.value) {
    const row = allPokemonById.value.get(entry.pokemonId)
    const haystack = row
      ? [displayNameOf(row), row.identifier, `#${row.speciesId}`]
      : [`#${entry.pokemonId}`]
    if (haystack.some((s) => s?.toLowerCase().includes(q))) hits.push({ entry, row })
  }
  return hits
})

/** 命中项点击：跳到该页并打开编辑弹窗（query 同步 page/cell） */
async function openFromSearch(hit: SearchHit): Promise<void> {
  if (hit.entry.page !== page.value) await goPage(hit.entry.page)
  await openEditor(pageSlotToCell(hit.entry.page, hit.entry.slot), hit.entry)
}

onMounted(async () => {
  status.value = 'loading'
  try {
    const count = await countPokemon()
    if (count === 0) {
      status.value = 'empty'
      return
    }
    types.value = await getTypeRows()
    // ?page= 分享；非法回落第 1 页
    const fromQuery = Number(route.query.page)
    page.value = Number.isInteger(fromQuery) && fromQuery >= 1 && fromQuery <= BOX_MAX_PAGES ? fromQuery : 1
    await reloadPage()
    status.value = 'ready'
    // ?cell= 刷新恢复编辑弹窗
    const cell = Number(route.query.cell)
    if (Number.isInteger(cell) && cell >= 0 && cell < BOX_PAGE_SIZE * BOX_MAX_PAGES) {
      const { page: p, slot } = cellToPageSlot(cell)
      if (p === page.value) {
        const hit = entries.value.find((e) => e.slot === slot) ?? null
        void openEditor(cell, hit)
      }
    }
  } catch {
    status.value = 'empty'
  }
})

watch(
  () => route.query.page,
  (val) => {
    // 浏览器前进/后退或外链改页
    const next = Number(val)
    if (Number.isInteger(next) && next >= 1 && next <= BOX_MAX_PAGES && next !== page.value) {
      void goPage(next)
    }
  },
)
</script>

<template>
  <div>
    <section
      class="animate-fade-in relative overflow-hidden rounded-2xl border border-pk-line bg-cover bg-right"
      :style="{ backgroundImage: `url(${bannerImg})` }"
    >
      <div
        class="bg-gradient-to-r from-pk-surface via-pk-surface/90 to-transparent px-8 py-12 sm:px-10"
      >
        <h2 class="text-3xl font-bold tracking-tight">
          宝可梦冠军<span class="text-pk-red">盒子</span>
        </h2>
        <p class="mt-2 max-w-md text-sm leading-relaxed text-pk-muted">
          自养宝可梦的收藏仓库：每页 5×6 格共 {{ BOX_MAX_PAGES }} 页，性格/特性/道具/配点/招式随条目保存。
        </p>
      </div>
    </section>

    <section
      v-if="status === 'loading' || status === 'idle'"
      class="mt-6 grid grid-cols-5 gap-2 rounded-xl border border-pk-line bg-white p-4 shadow-sm sm:gap-3"
      aria-busy="true"
    >
      <Skeleton v-for="i in BOX_PAGE_SIZE" :key="i" height="5.5rem" borderRadius="12%" />
    </section>

    <section
      v-else-if="status === 'empty'"
      class="animate-fade-in mt-10 flex flex-col items-center py-10 text-center"
      data-test="sync-guide"
    >
      <img :src="pokeballEmpty" alt="" class="w-30 opacity-80" />
      <p class="mt-4 font-medium">本地还没有数据</p>
      <p class="mt-1 text-sm text-pk-muted">去「数据同步」页拉取一次，之后断网也能管理盒子。</p>
      <RouterLink to="/sync" class="mt-4">
        <Button label="去同步数据" icon="pi pi-download" />
      </RouterLink>
    </section>

    <section
      v-else-if="status === 'ready'"
      class="animate-rise mt-6 overflow-hidden rounded-xl border border-pk-line bg-white shadow-sm"
    >
      <header class="flex flex-wrap items-center gap-3 border-b border-pk-line bg-pokedex-head/40 px-4 py-3">
        <h3 class="text-sm font-bold" data-test="box-total">已存 {{ total }}/900</h3>
        <InputText
          v-model="searchQuery"
          placeholder="按名字搜索盒子"
          class="w-full max-w-64 sm:w-56"
          aria-label="按名字搜索盒子"
          data-test="box-search"
        />
        <Button
          v-if="searchQuery"
          icon="pi pi-times"
          text
          rounded
          size="small"
          aria-label="清除搜索"
          data-test="box-search-clear"
          @click="searchQuery = ''"
        />
        <div class="ml-auto flex items-center gap-1.5 text-xs text-pk-muted">
          <Button
            severity="secondary"
            size="small"
            rounded
            aria-label="上一页"
            data-test="box-prev"
            :disabled="page <= 1"
            @click="goPage(page - 1)"
          >
            <template #icon><ChevronLeft /></template>
          </Button>
          <InputText
            v-model="pageInput"
            type="number"
            :min="1"
            :max="BOX_MAX_PAGES"
            class="box-page-input w-16 text-center"
            aria-label="页码"
            data-test="box-page-input"
            @keyup.enter="commitPage"
            @blur="commitPage"
          />
          <span>/ {{ BOX_MAX_PAGES }}</span>
          <Button
            severity="secondary"
            size="small"
            rounded
            aria-label="下一页"
            data-test="box-next"
            :disabled="page >= BOX_MAX_PAGES"
            @click="goPage(page + 1)"
          >
            <template #icon><ChevronRight /></template>
          </Button>
        </div>
      </header>

      <div v-if="searchQuery.trim()" data-test="box-search-results">
        <div v-if="allEntries === null" class="space-y-2 p-4" aria-busy="true">
          <Skeleton v-for="i in 4" :key="i" height="3.25rem" borderRadius="12%" />
        </div>
        <p
          v-else-if="searchHits.length === 0"
          class="p-6 text-center text-sm text-pk-muted"
          data-test="box-search-empty"
        >
          没有匹配的宝可梦
        </p>
        <ul v-else class="divide-y divide-pk-line">
          <li v-for="hit in searchHits" :key="`${hit.entry.page}-${hit.entry.slot}`">
            <button
              type="button"
              class="flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-pk-surface/60"
              data-test="box-search-item"
              @click="openFromSearch(hit)"
            >
              <img
                v-if="hit.row && !spriteFailed[hit.entry.pokemonId]"
                :src="spriteUrl(hit.entry.pokemonId)"
                :alt="displayNameOf(hit.row)"
                loading="lazy"
                decoding="async"
                class="size-10 shrink-0"
                style="image-rendering: pixelated"
                @error="spriteFailed[hit.entry.pokemonId] = true"
              />
              <span v-else class="pokeball-mark size-10 shrink-0 rounded-full opacity-40" aria-hidden="true"></span>
              <span class="min-w-0 flex-1 truncate text-sm font-medium">
                {{ hit.row ? displayNameOf(hit.row) : `#${hit.entry.pokemonId}` }}
              </span>
              <span class="flex shrink-0 gap-0.5" aria-hidden="true">
                <span
                  v-for="(color, i) in dotsOf(hit.row)"
                  :key="i"
                  class="size-2 rounded-full ring-1 ring-white"
                  :style="{ backgroundColor: color }"
                ></span>
              </span>
              <span class="shrink-0 text-xs tabular-nums text-pk-muted" data-test="box-search-slot-note">
                第 {{ hit.entry.page }} 页 · 第 {{ hit.entry.slot + 1 }} 格
              </span>
            </button>
          </li>
        </ul>
      </div>

      <div v-else class="grid grid-cols-5 gap-2 p-4 sm:gap-3">
        <template v-for="(entry, slot) in cells" :key="slot">
          <button
            v-if="entry"
            type="button"
            class="group relative flex flex-col items-center gap-1 rounded-xl border border-pk-line bg-pk-surface/40 p-2 transition-colors hover:border-pk-red/60 hover:bg-white cursor-pointer"
            :data-test="`box-cell-${slot}`"
            @click="openEditor(pageSlotToCell(page, slot), entry)"
          >
            <img
              v-if="slotPokemon(entry) && !spriteFailed[entry.pokemonId]"
              :src="spriteUrl(entry.pokemonId)"
              :alt="displayNameOf(slotPokemon(entry)!)"
              loading="lazy"
              decoding="async"
              class="size-14"
              style="image-rendering: pixelated"
              @error="spriteFailed[entry.pokemonId] = true"
            />
            <span
              v-else
              class="pokeball-mark size-14 rounded-full opacity-40"
              aria-hidden="true"
            ></span>
            <span class="max-w-full truncate text-xs font-medium">
              {{ slotPokemon(entry) ? displayNameOf(slotPokemon(entry)!) : `#${entry.pokemonId}` }}
            </span>
            <span class="absolute bottom-1.5 right-1.5 flex gap-0.5" aria-hidden="true">
              <span
                v-for="(color, i) in slotDots(entry)"
                :key="i"
                class="size-2 rounded-full ring-1 ring-white"
                :style="{ backgroundColor: color }"
              ></span>
            </span>
          </button>
          <button
            v-else
            type="button"
            class="flex min-h-24 items-center justify-center rounded-xl border border-dashed border-pk-line text-pk-muted/70 transition-colors hover:border-pk-red/60 hover:text-pk-red cursor-pointer"
            :data-test="`box-cell-${slot}`"
            aria-label="添加宝可梦"
            @click="openEditor(pageSlotToCell(page, slot), null)"
          >
            <span class="text-2xl" aria-hidden="true">+</span>
          </button>
        </template>
      </div>
    </section>

    <Dialog
      :visible="openCell !== null"
      modal
      header="盒子条目"
      :style="{ width: 'min(94vw, 46rem)' }"
      :pt="{ root: { 'data-test': 'box-editor-dialog' } }"
      @update:visible="(v: boolean) => !v && closeEditor()"
    >
      <BoxEntryEditor
        v-if="openCell !== null"
        :key="openCell"
        :page="cellToPageSlot(openCell).page"
        :cell-slot="cellToPageSlot(openCell).slot"
        :entry="openEntry"
        @saved="onSaved"
        @cancel="closeEditor"
        @remove="requestRemove"
      />
    </Dialog>

    <ConfirmPopup />
  </div>
</template>

<style scoped>
/* 页码输入框去掉 number 上下箭头，保持紧凑居中 */
.box-page-input::-webkit-outer-spin-button,
.box-page-input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  appearance: none;
  margin: 0;
}
.box-page-input {
  -moz-appearance: textfield;
  appearance: textfield;
}
</style>

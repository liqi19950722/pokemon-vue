<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import Paginator from 'primevue/paginator'
import Select from 'primevue/select'
import Skeleton from 'primevue/skeleton'

import bannerImg from '@/assets/images/banner.png'
import pokeballEmpty from '@/assets/images/pokeball-empty.png'
import TypeChip from '@/components/pokedex/TypeChip.vue'
import { countPokemon, getTypeRows, searchPokemon } from '@/db/queries'
import type { PokemonRow, TypeRow } from '@/db/schema'
import { spriteUrl } from '@/lib/pokeapi/sprites'
import { bst, STAT_ORDER } from '@/lib/pokedex/statRanges'

type LoadStatus = 'idle' | 'loading' | 'ready' | 'empty'

const PAGE_SIZE = 50

const router = useRouter()

const status = ref<LoadStatus>('idle')
const rows = ref<PokemonRow[]>([])
const types = ref<TypeRow[]>([])

const text = ref('')
const typeId = ref<number | null>(null)
const generation = ref<number | null>(null)
const first = ref(0)

// 精灵球兜底按 pokemonId 记账：翻页/过滤会复用行 DOM，不能把失败状态挂在行上
const spriteFailed = ref<Record<number, boolean>>({})

const hasFilters = computed(
  () => text.value.trim() !== '' || typeId.value !== null || generation.value !== null,
)

const typeOptions = computed(() => [
  { label: '全部属性', value: null as number | null, identifier: null as string | null },
  ...types.value.map((t) => ({ label: t.nameZh, value: t.id as number | null, identifier: t.identifier })),
])

const selectedTypeOption = computed(
  () => typeOptions.value.find((o) => o.value === typeId.value && o.value !== null) ?? null,
)

const generationOptions = computed(() => [
  { label: '全部世代', value: null as number | null },
  ...Array.from({ length: 9 }, (_, i) => ({ label: `第 ${i + 1} 世代`, value: i + 1 as number | null })),
])

const pageRows = computed(() => rows.value.slice(first.value, first.value + PAGE_SIZE))

const typeById = computed(() => new Map(types.value.map((t) => [t.id, t])))

function rowTypes(row: PokemonRow): TypeRow[] {
  return row.typeIds
    .map((id) => typeById.value.get(id))
    .filter((t): t is TypeRow => t !== undefined)
}

// 种族值连字格：HP-Atk-Def-Spa-Spd-Spe，顺序即 STAT_ORDER
function statLine(row: PokemonRow): string {
  return STAT_ORDER.map((key) => row.stats[key]).join('-')
}

// 连续输入会并发查询，只接受最后一次的结果，避免慢请求覆盖快请求
let querySeq = 0
async function query(): Promise<void> {
  const ticket = ++querySeq
  const found = await searchPokemon({ text: text.value, typeId: typeId.value, generation: generation.value })
  if (ticket === querySeq) rows.value = found
}

onMounted(async () => {
  status.value = 'loading'
  try {
    const [count, typeRows] = await Promise.all([countPokemon(), getTypeRows()])
    if (count === 0) {
      status.value = 'empty'
      return
    }
    types.value = typeRows
    status.value = 'ready'
    await query()
  } catch {
    status.value = 'empty'
  }
})

watch([text, typeId, generation], () => {
  first.value = 0
  if (status.value === 'ready') void query()
})

function clearFilters(): void {
  text.value = ''
  typeId.value = null
  generation.value = null
}

function openDetail(row: PokemonRow): void {
  void router.push(`/pokedex/${row.id}`)
}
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
        <h2 class="text-3xl font-bold tracking-tight">图鉴</h2>
        <p class="mt-2 max-w-md text-sm leading-relaxed text-pk-muted">
          按名字、属性、世代检索全部宝可梦，点开查看种族值、能力值范围、进化链与招式。
        </p>
      </div>
    </section>

    <template v-if="status === 'ready' || status === 'loading'">
      <form
        class="mt-6 flex flex-wrap items-center gap-4 rounded-xl border border-pk-line bg-white p-4 shadow-sm"
        @submit.prevent
      >
        <label class="flex flex-col gap-1.5 text-xs font-medium text-pk-muted">
          <span>名字</span>
          <InputText v-model="text" placeholder="中文或英文名" class="w-48" data-test="filter-text" />
        </label>
        <label class="flex flex-col gap-1.5 text-xs font-medium text-pk-muted">
          <span>属性</span>
          <Select
            v-model="typeId"
            :options="typeOptions"
            optionLabel="label"
            optionValue="value"
            class="w-40"
            data-test="filter-type"
          >
            <template #value>
              <TypeChip
                v-if="selectedTypeOption"
                :name="selectedTypeOption.label"
                :identifier="selectedTypeOption.identifier"
              />
              <span v-else>全部属性</span>
            </template>
            <template #option="slotProps">
              <TypeChip
                v-if="slotProps.option.identifier"
                :name="slotProps.option.label"
                :identifier="slotProps.option.identifier"
              />
              <span v-else>{{ slotProps.option.label }}</span>
            </template>
          </Select>
        </label>
        <label class="flex flex-col gap-1.5 text-xs font-medium text-pk-muted">
          <span>世代</span>
          <Select
            v-model="generation"
            :options="generationOptions"
            optionLabel="label"
            optionValue="value"
            class="w-40"
            data-test="filter-generation"
          />
        </label>
        <Button
          v-if="hasFilters"
          label="清除筛选"
          text
          severity="secondary"
          class="mt-5"
          data-test="clear-filters"
          @click="clearFilters"
        />
        <span class="mt-5 ml-auto text-xs tabular-nums text-pk-muted">
          共 {{ rows.length }} 条
        </span>
      </form>
    </template>

    <section
      v-if="status === 'loading' || status === 'idle'"
      class="mt-6 overflow-hidden rounded-xl border border-pk-line bg-white p-4 shadow-sm"
      aria-busy="true"
    >
      <div v-for="i in 8" :key="i" class="flex h-20 items-center gap-4">
        <Skeleton width="4rem" height="1rem" />
        <Skeleton width="4rem" height="4rem" borderRadius="12%" />
        <Skeleton height="1rem" />
        <Skeleton width="5rem" height="1.6rem" />
        <Skeleton width="9rem" height="2rem" />
      </div>
    </section>

    <!-- 纯读本地库：空库 = 还没同步过，与速度线同款引导卡 -->
    <section
      v-else-if="status === 'empty'"
      class="animate-fade-in mt-10 flex flex-col items-center py-10 text-center"
      data-test="sync-guide"
    >
      <img :src="pokeballEmpty" alt="" class="w-30 opacity-80" />
      <p class="mt-4 font-medium">本地还没有数据</p>
      <p class="mt-1 text-sm text-pk-muted">去「数据同步」页拉取一次，之后断网也能翻图鉴。</p>
      <RouterLink to="/sync" class="mt-4">
        <Button label="去同步数据" icon="pi pi-download" />
      </RouterLink>
    </section>

    <section
      v-else-if="rows.length === 0 && hasFilters"
      class="animate-fade-in mt-10 flex flex-col items-center py-10 text-center"
      data-test="no-match"
    >
      <img :src="pokeballEmpty" alt="" class="w-30 opacity-80" />
      <p class="mt-4 font-medium">没有匹配的宝可梦</p>
      <p class="mt-1 text-sm text-pk-muted">换个关键词，或者把属性和世代筛选清掉看看。</p>
      <Button
        label="清除筛选"
        text
        severity="secondary"
        class="mt-4"
        @click="clearFilters"
      />
    </section>

    <section
      v-else-if="status === 'ready'"
      class="animate-rise mt-6 overflow-hidden rounded-xl border border-pk-line bg-white shadow-sm"
    >
      <table class="w-full text-left text-[15px]">
        <thead>
          <tr
            class="border-b border-pk-line bg-pokedex-head/40 text-xs tracking-wide text-pk-muted"
          >
            <th class="px-4 py-3 text-center font-medium">编号</th>
            <th class="px-4 py-3 text-center font-medium">图像</th>
            <th class="px-4 py-3 font-medium">名字</th>
            <th class="px-4 py-3 text-center font-medium">属性</th>
            <th class="px-4 py-3 text-center font-medium">
              种族值（HP-Atk-Def-Spa-Spd-Spe）／总和
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in pageRows"
            :key="row.id"
            data-test="pokedex-row"
            class="cursor-pointer border-b border-pk-line/70 align-middle transition-colors last:border-0 hover:bg-pk-surface/70"
            role="link"
            tabindex="0"
            @click="openDetail(row)"
            @keydown.enter="openDetail(row)"
          >
            <td class="px-4 py-2.5 text-center tabular-nums text-pk-muted">#{{ row.dexNumber }}</td>
            <td class="px-4 py-2.5 text-center">
              <img
                v-if="!spriteFailed[row.id]"
                :src="spriteUrl(row.id)"
                :alt="row.nameZh"
                loading="lazy"
                decoding="async"
                class="mx-auto size-16"
                style="image-rendering: pixelated"
                @error="spriteFailed[row.id] = true"
              />
              <span v-else class="pokeball-mark size-16 mx-auto rounded-full opacity-40"></span>
            </td>
            <td class="px-4 py-2.5">
              <div class="font-medium">{{ row.nameZh }}</div>
              <div v-if="row.formLabel" class="mt-0.5 flex flex-wrap gap-1" data-test="form-label-row">
                <span
                  class="rounded-full bg-pk-red/10 px-1.5 py-0.5 text-[10px] font-medium text-pk-red-deep"
                  >{{ row.formLabel }}</span
                >
              </div>
            </td>
            <td class="px-4 py-2.5 text-center">
              <span class="inline-flex flex-wrap justify-center gap-1">
                <TypeChip
                  v-for="t in rowTypes(row)"
                  :key="t.id"
                  :name="t.nameZh"
                  :identifier="t.identifier"
                />
              </span>
            </td>
            <td class="px-4 py-2.5 text-center">
              <span data-test="stat-line" class="block tabular-nums tracking-wide">{{
                statLine(row)
              }}</span>
              <span data-test="bst-total" class="mt-0.5 block font-extrabold tabular-nums">{{
                bst(row.stats)
              }}</span>
            </td>
          </tr>
        </tbody>
      </table>
      <Paginator
        v-model:first="first"
        :rows="PAGE_SIZE"
        :totalRecords="rows.length"
        :alwaysShow="rows.length > PAGE_SIZE"
      />
    </section>
  </div>
</template>

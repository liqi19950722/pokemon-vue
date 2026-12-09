<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import Button from 'primevue/button'
import Skeleton from 'primevue/skeleton'

import bannerImg from '@/assets/images/banner.png'
import pokeballEmpty from '@/assets/images/pokeball-empty.png'
import { ITEM_CATEGORY_LABELS } from '@/data/itemCategoryLabels'
import { db, type ChampionsRuleRow } from '@/db/schema'
import { getActiveChampionsRule, getItemRowsByIds } from '@/db/queries'
import { itemIconUrl } from '@/lib/pokeapi/sprites'
import { ensureItemDetails } from '@/lib/pokeapi/sync'

type LoadStatus = 'idle' | 'loading' | 'ready' | 'empty'

interface ItemEntry {
  id: number
  name: string
  /** null = 明细未同步：拼不出 sprite 路径，本行不渲染图标 */
  identifier: string | null
  /** undefined = 明细未同步（暂落未分类）；null = 已同步但上游无分类 */
  categoryIdentifier?: string | null
  flavorZh?: string | null
}

interface ItemSection {
  key: string
  label: string
  items: ItemEntry[]
}

const UNCATEGORIZED = '__uncategorized__'
const MEGA_CATEGORY = 'mega-stones'

const status = ref<LoadStatus>('idle')
const rule = ref<ChampionsRuleRow | null>(null)
const entries = ref<ItemEntry[]>([])
/** identifier → 上游 nameZh（PokeAPI 暂无中文，留接口）；组名优先级见 categoryLabel */
const categoryZhNames = ref(new Map<string, string | null>())
const backfilling = ref(false)

// 图标加载失败（个别老道具在 sprites 仓库缺文件）：pokeball-mark 占位兜底，不留破图
const iconFailed = ref(new Set<number>())

function categoryLabel(identifier: string): string {
  const upstream = categoryZhNames.value.get(identifier)
  return ITEM_CATEGORY_LABELS[identifier] ?? (upstream || undefined) ?? identifier
}

/** 每个 item-category 单独一组：超级石最前，其余按数量降序，未分类垫底；组内保持名单原序 */
const sections = computed<ItemSection[]>(() => {
  const byCat = new Map<string, ItemEntry[]>()
  for (const entry of entries.value) {
    const key = entry.categoryIdentifier ?? UNCATEGORIZED
    const list = byCat.get(key)
    if (list) list.push(entry)
    else byCat.set(key, [entry])
  }
  const ordered = [...byCat.entries()].sort((a, b) => {
    if (a[0] === b[0]) return 0
    if (a[0] === UNCATEGORIZED) return 1
    if (b[0] === UNCATEGORIZED) return -1
    if (a[0] === MEGA_CATEGORY) return -1
    if (b[0] === MEGA_CATEGORY) return 1
    return b[1].length - a[1].length
  })
  return ordered.map(([key, items]) => ({
    key,
    label: key === UNCATEGORIZED ? '未分类' : categoryLabel(key),
    items,
  }))
})

async function reloadEntries(active: ChampionsRuleRow): Promise<void> {
  const rowsById = await getItemRowsByIds(active.itemIds)
  entries.value = active.itemIds.map((id) => {
    const row = rowsById.get(id)
    return {
      id,
      name: row?.nameZh ?? active.itemNames[id] ?? row?.identifier ?? `#${id}`,
      identifier: row?.identifier ?? null,
      categoryIdentifier: row?.categoryIdentifier,
      flavorZh: row?.flavorZh,
    }
  })
}

async function reloadCategoryNames(): Promise<void> {
  const rows = await db.itemCategories.toArray()
  categoryZhNames.value = new Map(rows.map((row) => [row.identifier, row.nameZh]))
}

onMounted(async () => {
  status.value = 'loading'
  try {
    const active = await getActiveChampionsRule()
    if (!active || active.itemIds.length === 0) {
      rule.value = active ?? null
      status.value = 'empty'
      return
    }
    await reloadEntries(active)
    await reloadCategoryNames()
    rule.value = active
    status.value = 'ready'
    // 进页面批量补拉明细+分类：已同步的行在 ensureItemDetail 内短路，不重复请求
    backfilling.value = true
    try {
      await ensureItemDetails(active.itemIds)
      await reloadEntries(active)
      await reloadCategoryNames()
    } finally {
      backfilling.value = false
    }
  } catch {
    if (status.value !== 'ready') status.value = 'empty'
  }
})

function tooltipText(item: ItemEntry): string {
  if (item.categoryIdentifier === undefined) {
    return `${item.name}
${backfilling.value ? '详情加载中…' : '暂无中文描述'}`
  }
  return item.flavorZh ? `${item.name}
${item.flavorZh}` : `${item.name}
暂无中文描述`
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
        <h2 class="text-3xl font-bold tracking-tight">
          宝可梦冠军<span class="text-pk-red">道具列表</span>
        </h2>
        <template v-if="rule">
          <p class="mt-2 text-sm font-medium">
            {{ rule.label }} · 使用期 {{ rule.validFrom }}～{{ rule.validTo }}
          </p>
          <ul class="mt-2 max-w-xl space-y-1 text-sm leading-relaxed text-pk-muted">
            <li v-for="note in rule.notes" :key="note">· {{ note }}</li>
          </ul>
        </template>
        <p v-else class="mt-2 max-w-md text-sm leading-relaxed text-pk-muted">
          当前最新赛制的可用道具名单（按 PokeAPI 道具分类分组展示）。
        </p>
      </div>
    </section>

    <section
      v-if="status === 'loading' || status === 'idle'"
      class="mt-6 overflow-hidden rounded-xl border border-pk-line bg-white p-4 shadow-sm"
      aria-busy="true"
    >
      <div v-for="i in 8" :key="i" class="flex h-12 items-center gap-4">
        <Skeleton width="10rem" height="1rem" />
        <Skeleton width="5rem" height="1rem" />
      </div>
    </section>

    <section
      v-else-if="status === 'empty'"
      class="animate-fade-in mt-10 flex flex-col items-center py-10 text-center"
      data-test="empty-guide"
    >
      <img :src="pokeballEmpty" alt="" class="w-30 opacity-80" />
      <p class="mt-4 font-medium">暂无道具名单</p>
      <p class="mt-1 max-w-sm text-sm leading-relaxed text-pk-muted">
        道具名单仅最新赛制（规则M-D）官方发布，历史赛制未公开；若本地数据未就绪，请先去同步页拉取。
      </p>
      <RouterLink to="/sync" class="mt-4">
        <Button label="去同步数据" icon="pi pi-download" />
      </RouterLink>
    </section>

    <template v-else-if="rule">
      <p class="mt-6 text-xs text-pk-muted" data-test="item-scope-note">
        道具名单按最新赛制（{{ rule.label }}）发布，不随规则切换；按 PokeAPI 道具分类分组，进入页面自动补拉明细与分类，已拉取的不重复请求。<span
          v-if="backfilling"
          class="text-pk-red-deep"
          data-test="backfill-hint"
          >（分类补全中…）</span
        >
      </p>

      <section
        v-for="section in sections"
        :key="section.key"
        class="animate-rise mt-3 overflow-hidden rounded-xl border border-pk-line bg-white shadow-sm"
        data-test="category-section"
        :data-category="section.key"
      >
        <header class="border-b border-pk-line bg-pokedex-head/40 px-4 py-3">
          <h3 class="text-sm font-bold" data-test="category-title">{{ section.label }}（{{ section.items.length }}）</h3>
        </header>
        <ul class="grid grid-cols-1 gap-x-8 gap-y-1 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <li
            v-for="item in section.items"
            :key="item.id"
            v-tooltip="{ value: tooltipText(item), showDelay: 200 }"
            class="flex cursor-default items-center justify-between gap-2 py-1 text-[15px]"
            data-test="category-item"
          >
            <span class="flex min-w-0 items-center gap-2">
              <img
                v-if="item.identifier && !iconFailed.has(item.id)"
                :src="itemIconUrl(item.identifier)"
                :alt="item.name"
                loading="lazy"
                class="size-6 shrink-0"
                data-test="item-icon"
                @error="iconFailed.add(item.id)"
              />
              <span v-else-if="item.identifier" class="pokeball-mark size-6 shrink-0 opacity-40"></span>
              <span class="truncate">{{ item.name }}</span>
            </span>
            <span
              data-test="rule-tag"
              class="shrink-0 rounded-full bg-pk-red/10 px-1.5 py-0.5 text-[10px] font-medium text-pk-red-deep"
              >{{ rule.label }}</span
            >
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>

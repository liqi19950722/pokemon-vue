<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import Button from 'primevue/button'
import Popover from 'primevue/popover'
import Skeleton from 'primevue/skeleton'
import VirtualScroller from 'primevue/virtualscroller'

import bannerImg from '@/assets/images/banner.png'
import pokeballEmpty from '@/assets/images/pokeball-empty.png'
import SpeedConfigPopover from '@/components/speed/SpeedConfigPopover.vue'
import SpeedControlBar from '@/components/speed/SpeedControlBar.vue'
import SpeedLine from '@/components/speed/SpeedLine.vue'
import { buildSpeedLines } from '@/lib/speed/lines'
import { useSpeedLineStore } from '@/stores/speedline'
import type { Nature, SpeedRowItem } from '@/lib/speed/types'

// 冠军速度线复用本页：传 ruleAllowedIds 收敛名单；不传 = 全国，进页解除残留规则过滤
const props = defineProps<{ ruleAllowedIds?: number[] }>()

const store = useSpeedLineStore()

// 只挂一个面板实例：1351 行不可能各带一个 Popover。editingId 决定面板编辑谁。
// show 的 event 参数只被读 currentTarget（primevue/popover/index.mjs:116），所以不必伪造整个 Event。
const popover = ref<{
  show: (event: { currentTarget: EventTarget | null }, target?: HTMLElement) => void
  hide: () => void
  alignOverlay: () => void
} | null>(null)
const editingId = ref<number | null>(null)
const editingNature = ref<Nature>('neutral')
const panelOpen = ref(false)

function onPanelHide(): void {
  panelOpen.value = false
  editingId.value = null
}

// 空状态要区分「筛选没命中」和「数据源本身空了」：后者点「清除筛选」无事可做，
// 必须给出能真正重拉的出口。
const hasFilters = computed(() => store.selected.length > 0 || store.generation !== null)

// 候选 label：mega/primal 行 display 已含「超级/原始」前缀（formLabel 置空），
// 其余带形态后缀，保证 1351 项里同名形态可区分。
const pokemonOptions = computed(() =>
  store.entries.map((entry) => ({
    pokemonId: entry.pokemonId,
    label: entry.formLabel ? `${entry.display}（${entry.formLabel}）` : entry.display,
  })),
)

// 同速多卡一行：列数随容器宽度重切（行高恒 64px 是 VirtualScroller 固定 item-size 的前提）
const listEl = ref<HTMLElement | null>(null)
const cols = ref(3)
let resizeObserver: ResizeObserver | null = null

function colsFor(width: number): number {
  return width >= 900 ? 3 : width >= 600 ? 2 : 1
}

const speedLines = computed(() => buildSpeedLines(store.speedRows, cols.value))

function openConfig(payload: { el: HTMLElement; item: SpeedRowItem }): void {
  editingId.value = payload.item.entry.pokemonId
  editingNature.value = payload.item.nature
  // appendTo 默认 body，target 只用于定位；面板挂在 body 上才不会被
  // 列表的 overflow-hidden 与控制栏 animate-rise 的 transform 包含块裁掉。
  const instance = popover.value
  instance?.show({ currentTarget: payload.el }, payload.el)
  // 面板已经开着时 show 只换了 target，Transition 不会重跑 onEnter（那里才 alignOverlay），
  // 于是面板继续停在上一行旁边 → 手动补一次定位。
  if (panelOpen.value) instance?.alignOverlay()
}

onMounted(() => {
  store.setAllowedIds(props.ruleAllowedIds ?? null)
  void store.ensureLoaded()
  if (typeof ResizeObserver === 'function' && listEl.value) {
    resizeObserver = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width
      if (width !== undefined) cols.value = colsFor(width)
    })
    resizeObserver.observe(listEl.value)
  }
})

onBeforeUnmount(() => resizeObserver?.disconnect())

// 冠军页切换规则：同实例重收敛（load 已完成时 setAllowedIds 会立即 materialize）
watch(
  () => props.ruleAllowedIds,
  (ids) => store.setAllowedIds(ids ?? null),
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
        <h2 class="text-3xl font-bold tracking-tight">速度线</h2>
        <p class="mt-2 max-w-md text-sm leading-relaxed text-pk-muted">
          50 级实战速度值从高到低分档，同档并排展示（放不下换行），点卡尾徽章逐只调努力值、道具、状态与能力变化。
        </p>
      </div>
    </section>

    <SpeedControlBar
      class="mt-6"
      :pokemon-options="pokemonOptions"
      v-model:natures="store.natures"
      v-model:selected="store.selected"
      v-model:generation="store.generation"
    />

    <section
      v-if="store.status === 'loading' || store.status === 'idle'"
      class="mt-6 overflow-hidden rounded-xl border border-pk-line bg-white p-4 shadow-sm"
      aria-busy="true"
    >
      <div v-for="i in 8" :key="i" class="flex h-16 items-center gap-2">
        <Skeleton width="3rem" height="1.5rem" />
        <Skeleton v-for="j in 3" :key="j" height="3.5rem" borderRadius="0.5rem" class="flex-1" />
      </div>
    </section>

    <!-- 纯读本地库：空库 = 还没同步过，给出去同步页的引导，不在本页发任何网络请求 -->
    <section
      v-else-if="store.status === 'empty'"
      class="animate-fade-in mt-10 flex flex-col items-center py-10 text-center"
      data-test="sync-guide"
    >
      <img :src="pokeballEmpty" alt="" class="w-30 opacity-80" />
      <p class="mt-4 font-medium">本地还没有数据</p>
      <p class="mt-1 text-sm text-pk-muted">去「数据同步」页拉取一次，之后断网也能秒开速度线。</p>
      <RouterLink to="/sync" class="mt-4">
        <Button label="去同步数据" icon="pi pi-download" />
      </RouterLink>
    </section>

    <section
      v-else-if="store.visibleCount === 0 && hasFilters"
      class="animate-fade-in mt-10 flex flex-col items-center py-10 text-center"
    >
      <img :src="pokeballEmpty" alt="" class="w-30 opacity-80" />
      <p class="mt-4 font-medium">没有匹配的宝可梦</p>
      <p class="mt-1 text-sm text-pk-muted">换一批勾选，或者把筛选条件清掉看看完整速度线。</p>
      <Button
        label="清除筛选"
        text
        severity="secondary"
        class="mt-4"
        @click="store.clearFilters()"
      />
    </section>

    <section
      v-else
      ref="listEl"
      class="mt-6 overflow-hidden rounded-xl border border-pk-line bg-white shadow-sm"
    >
      <VirtualScroller :items="speedLines" :item-size="64" scroll-height="65vh">
        <template #item="{ item }">
          <SpeedLine :line="item" :cols="cols" @configure="openConfig" />
        </template>
      </VirtualScroller>
    </section>

    <!-- 面板是草稿制：改动只在面板内生效，点「确定」才写回 store。列表按最终速度重排，
         锚点行会漂到别的宝可梦身上，所以确定完就收起；未确定就收起等于放弃草稿
         （@hide 清掉 editingId → 组件卸载，草稿随之消失）。 -->
    <Popover ref="popover" @show="panelOpen = true" @hide="onPanelHide">
      <SpeedConfigPopover
        v-if="editingId !== null"
        :pokemon-id="editingId"
        :source-nature="editingNature"
        @applied="popover?.hide()"
        @cancel="popover?.hide()"
      />
    </Popover>
  </div>
</template>

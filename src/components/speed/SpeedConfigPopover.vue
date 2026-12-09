<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Select from 'primevue/select'
import Slider from 'primevue/slider'

import { ITEM_OPTIONS, NATURE_OPTIONS, STAGE_OPTIONS, createDefaultConfig } from '@/lib/speed/config'
import { MAX_SPEED_EV, clampEv, defaultEv, evForNature, finalSpeed } from '@/lib/speed/stats'
import { spriteUrl } from '@/lib/pokeapi/sprites'
import { useSpeedLineStore } from '@/stores/speedline'
import type { Nature, PokemonSpeedConfig, SpeedItem } from '@/lib/speed/types'

const props = defineProps<{ pokemonId: number; sourceNature: Nature }>()

const emit = defineEmits<{ applied: []; cancel: [] }>()

const store = useSpeedLineStore()

/**
 * 面板内的编辑草稿：确定之前 store 与列表完全不动。
 * natureOverride 在这里用 null 表示「跟随顶部」，落地时才翻译成「键不存在」；
 * ev 用 null 表示「本档未设置」，显示与计算都退到档位默认（defaultEv）。
 */
type Draft = Omit<PokemonSpeedConfig, 'natureOverride' | 'evByNature'> & {
  ev: number | null
  natureOverride: Nature | null
}

function toDraft(config: PokemonSpeedConfig | undefined): Draft {
  const fallback = createDefaultConfig()
  return {
    ev: config?.evByNature[props.sourceNature] ?? null,
    item: config?.item ?? fallback.item,
    status: { ...(config?.status ?? fallback.status) },
    stage: config?.stage ?? fallback.stage,
    natureOverride: config?.natureOverride ?? null,
  }
}

const draft = ref<Draft>(toDraft(store.configOf(props.pokemonId)))

// 面板实例会被复用（开着时点另一只徽章），不换草稿就会把上一只的编辑确定到这一只头上。
watch(
  [() => props.pokemonId, () => props.sourceNature],
  ([pokemonId]) => {
    draft.value = toDraft(store.configOf(pokemonId))
  },
)

const entry = computed(() => store.entries.find((it) => it.pokemonId === props.pokemonId))

/** 滑块显示值：本档未设置时回落到档位默认 */
const displayEv = computed(() => draft.value.ev ?? defaultEv(props.sourceNature))

// 铺档时同一只可能有多行，列表已按速度降序，第一条就是它当前最快的那档
const currentSpeed = computed(() => store.speedRows.find((r) => r.entry.pokemonId === props.pokemonId)?.speed)

/** 草稿对应的最快一档：覆盖性格时只看那一档，否则跟顶部铺档取最大 */
const previewSpeed = computed(() => {
  const pokemon = entry.value
  if (!pokemon) return undefined
  const cfgEv = store.configOf(props.pokemonId)?.evByNature
  const natures: Nature[] = draft.value.natureOverride ? [draft.value.natureOverride] : store.natures
  return Math.max(
    ...natures.map((nature) =>
      finalSpeed({
        baseSpeed: pokemon.baseSpeed,
        // 预计与落地行同源：草稿只覆盖本档位，其余档吃各自已设值
        ev: evForNature(
          nature,
          nature === props.sourceNature ? draft.value.ev ?? undefined : cfgEv?.[nature],
        ),
        nature,
        item: draft.value.item,
        status: draft.value.status,
        stage: draft.value.stage,
      }),
    ),
  )
})

const FOLLOW_TOP: { label: string; value: Nature | null } = { label: '跟随顶部', value: null }
const natureOptions = [FOLLOW_TOP, ...NATURE_OPTIONS]

function onConfirm(): void {
  store.updateConfig(props.pokemonId, {
    item: draft.value.item,
    status: { ...draft.value.status },
    stage: draft.value.stage,
  })
  // 只写本档位：null = 保持未设置，「恢复默认」经此撤回
  store.setRowEv(props.pokemonId, props.sourceNature, draft.value.ev === null ? null : clampEv(draft.value.ev))
  store.setNatureOverride(props.pokemonId, draft.value.natureOverride)
  emit('applied')
}

function onReset(): void {
  draft.value = toDraft(undefined)
}

/**
 * PrimeVue 的 scrollInView 把 block:'nearest' 写死了（select/index.mjs:1008），选中项只会贴列表边缘。
 * 这里在 show 之后补一帧（它内部的 $nextTick 晚于我们的同步代码）把选中档滚到容器中央。
 * 不用 scrollIntoView({ block: 'center' })：它会连带把整页也滚一下。
 */
function centerSelectedStageOption(): void {
  requestAnimationFrame(() => {
    // 同一时刻只有一个浮层是开着的，最后追加的那个就是本 Select 的
    const overlays = document.querySelectorAll('.p-select-overlay')
    const overlay = overlays[overlays.length - 1]
    const container = overlay?.querySelector<HTMLElement>('.p-select-list-container')
    const selected = container?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')
    if (!container || !selected) return
    const bounds = container.getBoundingClientRect()
    const option = selected.getBoundingClientRect()
    container.scrollTop += option.top + option.height / 2 - (bounds.top + bounds.height / 2)
  })
}

const spriteFailed = ref(false)
</script>

<template>
  <div class="flex w-72 flex-col gap-4 p-4">
    <header class="flex items-center gap-3">
      <img
        v-if="entry && !spriteFailed"
        :src="spriteUrl(pokemonId)"
        :alt="entry?.display"
        loading="lazy"
        decoding="async"
        class="size-9 shrink-0"
        @error="spriteFailed = true"
      />
      <span v-else class="pokeball-mark size-9 shrink-0 rounded-full opacity-40"></span>

      <span class="flex min-w-0 flex-1 flex-col">
        <span class="flex items-center gap-2">
          <span class="truncate font-medium">{{ entry?.display }}</span>
          <span
            v-if="entry?.formLabel"
            class="shrink-0 rounded-full bg-pk-red/10 px-2 py-0.5 text-[11px] font-medium text-pk-red-deep"
            >{{ entry.formLabel }}</span
          >
        </span>
        <span class="text-xs tabular-nums text-pk-muted">
          #{{ entry?.dexNumber }} · 种族值 {{ entry?.baseSpeed }} · 当前速度 {{ currentSpeed ?? '—' }}
          <span v-if="previewSpeed !== undefined && previewSpeed !== currentSpeed" class="text-pk-red-deep">
            → 预计 {{ previewSpeed }}</span
          >
        </span>
      </span>
    </header>

    <label class="flex flex-col gap-1.5 text-xs font-medium text-pk-muted">
      <span>性格修正</span>
      <Select
        :model-value="draft.natureOverride"
        :options="natureOptions"
        option-label="label"
        option-value="value"
        @update:model-value="draft.natureOverride = $event as Nature | null"
      />
    </label>

    <div class="flex flex-col gap-1.5 text-xs font-medium text-pk-muted">
      <span class="flex items-baseline justify-between"
        >速度努力值<span class="pl-1 text-[11px] font-normal text-pk-muted">（本档位）</span>
        <span class="text-sm font-semibold tabular-nums text-pk-ink">{{ displayEv }} / {{ MAX_SPEED_EV }}</span></span
      >
      <!-- 双向绑定：PrimeVue Slider 的手柄位置读 modelValue，单向绑定时拖动会被按回原位 -->
      <Slider
        :model-value="displayEv"
        :min="0"
        :max="MAX_SPEED_EV"
        :step="1"
        aria-label="速度努力值"
        @update:model-value="draft.ev = $event as number"
      />
    </div>

    <label class="flex flex-col gap-1.5 text-xs font-medium text-pk-muted">
      <span>道具</span>
      <Select
        :model-value="draft.item"
        :options="ITEM_OPTIONS"
        option-label="label"
        option-value="value"
        @update:model-value="draft.item = $event as SpeedItem"
      />
    </label>

    <div class="flex flex-col gap-2 text-xs font-medium text-pk-muted">
      <span>状态</span>
      <div class="flex items-center gap-5">
        <div class="flex items-center gap-2">
          <Checkbox
            :model-value="draft.status.paralyzed"
            input-id="speedline-paralyzed"
            binary
            @update:model-value="draft.status.paralyzed = $event as boolean"
          />
          <label class="font-normal" for="speedline-paralyzed">麻痹 ×0.5</label>
        </div>
        <div class="flex items-center gap-2">
          <Checkbox
            :model-value="draft.status.tailwind"
            input-id="speedline-tailwind"
            binary
            @update:model-value="draft.status.tailwind = $event as boolean"
          />
          <label class="font-normal" for="speedline-tailwind">顺风 ×2</label>
        </div>
      </div>
    </div>

    <label class="flex flex-col gap-1.5 text-xs font-medium text-pk-muted">
      <span>能力变化</span>
      <Select
        :model-value="draft.stage"
        :options="STAGE_OPTIONS"
        option-label="label"
        option-value="value"
        @show="centerSelectedStageOption"
        @update:model-value="draft.stage = $event as number"
      />
    </label>

    <div class="flex items-center justify-between gap-2">
      <Button label="恢复默认" icon="pi pi-refresh" text severity="secondary" size="small" @click="onReset" />
      <div class="flex items-center gap-2">
        <Button label="取消" text severity="secondary" size="small" @click="emit('cancel')" />
        <Button label="确定" severity="primary" size="small" data-test="config-confirm" @click="onConfirm" />
      </div>
    </div>
  </div>
</template>

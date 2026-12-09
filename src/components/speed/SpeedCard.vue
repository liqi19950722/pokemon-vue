<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { spriteUrl } from '@/lib/pokeapi/sprites'
import { NATURE_BADGE_CLASS } from '@/lib/speed/config'
import { badgeText } from '@/lib/speed/stats'
import type { SpeedRowItem } from '@/lib/speed/types'

const props = defineProps<{ item: SpeedRowItem }>()

const emit = defineEmits<{ configure: [{ el: HTMLElement; item: SpeedRowItem }] }>()

const badgeEl = ref<HTMLElement | null>(null)

const sprite = computed(() => spriteUrl(props.item.entry.pokemonId))
const badge = computed(() => badgeText(props.item.ev, props.item.nature))
const imageFailed = ref(false)

function openConfig(): void {
  // 锚点必须是当前这个徽章：VirtualScroller 会回收行实例，旧的 $refs 可能指向别的卡
  if (badgeEl.value) emit('configure', { el: badgeEl.value, item: props.item })
}

// 行复用（如 VirtualScroller 回收实例）时，身份变化必须清除上一次的失败状态。
// 铺档后同一只宝可梦会以不同 rowKey 出现多卡，所以守卫看 rowKey 而不是 pokemonId。
watch(
  () => props.item.rowKey,
  () => {
    imageFailed.value = false
  },
)
</script>

<template>
  <div class="flex h-16 min-w-0 items-center gap-2 px-2">
    <img
      v-if="!imageFailed"
      :src="sprite"
      :alt="item.entry.display"
      loading="lazy"
      decoding="async"
      class="size-8 shrink-0"
      @error="imageFailed = true"
    />
    <span v-else class="pokeball-mark size-8 shrink-0 rounded-full opacity-40"></span>

    <span class="shrink-0 text-[11px] tabular-nums text-pk-muted" data-test="dex-number"
      >#{{ item.entry.dexNumber }}</span
    >
    <span class="min-w-0 flex-1 truncate font-medium" :title="item.entry.display">{{
      item.entry.display
    }}</span>
    <span
      v-if="item.entry.formLabel"
      data-test="form-label"
      class="shrink-0 rounded-full bg-pk-red/10 px-2 py-0.5 text-[11px] font-medium text-pk-red-deep"
      >{{ item.entry.formLabel }}</span
    >

    <span
      data-test="base-speed"
      class="shrink-0 rounded-md bg-pk-ink/5 px-1.5 py-0.5 text-lg font-bold leading-none tabular-nums text-pk-ink"
      >{{ item.entry.baseSpeed }}</span
    >

    <button
      ref="badgeEl"
      type="button"
      data-test="badge"
      :data-badge-for="item.entry.pokemonId"
      :aria-label="`配置 ${item.entry.display} 的速度细节`"
      aria-haspopup="dialog"
      class="shrink-0 cursor-pointer rounded-md px-2 py-1 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
      :class="NATURE_BADGE_CLASS[item.nature]"
      @click="openConfig"
    >
      {{ badge }}
    </button>
  </div>
</template>

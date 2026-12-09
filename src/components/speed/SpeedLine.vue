<script setup lang="ts">
import SpeedCard from './SpeedCard.vue'
import type { SpeedLine as SpeedLineModel, SpeedRowItem } from '@/lib/speed/types'

defineProps<{ line: SpeedLineModel; cols: number }>()

const emit = defineEmits<{ configure: [{ el: HTMLElement; item: SpeedRowItem }] }>()
</script>

<template>
  <div
    class="flex items-stretch"
    :class="line.tierStart ? 'border-t border-pk-line' : ''"
    data-test="speed-line"
  >
    <span class="flex w-16 shrink-0 items-center justify-end pr-2">
      <span
        v-if="line.tierStart"
        data-test="tier-value"
        class="text-2xl font-bold leading-none tabular-nums text-pk-red-deep"
        >{{ line.speed }}</span
      >
    </span>

    <div
      class="grid min-w-0 flex-1 gap-1 border-l border-pk-line/60"
      :class="cols === 3 ? 'grid-cols-3' : cols === 2 ? 'grid-cols-2' : 'grid-cols-1'"
    >
      <SpeedCard
        v-for="item in line.items"
        :key="item.rowKey"
        :item="item"
        @configure="emit('configure', $event)"
      />
    </div>
  </div>
</template>

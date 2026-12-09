<script setup lang="ts">
import { computed } from 'vue'

import Button from 'primevue/button'
import ProgressBar from 'primevue/progressbar'

import type { SyncPhase, SyncProgress as SyncProgressState } from '@/lib/pokeapi/sync'

const props = defineProps<{ progress: SyncProgressState | null }>()

const emit = defineEmits<{ abort: [] }>()

const PHASE_TEXT: Record<SyncPhase, string> = {
  lists: '获取数据目录',
  dicts: '同步属性与特性',
  species: '同步图鉴信息',
  chains: '同步进化链',
  pokemon: '建立离线数据库：宝可梦',
  moveDetails: '同步招式明细',
  itemDetails: '同步道具明细',
  finalize: '整理本地数据',
}

const label = computed(() => {
  const p = props.progress
  if (!p) return '准备同步…'
  if (p.phase === 'finalize') return PHASE_TEXT.finalize
  return `${PHASE_TEXT[p.phase]} ${p.done}/${p.total}`
})

const value = computed(() => {
  const p = props.progress
  if (!p || p.total <= 0) return undefined
  return Math.min(100, Math.round((p.done / p.total) * 100))
})
</script>

<template>
  <section
    class="animate-fade-in mt-6 rounded-xl border border-pk-line bg-white p-8 shadow-sm"
    data-test="sync-progress"
  >
    <p class="font-medium">第一次使用，正在为离线速度线建立本地数据库</p>
    <p class="mt-1 text-sm text-pk-muted">
      约需 4–6 分钟（含招式/道具中文明细），完成后断网也能秒开；中途关掉页面不丢进度，下次打开自动续传。
    </p>
    <ProgressBar
      class="mt-5"
      :value="value"
      :show-value="value !== undefined"
      :aria-label="label"
    />
    <p class="mt-2 text-xs tabular-nums text-pk-muted">{{ label }}</p>
    <Button
      label="稍后再说"
      text
      severity="secondary"
      size="small"
      class="mt-4"
      @click="emit('abort')"
    />
  </section>
</template>

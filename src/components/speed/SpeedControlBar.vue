<script setup lang="ts">
import { computed } from 'vue'

import MultiSelect from 'primevue/multiselect'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'

import { NATURE_OPTIONS } from '@/lib/speed/config'
import type { Nature } from '@/lib/speed/types'

const props = defineProps<{
  /** 宝可梦候选：由视图从 store.entries 派生，label 已带形态后缀 */
  pokemonOptions: { label: string; pokemonId: number }[]
}>()

/** 生产环境 1351 个候选，超过这个量就把下拉虚拟化，否则一次铺满 DOM */
const VIRTUALIZE_THRESHOLD = 200

const natures = defineModel<Nature[]>('natures', { required: true })
const selected = defineModel<number[]>('selected', { required: true })
const generation = defineModel<number | null>('generation', { required: true })

const generationOptions: { label: string; value: number | null }[] = [
  { label: '全部世代', value: null },
  ...Array.from({ length: 9 }, (_, index) => ({
    label: `第 ${index + 1} 世代`,
    value: index + 1,
  })),
]

// 生产环境有 1351 个候选，不虚拟化会把它们一次性铺进 DOM；
// 测试里（fixture 只有 5 条）必须走非虚拟化路径，否则 jsdom 的 VirtualScroller
// 高度为 0、下拉里一个可点的 [role="option"] 都没有。
const virtualScrollerOptions = computed(() =>
  props.pokemonOptions.length > VIRTUALIZE_THRESHOLD ? { itemSize: 36 } : undefined,
)
</script>

<template>
  <section
    class="animate-rise flex flex-wrap items-end gap-x-6 gap-y-4 rounded-xl border border-pk-line bg-white p-4 shadow-sm"
    aria-label="速度线筛选"
  >
    <label class="flex min-w-64 flex-1 flex-col gap-1.5 text-xs font-medium text-pk-muted sm:max-w-md">
      <span>宝可梦</span>
      <MultiSelect
        v-model="selected"
        :options="pokemonOptions"
        option-label="label"
        option-value="pokemonId"
        :virtual-scroller-options="virtualScrollerOptions"
        filter
        display="chip"
        :max-selected-labels="2"
        selected-items-label="{n} 只"
        show-clear
        placeholder="搜索并勾选，只对比这几只"
        class="w-full"
        aria-label="选择要对比的宝可梦"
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

    <div class="flex flex-col gap-1.5 text-xs font-medium text-pk-muted">
      <span>性格铺档</span>
      <!-- allow-empty 默认是 true，那会让用户点掉最后一个铺档、整张表变成 0 行；
           关掉后 PrimeVue 在只剩一档选中时把该按钮标为 readonly（selectbutton/index.mjs:71、92），
           空数组这条路径结构上走不到，不需要再写兜底。 -->
      <SelectButton
        v-model="natures"
        :options="NATURE_OPTIONS"
        option-label="tierLabel"
        option-value="value"
        multiple
        :allow-empty="false"
        aria-label="性格铺档"
      />
      <span class="text-[11px] leading-tight text-pk-muted">
        极速 / 满速 / 0速 = 性格加成 ×1.1 / ×1.0 / ×0.9，努力值32/32/0；逐只改请点行尾徽章
      </span>
    </div>
  </section>
</template>

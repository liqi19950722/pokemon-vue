<script setup lang="ts">
import { computed } from 'vue'

import Select from 'primevue/select'

import type { ChampionsRuleRow } from '@/db/schema'

const props = defineProps<{ rules: ChampionsRuleRow[]; modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [code: string] }>()

const options = computed(() =>
  props.rules.map((r) => ({
    label: `${r.label} · ${r.validFrom}～${r.validTo}`,
    value: r.code,
  })),
)
</script>

<template>
  <label class="flex flex-col gap-1.5 text-xs font-medium text-pk-muted">
    <span>规则</span>
    <Select
      :model-value="modelValue"
      :options="options"
      option-label="label"
      option-value="value"
      class="w-72"
      data-test="rule-select"
      @update:model-value="typeof $event === 'string' && emit('update:modelValue', $event)"
    />
  </label>
</template>

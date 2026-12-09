<script setup lang="ts">
import { computed } from 'vue'

import Select from 'primevue/select'

import type {
  GroupedSelectGroup,
  GroupedSelectItem,
  SegmentTone,
  SelectSegment,
} from '@/lib/champions/natures'

const props = defineProps<{
  modelValue: number | null
  groups: GroupedSelectGroup[]
}>()

const emit = defineEmits<{ 'update:modelValue': [value: number | null] }>()

const selectedSegments = computed<SelectSegment[]>(() => {
  for (const group of props.groups) {
    const hit = group.items.find((i) => i.value === props.modelValue)
    if (hit) return hit.segments
  }
  return []
})

function toneClass(tone?: SegmentTone): string {
  if (tone === 'up') return 'text-pk-red'
  if (tone === 'down') return 'text-sp-blue-deep'
  return 'text-pk-ink'
}
</script>

<template>
  <Select
    :model-value="modelValue"
    :options="groups"
    option-group-label="label"
    option-group-children="items"
    option-label="label"
    option-value="value"
    @update:model-value="emit('update:modelValue', typeof $event === 'number' ? $event : null)"
  >
    <template #value>
      <span v-for="(seg, i) in selectedSegments" :key="i" :class="toneClass(seg.tone)">{{
        seg.text
      }}</span>
    </template>
    <template #option="{ option }">
      <span
        v-for="(seg, i) in (option as GroupedSelectItem).segments"
        :key="i"
        :class="toneClass(seg.tone)"
        >{{ seg.text }}</span
      >
    </template>
    <template #optiongroup="{ option, index }">
      <span
        class="block text-xs font-semibold text-pk-muted"
        :class="index === 0 ? undefined : 'mt-1 border-t border-pk-line pt-1'"
        >{{ (option as GroupedSelectGroup).label }}</span
      >
    </template>
  </Select>
</template>

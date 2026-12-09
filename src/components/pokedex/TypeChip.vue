<script setup lang="ts">
import { typeColor } from '@/lib/pokedex/typeColors'

defineProps<{ name: string; identifier?: string | null }>()
</script>

<template>
  <span
    class="inline-block rounded-full px-2.5 py-0.5 text-xs font-medium text-white"
    :style="{ backgroundColor: typeColor(identifier), textShadow: '0 1px 1px rgba(0,0,0,.25)' }"
    >{{ name }}</span
  >
</template>

<script setup lang="ts">
import type { PokemonRow } from '@/db/schema'
import { categoryOf, displayNameOf } from '@/lib/pokedex/formCategories'

const props = defineProps<{ siblings: PokemonRow[]; activeId: number }>()

// mega/原始行的名字自带「超级/原始」前缀；极巨化等靠 formLabel；默认行兜底显示宝可梦本名
function pillLabel(row: PokemonRow): string {
  const category = categoryOf(row)
  if (category === 'mega' || category === 'primal') return displayNameOf(row)
  return row.formLabel ?? displayNameOf(row)
}
</script>

<template>
  <nav class="mt-3 flex flex-wrap gap-1.5" aria-label="形态" data-test="form-tabs">
    <RouterLink
      v-for="s in props.siblings"
      :key="s.id"
      :to="`/pokedex/${s.id}`"
      data-test="form-tab"
      class="rounded-full px-2.5 py-1 text-xs ring-1 transition-colors"
      :class="
        s.id === props.activeId
          ? 'bg-pk-red/10 font-semibold text-pk-red-deep ring-pk-red/30'
          : 'bg-pk-surface text-pk-muted ring-pk-line hover:text-pk-ink'
      "
      :aria-current="s.id === props.activeId ? 'page' : undefined"
      >{{ pillLabel(s) }}</RouterLink
    >
  </nav>
</template>

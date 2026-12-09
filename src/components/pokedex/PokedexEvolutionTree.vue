<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'

import type { EvolutionChildNode, EvolutionNode } from '@/db/schema'
import { describeEvolutionDetails } from '@/lib/pokedex/labels'
import { spriteUrl } from '@/lib/pokeapi/sprites'

/** 链节点：根是 EvolutionNode，孩子带 details（进化到本节点的条件） */
const props = defineProps<{
  node: EvolutionNode | EvolutionChildNode
  chainSpecies: Record<number, { nameZh: string }>
  currentSpeciesId: number
  itemNameOf?: (id: number) => string | null
}>()

/** details 描述「进化成本节点」的条件，所以箭头上的文案取子节点的 */
function childCondition(child: EvolutionChildNode): string {
  return describeEvolutionDetails(child.details, props.itemNameOf)
}

const species = computed(() => props.chainSpecies[props.node.speciesId])

// 默认形态的 pokemon 行 id 恒等于 speciesId（PokeAPI 语义），链跳转一律落默认形态
const targetId = computed(() => props.node.speciesId)
const isCurrent = computed(() => props.node.speciesId === props.currentSpeciesId)
</script>

<template>
  <div class="flex flex-row items-center justify-center gap-1.5">
    <RouterLink
      :to="`/pokedex/${targetId}`"
      data-test="evolution-node"
      class="flex w-24 shrink-0 flex-col items-center rounded-lg border border-pk-line bg-white px-2 py-1.5 text-center transition-colors hover:bg-pk-surface"
      :class="isCurrent ? 'border-pk-red ring-1 ring-pk-red/40' : ''"
    >
      <img
        :src="spriteUrl(targetId)"
        :alt="species?.nameZh ?? String(targetId)"
        loading="lazy"
        decoding="async"
        class="size-12"
        style="image-rendering: pixelated"
      />
      <span class="mt-0.5 line-clamp-1 text-xs font-medium">{{ species?.nameZh ?? `#${targetId}` }}</span>
      <span class="text-[10px] tabular-nums text-pk-muted">#{{ targetId }}</span>
    </RouterLink>

    <!-- 分支进化时子链纵向堆叠在箭头右侧 -->
    <div v-if="node.children.length" class="flex flex-col items-start gap-1.5">
      <div v-for="(child, index) in node.children" :key="index" class="flex flex-row items-center gap-1.5">
        <span class="flex shrink-0 flex-col items-center" data-test="evolution-arrow">
          <span v-if="childCondition(child)" class="max-w-20 text-center text-[10px] leading-tight text-pk-muted">
            {{ childCondition(child) }}
          </span>
          <span class="pi pi-arrow-right text-xs text-pk-muted" aria-hidden="true"></span>
        </span>
        <PokedexEvolutionTree
          :node="child"
          :chain-species="chainSpecies"
          :current-species-id="currentSpeciesId"
          :item-name-of="itemNameOf"
        />
      </div>
    </div>
  </div>
</template>

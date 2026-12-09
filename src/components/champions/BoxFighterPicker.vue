<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'

import Dialog from 'primevue/dialog'

import { listAllBoxEntries } from '@/db/box'
import { getPokemonRowsByIds } from '@/db/queries'
import type { BoxEntryRow, PokemonRow } from '@/db/schema'
import { displayNameOf } from '@/lib/pokedex/formCategories'
import { spriteUrl } from '@/lib/pokeapi/sprites'

const emit = defineEmits<{
  pick: [entry: BoxEntryRow]
}>()

interface PickerRow {
  entry: BoxEntryRow
  label: string
  pokemon: PokemonRow | null
}

const visible = defineModel<boolean>('visible', { default: false })
const rows = ref<PickerRow[]>([])
const busy = ref(false)

async function load(): Promise<void> {
  busy.value = true
  try {
    const entries = await listAllBoxEntries()
    const pokemonMap = await getPokemonRowsByIds([...new Set(entries.map((e) => e.pokemonId))])
    rows.value = entries.map((entry) => {
      const pokemon = pokemonMap.get(entry.pokemonId) ?? null
      return {
        entry,
        pokemon,
        label: `第${entry.page}页·第${entry.slot + 1}格 ${pokemon ? displayNameOf(pokemon) : `#${entry.pokemonId}`}`,
      }
    })
  } finally {
    busy.value = false
  }
}

onMounted(load)
// 每次打开重扫盒子：其他页新存入的条目要能立刻看到
watch(visible, (v) => {
  if (v) void load()
})

function choose(row: PickerRow): void {
  emit('pick', row.entry)
  visible.value = false
}
</script>

<template>
  <Dialog
    v-model:visible="visible"
    header="从盒子载入"
    modal
    :style="{ width: 'min(92vw, 420px)' }"
    data-test="box-fighter-picker"
  >
    <div class="flex max-h-[60vh] flex-col gap-1 overflow-y-auto">
      <p v-if="busy" class="py-6 text-center text-sm text-pk-muted">载入中…</p>
      <p v-else-if="rows.length === 0" class="py-6 text-center text-sm text-pk-muted">
        盒子还是空的，先去「宝可梦盒子」存入条目
      </p>
      <button
        v-for="row in rows"
        :key="`${row.entry.page}-${row.entry.slot}`"
        type="button"
        class="flex items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 text-left text-sm hover:border-pk-line hover:bg-pk-surface/60"
        data-test="picker-entry"
        @click="choose(row)"
      >
        <img
          v-if="row.pokemon"
          :src="spriteUrl(row.pokemon.id)"
          :alt="''"
          class="size-8"
          style="image-rendering: pixelated"
        />
        <span class="truncate">{{ row.label }}</span>
      </button>
    </div>
  </Dialog>
</template>

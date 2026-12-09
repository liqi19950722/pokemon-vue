<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'

import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'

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
  /** 名字搜索用：中文名 + identifier，小写 */
  searchKey: string
}

const visible = defineModel<boolean>('visible', { default: false })
const rows = ref<PickerRow[]>([])
const busy = ref(false)
const query = ref('')

const filteredRows = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return rows.value
  return rows.value.filter((r) => r.searchKey.includes(q))
})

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
        searchKey: pokemon
          ? `${pokemon.nameZh ?? ''} ${pokemon.identifier} ${displayNameOf(pokemon)}`.toLowerCase()
          : `#${entry.pokemonId}`,
      }
    })
  } finally {
    busy.value = false
  }
}

onMounted(load)
// 每次打开重扫盒子：其他页新存入的条目要能立刻看到；同时清掉上次的搜索词
watch(visible, (v) => {
  if (v) {
    query.value = ''
    void load()
  }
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
    <div class="flex min-h-0 flex-col gap-2">
      <div class="flex items-center gap-1.5">
        <InputText
          v-model="query"
          placeholder="按名字搜索"
          class="w-full"
          aria-label="按名字搜索盒子条目"
          data-test="picker-search"
        />
        <Button
          v-if="query"
          icon="pi pi-times"
          text
          rounded
          size="small"
          aria-label="清除搜索"
          data-test="picker-search-clear"
          @click="query = ''"
        />
      </div>
      <div class="flex max-h-[56vh] flex-col gap-1 overflow-y-auto">
        <p v-if="busy" class="py-6 text-center text-sm text-pk-muted">载入中…</p>
        <p v-else-if="rows.length === 0" class="py-6 text-center text-sm text-pk-muted">
          盒子还是空的，先去「宝可梦盒子」存入条目
        </p>
        <p
          v-else-if="filteredRows.length === 0"
          class="py-6 text-center text-sm text-pk-muted"
          data-test="picker-empty"
        >
          没有匹配的宝可梦
        </p>
        <button
          v-for="row in filteredRows"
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
    </div>
  </Dialog>
</template>

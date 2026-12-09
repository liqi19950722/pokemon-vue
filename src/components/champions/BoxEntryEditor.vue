<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import Button from 'primevue/button'
import Select from 'primevue/select'
import Skeleton from 'primevue/skeleton'
import { useToast } from 'primevue/usetoast'

import ChampionsStatBuilder from '@/components/champions/ChampionsStatBuilder.vue'
import TypeChip from '@/components/pokedex/TypeChip.vue'
import { insertBoxEntry, updateBoxEntry } from '@/db/box'
import {
  ensureChampionsSeed,
  getActiveChampionsRule,
  getItemRowsByIds,
  getMoveRows,
  getPokemonDetailBundle,
  getPokemonMoveRow,
  getTypeRows,
  listNatures,
  searchPokemon,
  type PokemonDetailBundle,
} from '@/db/queries'
import type {
  BoxEntryRow,
  ChampionsRuleRow,
  ItemRow,
  MoveRow,
  NatureRow,
  PokemonRow,
  StatKey,
  TypeRow,
} from '@/db/schema'
import { MOVE_SLOTS } from '@/lib/box/slots'
import { zeroSp } from '@/lib/champions/stats'
import { displayNameOf } from '@/lib/pokedex/formCategories'
import { damageClassLabel } from '@/lib/pokedex/labels'
import { compareMoveTypeClass } from '@/lib/pokedex/moveOrder'
import { bst, STAT_ORDER } from '@/lib/pokedex/statRanges'
import { readable } from '@/lib/pokeapi/mappers'
import { itemIconUrl, spriteUrl } from '@/lib/pokeapi/sprites'
import { ensureItemDetails, ensureMoveDetails } from '@/lib/pokeapi/sync'

const props = defineProps<{
  page: number
  /** 页内格号 0..29；避开 Vue 保留的 slot prop 名 */
  cellSlot: number
  /** null = 新条目落空格 */
  entry: BoxEntryRow | null
}>()

const emit = defineEmits<{
  saved: []
  cancel: []
  remove: [entry: BoxEntryRow]
}>()

const toast = useToast()

const rule = ref<ChampionsRuleRow | undefined>(undefined)
const candidates = ref<PokemonRow[]>([])
const natures = ref<NatureRow[]>([])
const types = ref<TypeRow[]>([])
const itemRows = ref(new Map<number, ItemRow>())

const pokemonId = ref<number | null>(props.entry?.pokemonId ?? null)
const bundle = ref<PokemonDetailBundle | null>(null)
const bundleBusy = ref(false)
const moveRows = ref<MoveRow[]>([])
const movesBusy = ref(false)
const abilityId = ref<number | null>(props.entry?.abilityId ?? null)
const itemId = ref<number | null>(props.entry?.itemId ?? null)
const moveSlots = ref<(number | null)[]>(
  Array.from({ length: MOVE_SLOTS }, (_, i) => props.entry?.moveIds[i] ?? null),
)

const builderRef = ref<InstanceType<typeof ChampionsStatBuilder> | null>(null)

const typeById = computed(() => new Map(types.value.map((t) => [t.id, t])))

function typeName(typeId: number | null | undefined): string | null {
  if (typeId == null) return null
  return typeById.value.get(typeId)?.nameZh ?? null
}

function typeIdentifier(typeId: number | null | undefined): string | null {
  if (typeId == null) return null
  return typeById.value.get(typeId)?.identifier ?? null
}

/** 下拉选项：赛制名单 + 旧条目越榜宝可梦兜底 */
const pokemonOptions = computed(() => {
  const rows = [...candidates.value]
  const current = bundle.value?.pokemon
  if (current && !rows.some((r) => r.id === current.id)) rows.unshift(current)
  return rows.map((row) => ({ value: row.id, label: displayNameOf(row) }))
})

const outOfRule = computed(
  () =>
    bundle.value?.pokemon !== undefined &&
    rule.value !== undefined &&
    !rule.value.pokemonIds.includes(bundle.value.pokemon.id),
)

const statLine = computed(() => {
  const p = bundle.value?.pokemon
  if (!p) return ''
  return [...STAT_ORDER.map((k) => p.stats[k as StatKey]), bst(p.stats)].join('-')
})

const abilityOptions = computed(() =>
  (bundle.value?.abilities ?? []).map((a) => ({
    value: a.id,
    label: (a.row?.nameZh ?? readable(a.row?.identifier ?? `#${a.id}`)) + (a.hidden ? '（隐藏）' : ''),
    effect: a.row?.effectZh ?? null,
  })),
)

const selectedAbility = computed(
  () => abilityOptions.value.find((o) => o.value === abilityId.value) ?? null,
)

function itemName(id: number): string {
  const row = itemRows.value.get(id)
  return rule.value?.itemNames[id] ?? row?.nameZh ?? row?.identifier ?? `#${id}`
}

const itemOptions = computed(() => {
  const ids = rule.value?.itemIds ?? []
  return ids.map((id) => {
    const row = itemRows.value.get(id)
    return { value: id, label: itemName(id), identifier: row?.identifier ?? null }
  })
})

/** 每格招式选项：其他格已选 id 禁用 */
function moveOptionsFor(slotIndex: number) {
  const taken = new Set(moveSlots.value.filter((_, i) => i !== slotIndex && moveSlots.value[i] !== null))
  return moveRows.value.map((row) => ({
    value: row.id,
    label: row.nameZh ?? readable(row.identifier),
    power: row.power,
    accuracy: row.accuracy,
    typeId: row.typeId,
    damageClass: row.damageClass,
    disabled: taken.has(row.id),
  }))
}

async function loadBundleAndMoves(id: number): Promise<void> {
  bundleBusy.value = true
  try {
    bundle.value = await getPokemonDetailBundle(id)
    // 未选特性时默认第一项（新条目/草稿/切宝可梦后；已选值保留）
    const firstAbility = bundle.value?.abilities[0]
    if (abilityId.value === null && firstAbility) abilityId.value = firstAbility.id
  } finally {
    bundleBusy.value = false
  }
  movesBusy.value = true
  try {
    const moveIds = await getPokemonMoveRow(id)
    // 惰性补中文：失败不阻塞，缺明细行回退英文 identifier
    try {
      await ensureMoveDetails(moveIds)
    } catch {
      /* 部分成功即可 */
    }
    const rows = await getMoveRows(moveIds)
    rows.sort(
      compareMoveTypeClass({
        typeIdentifierOf: (id) => (id == null ? null : typeById.value.get(id)?.identifier ?? null),
      }),
    )
    moveRows.value = rows
  } finally {
    movesBusy.value = false
  }
}

/** 用户换宝可梦：依赖字段全部重置（跟随配点器切宝可梦清零心智） */
async function onPokemonChange(id: number | null | undefined): Promise<void> {
  if (typeof id !== 'number') return
  if (id === pokemonId.value) return
  pokemonId.value = id
  abilityId.value = null
  itemId.value = null
  moveSlots.value = Array.from({ length: MOVE_SLOTS }, () => null)
  await loadBundleAndMoves(id)
}

async function save(): Promise<void> {
  const id = pokemonId.value
  if (id == null) {
    toast.add({ severity: 'warn', summary: '先选择一只宝可梦', life: 2500 })
    return
  }
  const builder = builderRef.value
  const sp: Record<StatKey, number> = builder ? { ...builder.sp } : zeroSp()
  const natureId: number | null = builder ? builder.natureId : (props.entry?.natureId ?? null)
  const moveIds = moveSlots.value.filter((m): m is number => m !== null)
  const base = {
    page: props.page,
    slot: props.cellSlot,
    pokemonId: id,
    natureId,
    sp,
    abilityId: abilityId.value,
    itemId: itemId.value,
    moveIds,
  }
  try {
    if (props.entry?.id !== undefined) {
      await updateBoxEntry({ ...props.entry, ...base })
    } else {
      await insertBoxEntry(base)
    }
    emit('saved')
  } catch (err) {
    if (err instanceof Error && err.name === 'ConstraintError') {
      toast.add({ severity: 'error', summary: '该格已被占用，请刷新后重试', life: 3500 })
    } else {
      throw err
    }
  }
}

onMounted(async () => {
  await ensureChampionsSeed()
  const [active, natureRows, typeRows] = await Promise.all([
    getActiveChampionsRule(),
    listNatures(),
    getTypeRows(),
  ])
  rule.value = active
  natures.value = natureRows
  types.value = typeRows
  if (active) {
    candidates.value = await searchPokemon({
      allowedIds: new Set(active.pokemonIds),
      includeMegaRows: true,
    })
    itemRows.value = await getItemRowsByIds(active.itemIds)
    // 明细惰性补（道具页先例）：已同步行在 ensureItemDetail 内短路
    void ensureItemDetails(active.itemIds)
      .then(async () => {
        itemRows.value = await getItemRowsByIds(active.itemIds)
      })
      .catch(() => {})
  }
  if (pokemonId.value != null) await loadBundleAndMoves(pokemonId.value)
})
</script>

<template>
  <div class="flex flex-col gap-4 pb-2" data-test="box-editor">
    <!-- 宝可梦 -->
    <div>
      <div class="mb-1 flex items-center gap-2 text-xs font-medium text-pk-muted">
        宝可梦
        <span
          v-if="outOfRule"
          class="rounded-full bg-pk-red/10 px-1.5 py-0.5 text-[10px] font-medium text-pk-red-deep"
          data-test="editor-out-of-rule"
          >不在当前赛制</span
        >
      </div>
      <Select
        :model-value="pokemonId"
        :options="pokemonOptions"
        option-label="label"
        option-value="value"
        filter
        placeholder="选择宝可梦（当前赛制名单）"
        class="w-full"
        :virtual-scroller-options="{ itemSize: 36 }"
        data-test="editor-pokemon-select"
        @update:model-value="onPokemonChange"
      />
      <div
        v-if="bundle"
        class="mt-2 flex items-center gap-3 rounded-xl border border-pk-line bg-pk-surface/40 px-3 py-2"
        data-test="editor-pokemon-card"
      >
        <img
          :src="spriteUrl(bundle.pokemon.id)"
          :alt="displayNameOf(bundle.pokemon)"
          class="size-12"
          style="image-rendering: pixelated"
        />
        <div class="min-w-0">
          <div class="text-sm font-bold">{{ displayNameOf(bundle.pokemon) }}</div>
          <div class="mt-0.5 text-xs tabular-nums text-pk-muted" data-test="editor-stat-line">
            {{ statLine }}
          </div>
        </div>
        <div class="ml-auto flex shrink-0 flex-col items-end gap-1">
          <TypeChip
            v-for="t in bundle.ownTypes"
            :key="t.id"
            :name="t.nameZh"
            :identifier="t.identifier"
          />
        </div>
      </div>
      <Skeleton v-else-if="bundleBusy" height="3.5rem" borderRadius="12%" class="mt-2" />
    </div>

    <!-- 特性 -->
    <div>
      <div class="mb-1 text-xs font-medium text-pk-muted">特性</div>
      <Select
        v-model="abilityId"
        :options="abilityOptions"
        option-label="label"
        option-value="value"
        placeholder="选择特性"
        class="w-full"
        :disabled="!bundle"
        data-test="editor-ability-select"
      />
      <p v-if="selectedAbility?.effect" class="mt-1 text-xs leading-relaxed text-pk-muted">
        {{ selectedAbility.effect }}
      </p>
    </div>

    <!-- 道具 -->
    <div>
      <div class="mb-1 text-xs font-medium text-pk-muted">道具</div>
      <Select
        v-model="itemId"
        :options="itemOptions"
        option-label="label"
        option-value="value"
        filter
        placeholder="选择道具（当前赛制可用）"
        class="w-full"
        :virtual-scroller-options="{ itemSize: 36 }"
        data-test="editor-item-select"
      >
        <template #option="slotProps">
          <span class="flex items-center gap-2">
            <img
              v-if="slotProps.option.identifier"
              :src="itemIconUrl(slotProps.option.identifier)"
              :alt="''"
              class="size-5 shrink-0"
            />
            {{ slotProps.option.label }}
          </span>
        </template>
      </Select>
    </div>

    <!-- 性格 + 能力点数：复用冠军 SP 配点器（性格下拉在其工具栏内） -->
    <div v-if="bundle">
      <div class="mb-1 text-xs font-medium text-pk-muted">性格与能力点数</div>
      <div class="overflow-hidden rounded-xl border border-pk-line">
        <ChampionsStatBuilder
          :key="`${bundle.pokemon.id}-${entry?.id ?? 'new'}`"
          ref="builderRef"
          :pokemon-id="bundle.pokemon.id"
          :stats="bundle.pokemon.stats"
          :natures="natures"
          :initial-sp="entry?.sp ?? null"
          :initial-nature-id="entry?.natureId ?? null"
        />
      </div>
    </div>

    <!-- 招式 -->
    <div>
      <div class="mb-1 flex items-center gap-2 text-xs font-medium text-pk-muted">
        招式
        <span v-if="movesBusy" class="text-[10px] text-pk-muted/80">（中文名补全中…）</span>
      </div>
      <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Select
          v-for="(slotValue, i) in moveSlots"
          :key="i"
          v-model="moveSlots[i]"
          :options="moveOptionsFor(i)"
          option-label="label"
          option-value="value"
          option-disabled="disabled"
          filter
          :placeholder="`招式槽 ${i + 1}`"
          :disabled="!bundle"
          :virtual-scroller-options="{ itemSize: 36 }"
          :data-test="`editor-move-${i}`"
        >
          <template #option="slotProps">
            <span class="flex w-full items-center justify-between gap-2">
              <span class="truncate">{{ slotProps.option.label }}</span>
              <span class="flex shrink-0 items-center gap-1">
                <TypeChip
                  v-if="typeName(slotProps.option.typeId)"
                  :name="typeName(slotProps.option.typeId)!"
                  :identifier="typeIdentifier(slotProps.option.typeId)"
                />
                <span
                  v-if="slotProps.option.damageClass"
                  class="rounded-full bg-pk-line/60 px-1.5 py-0.5 text-[10px] text-pk-ink"
                  >{{ damageClassLabel(slotProps.option.damageClass) }}</span
                >
              </span>
            </span>
          </template>
        </Select>
      </div>
    </div>

    <!-- 操作区 -->
    <div class="flex items-center gap-2 border-t border-pk-line pt-3">
      <Button
        v-if="entry?.id !== undefined"
        label="移除条目"
        severity="danger"
        text
        size="small"
        data-test="editor-remove"
        @click="emit('remove', entry!)"
      />
      <span class="ml-auto text-xs text-pk-muted" data-test="editor-slot-note">
        第 {{ page }} 页 · 第 {{ cellSlot + 1 }} 格
      </span>
      <Button label="取消" text severity="secondary" size="small" data-test="editor-cancel" @click="emit('cancel')" />
      <Button label="保存" size="small" data-test="editor-save" @click="save" />
    </div>
  </div>
</template>

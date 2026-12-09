<script setup lang="ts">
/* eslint-disable vue/no-mutating-props -- state 是视图持有的 reactive 契约对象，面板按设计就地读写 */
import { computed, ref, watch } from 'vue'

import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Select from 'primevue/select'
import Skeleton from 'primevue/skeleton'
import Slider from 'primevue/slider'

import ChampionsStatBuilder from '@/components/champions/ChampionsStatBuilder.vue'
import TypeChip from '@/components/pokedex/TypeChip.vue'
import { getMoveRows, getPokemonDetailBundle, getPokemonMoveRow } from '@/db/queries'
import type { BoxEntryRow, NatureRow, TypeRow } from '@/db/schema'
import { finalStatsOf } from '@/lib/champions/damage'
import { zeroStages7, type FighterCalcState, type Stages7 } from '@/lib/champions/calcState'
import { championStat, zeroSp } from '@/lib/champions/stats'
import { displayNameOf } from '@/lib/pokedex/formCategories'
import { compareMoveTypeClass } from '@/lib/pokedex/moveOrder'
import { STAT_ORDER, bst } from '@/lib/pokedex/statRanges'
import type { StatKey } from '@/db/schema'
import { spriteUrl, itemIconUrl } from '@/lib/pokeapi/sprites'
import { ensureMoveDetails } from '@/lib/pokeapi/sync'

const props = defineProps<{
  /** 视图持有的 reactive 状态，面板就地读写 */
  state: FighterCalcState
  sideLabel: string
  side: 'left' | 'right'
  candidates: { value: number; label: string }[]
  natures: NatureRow[]
  itemOptions: { value: number; label: string; identifier: string | null }[]
  typesById: Map<number, TypeRow>
}>()

const emit = defineEmits<{ pickBox: [] }>()

const bundleBusy = ref(false)
const builderRef = ref<InstanceType<typeof ChampionsStatBuilder> | null>(null)
/** 换人/载入盒子条目后强制重挂载配点表（清零初始 SP） */
const builderSeq = ref(0)

const nature = computed(
  () => props.natures.find((n) => n.id === props.state.natureId) ?? null,
)

const stats = computed(() => {
  const b = props.state.bundle
  if (!b) return null
  return finalStatsOf(b.pokemon.stats, props.state.sp, nature.value)
})

/** HP 显示用最终值：性格不影响 HP，直接用 championStat */
const maxHp = computed(() => {
  const b = props.state.bundle
  if (!b) return 0
  return championStat('hp', b.pokemon.stats.hp, props.state.sp.hp, null)
})

// 血量联动：同一宝可梦的上限变化（HP 点数/性格）按原比例换算当前 HP，满血恒满血；
// 换人/载入条目（id 变化）恒置满血，与 loadBundle/applyEntry 语义一致
watch(
  () => [props.state.bundle?.pokemon.id, maxHp.value] as const,
  ([id, nv], old) => {
    const s = props.state
    if (!old || nv <= 0) return
    const [oldId, ov] = old
    if (id !== oldId || ov <= 0) {
      s.currentHp = nv
      return
    }
    if (nv === ov || s.currentHp <= 0) return
    s.currentHp = Math.min(nv, Math.round((s.currentHp * nv) / ov))
  },
)

const hpPct = computed(() =>
  maxHp.value > 0 ? Math.max(0, Math.min(100, (props.state.currentHp / maxHp.value) * 100)) : 0,
)

const statLine = computed(() => {
  const s = stats.value
  if (!s) return ''
  return [...STAT_ORDER.map((k) => s[k as StatKey]), bst(s as unknown as Record<StatKey, number>)].join('-')
})

const abilityOptions = computed(() =>
  (props.state.bundle?.abilities ?? []).map((a) => ({
    value: a.id,
    label: (a.row?.nameZh ?? a.row?.identifier ?? `#${a.id}`) + (a.hidden ? '（隐藏）' : ''),
  })),
)

const selectedItem = computed(
  () => props.itemOptions.find((o) => o.value === props.state.itemId) ?? null,
)

const STAGE_OPTIONS = Array.from({ length: 13 }, (_, i) => i - 6).map((v) => ({
  value: v,
  label: v > 0 ? `+${v}` : String(v),
}))

const STAGE_ROWS: { key: keyof Stages7; label: string; affects: boolean }[] = [
  { key: 'attack', label: '攻击', affects: true },
  { key: 'defense', label: '防御', affects: true },
  { key: 'special-attack', label: '特攻', affects: true },
  { key: 'special-defense', label: '特防', affects: true },
  { key: 'speed', label: '速度', affects: false },
  { key: 'accuracy', label: '命中', affects: false },
  { key: 'evasion', label: '闪避', affects: false },
]

async function loadBundle(id: number): Promise<void> {
  const s = props.state
  bundleBusy.value = true
  try {
    const bundle = await getPokemonDetailBundle(id)
    s.bundle = bundle
    if (!bundle) {
      s.abilityId = null
      s.currentHp = 0
      return
    }
    const firstAbility = bundle.abilities[0]
    if (s.abilityId == null && firstAbility) s.abilityId = firstAbility.id
    s.currentHp = championStat('hp', bundle.pokemon.stats.hp, s.sp.hp, null)
  } finally {
    bundleBusy.value = false
  }
  try {
    const moveIds = await getPokemonMoveRow(id)
    try {
      await ensureMoveDetails(moveIds)
    } catch {
      /* 部分成功即可 */
    }
    const rows = await getMoveRows(moveIds)
    rows.sort(
      compareMoveTypeClass({
        typeIdentifierOf: (id: number | null | undefined) => (id == null ? null : props.typesById.get(id)?.identifier ?? null),
      }),
    )
    s.moveRows = rows
  } catch {
    s.moveRows = []
  }
}

async function selectPokemon(id: number | null | undefined): Promise<void> {
  if (typeof id !== 'number' || id === props.state.pokemonId) return
  const s = props.state
  s.pokemonId = id
  s.abilityId = null
  s.itemId = null
  s.moveIds = [null, null, null, null]
  s.movePowers = [null, null, null, null]
  s.stages = zeroStages7()
  s.burn = false
  s.poisoned = false
  s.helping = false
  Object.assign(s.sp, zeroSp())
  s.natureId = null
  builderSeq.value++
  await loadBundle(id)
}

/** 盒子条目回填：宝可梦/SP/性格/特性/道具/4 招式（段位/灼伤等恒默认） */
async function applyEntry(entry: BoxEntryRow): Promise<void> {
  const s = props.state
  s.pokemonId = entry.pokemonId
  Object.assign(s.sp, zeroSp(), entry.sp)
  s.natureId = entry.natureId
  s.abilityId = entry.abilityId
  s.itemId = entry.itemId
  s.moveIds = [0, 1, 2, 3].map((i) => entry.moveIds[i] ?? null)
  s.movePowers = [null, null, null, null]
  s.stages = zeroStages7()
  s.burn = false
  s.poisoned = false
  s.helping = false
  builderSeq.value++
  await loadBundle(entry.pokemonId)
}

// 配点表变化 → 写回共享状态（HP 条保持绝对值不动）
watch(
  () => builderRef.value,
  (builder) => {
    if (!builder) return
    watch(
      () => ({ ...builder.sp, natureId: builder.natureId }),
      (v) => {
        const { natureId, ...sp } = v
        Object.assign(props.state.sp, sp)
        props.state.natureId = natureId
      },
      { immediate: true, deep: true },
    )
  },
  { flush: 'post' },
)

function onHpInput(ev: Event): void {
  const el = ev.target as HTMLInputElement | null
  if (!el) return
  const v = Math.floor(Number(el.value) || 0)
  props.state.currentHp = Math.max(0, Math.min(maxHp.value, v))
}

function onHpSlide(v: number): void {
  const n = Math.round(Number(v) || 0)
  props.state.currentHp = Math.max(0, Math.min(maxHp.value, n))
}

const hpPctInt = computed(() => Math.round(hpPct.value))

function onHpPctInput(ev: Event): void {
  const el = ev.target as HTMLInputElement | null
  if (!el) return
  const p = Math.max(0, Math.min(100, Math.round(Number(el.value) || 0)))
  props.state.currentHp =
    p === 100 ? maxHp.value : Math.max(0, Math.min(maxHp.value, Math.round((maxHp.value * p) / 100)))
}

const hpSliderTone = computed(() =>
  hpPct.value > 50 ? 'hp-slider-green' : hpPct.value > 20 ? 'hp-slider-amber' : 'hp-slider-red',
)

defineExpose({ selectPokemon, applyEntry })
</script>

<template>
  <!-- eslint-disable vue/no-mutating-props -- state 为视图持有的 reactive 契约对象 -->
  <div class="flex flex-col gap-4" :data-test="`fighter-panel-${side}`">
    <div class="flex items-center justify-between">
      <h3 class="text-sm font-bold" :data-test="`panel-side-${side}`">{{ sideLabel }}</h3>
      <Button
        label="从盒子载入"
        size="small"
        outlined
        severity="secondary"
        :data-test="`panel-pick-box-${side}`"
        @click="emit('pickBox')"
      />
    </div>

    <Select
      :model-value="state.pokemonId"
      :options="candidates"
      option-label="label"
      option-value="value"
      filter
      placeholder="选择宝可梦（当前赛制名单）"
      class="w-full"
      :virtual-scroller-options="{ itemSize: 36 }"
      :data-test="`panel-pokemon-select-${side}`"
      @update:model-value="selectPokemon"
    />

    <div
      v-if="state.bundle"
      class="flex items-center gap-3 rounded-xl border border-pk-line bg-pk-surface/40 px-3 py-2"
      data-test="panel-pokemon-card"
    >
      <img
        :src="spriteUrl(state.bundle.pokemon.id)"
        :alt="displayNameOf(state.bundle.pokemon)"
        class="size-12"
        style="image-rendering: pixelated"
      />
      <div class="min-w-0">
        <div class="text-sm font-bold">{{ displayNameOf(state.bundle.pokemon) }}</div>
        <div class="mt-0.5 text-xs tabular-nums text-pk-muted">{{ statLine }}</div>
      </div>
      <div class="ml-auto flex shrink-0 flex-col items-end gap-1">
        <TypeChip
          v-for="t in state.bundle.ownTypes"
          :key="t.id"
          :name="t.nameZh"
          :identifier="t.identifier"
        />
      </div>
    </div>
    <Skeleton v-else-if="bundleBusy" height="3.5rem" borderRadius="12%" />

    <!-- HP：上数值行（可直填，居中），下整宽可拖动血条；判定从当前 HP 起算 -->
    <div v-if="state.bundle" class="flex flex-col gap-1.5" data-test="panel-hp-row">
      <div
        class="flex items-center justify-center gap-1 text-xs tabular-nums text-pk-muted"
        data-test="panel-hp-text"
      >
        <input
          type="number"
          :value="state.currentHp"
          :min="0"
          :max="maxHp"
          class="w-14 rounded-md border border-pk-line bg-transparent px-1 py-0.5 text-right text-xs tabular-nums"
          :data-test="`panel-hp-input-${side}`"
@change="onHpInput"
        />
        <span>/ {{ maxHp }}</span>
        <span class="ml-1">·</span>
        <input
          type="number"
          :value="hpPctInt"
          :min="0"
          :max="100"
          :step="1"
          class="w-11 rounded-md border border-pk-line bg-transparent px-1 py-0.5 text-right text-xs tabular-nums"
          :data-test="`panel-hp-pct-${side}`"
          aria-label="HP百分比"
@change="onHpPctInput"
        />
        <span>%</span>
      </div>
      <Slider
        :model-value="state.currentHp"
        :min="0"
        :max="maxHp"
        :step="1"
        class="panel-hp-slider w-full"
        :class="hpSliderTone"
        :aria-label="`${sideLabel}当前HP`"
        :data-test="`panel-hp-slider-${side}`"
        @update:model-value="onHpSlide($event as number)"
      />
    </div>

    <div class="grid grid-cols-2 gap-2">
      <div>
        <div class="mb-1 text-xs font-medium text-pk-muted">特性</div>
        <Select
          v-model="state.abilityId"
          :options="abilityOptions"
          option-label="label"
          option-value="value"
          placeholder="选择特性"
          class="w-full"
          :disabled="!state.bundle"
          :data-test="`panel-ability-select-${side}`"
        />
      </div>
      <div>
        <div class="mb-1 text-xs font-medium text-pk-muted">道具</div>
        <Select
          v-model="state.itemId"
          :options="itemOptions"
          option-label="label"
          option-value="value"
          filter
          placeholder="选择道具"
          class="w-full"
          :virtual-scroller-options="{ itemSize: 36 }"
          :data-test="`panel-item-select-${side}`"
        >
          <template #value="slotProps">
            <span v-if="selectedItem" class="flex items-center gap-2">
              <img
                v-if="selectedItem.identifier"
                :src="itemIconUrl(selectedItem.identifier)"
                :alt="''"
                class="size-5 shrink-0"
              />
              {{ selectedItem.label }}
            </span>
            <span v-else>{{ slotProps.placeholder }}</span>
          </template>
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
    </div>

    <div v-if="state.bundle">
      <div class="mb-1 text-xs font-medium text-pk-muted">性格与能力点数（66 点可自由分配）</div>
      <div class="overflow-hidden rounded-xl border border-pk-line">
        <ChampionsStatBuilder
          :key="`${state.pokemonId}-${builderSeq}`"
          ref="builderRef"
          hide-base
          :pokemon-id="state.pokemonId!"
          :stats="state.bundle.pokemon.stats"
          :natures="natures"
          :initial-sp="{ ...state.sp }"
          :initial-nature-id="state.natureId"
        />
      </div>
    </div>

    <div v-if="state.bundle">
      <div class="mb-1 text-xs font-medium text-pk-muted">
        能力阶级 <span class="font-normal">（仅攻/防/特攻/特防影响伤害）</span>
      </div>
      <div class="grid grid-cols-4 gap-1.5">
        <div v-for="row in STAGE_ROWS" :key="row.key" class="flex flex-col gap-0.5">
          <span class="text-[10px] text-pk-muted">{{ row.label }}</span>
          <Select
            v-model="state.stages[row.key]"
            :options="STAGE_OPTIONS"
            option-label="label"
            option-value="value"
            class="w-full"
            :data-test="`panel-stage-${row.key}-${side}`"
          />
        </div>
      </div>
    </div>

    <div v-if="state.bundle" class="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
      <div class="flex items-center gap-1.5">
        <Checkbox v-model="state.burn" :binary="true" :data-test="`panel-burn-${side}`" :input-id="`burn-${side}`" />
        <label :for="`burn-${side}`">灼伤（物理×0.5）</label>
      </div>
      <div class="flex items-center gap-1.5">
        <Checkbox v-model="state.poisoned" :binary="true" :data-test="`panel-poison-${side}`" :input-id="`poison-${side}`" />
        <label :for="`poison-${side}`">中毒（中毒激升×2）</label>
      </div>
      <div class="flex items-center gap-1.5">
        <Checkbox v-model="state.helping" :binary="true" :data-test="`panel-helping-${side}`" :input-id="`help-${side}`" />
        <label :for="`help-${side}`">帮助（×1.5）</label>
      </div>
      <div class="flex items-center gap-1.5">
        <Checkbox v-model="state.screens.reflect" :binary="true" :data-test="`panel-reflect-${side}`" :input-id="`ref-${side}`" />
        <label :for="`ref-${side}`">反射壁</label>
      </div>
      <div class="flex items-center gap-1.5">
        <Checkbox v-model="state.screens.lightScreen" :binary="true" :data-test="`panel-light-screen-${side}`" :input-id="`ls-${side}`" />
        <label :for="`ls-${side}`">光墙</label>
      </div>
      <div class="flex items-center gap-1.5">
        <Checkbox v-model="state.screens.auroraVeil" :binary="true" :data-test="`panel-aurora-${side}`" :input-id="`av-${side}`" />
        <label :for="`av-${side}`">极光幕</label>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 与原静态血条相近的细轨道；填充段按绿/黄/红阈值染色（同原 bg-emerald/amber/pk-red） */
.panel-hp-slider {
  --p-slider-track-size: 10px;
}
.panel-hp-slider :deep(.p-slider-track) {
  border-radius: 9999px;
  background: color-mix(in srgb, var(--color-pk-line) 60%, transparent);
}
.panel-hp-slider :deep(.p-slider-range) {
  border-radius: 9999px;
}
.panel-hp-slider.hp-slider-green :deep(.p-slider-range) {
  background: #10b981;
}
.panel-hp-slider.hp-slider-amber :deep(.p-slider-range) {
  background: #f59e0b;
}
.panel-hp-slider.hp-slider-red :deep(.p-slider-range) {
  background: var(--color-pk-red);
}
</style>

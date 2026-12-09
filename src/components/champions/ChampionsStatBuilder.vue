<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'

import AngleDoubleLeft from '@primeicons/vue/angle-double-left'
import AngleDoubleRight from '@primeicons/vue/angle-double-right'
import Button from 'primevue/button'
import InputNumber from 'primevue/inputnumber'

import GroupedSelect from '@/components/common/GroupedSelect.vue'
import type { NatureRow, PokemonRow, StatKey } from '@/db/schema'
import { groupNatures } from '@/lib/champions/natures'
import {
  canBump,
  championStat,
  clampSpInput,
  remainingSp,
  SP_CAP,
  SP_TOTAL,
  spentSp,
  zeroSp,
} from '@/lib/champions/stats'
import { STAT_COLOR_CLASS, STAT_LABEL_ZH } from '@/lib/pokedex/labels'
import { bst, STAT_ORDER } from '@/lib/pokedex/statRanges'

const props = defineProps<{
  pokemonId: number
  stats: PokemonRow['stats']
  natures: NatureRow[]
  /** 盒子编辑器复用：初始配点/性格；不传 = 全 0 + 默认中性（冠军详情页行为不变） */
  initialSp?: Record<StatKey, number> | null
  initialNatureId?: number | null
  /** 传入才渲染保存按钮（如「存入盒子」）；点击 emit save 携带当前性格+配点 */
  saveLabel?: string
  /** 伤害计算器：隐藏「种族值」列，只留能力点数 / 能力值（默认 false 三列不变） */
  hideBase?: boolean
}>()

const emit = defineEmits<{
  save: [payload: { natureId: number | null; sp: Record<StatKey, number> }]
}>()

const sp = reactive<Record<StatKey, number>>({ ...zeroSp(), ...props.initialSp })
const natureId = ref<number | null>(props.initialNatureId ?? null)

// 默认中性性格（增减项皆空，如 勤奋）；natures 异步到位后补选
const defaultNatureId = computed(() => {
  const neutral = props.natures.find((n) => !n.increasedStat && !n.decreasedStat)
  return neutral?.id ?? props.natures[0]?.id ?? null
})
watch(
  defaultNatureId,
  (id) => {
    if (natureId.value === null) natureId.value = id
  },
  { immediate: true },
)

const nature = computed(() => props.natures.find((n) => n.id === natureId.value) ?? null)

// 切宝可梦：配点与性格归零重来（内存态，不持久化）
watch(
  () => props.pokemonId,
  () => {
    Object.assign(sp, zeroSp())
    natureId.value = defaultNatureId.value
  },
)

const natureGroups = computed(() => groupNatures(props.natures))

const spent = computed(() => spentSp(sp))
const remaining = computed(() => remainingSp(sp))

function maxStat(key: StatKey): void {
  sp[key] = Math.min(SP_CAP, sp[key] + remaining.value)
}

function clearStat(key: StatKey): void {
  sp[key] = 0
}

function onInput(key: StatKey, value: number | null): void {
  sp[key] = clampSpInput(sp, key, value ?? 0)
}

function reset(): void {
  Object.assign(sp, zeroSp())
}

function barWidth(base: number): string {
  return `${Math.min((base / 255) * 100, 100)}%`
}

const rows = computed(() =>
  STAT_ORDER.map((key) => ({
    key,
    base: props.stats[key],
    natureTone:
      nature.value?.increasedStat === key ? 'up' : nature.value?.decreasedStat === key ? 'down' : null,
    final: championStat(key, props.stats[key], sp[key], nature.value),
  })),
)

const baseTotal = computed(() => bst(props.stats))
const finalTotal = computed(() => rows.value.reduce((sum, r) => sum + r.final, 0))

// 盒子编辑器保存条目时直读当前配点/性格，避免「先点应用再保存」两步
defineExpose({ sp, natureId })
</script>

<template>
  <div class="flex flex-col">
    <div class="flex flex-wrap items-center gap-3 border-b border-pk-line/70 bg-pokedex-head/50 px-4 py-3">
      <label class="flex items-center gap-2 text-xs font-medium text-pk-muted">
        性格
        <GroupedSelect
          :model-value="natureId"
          :groups="natureGroups"
          class="w-56"
          data-test="sp-nature-select"
          @update:model-value="typeof $event === 'number' && (natureId = $event)"
        />
      </label>
      <Button
        label="重置配点"
        text
        size="small"
        severity="secondary"
        class="ml-auto"
        data-test="sp-reset"
        :disabled="spent === 0"
        @click="reset"
      />
      <Button
        v-if="saveLabel"
        :label="saveLabel"
        size="small"
        severity="secondary"
        data-test="sp-save"
        @click="emit('save', { natureId, sp: { ...sp } })"
      />
    </div>
    <div class="overflow-x-auto">
      <table class="w-full text-sm">
        <thead>
          <tr class="bg-pokedex-head text-pk-ink">
            <th class="w-20 whitespace-nowrap px-4 py-2 text-left font-semibold"></th>
            <th v-if="!hideBase" class="w-36 whitespace-nowrap px-3 py-2 text-left font-semibold">种族值</th>
            <th class="w-28 whitespace-nowrap px-3 py-2 text-left font-semibold">
              能力点数
            </th>
            <th class="whitespace-nowrap px-4 py-2 text-center font-semibold">能力值</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in rows"
            :key="row.key"
            :data-test="`sp-row-${row.key}`"
            class="border-b border-pk-line/70"
          >
            <td class="whitespace-nowrap px-4 py-2 font-bold" :class="STAT_COLOR_CLASS[row.key]">
              {{ STAT_LABEL_ZH[row.key] }}
            </td>
            <td v-if="!hideBase" class="px-3 py-2">
              <span class="flex items-center gap-2">
                <span class="w-8 text-right font-semibold tabular-nums">{{ row.base }}</span>
                <span class="h-2.5 w-20 overflow-hidden rounded-sm bg-pk-line/60">
                  <span
                    class="block h-full rounded-sm"
                    :class="STAT_COLOR_CLASS[row.key]"
                    :style="{ width: barWidth(row.base) }"
                  ></span>
                </span>
              </span>
            </td>
            <td class="px-3 py-2">
              <span class="flex items-center gap-1">
                <Button
                  severity="secondary"
                  size="small"
                  aria-label="清零该能力点数"
                  :data-test="`sp-clear-${row.key}`"
                  :disabled="sp[row.key] === 0"
                  @click="clearStat(row.key)"
                >
                  <template #icon><AngleDoubleLeft class="text-sp-blue-deep" /></template>
                </Button>
                <InputNumber
                  :model-value="sp[row.key]"
                  :min="0"
                  :max="SP_CAP"
                  :show-buttons="false"
                  class="w-12"
                  input-class="w-12 text-center"
                  :data-test="`sp-input-${row.key}`"
                  @update:model-value="onInput(row.key, $event as number | null)"
                />
                <Button
                  severity="secondary"
                  size="small"
                  aria-label="投满该能力点数"
                  :data-test="`sp-max-${row.key}`"
                  :disabled="!canBump(sp, row.key)"
                  @click="maxStat(row.key)"
                >
                  <template #icon><AngleDoubleRight class="text-pk-red" /></template>
                </Button>
              </span>
            </td>
            <td class="whitespace-nowrap px-4 py-2 text-center tabular-nums" :data-test="`sp-final-${row.key}`">
              <b
                :class="
                  row.natureTone === 'up'
                    ? 'text-pk-red'
                    : row.natureTone === 'down'
                      ? 'text-sp-blue-deep'
                      : 'text-pk-ink'
                "
                >{{ row.final }}</b
              >
            </td>
          </tr>
          <tr>
            <td class="whitespace-nowrap px-4 py-2 font-bold">总和</td>
            <td v-if="!hideBase" class="px-3 py-2 font-bold tabular-nums">{{ baseTotal }}</td>
            <td class="px-3 py-2 font-bold text-center tabular-nums ">
              <span class="tabular-nums">
                <b class="text-pk-ink" data-test="sp-spent">{{ spent }}</b>/<span class="text-pk-muted">{{ SP_TOTAL }}</span>
              </span>
            </td>
            <td class="whitespace-nowrap px-4 py-2 text-center font-bold tabular-nums" data-test="sp-final-total">{{ finalTotal }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

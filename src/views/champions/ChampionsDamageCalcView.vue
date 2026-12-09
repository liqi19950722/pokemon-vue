<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'

import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import InputNumber from 'primevue/inputnumber'
import Select from 'primevue/select'
import ToggleSwitch from 'primevue/toggleswitch'

import bannerImg from '@/assets/images/banner.png'
import BoxFighterPicker from '@/components/champions/BoxFighterPicker.vue'
import DamageFighterPanel from '@/components/champions/DamageFighterPanel.vue'
import TypeChip from '@/components/pokedex/TypeChip.vue'
import {
  ensureChampionsSeed,
  getAbilityRow,
  getActiveChampionsRule,
  getItemRow,
  getItemRowsByIds,
  getTypeRows,
  listNatures,
  searchPokemon,
} from '@/db/queries'
import type {
  AbilityRow,
  BoxEntryRow,
  ChampionsRuleRow,
  ItemRow,
  MoveRow,
  NatureRow,
  TypeRow,
} from '@/db/schema'
import {
  calcMoveDamage,
  finalStatsOf,
  resolveMoveType,
  TERRAIN_ZH,
  turnsToKo,
  verdictText,
  WEATHER_ZH,
  type FighterInput,
  type Frac,
  type HealProfile,
  type MoveDamage,
  type MoveInfo,
  type Terrain,
  type Weather,
} from '@/lib/champions/damage'
import {
  firstHitMultiplier,
  parseAbilityDefense,
  parseItemEffect,
  resolveAttackMods,
  resolveHealProfile,
  type ItemEffect,
} from '@/lib/champions/damageMods'
import { newFighterState, type FighterCalcState } from '@/lib/champions/calcState'
import { championStat } from '@/lib/champions/stats'
import { displayNameOf } from '@/lib/pokedex/formCategories'
import { damageClassLabel } from '@/lib/pokedex/labels'
import { readable } from '@/lib/pokeapi/mappers'
import { ensureAbilityDetail, ensureItemDetails } from '@/lib/pokeapi/sync'

const rule = ref<ChampionsRuleRow | undefined>(undefined)
const candidates = ref<{ value: number; label: string }[]>([])
const natures = ref<NatureRow[]>([])
const types = ref<TypeRow[]>([])
const itemRows = ref(new Map<number, ItemRow>())
const abilityRows = ref(new Map<number, AbilityRow>())

const left = reactive(newFighterState())
const right = reactive(newFighterState())
const leftPanel = ref<InstanceType<typeof DamageFighterPanel> | null>(null)
const rightPanel = ref<InstanceType<typeof DamageFighterPanel> | null>(null)
const swapSeq = ref(0)

const weather = ref<Weather>('none')
const terrain = ref<Terrain>('none')
const doubles = ref(true)

const pickerVisible = ref(false)
const pickerSide = ref<'left' | 'right'>('left')

const typesById = computed(() => new Map(types.value.map((t) => [t.id, t])))

const WEATHER_OPTIONS: { value: Weather; hint: string }[] = [
  { value: 'none', hint: '' },
  { value: 'sun', hint: '火×1.5·水×0.5' },
  { value: 'rain', hint: '水×1.5·火×0.5' },
  { value: 'sand', hint: '岩石特防×1.5' },
  { value: 'snow', hint: '冰防御×1.5' },
  { value: 'heavyRain', hint: '水×1.5·火招失败' },
  { value: 'harshSun', hint: '火×1.5·水招失败' },
  { value: 'strongWinds', hint: '飞行不再弱电/冰/岩' },
]
const TERRAIN_OPTIONS: { value: Terrain; hint: string }[] = [
  { value: 'none', hint: '' },
  { value: 'electric', hint: '电×1.3' },
  { value: 'grassy', hint: '草×1.3·每回合回复1/16' },
  { value: 'misty', hint: '龙×0.5' },
  { value: 'psychic', hint: '超能×1.3·先制无效' },
]

const weatherOptions = computed(() =>
  WEATHER_OPTIONS.map((o) => ({
    value: o.value,
    label: WEATHER_ZH[o.value] + (o.hint ? `（${o.hint}）` : ''),
  })),
)
const terrainOptions = computed(() =>
  TERRAIN_OPTIONS.map((o) => ({
    value: o.value,
    label: TERRAIN_ZH[o.value] + (o.hint ? `（${o.hint}）` : ''),
  })),
)

const itemOptions = computed(() => {
  const ids = rule.value?.itemIds ?? []
  return ids.map((id) => {
    const row = itemRows.value.get(id)
    return {
      value: id,
      label: rule.value?.itemNames?.[id] ?? row?.nameZh ?? row?.identifier ?? `#${id}`,
      identifier: row?.identifier ?? null,
    }
  })
})

/** 选中道具若不在赛制白名单（盒子回填），按需补一行 */
watch(
  () => [left.itemId, right.itemId],
  async ([l, r]) => {
    for (const id of [l, r]) {
      if (id != null && !itemRows.value.has(id)) {
        const row = await getItemRow(id)
        if (row) itemRows.value.set(id, row)
      }
    }
  },
)

/** 两侧特性行按需补拉（effectEn 缺失的老库行重抓一次），供受击方减伤解析 */
watch(
  () => [left.abilityId, right.abilityId],
  async ([l, r]) => {
    for (const id of [l, r]) {
      if (id == null || abilityRows.value.has(id)) continue
      await ensureAbilityDetail(id)
      const row = await getAbilityRow(id)
      if (row) abilityRows.value.set(id, row)
    }
  },
)

function natureOf(id: number | null): NatureRow | null {
  return natures.value.find((n) => n.id === id) ?? null
}

function maxHpOf(s: FighterCalcState): number {
  const b = s.bundle
  if (!b) return 0
  return championStat('hp', b.pokemon.stats.hp, s.sp.hp, null)
}

function moveInfoOf(row: MoveRow): MoveInfo {
  return {
    id: row.id,
    identifier: row.identifier,
    typeId: row.typeId,
    damageClass: row.damageClass,
    power: row.power,
    priority: row.priority ?? 0,
    target: row.target,
  }
}

function fighterInputOf(s: FighterCalcState): FighterInput | null {
  const b = s.bundle
  if (!b) return null
  const stages4 = {
    attack: s.stages.attack,
    defense: s.stages.defense,
    'special-attack': s.stages['special-attack'],
    'special-defense': s.stages['special-defense'],
  }
  return {
    typeIds: b.ownTypes.map((t) => t.id),
    stats: finalStatsOf(b.pokemon.stats, s.sp, natureOf(s.natureId)),
    currentHp: s.currentHp,
    stages: stages4,
  }
}

function itemEffectOf(s: FighterCalcState): ItemEffect | null {
  if (s.itemId == null) return null
  const row = itemRows.value.get(s.itemId)
  return row ? parseItemEffect(row, typesById.value) : null
}

/** 受击方减伤特性（坚硬岩石等）：优先补拉后的 abilityRows，回退 bundle 行 */
function defenderAbilityOf(s: FighterCalcState) {
  if (s.abilityId == null) return null
  const row =
    abilityRows.value.get(s.abilityId) ??
    s.bundle?.abilities.find((x) => x.id === s.abilityId)?.row ??
    null
  return parseAbilityDefense(row)
}

interface CalcRow {
  label: string
  crit: boolean
  special: 'status' | 'immune' | 'blocked' | null
  damage: string
  pct: string
  verdict: string
  turns: number | null
}

interface MoveBlock {
  slot: number
  move: MoveRow | null
  /** 当前生效威力（override ?? 基础），null=变化招 */
  power: number | null
  overridden: boolean
  rows: CalcRow[]
}

const WEATHER_FAIL_TEXT: Partial<Record<Weather, string>> = {
  heavyRain: '火属性攻击招式在大雨下使用失败',
  harshSun: '水属性攻击招式在大日照下使用失败',
}

function buildBlocks(att: FighterCalcState, def: FighterCalcState): MoveBlock[] {
  const a = fighterInputOf(att)
  const d = fighterInputOf(def)
  const out: MoveBlock[] = []
  for (let slot = 0; slot < 4; slot++) {
    const id = att.moveIds[slot]
    const row = id == null ? null : (att.moveRows.find((m) => m.id === id) ?? null)
    if (!row) {
      out.push({ slot, move: null, power: null, overridden: false, rows: [] })
      continue
    }
    if (!a || !d) {
      out.push({ slot, move: row, power: row.power, overridden: false, rows: [] })
      continue
    }
    const override = att.movePowers[slot] ?? null
    const effPower = override ?? row.power
    const move = { ...moveInfoOf(row), power: effPower }
    const effTypeId = resolveMoveType(move, weather.value, terrain.value, typesById.value)
    const aMaxHp = maxHpOf(att)
    const dMaxHp = maxHpOf(def)
    const mods = resolveAttackMods({
      move: { ...move, typeId: effTypeId },
      ability:
        att.bundle?.abilities.find((x) => x.id === att.abilityId)?.row ?? null,
      itemEffect: itemEffectOf(att),
      burned: att.burn,
      poisoned: att.poisoned,
      lowHp: aMaxHp > 0 && att.currentHp * 3 <= aMaxHp,
      typesById: typesById.value,
    })
    const defEffect = itemEffectOf(def)
    const heal = resolveHealProfile(defEffect, dMaxHp, terrain.value)
    const fhm = firstHitMultiplier(defEffect, effTypeId, d.typeIds, typesById.value)
    const healSources: string[] = []
    if (terrain.value === 'grassy') healSources.push('青草场地回复')
    if (defEffect?.healPerTurn) healSources.push('吃剩的东西回复')
    if (defEffect?.sitrus) healSources.push('文柚果回复')
    const result = calcMoveDamage({
      move,
      attacker: a,
      defender: d,
      attackerMods: mods,
      defenderAbility: defenderAbilityOf(def),
      burn: att.burn,
      helping: att.helping,
      screens: def.screens,
      weather: weather.value,
      terrain: terrain.value,
      doubles: doubles.value,
      typesById: typesById.value,
    })
    const crit = att.showCrit
    const rows = [
      ((): CalcRow => {
        const dm: MoveDamage = crit ? result.crit : result.normal
        const special: CalcRow['special'] = dm.blocked
          ? 'blocked'
          : dm.status
            ? 'status'
            : dm.immune
              ? 'immune'
              : null
        if (special) {
          return {
            label: crit ? '暴击' : '普通',
            crit,
            special,
            damage: '',
            pct: '',
            verdict: verdictText(dm, {
              startHp: def.currentHp,
              maxHp: dMaxHp,
              heal,
              firstHitMult: null,
              healSources: [],
              weatherFailText: WEATHER_FAIL_TEXT[weather.value],
            }),
            turns: null,
          }
        }
        const ctx = {
          startHp: def.currentHp,
          maxHp: dMaxHp,
          heal,
          firstHitMult: fhm,
          healSources,
        }
        return {
          label: crit ? '暴击' : '普通',
          crit,
          special: null,
          damage: `${dm.minDamage}~${dm.maxDamage}`,
          pct: `${dm.hpPctMin.toFixed(1)}%~${dm.hpPctMax.toFixed(1)}%`,
          verdict: verdictText(dm, ctx),
          turns: turnsOf(dm, ctx),
        }
      })(),
    ]
    out.push({ slot, move: row, power: effPower, overridden: override !== null, rows })
  }
  return out
}

function turnsOf(
  dm: MoveDamage,
  ctx: { startHp: number; maxHp: number; heal: HealProfile; firstHitMult: Frac | null },
): number | null {
  return turnsToKo(ctx.startHp, ctx.maxHp, dm.minDamage, ctx.heal, ctx.firstHitMult)
}

const leftBlocks = computed(() => buildBlocks(left, right))
const rightBlocks = computed(() => buildBlocks(right, left))

function bestTurns(blocks: MoveBlock[]): number | null {
  let best: number | null = null
  for (const b of blocks) {
    for (const r of b.rows) {
      if (r.turns !== null && (best === null || r.turns < best)) best = r.turns
    }
  }
  return best

}

const summary = computed(() => {
  const l = bestTurns(leftBlocks.value)
  const r = bestTurns(rightBlocks.value)
  if (l === null && r === null) return '均无法击倒'
  if (r === null) return `我方最快 ${l} 回合击倒；对方无法击倒`
  if (l === null) return `对方最快 ${r} 回合击倒；我方无法击倒`
  if (l < r) return `我先击倒（我方 ${l} 回合 vs 对方 ${r} 回合）`
  if (l > r) return `对方先击倒（我方 ${l} 回合 vs 对方 ${r} 回合）`
  return `同回合对爆（${l} 回合）`
})

function moveOptionsFor(s: FighterCalcState, slotIndex: number) {
  const taken = new Set(
    s.moveIds.filter((m, i) => i !== slotIndex && m !== null),
  )
  return s.moveRows.map((row) => ({
    value: row.id,
    label: row.nameZh ?? readable(row.identifier),
    typeId: row.typeId,
    damageClass: row.damageClass,
    power: row.power,
    disabled: taken.has(row.id),
  }))
}

function typeName(typeId: number | null | undefined): string | null {
  if (typeId == null) return null
  return typesById.value.get(typeId)?.nameZh ?? null
}

function typeIdentifier(typeId: number | null | undefined): string | null {
  if (typeId == null) return null
  return typesById.value.get(typeId)?.identifier ?? null
}

function openPicker(side: 'left' | 'right'): void {
  pickerSide.value = side
  pickerVisible.value = true
}

async function onPick(entry: BoxEntryRow): Promise<void> {
  const panel = pickerSide.value === 'left' ? leftPanel.value : rightPanel.value
  if (panel) await panel.applyEntry(entry)
}

function snapshot(s: FighterCalcState): FighterCalcState {
  return {
    ...s,
    sp: { ...s.sp },
    moveIds: [...s.moveIds],
    movePowers: [...s.movePowers],
    stages: { ...s.stages },
    screens: { ...s.screens },
  }
}

function swapSides(): void {
  const l = snapshot(left)
  const r = snapshot(right)
  Object.assign(left, r)
  Object.assign(right, l)
  swapSeq.value++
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
    const rows = await searchPokemon({
      allowedIds: new Set(active.pokemonIds),
      includeMegaRows: true,
    })
    candidates.value = rows.map((row) => ({ value: row.id, label: displayNameOf(row) }))
    itemRows.value = await getItemRowsByIds(active.itemIds)
    void ensureItemDetails(active.itemIds)
      .then(async () => {
        itemRows.value = await getItemRowsByIds(active.itemIds)
      })
      .catch(() => {})
  }
})
</script>

<template>
  <div class="flex flex-col gap-4" data-test="damage-calc">
    <section
      class="animate-fade-in relative overflow-hidden rounded-2xl border border-pk-line bg-cover bg-right"
      :style="{ backgroundImage: `url(${bannerImg})` }"
    >
      <div class="bg-gradient-to-r from-pk-surface via-pk-surface/90 to-transparent px-8 py-8 sm:px-10">
        <h2 class="text-2xl font-bold tracking-tight sm:text-3xl">
          宝可梦冠军<span class="text-pk-red">伤害计算器</span>
        </h2>
        <p class="mt-2 max-w-xl text-sm leading-relaxed text-pk-muted">
          双方各配 1 只宝可梦 × 4 个招式，同时互算伤害：每侧独立切换普通/暴击数值，
          招式威力可手改（默认基础威力），给出 16 档伤害范围与含回复建模的击倒判定（L50 · IV31 · 66 点能力点数）。
        </p>
      </div>
    </section>

    <!-- 战场环境条 -->
    <section class="flex flex-wrap items-end gap-3 rounded-2xl border border-pk-line bg-pk-card p-4">
      <div class="min-w-44 flex-1">
        <div class="mb-1 text-xs font-medium text-pk-muted">天气</div>
        <Select v-model="weather" :options="weatherOptions" option-label="label" option-value="value" class="w-full" data-test="weather-select" />
      </div>
      <div class="min-w-44 flex-1">
        <div class="mb-1 text-xs font-medium text-pk-muted">场地</div>
        <Select v-model="terrain" :options="terrainOptions" option-label="label" option-value="value" class="w-full" data-test="terrain-select" />
      </div>
      <div class="flex items-center gap-4 pb-1 text-sm">
        <div class="flex items-center gap-1.5">
          <ToggleSwitch v-model="doubles" input-id="doubles-toggle" data-test="doubles-toggle" />
          <label for="doubles-toggle">{{ doubles ? '双打' : '单打' }}</label>
        </div>
        <Button icon="pi pi-sort-alt" label="⇄ 交换双方" size="small" outlined severity="secondary" data-test="swap-sides" @click="swapSides" />
      </div>
    </section>

    <!-- 双方配置卡 -->
    <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <section class="rounded-2xl border border-pk-line bg-pk-card p-4">
        <DamageFighterPanel
          :key="`l-${swapSeq}`"
          ref="leftPanel"
          :state="left"
          side="left"
          side-label="我方"
          :candidates="candidates"
          :natures="natures"
          :item-options="itemOptions"
          :types-by-id="typesById"
          data-test="panel-left"
          @pick-box="openPicker('left')"
        />
      </section>
      <section class="rounded-2xl border border-pk-line bg-pk-card p-4">
        <DamageFighterPanel
          :key="`r-${swapSeq}`"
          ref="rightPanel"
          :state="right"
          side="right"
          side-label="敌方"
          :candidates="candidates"
          :natures="natures"
          :item-options="itemOptions"
          :types-by-id="typesById"
          data-test="panel-right"
          @pick-box="openPicker('right')"
        />
      </section>
    </div>

    <!-- 技能对算区 -->
    <section class="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_auto_1fr]">
      <div class="rounded-2xl border border-pk-line bg-pk-card p-4">
        <div class="mb-2 flex items-center justify-between">
          <h4 class="text-sm font-bold">我方出招</h4>
          <div class="flex items-center gap-1.5 text-xs">
            <Checkbox v-model="left.showCrit" :binary="true" input-id="crit-left" data-test="crit-left" />
            <label for="crit-left">显示暴击数值</label>
          </div>
        </div>
        <div class="flex flex-col gap-3">
          <div v-for="block in leftBlocks" :key="block.slot" class="flex h-28 flex-col overflow-hidden rounded-xl border border-pk-line/70 p-2.5" :data-test="`left-block-${block.slot}`">
            <div class="flex items-center gap-2">
              <Select
                v-model="left.moveIds[block.slot]"
                :options="moveOptionsFor(left, block.slot)"
                option-label="label"
                option-value="value"
                option-disabled="disabled"
                filter
                placeholder="选择招式"
                class="min-w-0 flex-1"
                :disabled="!left.bundle"
                :virtual-scroller-options="{ itemSize: 36 }"
                :data-test="`left-move-${block.slot}`"
                @update:model-value="left.movePowers[block.slot] = null"
              >
                <template #option="slotProps">
                  <span class="flex w-full items-center justify-between gap-2">
                    <span class="truncate">{{ slotProps.option.label }}</span>
                    <span class="flex shrink-0 items-center gap-1">
                      <TypeChip v-if="typeName(slotProps.option.typeId)" :name="typeName(slotProps.option.typeId)!" :identifier="typeIdentifier(slotProps.option.typeId)" />
                      <span v-if="slotProps.option.damageClass" class="rounded-full bg-pk-line/60 px-1.5 py-0.5 text-[10px]">{{ damageClassLabel(slotProps.option.damageClass) }}</span>
                    </span>
                  </span>
                </template>
              </Select>
              <InputNumber
                v-if="block.move && block.power !== null"
                :model-value="left.movePowers[block.slot] ?? block.move.power"
                :min="0"
                :max="250"
                :show-buttons="false"
                class="w-16 shrink-0"
                input-class="w-16 text-center"
                :data-test="`left-power-${block.slot}`"
                @update:model-value="left.movePowers[block.slot] = $event as number | null"
              />
              <span v-else-if="block.move" class="shrink-0 text-xs text-pk-muted">变化</span>
              <span v-if="block.move && block.overridden && block.move.power" class="shrink-0 text-[10px] text-pk-muted">基础 {{ block.move.power }}</span>
            </div>
            <template v-for="cr in block.rows" :key="cr.label">
              <div
                v-if="cr.special"
                class="mt-1 text-sm"
                :class="cr.crit ? 'text-pk-red font-medium' : 'text-pk-muted'"
                :data-test="`left-verdict-${block.slot}`"
              >
                {{ cr.label }} {{ cr.verdict }}
              </div>
              <div v-else class="mt-1 text-sm leading-snug" :class="cr.crit ? 'text-pk-red' : 'text-pk-ink'" :data-test="`left-calc-${block.slot}`">
                <div class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span class="font-medium">{{ cr.label }}</span>
                  <span class="tabular-nums">{{ cr.damage }}</span>
                  <span class="tabular-nums text-pk-muted">（{{ cr.pct }}）</span>
                </div>
                <div class="font-medium">{{ cr.verdict }}</div>
              </div>
            </template>
          </div>
        </div>
      </div>
      <div class="hidden items-center justify-center text-xl font-bold text-pk-red lg:flex" aria-hidden="true">⇆</div>
      <div class="rounded-2xl border border-pk-line bg-pk-card p-4">
        <div class="mb-2 flex items-center justify-between">
          <h4 class="text-sm font-bold">敌方出招</h4>
          <div class="flex items-center gap-1.5 text-xs">
            <Checkbox v-model="right.showCrit" :binary="true" input-id="crit-right" data-test="crit-right" />
            <label for="crit-right">显示暴击数值</label>
          </div>
        </div>
        <div class="flex flex-col gap-3">
          <div v-for="block in rightBlocks" :key="block.slot" class="flex h-28 flex-col overflow-hidden rounded-xl border border-pk-line/70 p-2.5" :data-test="`right-block-${block.slot}`">
            <div class="flex items-center gap-2">
              <Select
                v-model="right.moveIds[block.slot]"
                :options="moveOptionsFor(right, block.slot)"
                option-label="label"
                option-value="value"
                option-disabled="disabled"
                filter
                placeholder="选择招式"
                class="min-w-0 flex-1"
                :disabled="!right.bundle"
                :virtual-scroller-options="{ itemSize: 36 }"
                :data-test="`right-move-${block.slot}`"
                @update:model-value="right.movePowers[block.slot] = null"
              >
                <template #option="slotProps">
                  <span class="flex w-full items-center justify-between gap-2">
                    <span class="truncate">{{ slotProps.option.label }}</span>
                    <span class="flex shrink-0 items-center gap-1">
                      <TypeChip v-if="typeName(slotProps.option.typeId)" :name="typeName(slotProps.option.typeId)!" :identifier="typeIdentifier(slotProps.option.typeId)" />
                      <span v-if="slotProps.option.damageClass" class="rounded-full bg-pk-line/60 px-1.5 py-0.5 text-[10px]">{{ damageClassLabel(slotProps.option.damageClass) }}</span>
                    </span>
                  </span>
                </template>
              </Select>
              <InputNumber
                v-if="block.move && block.power !== null"
                :model-value="right.movePowers[block.slot] ?? block.move.power"
                :min="0"
                :max="250"
                :show-buttons="false"
                class="w-16 shrink-0"
                input-class="w-16 text-center"
                :data-test="`right-power-${block.slot}`"
                @update:model-value="right.movePowers[block.slot] = $event as number | null"
              />
              <span v-else-if="block.move" class="shrink-0 text-xs text-pk-muted">变化</span>
              <span v-if="block.move && block.overridden && block.move.power" class="shrink-0 text-[10px] text-pk-muted">基础 {{ block.move.power }}</span>
            </div>
            <template v-for="cr in block.rows" :key="cr.label">
              <div
                v-if="cr.special"
                class="mt-1 text-sm"
                :class="cr.crit ? 'text-pk-red font-medium' : 'text-pk-muted'"
                :data-test="`right-verdict-${block.slot}`"
              >
                {{ cr.label }} {{ cr.verdict }}
              </div>
              <div v-else class="mt-1 text-sm leading-snug" :class="cr.crit ? 'text-pk-red' : 'text-pk-ink'" :data-test="`right-calc-${block.slot}`">
                <div class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span class="font-medium">{{ cr.label }}</span>
                  <span class="tabular-nums">{{ cr.damage }}</span>
                  <span class="tabular-nums text-pk-muted">（{{ cr.pct }}）</span>
                </div>
                <div class="font-medium">{{ cr.verdict }}</div>
              </div>
            </template>
          </div>
        </div>
      </div>
    </section>

    <!-- 对攻小结 + 口径 -->
    <section class="rounded-2xl border border-pk-line bg-pk-card px-4 py-3 text-sm" data-test="calc-summary">
      对攻小结：{{ summary }}
    </section>
    <p class="pb-4 text-xs leading-relaxed text-pk-muted">
      判定口径：等级 50 · 个体值 31 · 能力点数 66（单项 ≤32）；从当前
      HP 起算，含吃剩的东西 +1/16、文柚果首次 ≤½ 回复 1/4、青草场地
      +1/16、弱点果首击克制减半、HP≤1/3 触发猛火/茂盛/激流/虫之预感；STAB
      与特性/道具加成按所选宝可梦静默计算；默认双方均在地面。
    </p>

    <BoxFighterPicker v-model:visible="pickerVisible" @pick="onPick" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import AutoComplete from 'primevue/autocomplete'
import Button from 'primevue/button'
import ConfirmPopup from 'primevue/confirmpopup'
import Dialog from 'primevue/dialog'
import InputNumber from 'primevue/inputnumber'
import { useConfirm } from 'primevue/useconfirm'
import Plus from '@primeicons/vue/plus'
import Trash from '@primeicons/vue/trash'

import bannerImg from '@/assets/images/banner.png'
import pokeballEmpty from '@/assets/images/pokeball-empty.png'
import { db } from '@/db/schema'
import { summarizeLuck } from '@/lib/luck/summary'
import { readable } from '@/lib/pokeapi/mappers'

interface SkillRecord {
  id: number
  name: string
  hits: number
  casts: number
}

// id 对齐 PokeAPI /move-ailment/（剧毒在数据层就是 poison，不单列）
const AILMENTS = [
  { id: 1, key: 'paralysis', label: '麻痹', dot: 'bg-amber-400', chip: 'bg-amber-50 text-amber-600 border-amber-200' },
  { id: 4, key: 'burn', label: '烧伤', dot: 'bg-red-500', chip: 'bg-red-50 text-red-600 border-red-200' },
  { id: 3, key: 'freeze', label: '冰冻', dot: 'bg-sky-500', chip: 'bg-sky-50 text-sky-600 border-sky-200' },
  { id: 2, key: 'sleep', label: '睡眠', dot: 'bg-slate-400', chip: 'bg-slate-100 text-slate-600 border-slate-300' },
  { id: 5, key: 'poison', label: '中毒', dot: 'bg-purple-500', chip: 'bg-purple-50 text-purple-600 border-purple-200' },
] as const

type AilmentKey = (typeof AILMENTS)[number]['key']

const STORAGE_KEY = 'skill-hit-stats'
const STATUS_KEY = 'luck-status-counts'

const records = ref<SkillRecord[]>([])
const statusCounts = ref<Record<AilmentKey, number>>({
  paralysis: 0,
  burn: 0,
  freeze: 0,
  sleep: 0,
  poison: 0,
})
const name = ref('')
const suggestions = ref<string[]>([])
const moveNames = ref<string[]>([])
const errorMsg = ref('')
const summaryVisible = ref(false)

const confirm = useConfirm()

function zeroCounts(): Record<AilmentKey, number> {
  return { paralysis: 0, burn: 0, freeze: 0, sleep: 0, poison: 0 }
}

function loadRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        records.value = parsed
      }
    }
  } catch {
    records.value = []
  }
}

function saveRecords() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records.value))
}

function loadStatuses() {
  try {
    const raw = localStorage.getItem(STATUS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') {
        for (const a of AILMENTS) {
          const v = (parsed as Record<string, unknown>)[a.key]
          if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
            statusCounts.value[a.key] = Math.trunc(v)
          }
        }
      }
    }
  } catch {
    statusCounts.value = zeroCounts()
  }
}

function saveStatuses() {
  localStorage.setItem(STATUS_KEY, JSON.stringify(statusCounts.value))
}

function hitRate(record: SkillRecord): string {
  if (record.casts <= 0) return '--'
  return `${((record.hits / record.casts) * 100).toFixed(1)}%`
}

function rateValue(record: SkillRecord): number {
  return record.casts > 0 ? (record.hits / record.casts) * 100 : -1
}

function rateDot(record: SkillRecord): string {
  const pct = rateValue(record)
  if (pct < 0) return 'bg-pk-line'
  if (pct >= 50) return 'bg-green-500'
  if (pct >= 20) return 'bg-amber-500'
  return 'bg-red-400'
}

const summary = computed(() =>
  summarizeLuck(
    records.value,
    AILMENTS.map((a) => statusCounts.value[a.key]),
  ),
)

const hasAnyData = computed(
  () => records.value.length > 0 || AILMENTS.some((a) => statusCounts.value[a.key] > 0),
)

const statusesAllZero = computed(() => AILMENTS.every((a) => statusCounts.value[a.key] === 0))

async function loadMoveNames() {
  const rows = await db.moves.toArray()
  const names = new Set<string>()
  for (const row of rows) {
    names.add(row.nameZh ?? readable(row.identifier))
  }
  moveNames.value = [...names].sort((a, b) => a.localeCompare(b, 'zh-Hans'))
}

function complete(event: { query: string }) {
  const q = event.query.trim().toLowerCase()
  suggestions.value = q
    ? moveNames.value.filter((n) => n.toLowerCase().includes(q)).slice(0, 20)
    : []
}

function addRecord() {
  errorMsg.value = ''
  const trimmedName = (name.value ?? '').toString().trim()

  if (!trimmedName) {
    errorMsg.value = '请输入技能名字'
    return
  }

  records.value.push({
    id: Date.now(),
    name: trimmedName,
    hits: 0,
    casts: 0,
  })
  saveRecords()

  name.value = ''
  suggestions.value = []
}

function recordHit(id: number) {
  const record = records.value.find((r) => r.id === id)
  if (!record) return
  record.casts += 1
  record.hits += 1
  saveRecords()
}

function recordMiss(id: number) {
  const record = records.value.find((r) => r.id === id)
  if (!record) return
  record.casts += 1
  saveRecords()
}

function removeRecord(id: number) {
  records.value = records.value.filter((r) => r.id !== id)
  saveRecords()
}

function setCount(id: number, field: 'hits' | 'casts', value: number | null) {
  const record = records.value.find((r) => r.id === id)
  if (!record) return
  record[field] = Math.max(0, Math.trunc(value ?? 0))
  saveRecords()
}

function setStatusCount(key: AilmentKey, value: number | null) {
  statusCounts.value[key] = Math.max(0, Math.trunc(value ?? 0))
  saveStatuses()
}

function bumpStatus(key: AilmentKey) {
  statusCounts.value[key] += 1
  saveStatuses()
}

type ClearScope = 'skills' | 'statuses' | 'all'

const CLEAR_MESSAGES: Record<ClearScope, string> = {
  skills: '清空全部技能记录？',
  statuses: '清零全部异常次数？',
  all: '清空技能记录与异常次数？',
}

function askClear(scope: ClearScope, event: MouseEvent) {
  confirm.require({
    target: event.currentTarget as HTMLElement,
    message: `${CLEAR_MESSAGES[scope]}清空后不可恢复。`,
    acceptClass: 'p-button-danger',
    accept: () => {
      if (scope !== 'statuses') {
        records.value = []
        saveRecords()
      }
      if (scope !== 'skills') {
        statusCounts.value = zeroCounts()
        saveStatuses()
      }
    },
  })
}

onMounted(() => {
  loadRecords()
  loadStatuses()
  void loadMoveNames().catch(() => undefined)
})
</script>

<template>
  <div>
    <section
      class="animate-fade-in relative overflow-hidden rounded-2xl border border-pk-line bg-cover bg-right"
      :style="{ backgroundImage: `url(${bannerImg})` }"
    >
      <div
        class="bg-gradient-to-r from-pk-surface via-pk-surface/90 to-transparent px-8 py-12 sm:px-10"
      >
        <h2 class="text-3xl font-bold tracking-tight">运气台账</h2>
        <p class="mt-2 max-w-md text-sm leading-relaxed text-pk-muted">
          记录每个技能的施放、命中与异常状态的出现次数——到底是技能不行，还是脸黑？
        </p>
      </div>
    </section>

    <div class="mt-4 flex items-center justify-end gap-2">
      <Button
        label="看总结"
        size="small"
        variant="outlined"
        severity="secondary"
        data-test="summary-btn"
        @click="summaryVisible = true"
      />
      <Button
        label="全部清空"
        size="small"
        text
        severity="danger"
        :disabled="!hasAnyData"
        data-test="clear-all-btn"
        @click="askClear('all', $event)"
      >
        <template #icon><Trash :size="14" /></template>
      </Button>
    </div>

    <form
      class="mt-4 flex flex-wrap items-center gap-4 rounded-xl border border-pk-line bg-white p-4 shadow-sm"
      @submit.prevent="addRecord"
    >
      <label class="flex flex-col gap-1.5 text-xs font-medium text-pk-muted">
        <span>技能名字</span>
        <AutoComplete
          v-model="name"
          :suggestions="suggestions"
          placeholder="如：十万伏特"
          class="w-64"
          data-test="skill-input"
          @complete="complete"
        />
      </label>
      <Button type="submit" label="添加" class="mt-5" />
    </form>
    <p v-if="errorMsg" class="mt-3 rounded-lg bg-red-50 px-4 py-2.5 text-sm text-pk-red-deep">
      {{ errorMsg }}
    </p>

    <section
      v-if="records.length"
      class="animate-rise mt-6 overflow-hidden rounded-xl border border-pk-line bg-white shadow-sm"
    >
      <header class="flex items-center justify-between border-b border-pk-line px-5 py-3">
        <h3 class="text-sm font-semibold text-pk-ink">技能记录</h3>
        <Button
          label="清空"
          size="small"
          text
          severity="danger"
          data-test="clear-skills-btn"
          @click="askClear('skills', $event)"
        />
      </header>
      <table class="w-full text-left text-sm">
        <thead>
          <tr class="border-b border-pk-line bg-pk-surface/60 text-xs tracking-wide text-pk-muted">
            <th class="px-5 py-3 font-medium">技能名字</th>
            <th class="px-5 py-3 font-medium">命中次数</th>
            <th class="px-5 py-3 font-medium">施放次数</th>
            <th class="px-5 py-3 font-medium">命中率</th>
            <th class="px-5 py-3"></th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="record in records"
            :key="record.id"
            class="group border-b border-pk-line/70 transition-colors last:border-0 hover:bg-pk-surface/70"
          >
            <td class="px-5 py-4 font-medium">{{ record.name }}</td>
            <td class="px-5 py-4">
              <InputNumber
                :model-value="record.hits"
                :min="0"
                :show-buttons="false"
                :use-grouping="false"
                class="w-24"
                fluid
                data-test="hits-input"
                @update:model-value="setCount(record.id, 'hits', $event)"
              />
            </td>
            <td class="px-5 py-4">
              <InputNumber
                :model-value="record.casts"
                :min="0"
                :show-buttons="false"
                :use-grouping="false"
                class="w-24"
                fluid
                data-test="casts-input"
                @update:model-value="setCount(record.id, 'casts', $event)"
              />
            </td>
            <td class="px-5 py-4">
              <span class="flex items-center gap-2 tabular-nums">
                <span class="size-2 rounded-full" :class="rateDot(record)"></span>
                {{ hitRate(record) }}
              </span>
            </td>
            <td class="px-5 py-4">
              <div
                class="flex items-center justify-end gap-2 opacity-60 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
              >
                <Button
                  label="命中"
                  size="small"
                  severity="success"
                  @click="recordHit(record.id)"
                />
                <Button
                  label="未命中"
                  size="small"
                  severity="warn"
                  @click="recordMiss(record.id)"
                />
                <Button
                  size="small"
                  severity="danger"
                  text
                  rounded
                  aria-label="删除"
                  @click="removeRecord(record.id)"
                >
                  <template #icon><Trash :size="16" /></template>
                </Button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </section>

    <section v-else class="animate-fade-in mt-10 flex flex-col items-center py-10 text-center [animation-delay:150ms]">
      <img :src="pokeballEmpty" alt="" class="w-30 opacity-80" />
      <p class="mt-4 font-medium">还没有任何技能记录</p>
      <p class="mt-1 text-sm text-pk-muted">在上方选一个技能，开始统计第一次命中吧。</p>
    </section>

    <section
      class="animate-rise mt-6 overflow-hidden rounded-xl border border-pk-line bg-white shadow-sm [animation-delay:120ms]"
      data-test="status-section"
    >
      <header class="flex items-center justify-between border-b border-pk-line px-5 py-3">
        <h3 class="text-sm font-semibold text-pk-ink">
          异常状态
          <span class="ml-1 text-xs font-normal tabular-nums text-pk-muted/80">
            合计 {{ summary.statusTotal }} 次
          </span>
        </h3>
        <Button
          label="清零"
          size="small"
          text
          severity="danger"
          :disabled="statusesAllZero"
          data-test="clear-status-btn"
          @click="askClear('statuses', $event)"
        />
      </header>
      <ul>
        <li
          v-for="ailment in AILMENTS"
          :key="ailment.key"
          class="flex items-center gap-3 border-b border-pk-line/70 px-5 py-3 last:border-0"
          :data-test="`status-row-${ailment.key}`"
        >
          <span class="size-2.5 shrink-0 rounded-full" :class="ailment.dot" aria-hidden="true"></span>
          <span
            class="shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium"
            :class="ailment.chip"
            >{{ ailment.label }}</span>
          <InputNumber
            :model-value="statusCounts[ailment.key]"
            :min="0"
            :show-buttons="false"
            :use-grouping="false"
            class="w-24"
            fluid
            :data-test="`status-input-${ailment.key}`"
            :aria-label="`${ailment.label}次数`"
            @update:model-value="setStatusCount(ailment.key, $event)"
          />
          <Button
            label=""
            size="small"
            rounded
            variant="outlined"
            severity="secondary"
            :aria-label="`${ailment.label}加一次`"
            :data-test="`bump-${ailment.key}`"
            @click="bumpStatus(ailment.key)"
          >
            <template #icon><Plus :size="14" /></template>
          </Button>
        </li>
      </ul>
    </section>

    <Dialog v-model:visible="summaryVisible" header="运气总结" :modal="true" class="w-[min(92vw,26rem)]">
      <div class="flex flex-col gap-4 text-sm">
        <div class="rounded-lg bg-pk-surface/70 px-4 py-3">
          <p class="text-xs font-medium tracking-wide text-pk-muted">技能</p>
          <p class="mt-1 tabular-nums">
            施放 {{ summary.totalCasts }} 次 · 命中 {{ summary.totalHits }} 次 · 总体命中率
            <b>{{ summary.rateText }}</b>
          </p>
        </div>
        <div class="rounded-lg bg-pk-surface/70 px-4 py-3">
          <p class="text-xs font-medium tracking-wide text-pk-muted">异常状态（合计 {{ summary.statusTotal }} 次）</p>
          <ul class="mt-2 flex flex-col gap-1.5">
            <li
              v-for="ailment in AILMENTS"
              :key="ailment.key"
              class="flex items-center gap-2"
              :class="statusCounts[ailment.key] === 0 ? 'opacity-40' : ''"
            >
              <span class="size-2 rounded-full" :class="ailment.dot" aria-hidden="true"></span>
              <span>{{ ailment.label }}</span>
              <span class="ml-auto tabular-nums">{{ statusCounts[ailment.key] }} 次</span>
            </li>
          </ul>
        </div>
        <p
          v-if="summary.verdict"
          class="rounded-lg border border-pk-line px-4 py-3 text-sm"
          data-test="verdict"
        >
          <b>{{ summary.verdict.label }}</b> · {{ summary.verdict.line }}
        </p>
        <p v-else class="text-sm text-pk-muted" data-test="verdict">还没有施放次数，暂无结论。</p>
      </div>
    </Dialog>

    <ConfirmPopup />
  </div>
</template>

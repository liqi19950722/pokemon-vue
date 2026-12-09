<script setup lang="ts">
import { onMounted, ref } from 'vue'

import Button from 'primevue/button'
import Dialog from 'primevue/dialog'

import pokeballEmpty from '@/assets/images/pokeball-empty.png'
import SyncProgress from '@/components/speed/SyncProgress.vue'
import { countBoxEntries } from '@/db/box'
import { useSyncStore } from '@/stores/sync'

const store = useSyncStore()
const confirmClear = ref(false)
const boxCount = ref(0)

const syncedAtText = ref('尚未同步')
function refreshSyncedAt(): void {
  syncedAtText.value =
    store.lastSyncAt === null
      ? '尚未同步'
      : new Date(store.lastSyncAt).toLocaleString('zh-CN', { hour12: false })
}

onMounted(async () => {
  await store.refreshStats().catch(() => {})
  boxCount.value = await countBoxEntries().catch(() => 0)
  refreshSyncedAt()
})

async function start(force: boolean): Promise<void> {
  await store.start(force)
  refreshSyncedAt()
}

async function clearData(): Promise<void> {
  await store.clearData()
  refreshSyncedAt()
  confirmClear.value = false
}

const statCards = () => [
  { label: '宝可梦', value: store.rowStats.pokemon },
  { label: '图鉴物种', value: store.rowStats.species },
  { label: '招式', value: store.rowStats.moves },
  { label: '道具', value: store.rowStats.items },
]
</script>

<template>
  <div>
    <section class="animate-fade-in rounded-2xl border border-pk-line bg-white px-8 py-8">
      <h2 class="text-2xl font-bold tracking-tight">数据同步</h2>
      <p class="mt-2 max-w-xl text-sm leading-relaxed text-pk-muted">
        从 PokeAPI 拉取全量图鉴建立本地数据库（含招式/道具中文明细），约需 4–6 分钟。完成后断网也能秒开速度线、
        图鉴、伤害计算器与道具页；数据基本只增不改，30 天内重复点击会直接使用本地缓存。
      </p>

      <div class="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4" data-test="sync-stats">
        <div
          v-for="card in statCards()"
          :key="card.label"
          class="rounded-xl border border-pk-line bg-pk-surface px-4 py-3"
        >
          <p class="text-xs text-pk-muted">{{ card.label }}</p>
          <p class="mt-1 text-xl font-semibold tabular-nums">{{ card.value }}</p>
        </div>
      </div>
      <p class="mt-3 text-xs text-pk-muted">最近同步成功：{{ syncedAtText }}</p>

      <div v-if="store.status === 'syncing'" data-test="sync-progress-wrap">
        <SyncProgress :progress="store.progress" @abort="store.abort()" />
      </div>

      <section
        v-else-if="store.status === 'error'"
        class="animate-fade-in mt-6 rounded-xl border border-pk-line bg-pk-red/5 p-6"
        data-test="sync-error"
      >
        <p class="font-medium text-pk-red-deep">同步失败</p>
        <p class="mt-1 text-sm text-pk-muted">{{ store.errorMessage }}</p>
        <p class="mt-1 text-xs text-pk-muted">已成功的部分都已落盘，重试只会补拉缺失的数据。</p>
        <Button label="重试" icon="pi pi-refresh" class="mt-4" @click="start(false)" />
      </section>

      <div v-else class="mt-6 flex flex-wrap items-center gap-2">
        <Button
          v-if="store.hasData"
          label="强制重新同步"
          icon="pi pi-refresh"
          data-test="sync-force"
          @click="start(true)"
        />
        <!-- 老库缺 v7 性格字典：非 force 走增量，只补 dicts+差集，不重抓全量明细 -->
        <Button
          v-if="store.hasData && store.rowStats.nature === 0"
          label="补拉性格数据"
          icon="pi pi-download"
          severity="secondary"
          data-test="sync-topup"
          @click="start(false)"
        />
        <Button
          v-if="!store.hasData"
          label="开始同步"
          icon="pi pi-download"
          data-test="sync-start"
          @click="start(false)"
        />
        <Button
          v-if="store.hasData"
          label="清除本地数据"
          text
          severity="danger"
          data-test="sync-clear"
          @click="confirmClear = true"
        />
      </div>
    </section>

    <p v-if="!store.hasData && store.status !== 'syncing'" class="mt-6 flex flex-col items-center text-center">
      <img :src="pokeballEmpty" alt="" class="w-24 opacity-70" />
    </p>

    <Dialog
      v-model:visible="confirmClear"
      modal
      header="确认清除本地数据？"
      :style="{ width: '28rem' }"
      data-test="clear-dialog"
    >
      <p class="text-sm text-pk-muted">
        将删除本机已同步的全部宝可梦数据（约 {{ store.rowStats.pokemon }} 条），需重新同步后才能查看速度线。
        <span v-if="boxCount > 0" data-test="clear-box-note"
          >同时清空宝可梦盒子内的 {{ boxCount }} 只。</span
        >
      </p>
      <div class="mt-5 flex justify-end gap-2">
        <Button label="取消" text severity="secondary" @click="confirmClear = false" />
        <Button label="确认清除" severity="danger" data-test="clear-confirm" @click="clearData()" />
      </div>
    </Dialog>
  </div>
</template>

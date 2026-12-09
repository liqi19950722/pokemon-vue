import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'

// 与 speedline.store.spec 同一套路：mock 同步编排，落库/读表走 fake-indexeddb。
// SyncView.spec 断言的是同步页的装配与交互，护栏细节由 sync.spec.ts 负责。
vi.mock('@/lib/pokeapi/sync', () => ({
  ensurePokemonSync: vi.fn<(opts?: SyncOptions) => Promise<SyncReport>>(),
  abortSync: vi.fn<() => void>(),
  SyncIncompleteError: class extends Error {
    constructor(message: string, readonly failedIds: number[]) {
      super(message)
      this.name = 'SyncIncompleteError'
    }
  },
}))

import type { SyncOptions, SyncProgress, SyncReport } from '@/lib/pokeapi/sync'
import { abortSync, ensurePokemonSync } from '@/lib/pokeapi/sync'
import { db } from '@/db/schema'
import SyncView from '@/views/SyncView.vue'
import { useSyncStore } from '@/stores/sync'
import {
  fromCacheReport,
  markSpeedSynced,
  seedSpeedDb,
  syncedReport,
  T0,
} from './fixtures/speedSeed'

// Dialog 走 Teleport + 遮罩动画，jsdom 里只关心「确认前不删库」这条链路，stub 掉。
// RouterLink stub 成裸 <a>，href 断言更直接。
const mountView = () => {
  const pinia = createPinia()
  setActivePinia(pinia)
  const wrapper = mount(SyncView, {
    global: {
      plugins: [PrimeVue, pinia],
      stubs: {
        Dialog: {
          props: ['visible'],
          emits: ['update:visible'],
          template: '<div v-if="visible" class="dialog-stub"><slot /></div>',
        },
        RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
      },
    },
  })
  return { wrapper, store: useSyncStore(pinia) }
}

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  vi.mocked(ensurePokemonSync).mockReset().mockResolvedValue(fromCacheReport)
  vi.mocked(abortSync).mockReset()
})

describe('SyncView', () => {
  it('空库 idle：显示「尚未同步」与「开始同步」，不给清除入口', async () => {
    const { wrapper } = mountView()
    await flushPromises()

    expect(wrapper.text()).toContain('最近同步成功：尚未同步')
    expect(wrapper.find('[data-test="sync-start"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="sync-force"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="sync-clear"]').exists()).toBe(false)
  })

  it('有存量：统计各表行数，给「强制重新同步」/「清除本地数据」', async () => {
    await seedSpeedDb()
    await markSpeedSynced(T0)
    const { wrapper } = mountView()
    // refreshStats 里是真实 Dexie 读（fake-indexeddb 走宏任务）
    await vi.waitFor(() =>
      expect(wrapper.get('[data-test="sync-stats"]').text()).toContain('5'),
    )

    expect(wrapper.find('[data-test="sync-force"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="sync-clear"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="sync-start"]').exists()).toBe(false)
    // 老库无性格：提供非 force 的补拉入口
    expect(wrapper.find('[data-test="sync-topup"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('尚未同步')

    // 性格已就位：补拉入口退场
    await db.natures.put({
      id: 1,
      identifier: 'hardy',
      nameZh: '勤奋',
      increasedStat: null,
      decreasedStat: null,
      syncedAt: T0,
    })
    await useSyncStore().refreshStats()
    await flushPromises()
    expect(wrapper.find('[data-test="sync-topup"]').exists()).toBe(false)
  })

  it('开始同步：syncing 渲染进度卡并中止直通 abortSync；成功后 done 落回存量视图', async () => {
    let release: () => void = () => {}
    let onProgress = null as ((p: SyncProgress) => void) | null
    vi.mocked(ensurePokemonSync).mockImplementation((opts) => {
      onProgress = opts?.onProgress ?? null
      return new Promise((resolve) => {
        release = () => {
          // 先落库再 resolve：done 出现时 stats 必然已能读到种子行
          void (async () => {
            await seedSpeedDb()
            await markSpeedSynced()
            resolve(syncedReport)
          })()
        }
      })
    })
    const { wrapper } = mountView()
    await flushPromises()

    await wrapper.get('[data-test="sync-start"]').trigger('click')
    await vi.waitFor(() =>
      expect(wrapper.find('[data-test="sync-progress-wrap"]').exists()).toBe(true),
    )
    expect(wrapper.text()).toContain('准备同步…')

    onProgress?.({ phase: 'pokemon', done: 420, total: 1351, startedAt: T0 })
    await flushPromises()
    expect(wrapper.text()).toContain('建立离线数据库：宝可梦 420/1351')

    const abortBtn = wrapper.findAll('button').find((b) => b.text().includes('稍后再说'))
    expect(abortBtn, '找不到中止按钮').toBeDefined()
    await abortBtn?.trigger('click')
    expect(abortSync).toHaveBeenCalledTimes(1)

    release()
    await vi.waitFor(() =>
      expect(wrapper.find('[data-test="sync-force"]').exists()).toBe(true),
    )
    expect(wrapper.find('[data-test="sync-progress-wrap"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="sync-stats"]').text()).toContain('5')
  })

  it('同步失败：错误卡显示文案，重试走差集续跑（非 force）', async () => {
    vi.mocked(ensurePokemonSync).mockRejectedValueOnce(
      new Error('上游宝可梦列表为空（响应可能被拦截）'),
    )
    const { wrapper } = mountView()
    await flushPromises()
    await wrapper.get('[data-test="sync-start"]').trigger('click')

    await vi.waitFor(() => expect(wrapper.find('[data-test="sync-error"]').exists()).toBe(true))
    expect(wrapper.text()).toContain('同步失败')
    expect(wrapper.text()).toContain('响应可能被拦截')

    vi.mocked(ensurePokemonSync).mockImplementation(async () => {
      await seedSpeedDb()
      await markSpeedSynced()
      return syncedReport
    })
    const retry = wrapper.findAll('button').find((b) => b.text() === '重试')
    expect(retry, '找不到重试按钮').toBeDefined()
    await retry?.trigger('click')
    await vi.waitFor(() =>
      expect(wrapper.get('[data-test="sync-stats"]').text()).toContain('5'),
    )
    expect(wrapper.find('[data-test="sync-error"]').exists()).toBe(false)
    expect(vi.mocked(ensurePokemonSync).mock.calls[1]?.[0]).not.toMatchObject({ force: true })
  })

  it('清除本地数据要二次确认：确认前不删库，确认后整库归零回到 idle', async () => {
    await seedSpeedDb()
    await markSpeedSynced(T0)
    const { wrapper, store } = mountView()
    await vi.waitFor(() => expect(store.hasData).toBe(true))

    await wrapper.get('[data-test="sync-clear"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('.dialog-stub').exists()).toBe(true)
    // 只是打开确认框，什么都没删
    expect(await db.pokemon.count()).toBe(5)

    await wrapper.get('[data-test="clear-confirm"]').trigger('click')
    await vi.waitFor(() => expect(store.hasData).toBe(false))
    expect(await db.pokemon.count()).toBe(0)
    expect(await db.meta.count()).toBe(0)
    expect(wrapper.text()).toContain('最近同步成功：尚未同步')
    expect(wrapper.find('[data-test="sync-start"]').exists()).toBe(true)
  })
})

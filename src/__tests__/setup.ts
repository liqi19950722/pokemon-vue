import { afterEach, beforeAll, vi } from 'vitest'
import 'fake-indexeddb/auto'

import { db } from '@/db/schema'

// jsdom 30 没有实现 window.matchMedia，而 PrimeVue 5 的 Select 在 mounted 里会调用全局
// matchMedia 绑定横竖屏监听，缺失会让整棵组件树挂载即抛错。仅补齐监听器契约，不改变断言。
// 注意：PrimeVue 调用的是全局 matchMedia 而非 window.matchMedia，因此必须用 vi.stubGlobal。
// 所有挂载 PrimeVue 弹层类组件的 spec 共享本 setup（见 vitest.config.ts 的 setupFiles）。
beforeAll(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }))

  // PrimeVue 5 Popover 在 onEnter 里无条件 new ResizeObserver 盯锚点（popover/Popover.vue:267），
  // jsdom 没实现 → 挂载即抛。这里只补契约，不做任何回调派发：面板定位不依赖它。
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  )
})

// 每个用例从空库开始：Dexie 实例是模块级单例，跨用例残留会让「首同步」用例
// 走到增量/续跑分支，断言就失去了意义。用 clear 而非 delete——delete 会关闭
// 连接，后续用例的 db 操作会抛 DatabaseClosedError。
afterEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

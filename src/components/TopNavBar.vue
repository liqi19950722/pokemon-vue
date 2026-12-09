<script setup lang="ts">
import { ref } from 'vue'
import { useRoute } from 'vue-router'

interface NavGroup {
  title: string
  /** 栏目名链接的落地页：点击未展开栏目 = 导航 = 自然展开 */
  home: string
  /** 路由前缀命中即视为选中本栏目 */
  prefixes: string[]
  links: { to: string; label: string }[]
}

const groups: NavGroup[] = [
  {
    title: '全国图鉴',
    home: '/pokedex',
    prefixes: ['/speed-line', '/pokedex'],
    links: [
      { to: '/speed-line', label: '速度线' },
      { to: '/pokedex', label: '图鉴' },
    ],
  },
  {
    title: '宝可梦冠军',
    home: '/champions/pokedex',
    prefixes: ['/champions'],
    links: [
      { to: '/champions/speed-line', label: '速度线' },
      { to: '/champions/pokedex', label: '图鉴' },
      { to: '/champions/items', label: '道具列表' },
      { to: '/champions/box', label: '宝可梦盒子' },
      { to: '/champions/damage-calc', label: '伤害计算' },
    ],
  },
]

const route = useRoute()
const hoverTitle = ref<string | null>(null)

/** 选中判定：/pokedex/:id?mode=champions 归冠军栏目，其余按前缀 */
function groupActive(group: NavGroup): boolean {
  const path = route.path
  if (path.startsWith('/pokedex/') && route.query.mode === 'champions') {
    return group.title === '宝可梦冠军'
  }
  return group.prefixes.some((p) => path === p || path.startsWith(`${p}/`))
}

function groupExpanded(group: NavGroup): boolean {
  return groupActive(group) || hoverTitle.value === group.title
}
</script>

<template>
  <header class="sticky top-0 z-20 border-b border-pk-line/80 bg-white/85 backdrop-blur">
    <nav class="mx-auto flex h-16 max-w-5xl items-center justify-between gap-2 px-4 sm:px-6">
      <RouterLink to="/skill-stats" class="flex shrink-0 items-center gap-2.5">
        <span class="pokeball-mark size-7 rounded-full" aria-hidden="true"></span>
        <span class="hidden text-[15px] font-bold tracking-tight sm:inline">
          宝可梦<span class="text-pk-red">助手</span>
        </span>
      </RouterLink>

      <div class="flex items-center gap-1 overflow-x-auto">
        <RouterLink
          to="/skill-stats"
          class="rounded-lg px-3 py-2 text-sm font-medium text-pk-muted transition-colors hover:bg-pk-surface hover:text-pk-ink"
          active-class="!text-pk-red hover:!text-pk-red"
        >
          <template #default="{ isActive }">
            <span :class="isActive ? 'border-b-2 border-pk-red pb-0.5' : ''">运气台账</span>
          </template>
        </RouterLink>

        <div
          v-for="group in groups"
          :key="group.title"
          class="ml-1 flex items-center gap-1 border-l border-pk-line/70 pl-3"
          data-test="nav-group"
          :aria-label="`${group.title} 栏目`"
          @mouseenter="hoverTitle = group.title"
          @mouseleave="hoverTitle = null"
        >
          <RouterLink
            :to="group.home"
            class="whitespace-nowrap rounded-lg px-2 py-2 text-[13px] font-semibold text-pk-muted transition-colors hover:bg-pk-surface hover:text-pk-ink"
            :class="groupActive(group) ? 'text-pk-ink' : ''"
            :aria-current="groupActive(group) ? 'true' : undefined"
            :data-test="`nav-group-title-${group.title}`"
          >
            {{ group.title }}
          </RouterLink>
          <template v-if="groupExpanded(group)">
            <RouterLink
              v-for="link in group.links"
              :key="link.to"
              :to="link.to"
              class="whitespace-nowrap rounded-lg px-2.5 py-2 text-sm font-medium text-pk-muted transition-colors hover:bg-pk-surface hover:text-pk-ink"
              active-class="!text-pk-red hover:!text-pk-red"
              data-test="nav-group-links"
            >
              <template #default="{ isActive }">
                <span :class="isActive ? 'border-b-2 border-pk-red pb-0.5' : ''">{{ link.label }}</span>
              </template>
            </RouterLink>
          </template>
        </div>

        <RouterLink
          to="/sync"
          class="ml-1 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium text-pk-muted transition-colors hover:bg-pk-surface hover:text-pk-ink"
          active-class="!text-pk-red hover:!text-pk-red"
        >
          <template #default="{ isActive }">
            <span :class="isActive ? 'border-b-2 border-pk-red pb-0.5' : ''">数据同步</span>
          </template>
        </RouterLink>
      </div>
    </nav>
  </header>
</template>

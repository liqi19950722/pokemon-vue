import { createRouter, createWebHistory } from 'vue-router'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      redirect: '/skill-stats',
    },
    {
      path: '/skill-stats',
      name: 'skill-stats',
      component: () => import('@/views/national/SkillStatsView.vue'),
    },
    {
      path: '/speed-line',
      name: 'speed-line',
      component: () => import('@/views/national/SpeedLineView.vue'),
    },
    {
      path: '/pokedex',
      name: 'pokedex',
      component: () => import('@/views/national/PokedexView.vue'),
    },
    {
      path: '/pokedex/:id',
      name: 'pokedex-detail',
      component: () => import('@/views/national/PokedexDetailView.vue'),
      props: (route) => ({
        pokemonId: Number(route.params.id),
        mode: route.query.mode === 'champions' ? ('champions' as const) : ('national' as const),
      }),
    },
    {
      path: '/champions/speed-line',
      name: 'champions-speed-line',
      component: () => import('@/views/champions/ChampionsSpeedLineView.vue'),
    },
    {
      path: '/champions/pokedex',
      name: 'champions-pokedex',
      component: () => import('@/views/champions/ChampionsPokedexView.vue'),
    },
    {
      path: '/champions/items',
      name: 'champions-items',
      component: () => import('@/views/champions/ChampionsItemListView.vue'),
    },
    {
      path: '/champions/box',
      name: 'champions-box',
      component: () => import('@/views/champions/ChampionsBoxView.vue'),
    },
    {
      path: '/champions/damage-calc',
      name: 'champions-damage-calc',
      component: () => import('@/views/champions/ChampionsDamageCalcView.vue'),
    },
    {
      path: '/sync',
      name: 'sync',
      component: () => import('@/views/SyncView.vue'),
    },
  ],
})

export default router

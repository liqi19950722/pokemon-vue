import { createApp } from 'vue'
import { createPinia } from 'pinia'

import PrimeVue from 'primevue/config'
import Aura from '@primeuix/themes/aura'
import Tooltip from 'primevue/tooltip'
import ConfirmationService from 'primevue/confirmationservice'
import ToastService from 'primevue/toastservice'

import App from './App.vue'
import router from './router'
import { ensureChampionsSeed } from './db/queries'
import { auditFormCoverage } from './lib/pokedex/audit'
import './assets/main.css'

const redPrimary = Object.fromEntries(
  [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((n) => [n, `{red.${n}}`]),
)

const app = createApp(App)

// 冠军赛制种子：幂等补种，失败不阻塞渲染（页面各自兜底引导）
void ensureChampionsSeed().catch(() => undefined)

app.directive('tooltip', Tooltip)

app.use(createPinia())
app.use(ConfirmationService)
app.use(ToastService)
app.use(router)
app.use(PrimeVue, {
  theme: {
    preset: {
      ...Aura,
      semantic: {
        ...Aura.semantic,
        primary: { ...Aura.semantic?.primary, ...redPrimary },
      },
    },
  },
  license: import.meta.env.VITE_PRIMEVUE_LICENSE_KEY,
})

app.mount('#app')

if (import.meta.env.DEV) {
  // 形态审计核对表：浏览器 console 执行 await window.__auditForms()
  ;(window as unknown as Record<string, unknown>).__auditForms = auditFormCoverage
}

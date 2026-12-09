<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import bannerImg from '@/assets/images/banner.png'
import SpeedLineView from '@/views/national/SpeedLineView.vue'
import { getChampionsRules } from '@/db/queries'
import type { ChampionsRuleRow } from '@/db/schema'
import ChampionsRuleSelect from './ChampionsRuleSelect.vue'

const route = useRoute()
const router = useRouter()

const rules = ref<ChampionsRuleRow[]>([])
const ruleCode = ref('')

// ?rule= 可分享；非法/缺省回落最新规则（列表按 validFrom 升序，末位即最新）
function resolveCode(queryCode: unknown): string {
  const hit = rules.value.find((r) => r.code === queryCode)
  if (hit) return hit.code
  return rules.value[rules.value.length - 1]?.code ?? ''
}

onMounted(async () => {
  try {
    rules.value = await getChampionsRules()
  } catch {
    rules.value = []
  }
  ruleCode.value = resolveCode(route.query.rule)
  if (ruleCode.value) void router.replace({ query: { rule: ruleCode.value } })
})

watch(ruleCode, (code) => {
  if (code && code !== route.query.rule) void router.replace({ query: { rule: code } })
})

const selectedRule = ref<ChampionsRuleRow | undefined>(undefined)
watch(
  [ruleCode, rules],
  () => {
    selectedRule.value = rules.value.find((r) => r.code === ruleCode.value)
  },
  { immediate: true },
)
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
        <h2 class="text-3xl font-bold tracking-tight">
          宝可梦冠军<span class="text-pk-red">速度线</span>
        </h2>
        <p class="mt-2 max-w-md text-sm leading-relaxed text-pk-muted">
          按赛制名单收敛的速度线，含超级进化形态；规则可切换，交互与全国速度线一致。
        </p>
        <ChampionsRuleSelect
          v-if="rules.length > 0"
          v-model="ruleCode"
          :rules="rules"
          class="mt-4"
        />
      </div>
    </section>

    <!-- 规则解析完成再挂列表，避免先铺全量再收敛的闪动 -->
    <SpeedLineView v-if="selectedRule" :rule-allowed-ids="selectedRule.pokemonIds" />
  </div>
</template>

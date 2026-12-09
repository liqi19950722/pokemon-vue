<script setup lang="ts">
import Toast from 'primevue/toast'

import TopNavBar from './components/TopNavBar.vue'
</script>

<template>
  <div class="min-h-screen bg-pk-surface text-pk-ink antialiased">
    <TopNavBar />
    <main class="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <RouterView />
    </main>
    <Toast />
  </div>
</template>

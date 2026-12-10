<template>
  <router-view />
</template>

<script setup>
import { useQuasar } from 'quasar'
import { useLocalStorage } from '@vueuse/core'
import { watchEffect } from 'vue'

defineOptions({ name: 'App' })

/** Light, dark, or the system's choice, remembered on this device. */
const $q = useQuasar()
const theme = useLocalStorage('admin:theme', /** @type {'auto' | 'light' | 'dark'} */ ('auto'))
watchEffect(() => $q.dark.set(theme.value === 'auto' ? 'auto' : theme.value === 'dark'))
</script>

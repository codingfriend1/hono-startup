<template>
  <div v-if="error" class="error surface row items-start no-wrap q-pa-md q-gutter-sm" role="alert">
    <q-icon :name="failureIcon" size="20px" color="negative" class="q-mt-xs" />
    <div class="col">
      <div>{{ error.message }}</div>
      <div v-if="error.requestId" class="muted small q-mt-xs">
        Request ID
        <button class="link" type="button" title="Copy" @click="copy(error.requestId)">
          {{ error.requestId }}
        </button>
      </div>
    </div>
    <q-btn v-if="retry" flat dense color="primary" label="Try again" @click="retry" />
  </div>
</template>

<script setup>
import { useClipboard } from '@vueuse/core'
import { Notify } from 'quasar'
import { failureIcon } from '../lib/icons.js'

defineProps({
  error: {
    type: /** @type {import('vue').PropType<{ message: string, requestId?: string | null } | null>} */ (
      Object
    ),
    default: null,
  },
  retry: {
    type: /** @type {import('vue').PropType<(() => unknown) | null>} */ (Function),
    default: null,
  },
})

const clipboard = useClipboard()
/** @param {string} text */
async function copy(text) {
  await clipboard.copy(text)
  Notify.create({ message: 'Request ID copied', timeout: 1500 })
}
</script>

<style scoped>
.error {
  border-color: color-mix(in srgb, var(--q-negative) 35%, var(--line));
}
.link {
  font: inherit;
  color: inherit;
  text-decoration: underline dotted;
  background: none;
  border: 0;
  padding: 0;
  cursor: pointer;
}
</style>

<template>
  <time :datetime="value ?? undefined" :title="fullDateTime(value)">{{ text }}</time>
</template>

<script setup>
import { computed } from 'vue'
import { useIntervalFn, useNow } from '@vueuse/core'
import { dateTime, fullDateTime, timeAgo } from '../lib/format.js'

const props = defineProps({
  /** An ISO date and time. */
  value: { type: /** @type {import('vue').PropType<string | null>} */ (String), default: null },
  /** Show the date and time instead of "5 min. ago". */
  exact: { type: Boolean, default: false },
})

// Ticks once a minute, so "just now" becomes "1 min. ago" without a reload.
const now = useNow({ scheduler: (tick) => useIntervalFn(tick, 60_000) })
const text = computed(() => {
  void now.value
  return props.exact ? dateTime(props.value) : timeAgo(props.value)
})
</script>

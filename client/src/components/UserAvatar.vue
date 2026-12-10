<template>
  <span class="avatar" :style="{ '--size': `${size}px`, '--hue': hue }" aria-hidden="true">
    {{ initials }}
  </span>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  name: { type: String, default: '' },
  email: { type: String, required: true },
  size: { type: Number, default: 32 },
})

const initials = computed(() => {
  const words = (props.name || props.email.split('@')[0]).split(/[\s._-]+/).filter(Boolean)
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || '?'
})

/** A steady hue per person, so the same person always looks the same. */
const hue = computed(() => {
  let hash = 0
  for (const char of props.email) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return hash % 360
})
</script>

<style scoped>
.avatar {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: var(--size);
  height: var(--size);
  border-radius: 50%;
  font-size: calc(var(--size) * 0.38);
  font-weight: 650;
  color: hsl(var(--hue) 45% 28%);
  background: hsl(var(--hue) 45% 90%);
}
:global(.body--dark) .avatar {
  color: hsl(var(--hue) 50% 82%);
  background: hsl(var(--hue) 30% 22%);
}
</style>

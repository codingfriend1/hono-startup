<template>
  <q-btn-dropdown
    outline
    no-caps
    dense
    class="filter q-px-sm"
    :class="{ 'filter--on': model }"
    :label="model ? `${label}: ${current}` : label"
    content-class="filter__menu"
  >
    <q-list dense style="min-width: 180px">
      <q-item v-close-popup clickable :active="!model" @click="model = null">
        <q-item-section>Any {{ label.toLowerCase() }}</q-item-section>
      </q-item>
      <q-item
        v-for="option in options"
        :key="option.value"
        v-close-popup
        clickable
        :active="model === option.value"
        @click="model = option.value"
      >
        <q-item-section>{{ option.label }}</q-item-section>
      </q-item>
    </q-list>
  </q-btn-dropdown>
</template>

<script setup>
import { computed } from 'vue'

const model = defineModel({ type: [String, null], default: null })
const props = defineProps({
  label: { type: String, required: true },
  options: {
    type: /** @type {import('vue').PropType<{ label: string, value: string }[]>} */ (Array),
    required: true,
  },
})
const current = computed(() => props.options.find((option) => option.value === model.value)?.label)
</script>

<style scoped>
.filter {
  min-height: 40px;
  color: var(--ink);
}
.filter:before {
  border-color: var(--line);
}
.filter--on {
  color: var(--q-primary);
  background: color-mix(in srgb, var(--q-primary) 8%, transparent);
}
</style>

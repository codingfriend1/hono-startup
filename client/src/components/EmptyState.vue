<template>
  <div class="empty column items-center text-center q-pa-xl">
    <q-icon v-if="icon" :name="icon" size="36px" class="muted q-mb-sm" />
    <div class="section-title">{{ title }}</div>
    <p v-if="body" class="muted q-mt-xs q-mb-none">{{ body }}</p>
    <div v-if="$slots.default" class="q-mt-md"><slot /></div>
  </div>
</template>

<script setup>
defineProps({
  title: { type: String, required: true },
  body: { type: String, default: '' },
  icon: { type: String, default: '' },
})
</script>

<style scoped>
.empty p {
  max-width: 44ch;
}
</style>

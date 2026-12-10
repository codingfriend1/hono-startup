<template>
  <span class="badges">
    <span v-if="role" class="badge badge--admin">{{ roleLabel(role) }}</span>
    <span v-if="user.banned" class="badge badge--banned" :title="banTitle">
      {{ user.banExpires ? `Banned until ${dateTime(user.banExpires)}` : 'Banned' }}
    </span>
    <span v-if="!user.emailSignInEnabled" class="badge" title="Email codes and links can't sign in">
      Passkey only
    </span>
  </span>
</template>

<script setup>
import { computed } from 'vue'
import { dateTime } from '../lib/format.js'
import { roleLabel, staffRole } from '../lib/roles.js'

const props = defineProps({
  user: {
    type: /** @type {import('vue').PropType<import('../stores/users.js').UserSummary>} */ (Object),
    required: true,
  },
})

const role = computed(() => staffRole(props.user.role))
const banTitle = computed(() => props.user.banReason ?? 'No reason given')
</script>

<style scoped>
.badges {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
}
.badge {
  display: inline-block;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 0.786rem;
  font-weight: 600;
  line-height: 1.6;
  white-space: nowrap;
  color: var(--muted);
  background: var(--hover);
}
.badge--admin {
  color: var(--q-primary);
  background: color-mix(in srgb, var(--q-primary) 12%, transparent);
}
.badge--banned {
  color: var(--q-negative);
  background: color-mix(in srgb, var(--q-negative) 12%, transparent);
}
</style>

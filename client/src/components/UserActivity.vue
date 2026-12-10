<template>
  <section class="activity">
    <div class="row items-center justify-between">
      <h3 class="section-title">Activity</h3>
      <router-link :to="{ name: 'audit', query: { userId } }" class="small"
        >Open in the audit log</router-link
      >
    </div>
    <p class="muted small q-mt-xs q-mb-sm">
      What they did, what admins changed on their account, and sign-in attempts on their email,
      including failed ones.
    </p>
    <q-tabs
      v-model="kind"
      dense
      no-caps
      inline-label
      align="left"
      active-color="primary"
      indicator-color="primary"
      class="tabs"
    >
      <q-tab
        v-for="option in KINDS"
        :key="option.value"
        :name="option.value"
        :label="option.label"
      />
    </q-tabs>

    <ErrorBanner :error="error" :retry="load" class="q-mt-sm" />
    <div v-if="loading && !entries.length" class="q-mt-md q-gutter-y-sm">
      <q-skeleton v-for="n in 4" :key="n" type="text" height="32px" />
    </div>
    <AuditTrail v-else-if="entries.length" :entries="entries" class="q-mt-xs" />
    <p v-else-if="!error" class="muted small q-mt-md q-mb-none">{{ empty }}</p>
    <q-btn
      v-if="nextCursor"
      flat
      dense
      no-caps
      color="primary"
      class="q-mt-sm"
      label="Show older"
      :loading="loading"
      @click="load({ more: true })"
    />
  </section>
</template>

<script setup>
import { computed, shallowRef, watch } from 'vue'
import { api, request } from '../lib/api.js'
import AuditTrail from './AuditTrail.vue'
import ErrorBanner from './ErrorBanner.vue'

const props = defineProps({
  userId: { type: String, required: true },
})

/** The questions an auditor asks about one person. */
const KINDS = [
  { label: 'All', value: 'all', query: { exclude: 'GET /api/admin' } },
  { label: 'Sign-ins', value: 'sign-ins', query: { action: 'auth /sign-in' } },
  { label: 'Failed', value: 'problems', query: { outcome: 'problems' } },
  { label: 'Passkeys', value: 'passkeys', query: { action: 'auth /passkey' } },
  { label: 'By admins', value: 'admin', query: { action: 'auth /admin' } },
]

const kind = shallowRef('all')
/** @type {import('vue').ShallowRef<import('../stores/audit.js').AuditEntry[]>} */
const entries = shallowRef([])
/** @type {import('vue').ShallowRef<string | null>} */
const nextCursor = shallowRef(null)
const loading = shallowRef(false)
/** @type {import('vue').ShallowRef<import('../lib/api.js').ApiError | null>} */
const error = shallowRef(null)

const empty = computed(
  () =>
    ({
      all: 'Nothing recorded yet.',
      'sign-ins': 'No sign-ins recorded.',
      problems: 'No failed or denied requests. Good.',
      passkeys: 'No passkey changes recorded.',
      admin: 'No admin has changed this account.',
    })[kind.value],
)

/** @param {Record<string, string | undefined>} query */
const page = (query) =>
  request(() =>
    api.api.admin['audit-log'].$get({
      query: /** @type {Record<string, string>} */ (
        Object.fromEntries(Object.entries(query).filter(([, value]) => value))
      ),
    }),
  )

/** @param {{ more?: boolean }} [options] */
async function load({ more = false } = {}) {
  const option = KINDS.find((item) => item.value === kind.value) ?? KINDS[0]
  const base = {
    exclude: 'GET /api/admin',
    userId: props.userId,
    limit: '15',
    cursor: more ? (nextCursor.value ?? undefined) : undefined,
  }
  loading.value = true
  error.value = null
  try {
    /** @type {import('../stores/audit.js').AuditEntry[]} */
    let items
    /** @type {string | null} */
    let cursor
    if ('outcome' in option.query) {
      // Failed and denied are two outcomes; fetch both and merge, newest first.
      const [failed, denied] = await Promise.all([
        page({ ...base, outcome: 'failure' }),
        page({ ...base, outcome: 'denied' }),
      ])
      items = /** @type {any[]} */ ([...failed.items, ...denied.items]).toSorted((a, b) =>
        b.id.localeCompare(a.id),
      )
      cursor = null
    } else {
      const result = await page({ ...base, ...option.query })
      items = /** @type {any[]} */ (result.items)
      cursor = result.nextCursor
    }
    entries.value = more ? [...entries.value, ...items] : items
    nextCursor.value = cursor
  } catch (problem) {
    error.value = /** @type {any} */ (problem)
  } finally {
    loading.value = false
  }
}

watch([() => props.userId, kind], () => load(), { immediate: true })

defineExpose({ reload: () => load() })
</script>

<style scoped>
.activity {
  --trail-bg: var(--surface);
}
.tabs {
  border-bottom: 1px solid var(--line);
}
</style>

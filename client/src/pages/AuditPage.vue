<template>
  <q-page class="page">
    <div class="page-header">
      <div>
        <h1>Audit log</h1>
        <p class="muted q-mt-xs q-mb-none">
          Sign-ins, account changes, and everything admins change, newest first. Admins viewing
          pages are under Kind.
        </p>
      </div>
      <q-btn
        outline
        no-caps
        class="neutral"
        :icon="downloadIcon"
        label="Download CSV"
        :loading="exporting"
        :disable="!audit.entries.length"
        @click="download"
      />
    </div>

    <div class="toolbar row items-center q-gutter-sm q-mb-md">
      <q-input
        v-model="text"
        dense
        outlined
        clearable
        class="toolbar__search"
        placeholder="Email, IP address, or request ID"
        aria-label="Search the audit log"
        :debounce="300"
      >
        <template #prepend><q-icon :name="searchIcon" size="18px" /></template>
      </q-input>
      <q-btn-toggle
        v-model="outcome"
        no-caps
        unelevated
        dense
        class="outcomes"
        toggle-color="primary"
        aria-label="Result"
        :options="[
          { label: 'All', value: null },
          { label: 'Success', value: 'success' },
          { label: 'Failed', value: 'failure' },
          { label: 'Denied', value: 'denied' },
        ]"
      />
      <FilterSelect v-model="action" label="Kind" :options="ACTION_GROUPS" />
      <q-btn-dropdown
        outline
        no-caps
        dense
        class="filter q-px-sm"
        :class="{ 'filter--on': from || to }"
        :label="dateLabel"
      >
        <div class="q-pa-md column q-gutter-sm" style="min-width: 260px">
          <q-input
            v-model="from"
            type="date"
            outlined
            dense
            label="From"
            stack-label
            :max="to ?? today()"
          />
          <q-input
            v-model="to"
            type="date"
            outlined
            dense
            label="Until"
            stack-label
            :min="from ?? undefined"
            :max="today()"
          />
          <div class="row q-gutter-xs">
            <q-btn
              v-for="preset in presets"
              :key="preset.label"
              v-close-popup
              flat
              dense
              no-caps
              color="primary"
              :label="preset.label"
              @click="applyPreset(preset.days)"
            />
          </div>
        </div>
      </q-btn-dropdown>
      <q-chip v-if="userId" removable color="primary" text-color="white" @remove="userId = null">
        {{ personLabel }}
      </q-chip>
      <q-btn
        v-if="filtered"
        flat
        dense
        no-caps
        color="primary"
        label="Clear filters"
        @click="clear"
      />
    </div>

    <ErrorBanner :error="error" :retry="load" class="q-mb-md" />

    <div v-if="audit.loading && !audit.entries.length" class="q-gutter-y-md q-pt-md">
      <q-skeleton v-for="n in 6" :key="n" type="text" height="36px" />
    </div>
    <AuditTrail v-else-if="audit.entries.length" :entries="audit.entries" />
    <EmptyState
      v-else-if="!error"
      class="surface"
      :icon="auditIcon"
      :title="filtered ? 'Nothing matches these filters' : 'Nothing recorded yet'"
      :body="
        filtered
          ? 'Try a wider date range, or clear the filters.'
          : 'Sign-ins and changes show up here as they happen.'
      "
    >
      <q-btn v-if="filtered" flat no-caps color="primary" label="Clear filters" @click="clear" />
    </EmptyState>

    <div ref="end" class="row justify-center q-mt-lg">
      <q-btn
        v-if="audit.nextCursor"
        flat
        no-caps
        color="primary"
        label="Show older entries"
        :loading="audit.loading"
        @click="audit.more()"
      />
      <span v-else-if="audit.entries.length" class="muted small"
        >That's everything for these filters.</span
      >
    </div>
  </q-page>
</template>

<script setup>
import { computed, shallowRef, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useQuasar, exportFile } from 'quasar'
import { useIntersectionObserver } from '@vueuse/core'
import AuditTrail from '../components/AuditTrail.vue'
import EmptyState from '../components/EmptyState.vue'
import ErrorBanner from '../components/ErrorBanner.vue'
import FilterSelect from '../components/FilterSelect.vue'
import { ACTION_GROUPS, describe } from '../lib/actions.js'
import { startOfDay, today } from '../lib/format.js'
import { auditIcon, downloadIcon, searchIcon } from '../lib/icons.js'
import { api, request } from '../lib/api.js'
import { useAuditStore } from '../stores/audit.js'

const $q = useQuasar()
const route = useRoute()
const router = useRouter()
const audit = useAuditStore()
/** @type {import('vue').ShallowRef<import('../lib/api.js').ApiError | null>} */
const error = shallowRef(null)
const exporting = shallowRef(false)

/** @param {string} key */
const param = (key) => (typeof route.query[key] === 'string' ? route.query[key] : null)

/** @param {string} key */
const queryModel = (key) =>
  computed({
    get: () => param(key),
    set: (value) => {
      const query = { ...route.query, [key]: value || undefined }
      for (const [name, item] of Object.entries(query)) if (!item) delete query[name]
      void router.replace({ query: /** @type {any} */ (query) })
    },
  })

const text = queryModel('q')
const outcome = queryModel('outcome')
const action = queryModel('action')
const from = queryModel('from')
const to = queryModel('to')
const userId = queryModel('userId')
const filtered = computed(() => Object.keys(route.query).length > 0)

const presets = [
  { label: 'Today', days: 0 },
  { label: '7 days', days: 6 },
  { label: '30 days', days: 29 },
]
/** @param {number} days */
function applyPreset(days) {
  const end = today()
  const start = Temporal.PlainDate.from(end).subtract({ days }).toString()
  void router.replace({ query: { ...route.query, from: start, to: end } })
}
const dateLabel = computed(() => {
  if (from.value && to.value)
    return from.value === to.value ? from.value : `${from.value} to ${to.value}`
  if (from.value) return `Since ${from.value}`
  if (to.value) return `Until ${to.value}`
  return 'Any time'
})

/** The person filter shows their email once we know it. */
const personEmail = shallowRef('')
const personLabel = computed(() =>
  personEmail.value ? `Involving ${personEmail.value}` : 'One person',
)
watch(
  userId,
  async (id) => {
    personEmail.value = ''
    if (!id) return
    try {
      const found = await request(() => api.api.admin.users[':id'].$get({ param: { id } }))
      personEmail.value = found.email
    } catch {
      personEmail.value = 'a deleted account'
    }
  },
  { immediate: true },
)

const filters = computed(() => ({
  // Admins looking around the panel is recorded too, but it drowns out everything else,
  // so it shows only when asked for (Kind: Admin views, or a person filter).
  exclude: action.value || userId.value ? undefined : 'GET /api/admin',
  q: text.value ?? undefined,
  outcome: /** @type {any} */ (outcome.value ?? undefined),
  action: action.value ?? undefined,
  userId: userId.value ?? undefined,
  from: from.value ? startOfDay(from.value) : undefined,
  to: to.value ? startOfDay(to.value, { days: 1 }) : undefined,
}))

async function load() {
  error.value = null
  try {
    await audit.load({ ...filters.value, limit: 50 })
  } catch (problem) {
    error.value = /** @type {any} */ (problem)
  }
}

watch(
  () => (route.name === 'audit' ? JSON.stringify(route.query) : null),
  (key) => key !== null && load(),
  { immediate: true },
)

// Loads older entries as the end of the list scrolls into view.
const end = useTemplateRef('end')
useIntersectionObserver(end, ([entry]) => {
  if (entry?.isIntersecting && audit.nextCursor && !audit.loading) void audit.more()
})

function clear() {
  void router.replace({ query: {} })
}

/** @param {unknown} value */
const cell = (value) => {
  const text =
    value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

async function download() {
  exporting.value = true
  try {
    const rows = await audit.all(filters.value)
    const header = [
      'Time',
      'What happened',
      'Result',
      'Status',
      'By',
      'Affected',
      'IP address',
      'User agent',
      'Request',
      'Request ID',
      'Details',
    ]
    const lines = rows.map((entry) =>
      [
        entry.createdAt,
        describe(entry),
        entry.outcome,
        entry.status,
        entry.actorEmail ?? entry.actorId,
        entry.targetEmail ?? entry.targetId,
        entry.ip,
        entry.userAgent,
        `${entry.method} ${entry.path}`,
        entry.requestId,
        entry.details,
      ]
        .map(cell)
        .join(','),
    )
    const saved = exportFile(
      `audit-log-${today()}.csv`,
      [header.join(','), ...lines].join('\r\n'),
      { mimeType: 'text/csv' },
    )
    if (saved !== true) throw new Error('The browser blocked the download')
    $q.notify({ message: `Downloaded ${rows.length} entries` })
  } catch (problem) {
    $q.notify({ type: 'negative', message: /** @type {Error} */ (problem).message })
  } finally {
    exporting.value = false
  }
}
</script>

<style scoped>
.toolbar__search {
  width: 300px;
  max-width: 100%;
}
.outcomes {
  border: 1px solid var(--line);
}
.neutral {
  color: var(--ink);
}
.neutral:before,
.filter:before {
  border-color: var(--line);
}
.filter {
  min-height: 40px;
  color: var(--ink);
}
.filter--on {
  color: var(--q-primary);
  background: color-mix(in srgb, var(--q-primary) 8%, transparent);
}
</style>

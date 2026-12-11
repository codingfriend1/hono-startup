<template>
  <q-page class="page">
    <div class="page-header">
      <div>
        <h1>Health</h1>
        <p class="muted q-mt-xs q-mb-none">
          What's deployed, whether the database is up to date, and the settings security depends on.
        </p>
      </div>
      <q-btn
        flat
        dense
        no-caps
        color="primary"
        :icon="refreshIcon"
        label="Refresh"
        :loading="loading"
        @click="load"
      />
    </div>

    <ErrorBanner :error="error" :retry="load" class="q-mb-lg" />

    <template v-if="health">
      <ul class="checks surface">
        <li v-for="check in health.checks" :key="check.name" class="check">
          <q-icon
            :name="check.ok ? successIcon : warningIcon"
            :color="check.ok ? 'positive' : 'warning'"
            size="22px"
          />
          <div class="col">
            <div class="check__name">{{ check.name }}</div>
            <div class="muted small">{{ check.detail }}</div>
          </div>
        </li>
      </ul>

      <section class="section">
        <h2 class="q-mb-sm">Versions</h2>
        <dl class="facts surface">
          <div>
            <dt>App</dt>
            <dd>{{ health.app.name }} {{ health.app.version }} ({{ health.app.environment }})</dd>
          </div>
          <div>
            <dt>Deployed version</dt>
            <dd v-if="health.worker">
              <code>{{ health.worker.versionId || 'unknown' }}</code>
              <template v-if="health.worker.versionTag"> · {{ health.worker.versionTag }}</template>
              <template v-if="health.worker.deployedAt">
                · {{ dateTime(health.worker.deployedAt) }}</template
              >
            </dd>
            <dd v-else class="muted">Not available here</dd>
          </div>
          <div>
            <dt>Migrations</dt>
            <dd>
              {{ health.migrations.expected.length }} in the code<template
                v-if="health.migrations.applied"
                >, {{ health.migrations.applied.length }} applied</template
              >
              <div v-if="health.migrations.pending.length" class="text-warning small">
                Not applied: {{ health.migrations.pending.join(', ') }}
              </div>
            </dd>
          </div>
        </dl>
      </section>

      <section class="section">
        <h2 class="q-mb-sm">Daily job</h2>
        <dl v-if="health.dailyJob" class="facts surface">
          <div>
            <dt>Last run</dt>
            <dd>
              {{ dateTime(health.dailyJob.at) }} ·
              <span
                :class="health.dailyJob.outcome === 'success' ? 'text-positive' : 'text-negative'"
                >{{ health.dailyJob.outcome === 'success' ? 'Succeeded' : 'Failed' }}</span
              >
            </dd>
          </div>
          <div v-for="(value, step) in health.dailyJob.details ?? {}" :key="step">
            <dt>{{ STEP_NAMES[step] ?? step }}</dt>
            <dd class="small">
              <code>{{ summarize(value) }}</code>
            </dd>
          </div>
        </dl>
        <p v-else class="muted">
          It hasn't run yet. It runs once a day from the cron trigger in wrangler.jsonc.
        </p>
      </section>
    </template>
  </q-page>
</template>

<script setup>
import { onMounted, shallowRef } from 'vue'
import ErrorBanner from '../components/ErrorBanner.vue'
import { api, request } from '../lib/api.js'
import { dateTime } from '../lib/format.js'
import { refreshIcon, successIcon, warningIcon } from '../lib/icons.js'

/** @type {Record<string, string>} */
const STEP_NAMES = {
  archive: 'Audit archive',
  purge: 'Deleted expired data',
  accessReview: 'Access review reminder',
  errors: 'Errors',
}

/** @type {import('vue').ShallowRef<Awaited<ReturnType<typeof fetchHealth>> | null>} */
const health = shallowRef(null)
const loading = shallowRef(false)
/** @type {import('vue').ShallowRef<import('../lib/api.js').ApiError | null>} */
const error = shallowRef(null)

const fetchHealth = () => request(() => api.api.admin.health.$get())

/** @param {unknown} value */
const summarize = (value) =>
  value && typeof value === 'object'
    ? Object.entries(value)
        .map(([key, item]) => `${key}: ${Array.isArray(item) ? item.length : String(item)}`)
        .join(', ')
    : String(value)

async function load() {
  loading.value = true
  error.value = null
  try {
    health.value = await fetchHealth()
  } catch (problem) {
    error.value = /** @type {any} */ (problem)
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<style scoped>
.checks {
  list-style: none;
  margin: 0;
  padding: 4px 16px;
}
.check {
  display: flex;
  gap: 16px;
  align-items: flex-start;
  padding: 12px 0;
}
.section {
  margin-top: 40px;
}
.check + .check {
  border-top: 1px solid var(--line);
}
.check__name {
  font-weight: 550;
}
.facts {
  margin: 0;
  padding: 4px 16px;
}
.facts > div {
  display: grid;
  grid-template-columns: 180px 1fr;
  gap: 12px;
  padding: 10px 0;
}
.facts > div + div {
  border-top: 1px solid var(--line);
}
.facts dt {
  color: var(--muted);
}
.facts dd {
  margin: 0;
  overflow-wrap: anywhere;
}
</style>

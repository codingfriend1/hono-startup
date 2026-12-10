<template>
  <q-page class="page">
    <div class="page-header">
      <div>
        <h1>Overview</h1>
        <p class="summary q-mt-sm q-mb-none">
          <template v-if="stats">{{ summary }}</template>
          <q-skeleton v-else type="text" width="420px" />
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

    <div class="figures surface">
      <section v-for="group in groups" :key="group.title" class="figures__group">
        <h2 class="figures__title muted small">{{ group.title }}</h2>
        <div class="figures__row">
          <router-link
            v-for="figure in group.figures"
            :key="figure.label"
            :to="figure.to"
            class="figure"
            :class="{ 'figure--alert': figure.alert && figure.value > 0 }"
          >
            <span class="figure__value num">
              <template v-if="stats">{{ number(figure.value) }}</template>
              <q-skeleton v-else type="text" width="48px" />
            </span>
            <span class="figure__label">{{ figure.label }}</span>
          </router-link>
        </div>
      </section>
    </div>

    <section class="q-mt-xl">
      <div class="row items-baseline justify-between q-mb-sm">
        <h2>Recent admin changes</h2>
        <router-link :to="{ name: 'audit', query: { action: 'auth /admin' } }" class="small"
          >Open the audit log</router-link
        >
      </div>
      <AuditTrail v-if="changes.length" :entries="changes" />
      <EmptyState
        v-else-if="!loading"
        class="surface"
        title="No admin changes yet"
        body="Bans, role changes, and other changes admins make will show here."
      />
    </section>
  </q-page>
</template>

<script setup>
import { computed, onMounted, shallowRef } from 'vue'
import { storeToRefs } from 'pinia'
import AuditTrail from '../components/AuditTrail.vue'
import EmptyState from '../components/EmptyState.vue'
import ErrorBanner from '../components/ErrorBanner.vue'
import { number } from '../lib/format.js'
import { refreshIcon } from '../lib/icons.js'
import { recentEntries } from '../stores/audit.js'
import { useStatsStore } from '../stores/stats.js'

const statsStore = useStatsStore()
const { stats } = storeToRefs(statsStore)
const loading = shallowRef(false)
/** @type {import('vue').ShallowRef<import('../lib/api.js').ApiError | null>} */
const error = shallowRef(null)
/** @type {import('vue').ShallowRef<import('../stores/audit.js').AuditEntry[]>} */
const changes = shallowRef([])

async function load() {
  loading.value = true
  error.value = null
  try {
    const [, recent] = await Promise.all([
      statsStore.load(),
      recentEntries({ action: 'auth /admin/', limit: 40 }),
    ])
    // Only changes, not an admin looking at a user.
    changes.value = recent.filter((entry) => entry.method === 'POST').slice(0, 8)
  } catch (problem) {
    error.value = /** @type {any} */ (problem)
  } finally {
    loading.value = false
  }
}

onMounted(load)

/** One plain sentence: how many people, and anything that needs a look. */
const summary = computed(() => {
  const s = stats.value
  if (!s) return ''
  const people = s.users.total === 1 ? '1 account' : `${number(s.users.total)} accounts`
  const problems = [
    s.last24Hours.failedSignIns &&
      `${number(s.last24Hours.failedSignIns)} failed sign-in${s.last24Hours.failedSignIns === 1 ? '' : 's'}`,
    s.last24Hours.denied &&
      `${number(s.last24Hours.denied)} denied request${s.last24Hours.denied === 1 ? '' : 's'}`,
  ].filter(Boolean)
  const today = `${number(s.last24Hours.signIns)} sign-in${s.last24Hours.signIns === 1 ? '' : 's'} in the last 24 hours`
  return problems.length
    ? `${people}, ${today}. Worth a look: ${problems.join(' and ')}.`
    : `${people}, ${today}. Nothing unusual.`
})

const groups = computed(() => {
  const s = stats.value
  return [
    {
      title: 'People',
      figures: [
        { label: 'Accounts', value: s?.users.total ?? 0, to: { name: 'users' } },
        {
          label: 'New this week',
          value: s?.users.newThisWeek ?? 0,
          to: { name: 'users', query: { sort: 'createdAt', order: 'desc' } },
        },
        { label: 'With a passkey', value: s?.users.withPasskey ?? 0, to: { name: 'users' } },
        {
          label: 'Admins',
          value: s?.users.admins ?? 0,
          to: { name: 'users', query: { role: 'admin' } },
        },
        {
          label: 'Banned',
          value: s?.users.banned ?? 0,
          to: { name: 'users', query: { status: 'banned' } },
          alert: true,
        },
      ],
    },
    {
      title: 'Last 24 hours',
      figures: [
        {
          label: 'Sign-ins',
          value: s?.last24Hours.signIns ?? 0,
          to: { name: 'audit', query: { action: 'auth /sign-in', outcome: 'success' } },
        },
        {
          label: 'Failed sign-ins',
          value: s?.last24Hours.failedSignIns ?? 0,
          to: { name: 'audit', query: { action: 'auth /sign-in', outcome: 'failure' } },
          alert: true,
        },
        {
          label: 'Denied requests',
          value: s?.last24Hours.denied ?? 0,
          to: { name: 'audit', query: { outcome: 'denied' } },
          alert: true,
        },
        {
          label: 'Admin changes',
          value: s?.last24Hours.adminActions ?? 0,
          to: { name: 'audit', query: { action: 'auth /admin' } },
        },
      ],
    },
  ]
})
</script>

<style scoped lang="scss">
.summary {
  font-size: 1.0714rem;
  max-width: 70ch;
}
.figures {
  display: grid;
  grid-template-columns: 5fr 4fr;
  @media (max-width: 1023px) {
    grid-template-columns: 1fr;
  }
}
.figures__group {
  padding: 16px 8px 8px;
  & + & {
    border-left: 1px solid var(--line);
    @media (max-width: 1023px) {
      border-left: 0;
      border-top: 1px solid var(--line);
    }
  }
}
.figures__title {
  margin: 0 12px 4px;
  font-weight: 600;
}
.figures__row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
}
.figure {
  display: flex;
  flex-direction: column;
  padding: 10px 12px 12px;
  color: inherit;
  text-decoration: none;
  border-radius: 8px;
  &:hover {
    background: var(--hover);
  }
}
.figure__value {
  font-size: 1.75rem;
  font-weight: 650;
  line-height: 1.2;
  letter-spacing: -0.02em;
}
.figure__label {
  color: var(--muted);
}
.figure--alert .figure__value {
  color: var(--q-negative);
}
</style>

<template>
  <q-page class="page">
    <div class="page-header">
      <div>
        <h1>Access review</h1>
        <p class="summary q-mt-sm q-mb-none">
          Every {{ state?.reviewDays ?? 90 }} days, check that everyone here still needs staff
          access. Change or remove roles from each person's page, then mark the review done. Staff
          who haven't been seen in {{ state?.staleDays ?? 90 }} days are flagged.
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

    <div v-if="state" class="status surface row items-center q-pa-md q-mb-lg q-gutter-md">
      <q-icon
        :name="overdue ? warningIcon : successIcon"
        size="28px"
        :color="overdue ? 'warning' : 'positive'"
      />
      <div class="col">
        <div v-if="state.lastReview">
          Last reviewed {{ dateTime(state.lastReview.at) }}
          <template v-if="state.lastReview.by">by {{ state.lastReview.by }}</template
          >.
          <span :class="overdue ? 'text-warning' : 'muted'">
            {{ overdue ? 'A new review is due.' : `Next due ${dateTime(state.dueAt ?? '')}.` }}
          </span>
          <div v-if="state.lastReview.notes" class="muted small q-mt-xs">
            Notes: {{ state.lastReview.notes }}
          </div>
        </div>
        <div v-else>No access review has been recorded yet.</div>
      </div>
      <q-btn
        v-if="server.can('reviewAccess')"
        unelevated
        no-caps
        color="primary"
        label="Mark review done"
        :loading="saving"
        @click="markDone"
      />
    </div>

    <q-table
      class="surface"
      flat
      :rows="state?.staff ?? []"
      :columns="columns"
      row-key="id"
      :loading="loading"
      hide-pagination
      :pagination="{ rowsPerPage: 0 }"
      @row-click="openUser"
    >
      <template #body-cell-person="{ row }">
        <q-td>
          <div class="row items-center no-wrap q-gutter-sm">
            <UserAvatar :email="row.email" :name="row.name" />
            <div class="ellipsis">
              <div>{{ row.name || row.email }}</div>
              <div v-if="row.name" class="muted small ellipsis">{{ row.email }}</div>
            </div>
          </div>
        </q-td>
      </template>
      <template #body-cell-role="{ row }">
        <q-td>{{ roleLabel(row.role) }}</q-td>
      </template>
      <template #body-cell-lastSignInAt="{ row }">
        <q-td><RelativeTime :value="row.lastSignInAt" /></q-td>
      </template>
      <template #body-cell-passkeys="{ row }">
        <q-td :class="{ 'text-negative': !row.passkeys }">{{ row.passkeys || 'None' }}</q-td>
      </template>
      <template #body-cell-flags="{ row }">
        <q-td>
          <span v-if="row.stale" class="tag tag--warn"
            >Not seen in {{ state?.staleDays }} days</span
          >
          <span v-if="row.banned" class="tag tag--warn q-ml-xs">Banned</span>
        </q-td>
      </template>
    </q-table>
  </q-page>
</template>

<script setup>
import { computed, onMounted, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import { useQuasar } from 'quasar'
import ErrorBanner from '../components/ErrorBanner.vue'
import RelativeTime from '../components/RelativeTime.vue'
import UserAvatar from '../components/UserAvatar.vue'
import { api, request } from '../lib/api.js'
import { dateTime } from '../lib/format.js'
import { refreshIcon, successIcon, warningIcon } from '../lib/icons.js'
import { roleLabel } from '../lib/roles.js'
import { withSudo } from '../lib/sudo.js'
import { useServerStore } from '../stores/server.js'

const $q = useQuasar()
const server = useServerStore()
/** @type {import('vue').ShallowRef<Awaited<ReturnType<typeof fetchState>> | null>} */
const state = shallowRef(null)
const loading = shallowRef(false)
const saving = shallowRef(false)
/** @type {import('vue').ShallowRef<import('../lib/api.js').ApiError | null>} */
const error = shallowRef(null)

const router = useRouter()
/** @param {Event} _event @param {{ id: string }} row */
const openUser = (_event, row) => router.push({ name: 'user', params: { id: row.id } })

const fetchState = () => request(() => api.api.admin['access-review'].$get())

const overdue = computed(() => !state.value?.dueAt || new Date(state.value.dueAt) <= new Date())

/** @type {import('quasar').QTableColumn[]} */
const columns = [
  { name: 'person', label: 'Person', field: 'email', align: 'left' },
  { name: 'role', label: 'Role', field: 'role', align: 'left' },
  { name: 'lastSignInAt', label: 'Last sign-in', field: 'lastSignInAt', align: 'left' },
  { name: 'passkeys', label: 'Passkeys', field: 'passkeys', align: 'left' },
  { name: 'flags', label: '', field: 'stale', align: 'left' },
]

async function load() {
  loading.value = true
  error.value = null
  try {
    state.value = await fetchState()
  } catch (problem) {
    error.value = /** @type {any} */ (problem)
  } finally {
    loading.value = false
  }
}

function markDone() {
  $q.dialog({
    title: 'Mark the review done',
    message:
      'Confirm that everyone listed still needs their access. Add notes on what you changed, if anything. The list as it is now is kept with the record.',
    prompt: { model: '', type: 'textarea', label: 'Notes (optional)' },
    cancel: { flat: true, noCaps: true, label: 'Cancel' },
    ok: { unelevated: true, noCaps: true, color: 'primary', label: 'Mark done' },
  }).onOk(async (/** @type {string} */ notes) => {
    saving.value = true
    try {
      state.value = await withSudo(() =>
        request(() =>
          api.api.admin['access-review'].$post({
            json: notes.trim() ? { notes: notes.trim() } : {},
          }),
        ),
      )
      $q.notify({ message: 'Access review recorded' })
    } catch (problem) {
      const failure = /** @type {import('../lib/api.js').ApiError} */ (problem)
      if (failure.code !== 'CANCELLED') $q.notify({ type: 'negative', message: failure.message })
    } finally {
      saving.value = false
    }
  })
}

onMounted(load)
</script>

<style scoped>
.summary {
  max-width: 70ch;
}
.tag {
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 0.786rem;
  font-weight: 600;
  white-space: nowrap;
}
.tag--warn {
  color: var(--q-warning);
  background: color-mix(in srgb, var(--q-warning) 14%, transparent);
}
</style>

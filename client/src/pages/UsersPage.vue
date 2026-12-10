<template>
  <q-page class="page">
    <div class="page-header">
      <div>
        <h1>Users</h1>
        <p class="muted q-mt-xs q-mb-none num">
          {{ users.total === 1 ? '1 account' : `${number(users.total)} accounts`
          }}{{ filtered ? ' match' : '' }}
        </p>
      </div>
    </div>

    <div class="toolbar row items-center q-gutter-sm q-mb-md">
      <q-input
        ref="search"
        v-model="text"
        dense
        outlined
        clearable
        class="toolbar__search"
        placeholder="Search by email or name"
        aria-label="Search users"
        :debounce="200"
      >
        <template #prepend><q-icon :name="searchIcon" size="18px" /></template>
        <template #append><kbd v-if="!text" class="gt-xs">/</kbd></template>
      </q-input>
      <FilterSelect
        v-model="role"
        label="Role"
        :options="[
          { label: 'All staff', value: 'staff' },
          { label: 'Admins', value: 'admin' },
          { label: 'Support', value: 'support' },
          { label: 'Viewers', value: 'viewer' },
          { label: 'Users', value: 'user' },
        ]"
      />
      <FilterSelect
        v-model="status"
        label="Status"
        :options="[
          { label: 'Active', value: 'active' },
          { label: 'Banned', value: 'banned' },
        ]"
      />
      <FilterSelect
        v-model="emailSignIn"
        label="Email sign-in"
        :options="[
          { label: 'On', value: 'on' },
          { label: 'Off (passkey only)', value: 'off' },
        ]"
      />
      <q-btn
        v-if="filtered"
        flat
        dense
        no-caps
        color="primary"
        label="Clear filters"
        @click="clear"
      />
      <q-space />
      <q-btn outline dense no-caps class="neutral q-px-sm" :icon="savedIcon" label="Saved views">
        <q-menu anchor="bottom right" self="top right">
          <q-list style="min-width: 240px">
            <q-item
              v-for="view in savedViews"
              :key="view.name"
              v-close-popup
              clickable
              @click="apply(view)"
            >
              <q-item-section>{{ view.name }}</q-item-section>
              <q-item-section side>
                <q-btn
                  flat
                  round
                  dense
                  size="sm"
                  :icon="closeIcon"
                  :aria-label="`Forget ${view.name}`"
                  @click.stop="forget(view)"
                />
              </q-item-section>
            </q-item>
            <q-item v-if="!savedViews.length">
              <q-item-section class="muted small">
                Save a search and filters you use often. Saved views stay in this browser.
              </q-item-section>
            </q-item>
            <q-separator />
            <q-item v-close-popup clickable :disable="!filtered" @click="saveView">
              <q-item-section avatar><q-icon :name="saveIcon" /></q-item-section>
              <q-item-section>Save this view</q-item-section>
            </q-item>
          </q-list>
        </q-menu>
      </q-btn>
    </div>

    <div
      v-if="selected.length"
      class="bulk surface row items-center q-gutter-sm q-pa-sm q-mb-md"
      role="toolbar"
      aria-label="Selected users"
    >
      <strong class="q-px-sm num">{{ selected.length }} selected</strong>
      <q-btn
        v-if="server.can('ban')"
        outline
        dense
        no-caps
        color="negative"
        :icon="banIcon"
        label="Ban"
        :loading="bulkBusy === 'ban'"
        @click="bulkBan"
      />
      <q-btn
        v-if="server.can('ban')"
        outline
        dense
        no-caps
        class="neutral"
        label="Unban"
        :loading="bulkBusy === 'unban'"
        @click="runBulk('unban', 'Unbanned')"
      />
      <q-btn
        v-if="server.can('revokeSessions')"
        outline
        dense
        no-caps
        class="neutral"
        :icon="signOutIcon"
        label="Sign out everywhere"
        :loading="bulkBusy === 'signOut'"
        @click="runBulk('signOut', 'Signed out')"
      />
      <q-btn
        v-if="server.can('delete')"
        outline
        dense
        no-caps
        color="negative"
        :icon="deleteIcon"
        label="Delete"
        :loading="bulkBusy === 'remove'"
        @click="bulkRemove"
      />
      <q-space />
      <q-btn flat dense no-caps label="Clear selection" @click="selected = []" />
    </div>

    <ErrorBanner :error="error" :retry="load" class="q-mb-md" />

    <q-table
      class="surface"
      flat
      :rows="users.items"
      :columns="columns"
      row-key="id"
      selection="multiple"
      v-model:selected="selected"
      :loading="users.loading"
      :pagination="pagination"
      :rows-per-page-options="[25, 50, 100]"
      :grid="$q.screen.lt.sm"
      binary-state-sort
      @request="onRequest"
      @update:pagination="() => {}"
      @row-click="onRowClick"
    >
      <template #body-cell-user="{ row }">
        <q-td :class="{ 'is-selected': row.id === $route.params.id }">
          <div class="row items-center no-wrap q-gutter-sm">
            <UserAvatar :email="row.email" :name="row.name" />
            <div class="ellipsis">
              <router-link :to="userLink(row.id)" class="user-link" @click.stop>
                {{ row.name || row.email }}
              </router-link>
              <div v-if="row.name" class="muted small ellipsis">{{ row.email }}</div>
            </div>
          </div>
        </q-td>
      </template>
      <template #body-cell-role="{ row }">
        <q-td>
          <span v-if="staffRole(row.role)" class="tag tag--admin">{{ roleLabel(row.role) }}</span>
          <span v-else class="muted">User</span>
        </q-td>
      </template>
      <template #body-cell-status="{ row }">
        <q-td>
          <span
            v-if="row.banned"
            class="tag tag--banned"
            :title="row.banReason ?? 'No reason given'"
          >
            {{ row.banExpires ? `Banned until ${dateTime(row.banExpires)}` : 'Banned' }}
          </span>
          <span v-else>Active</span>
        </q-td>
      </template>
      <template #body-cell-signIn="{ row }">
        <q-td>
          <span
            v-if="!row.emailSignInEnabled && !row.passkeys"
            class="tag tag--banned"
            title="Email codes are off and they have no passkey"
          >
            Can't sign in
          </span>
          <template v-else>{{ signInSummary(row) }}</template>
        </q-td>
      </template>
      <template #body-cell-lastActiveAt="{ row }">
        <q-td><RelativeTime :value="row.lastActiveAt" /></q-td>
      </template>
      <template #body-cell-createdAt="{ row }">
        <q-td><RelativeTime :value="row.createdAt" exact /></q-td>
      </template>

      <template #item="{ row }">
        <div class="col-12 q-pa-xs">
          <button
            type="button"
            class="card surface row items-center no-wrap q-pa-md q-gutter-md"
            @click="open(row.id)"
          >
            <UserAvatar :email="row.email" :name="row.name" :size="36" />
            <div class="col ellipsis text-left">
              <div class="ellipsis">{{ row.name || row.email }}</div>
              <div class="muted small ellipsis">
                Active <RelativeTime :value="row.lastActiveAt" />
              </div>
              <UserBadges :user="row" class="q-mt-xs" />
            </div>
          </button>
        </div>
      </template>

      <template #no-data>
        <EmptyState
          class="full-width"
          :icon="usersIcon"
          :title="filtered ? 'No users match' : 'No users yet'"
          :body="
            filtered
              ? 'Try another search, or clear the filters.'
              : 'People appear here after their first sign-in.'
          "
        >
          <q-btn
            v-if="filtered"
            flat
            no-caps
            color="primary"
            label="Clear filters"
            @click="clear"
          />
        </EmptyState>
      </template>
    </q-table>

    <router-view />
  </q-page>
</template>

<script setup>
import { computed, shallowRef, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useQuasar } from 'quasar'
import { onKeyStroke, useLocalStorage } from '@vueuse/core'
import { useBetterAuthStore } from 'quasar-app-extension-better-auth-quasar'
import BanDialog from '../components/BanDialog.vue'
import DeleteUserDialog from '../components/DeleteUserDialog.vue'
import EmptyState from '../components/EmptyState.vue'
import ErrorBanner from '../components/ErrorBanner.vue'
import FilterSelect from '../components/FilterSelect.vue'
import RelativeTime from '../components/RelativeTime.vue'
import UserAvatar from '../components/UserAvatar.vue'
import UserBadges from '../components/UserBadges.vue'
import { dateTime, number } from '../lib/format.js'
import {
  banIcon,
  closeIcon,
  deleteIcon,
  saveIcon,
  savedIcon,
  searchIcon,
  signOutIcon,
  usersIcon,
} from '../lib/icons.js'
import { roleLabel, staffRole } from '../lib/roles.js'
import { useServerStore } from '../stores/server.js'
import { useUsersStore } from '../stores/users.js'

const $q = useQuasar()
const route = useRoute()
const router = useRouter()
const auth = useBetterAuthStore()
const server = useServerStore()
const users = useUsersStore()
/** @type {import('vue').Ref<import('../stores/users.js').UserSummary[]>} */
const selected = shallowRef([])
/** @type {import('vue').ShallowRef<string | null>} */
const bulkBusy = shallowRef(null)
const search = useTemplateRef('search')
/** @type {import('vue').ShallowRef<import('../lib/api.js').ApiError | null>} */
const error = shallowRef(null)

/** @type {import('quasar').QTableColumn[]} */
const columns = [
  { name: 'user', label: 'User', field: 'email', align: 'left', sortable: true },
  { name: 'role', label: 'Role', field: 'role', align: 'left' },
  { name: 'status', label: 'Status', field: 'banned', align: 'left' },
  { name: 'signIn', label: 'Signs in with', field: 'passkeys', align: 'left' },
  { name: 'lastActiveAt', label: 'Last active', field: 'lastActiveAt', align: 'left' },
  { name: 'createdAt', label: 'Joined', field: 'createdAt', align: 'left', sortable: true },
]

// The filters live in the address, so a view can be bookmarked, shared, or reloaded.
/** @param {string} key */
const param = (key) => (typeof route.query[key] === 'string' ? route.query[key] : undefined)

/** @param {Record<string, string | number | undefined>} changes */
function setQuery(changes) {
  const query = { ...route.query, ...changes }
  for (const [key, value] of Object.entries(query))
    if (value === undefined || value === '') delete query[key]
  void router.replace({ query: /** @type {any} */ (query) })
}

/** @param {string} key @param {boolean} [resetPage] */
const queryModel = (key, resetPage = true) =>
  computed({
    get: () => param(key) ?? null,
    set: (value) =>
      setQuery({ [key]: value ?? undefined, ...(resetPage ? { page: undefined } : {}) }),
  })

const text = queryModel('q')
const role = queryModel('role')
const status = queryModel('status')
const emailSignIn = queryModel('emailSignIn')
const filtered = computed(() =>
  Boolean(text.value || role.value || status.value || emailSignIn.value),
)

const pagination = computed(() => ({
  sortBy: param('sort') === 'email' ? 'user' : 'createdAt',
  descending: (param('order') ?? 'desc') === 'desc',
  page: Number(param('page') ?? 1),
  rowsPerPage: Number(param('rows') ?? 25),
  rowsNumber: users.total,
}))

/** @param {{ pagination: { sortBy: string, descending: boolean, page: number, rowsPerPage: number } }} props */
function onRequest({ pagination: next }) {
  setQuery({
    sort: next.sortBy === 'user' ? 'email' : undefined,
    order: next.descending ? undefined : 'asc',
    page: next.page > 1 ? next.page : undefined,
    rows: next.rowsPerPage !== 25 ? next.rowsPerPage : undefined,
  })
}

async function load() {
  error.value = null
  const { page, rowsPerPage } = pagination.value
  try {
    await users.list({
      q: text.value ?? undefined,
      role: /** @type {any} */ (role.value ?? undefined),
      status: /** @type {any} */ (status.value ?? undefined),
      emailSignIn: /** @type {any} */ (emailSignIn.value ?? undefined),
      sort: param('sort') === 'email' ? 'email' : 'createdAt',
      order: param('order') === 'asc' ? 'asc' : 'desc',
      limit: rowsPerPage,
      offset: (page - 1) * rowsPerPage,
    })
  } catch (problem) {
    error.value = /** @type {any} */ (problem)
  }
}

// Reload when the filters change, not when a user panel opens or closes.
watch(
  () => (route.name === 'users' || route.name === 'user' ? JSON.stringify(route.query) : null),
  (key) => key !== null && load(),
  { immediate: true },
)

// Bulk actions. Each person is changed in turn through the same endpoints as one at a time,
// so each change is checked and audited on its own. Your own account is left out.
/**
 * @param {'ban' | 'unban' | 'signOut' | 'remove'} kind
 * @param {string} done Such as "Banned".
 * @param {{ reason?: string, days?: number }} [options]
 */
async function runBulk(kind, done, options) {
  const ids = selected.value.map((user) => user.id).filter((id) => id !== auth.user?.id)
  bulkBusy.value = kind
  try {
    const result = await users.bulk(ids, kind, options)
    selected.value = []
    await load()
    const count = (/** @type {number} */ n) => (n === 1 ? '1 person' : `${n} people`)
    if (!result.failed.length) {
      if (result.done.length) $q.notify({ message: `${done} ${count(result.done.length)}` })
      return
    }
    $q.notify({
      type: 'negative',
      message: `${done} ${count(result.done.length)}. ${count(result.failed.length)} failed: ${result.failed[0].message}`,
      timeout: 8000,
    })
  } finally {
    bulkBusy.value = null
  }
}

function bulkBan() {
  const email =
    selected.value.length === 1 ? selected.value[0].email : `${selected.value.length} people`
  $q.dialog({ component: BanDialog, componentProps: { email } }).onOk(
    (/** @type {{ reason: string, days: number }} */ choice) =>
      void runBulk('ban', 'Banned', choice),
  )
}

function bulkRemove() {
  const count = selected.value.length
  const email = selected.value[0]?.email ?? ''
  $q.dialog({ component: DeleteUserDialog, componentProps: { email, count } }).onOk(
    () => void runBulk('remove', 'Deleted'),
  )
}

// Saved views: a name and the address's filters, kept in this browser.
/** @typedef {{ name: string, query: Record<string, string> }} SavedView */
const savedViews = useLocalStorage('admin:saved-user-views', /** @type {SavedView[]} */ ([]))

/** @param {SavedView} view */
const apply = (view) => void router.replace({ query: view.query })

/** @param {SavedView} view */
function forget(view) {
  savedViews.value = savedViews.value.filter((saved) => saved.name !== view.name)
}

function saveView() {
  $q.dialog({
    title: 'Save this view',
    message: 'Name it so you can find it again.',
    prompt: { model: '', type: 'text', isValid: (name) => name.trim().length > 0 },
    cancel: { flat: true, noCaps: true, label: 'Cancel' },
    ok: { unelevated: true, noCaps: true, color: 'primary', label: 'Save' },
  }).onOk((/** @type {string} */ name) => {
    const query = /** @type {Record<string, string>} */ (
      Object.fromEntries(
        Object.entries(route.query).filter(
          ([key, value]) => key !== 'page' && typeof value === 'string',
        ),
      )
    )
    savedViews.value = [
      ...savedViews.value.filter((saved) => saved.name !== name.trim()),
      { name: name.trim(), query },
    ]
  })
}

/** "2 passkeys and email codes", "Passkey only", or "Email codes only". @param {import('../stores/users.js').UserSummary} user */
function signInSummary(user) {
  const keys = user.passkeys === 1 ? '1 passkey' : `${user.passkeys} passkeys`
  if (!user.emailSignInEnabled) return `${keys} only`
  return user.passkeys ? `${keys} and email codes` : 'Email codes only'
}

/** @param {string} id */
const userLink = (id) => ({ name: 'user', params: { id }, query: route.query })
/** @param {string} id */
const open = (id) => router.push(userLink(id))
/** @param {Event} _event @param {{ id: string }} row */
const onRowClick = (_event, row) => open(row.id)

function clear() {
  void router.replace({ query: {} })
}

// "/" jumps to the search box, unless you're already typing somewhere.
onKeyStroke('/', (event) => {
  const target = /** @type {HTMLElement | null} */ (event.target)
  if (target?.closest('input, textarea, [contenteditable]')) return
  event.preventDefault()
  search.value?.focus()
})
</script>

<style scoped>
.tag {
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 0.786rem;
  font-weight: 600;
  white-space: nowrap;
}
.tag--admin {
  color: var(--q-primary);
  background: color-mix(in srgb, var(--q-primary) 12%, transparent);
}
.tag--banned {
  color: var(--q-negative);
  background: color-mix(in srgb, var(--q-negative) 12%, transparent);
}
.bulk {
  position: sticky;
  top: 8px;
  z-index: 2;
}
.toolbar__search {
  width: 300px;
  max-width: 100%;
}
.user-link {
  color: inherit;
  font-weight: 550;
  text-decoration: none;
}
.user-link:hover {
  text-decoration: underline;
}
.card {
  width: 100%;
  font: inherit;
  color: inherit;
  cursor: pointer;
}
</style>

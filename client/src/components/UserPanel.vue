<template>
  <q-dialog
    v-model="shown"
    position="right"
    full-height
    :maximized="$q.screen.lt.sm"
    transition-duration="200"
    @hide="close"
  >
    <q-card
      class="sheet column no-wrap"
      role="region"
      :aria-label="user ? `User ${user.email}` : 'User'"
    >
      <div class="sheet__top row items-center no-wrap q-px-lg q-py-md">
        <div class="col muted small">User</div>
        <q-btn flat round dense :icon="closeIcon" aria-label="Close" @click="shown = false" />
      </div>

      <div v-if="!user && !error" class="q-pa-lg">
        <q-skeleton type="QAvatar" size="56px" />
        <q-skeleton type="text" width="60%" class="q-mt-md" />
        <q-skeleton type="text" width="40%" />
        <q-skeleton height="120px" class="q-mt-lg" />
      </div>

      <ErrorBanner v-else-if="error" :error="error" :retry="load" class="q-ma-lg" />

      <div v-else-if="user" class="col scroll q-px-lg q-pb-xl">
        <header class="row items-center no-wrap q-gutter-md">
          <UserAvatar :email="user.email" :name="user.name" :size="56" />
          <div class="col" style="min-width: 0">
            <h2 class="page-title ellipsis" style="font-size: 1.25rem">
              {{ user.name || user.email }}
            </h2>
            <div v-if="user.name" class="muted ellipsis">{{ user.email }}</div>
            <UserBadges :user="user" class="q-mt-xs" />
          </div>
        </header>

        <div v-if="isSelf" class="self muted small q-mt-md">
          This is you. To keep at least one admin able to sign in, you can't ban, demote, or delete
          yourself here.
        </div>
        <div v-else-if="locked" class="self muted small q-mt-md">
          {{ user.email }} is staff. Only admins can change staff accounts.
        </div>

        <div class="actions row q-gutter-sm q-mt-lg">
          <q-btn
            v-if="user.banned && server.can('ban')"
            unelevated
            no-caps
            color="primary"
            label="Unban"
            :loading="busy === 'unban'"
            @click="unban"
          />
          <q-btn
            v-else-if="server.can('ban')"
            outline
            no-caps
            color="negative"
            :icon="banIcon"
            label="Ban"
            :disable="isSelf || locked"
            :loading="busy === 'ban'"
            @click="ban"
          />
          <q-btn
            v-if="server.can('setRole')"
            outline
            no-caps
            :icon="adminIcon"
            :label="`Role: ${roleLabel(user.role)}`"
            :disable="isSelf"
            :loading="busy === 'role'"
            class="neutral"
          >
            <q-menu anchor="bottom left" self="top left">
              <q-list style="max-width: 320px">
                <q-item
                  v-for="option in ROLES"
                  :key="option.value"
                  v-close-popup
                  clickable
                  :active="(staffRole(user.role) ?? 'user') === option.value"
                  @click="setRole(option.value)"
                >
                  <q-item-section>
                    <q-item-label>{{ option.label }}</q-item-label>
                    <q-item-label caption>{{ option.description }}</q-item-label>
                  </q-item-section>
                </q-item>
              </q-list>
            </q-menu>
          </q-btn>
          <q-btn outline no-caps class="neutral" :icon="moreIcon" aria-label="More actions">
            <q-menu anchor="bottom right" self="top right">
              <q-list style="min-width: 220px">
                <q-item
                  v-if="server.can('revokeSessions')"
                  v-close-popup
                  clickable
                  :disable="!user.sessions.length || locked"
                  @click="signOutEverywhere"
                >
                  <q-item-section avatar><q-icon :name="signOutIcon" /></q-item-section>
                  <q-item-section>Sign out everywhere</q-item-section>
                </q-item>
                <q-item
                  v-if="server.can('setRole')"
                  v-close-popup
                  clickable
                  :disable="isSelf || !user.passkeyList.length"
                  @click="resetPasskeys"
                >
                  <q-item-section avatar><q-icon :name="passkeyIcon" /></q-item-section>
                  <q-item-section>
                    <q-item-label>Reset passkeys</q-item-label>
                    <q-item-label caption>For a lost passkey. They'll add a new one.</q-item-label>
                  </q-item-section>
                </q-item>
                <q-item v-close-popup clickable :to="{ name: 'audit', query: { userId: user.id } }">
                  <q-item-section avatar><q-icon :name="auditIcon" /></q-item-section>
                  <q-item-section>Open their audit log</q-item-section>
                </q-item>
                <q-item v-if="server.can('exportData')" v-close-popup clickable @click="exportData">
                  <q-item-section avatar><q-icon :name="downloadIcon" /></q-item-section>
                  <q-item-section>
                    <q-item-label>Download their data</q-item-label>
                    <q-item-label caption>For an access request. Recorded.</q-item-label>
                  </q-item-section>
                </q-item>
                <template v-if="server.can('delete')">
                  <q-separator />
                  <q-item
                    v-close-popup
                    clickable
                    class="text-negative"
                    :disable="isSelf"
                    @click="remove"
                  >
                    <q-item-section avatar
                      ><q-icon :name="deleteIcon" color="negative"
                    /></q-item-section>
                    <q-item-section>Delete account</q-item-section>
                  </q-item>
                </template>
              </q-list>
            </q-menu>
          </q-btn>
        </div>

        <section v-if="user.banned" class="block block--banned">
          <h3 class="section-title">Banned</h3>
          <dl class="facts">
            <div>
              <dt>Reason</dt>
              <dd>{{ user.banReason || 'No reason given' }}</dd>
            </div>
            <div>
              <dt>Ends</dt>
              <dd>
                {{ user.banExpires ? dateTime(user.banExpires) : 'When an admin unbans them' }}
              </dd>
            </div>
          </dl>
        </section>

        <section class="block">
          <h3 class="section-title">Sign-in</h3>
          <div class="figures q-mt-sm">
            <div>
              <div class="figures__value"><RelativeTime :value="user.signIns.lastAt" /></div>
              <div class="muted small">Last sign-in</div>
            </div>
            <div>
              <div class="figures__value num">{{ user.signIns.last30Days }}</div>
              <div class="muted small">Sign-ins, 30 days</div>
            </div>
            <router-link
              :to="{ name: 'audit', query: { userId: user.id, outcome: 'failure' } }"
              class="figures__link"
              :class="{ 'text-negative': user.signIns.failedLast30Days > 0 }"
            >
              <div class="figures__value num">{{ user.signIns.failedLast30Days }}</div>
              <div class="small" :class="{ muted: !user.signIns.failedLast30Days }">
                Failed attempts, 30 days
              </div>
            </router-link>
          </div>
          <q-item tag="label" class="toggle q-px-none">
            <q-item-section>
              <q-item-label>Email codes</q-item-label>
              <q-item-label caption>
                {{
                  user.emailSignInEnabled
                    ? 'Codes sent to their email can sign in.'
                    : "Off. Only passkeys can sign in. Turn on to help someone who lost theirs, after you've confirmed it's them."
                }}
              </q-item-label>
            </q-item-section>
            <q-item-section side>
              <q-toggle
                :model-value="user.emailSignInEnabled"
                :disable="busy === 'email' || !server.can('update') || locked"
                color="primary"
                aria-label="Email codes can sign in"
                @update:model-value="setEmailSignIn"
              />
            </q-item-section>
          </q-item>
          <div class="q-mt-sm">
            <div class="row items-baseline justify-between">
              <div>Passkeys</div>
              <div class="muted small num">{{ user.passkeyList.length }}</div>
            </div>
            <ul v-if="user.passkeyList.length" class="list">
              <li
                v-for="key in user.passkeyList"
                :key="key.id"
                class="row items-center no-wrap q-gutter-sm"
              >
                <q-icon :name="passkeyIcon" size="18px" class="muted" />
                <span class="col ellipsis">{{ key.name || 'Passkey' }}</span>
                <span class="muted small"
                  >{{ key.backedUp ? 'Synced' : 'One device' }}, added
                  <RelativeTime :value="key.createdAt"
                /></span>
              </li>
            </ul>
            <p v-else class="muted small q-mt-xs q-mb-none">None yet.</p>
          </div>
        </section>

        <section class="block">
          <div class="row items-baseline justify-between">
            <h3 class="section-title">Signed in on</h3>
            <span class="muted small num">{{ user.sessions.length }}</span>
          </div>
          <ul v-if="user.sessions.length" class="list">
            <li
              v-for="session in user.sessions"
              :key="session.id"
              class="row items-start no-wrap q-gutter-sm"
            >
              <q-icon :name="devicesIcon" size="18px" class="muted q-mt-xs" />
              <div class="col">
                <div>{{ deviceName(session.userAgent) }}</div>
                <div class="muted small">
                  {{ methodName(session.signInMethod)
                  }}<template v-if="session.ipAddress">, from {{ session.ipAddress }}</template
                  >, active <RelativeTime :value="session.lastActiveAt" />
                </div>
              </div>
            </li>
          </ul>
          <p v-else class="muted small q-mt-xs q-mb-none">Not signed in anywhere.</p>
        </section>

        <UserActivity ref="activityList" :user-id="user.id" class="block" />

        <dl class="facts facts--meta muted small">
          <div>
            <dt>Joined</dt>
            <dd><RelativeTime :value="user.createdAt" exact /></dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{{ user.emailVerified ? 'Verified' : 'Not verified' }}</dd>
          </div>
          <div>
            <dt>User ID</dt>
            <dd>
              <button type="button" class="copy" title="Copy user ID" @click="copyId">
                {{ user.id }} <q-icon :name="copyIcon" size="14px" />
              </button>
            </dd>
          </div>
        </dl>
      </div>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed, shallowRef, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useQuasar } from 'quasar'
import { useClipboard } from '@vueuse/core'
import { useBetterAuthStore } from 'quasar-app-extension-better-auth-quasar'
import { dateTime, deviceName } from '../lib/format.js'
import {
  adminIcon,
  auditIcon,
  banIcon,
  closeIcon,
  copyIcon,
  deleteIcon,
  devicesIcon,
  downloadIcon,
  moreIcon,
  passkeyIcon,
  signOutIcon,
} from '../lib/icons.js'
import { ROLES, roleLabel, staffRole } from '../lib/roles.js'
import { useServerStore } from '../stores/server.js'
import { useUsersStore } from '../stores/users.js'
import AuditTrail from './AuditTrail.vue'
import BanDialog from './BanDialog.vue'
import DeleteUserDialog from './DeleteUserDialog.vue'
import ErrorBanner from './ErrorBanner.vue'
import RelativeTime from './RelativeTime.vue'
import UserAvatar from './UserAvatar.vue'
import UserActivity from './UserActivity.vue'
import UserBadges from './UserBadges.vue'

const $q = useQuasar()
const route = useRoute()
const router = useRouter()
const auth = useBetterAuthStore()
const users = useUsersStore()
const server = useServerStore()

const shown = shallowRef(true)
const id = computed(() => String(route.params.id))
const user = computed(() => users.details[id.value])
/** @type {import('vue').ShallowRef<import('../lib/api.js').ApiError | null>} */
const error = shallowRef(null)
const activityList = useTemplateRef('activityList')
/** @type {import('vue').ShallowRef<string | null>} */
const busy = shallowRef(null)

const isSelf = computed(() => auth.user?.id === id.value)
// Only admins change staff accounts; the server refuses the rest, so the panel doesn't offer.
const locked = computed(
  () => !isSelf.value && Boolean(staffRole(user.value?.role)) && !server.can('setRole'),
)

async function load() {
  error.value = null
  try {
    await users.load(id.value)
  } catch (problem) {
    error.value = /** @type {any} */ (problem)
  }
}

watch(
  id,
  () => {
    shown.value = true
    void load()
  },
  { immediate: true },
)

function close() {
  if (route.name === 'user') void router.push({ name: 'users', query: route.query })
}

/**
 * Runs a change with a spinner on its button, then says what happened, with Undo when the
 * change can be reversed. Cancelling the passkey check changes nothing and says nothing.
 *
 * @param {string} name
 * @param {() => Promise<unknown>} run
 * @param {{ done: string, undo?: () => Promise<unknown> }} messages
 */
async function act(name, run, { done, undo }) {
  busy.value = name
  try {
    await run()
    void refreshActivity()
    $q.notify({
      message: done,
      timeout: undo ? 6000 : 3000,
      actions: undo
        ? [
            {
              label: 'Undo',
              color: 'primary',
              noCaps: true,
              handler: () => void act(name, undo, { done: 'Undone' }),
            },
          ]
        : [],
    })
  } catch (problem) {
    const failure = /** @type {import('../lib/api.js').ApiError} */ (problem)
    if (failure.code !== 'CANCELLED') {
      $q.notify({
        type: 'negative',
        message: failure.message,
        caption: failure.requestId ? `Request ID ${failure.requestId}` : undefined,
      })
    }
  } finally {
    busy.value = null
  }
}

function refreshActivity() {
  return activityList.value?.reload()
}

function ban() {
  const email = user.value?.email ?? ''
  $q.dialog({ component: BanDialog, componentProps: { email } }).onOk(
    (/** @type {{ reason: string, days: number }} */ choice) =>
      void act('ban', () => users.ban(id.value, choice), {
        done: `Banned ${email}`,
        undo: () => users.unban(id.value),
      }),
  )
}

function unban() {
  void act('unban', () => users.unban(id.value), { done: `Unbanned ${user.value?.email}` })
}

/** @param {string} role */
function setRole(role) {
  const previous = user.value?.role ?? 'user'
  if (role === (staffRole(previous) ?? 'user')) return
  const label = roleLabel(role)
  void act('role', () => users.setRole(id.value, role), {
    done:
      role === 'user'
        ? `${user.value?.email} is no longer staff`
        : `${user.value?.email} now has the ${label} role`,
    undo: () => users.setRole(id.value, previous),
  })
}

function exportData() {
  void act('export', () => users.exportData(id.value), { done: 'Downloaded their data' })
}

/** @param {boolean} enabled */
function setEmailSignIn(enabled) {
  if (!enabled && !user.value?.passkeyList.length) {
    $q.dialog({
      title: 'Turn off email codes?',
      message: `${user.value?.email} has no passkey, so they won't be able to sign in at all until email codes are back on.`,
      cancel: { flat: true, noCaps: true, label: 'Cancel' },
      ok: { unelevated: true, noCaps: true, color: 'negative', label: 'Turn off' },
      persistent: false,
    }).onOk(() => turnEmailSignIn(enabled))
    return
  }
  turnEmailSignIn(enabled)
}

/** @param {boolean} enabled */
function turnEmailSignIn(enabled) {
  void act('email', () => users.setEmailSignIn(id.value, enabled), {
    done: enabled ? 'Email codes turned on' : 'Email codes turned off',
    undo: () => users.setEmailSignIn(id.value, !enabled),
  })
}

function resetPasskeys() {
  const email = user.value?.email ?? ''
  $q.dialog({
    title: `Reset ${email}'s passkeys?`,
    message:
      "Do this only after you've confirmed it's really them, such as on a call. It removes all their passkeys, signs them out everywhere, and turns email codes on. They then sign in with an email code and add a new passkey.",
    cancel: { flat: true, noCaps: true, label: 'Cancel' },
    ok: { unelevated: true, noCaps: true, color: 'negative', label: 'Reset passkeys' },
    persistent: false,
  }).onOk(() =>
    act('passkeys', () => users.resetPasskeys(id.value), {
      done: `Reset ${email}'s passkeys`,
    }),
  )
}

function signOutEverywhere() {
  void act('sessions', () => users.signOutEverywhere(id.value), {
    done: `Signed ${user.value?.email} out everywhere`,
  })
}

function remove() {
  const email = user.value?.email ?? ''
  $q.dialog({ component: DeleteUserDialog, componentProps: { email } }).onOk(async () => {
    busy.value = 'remove'
    try {
      await users.remove(id.value)
      $q.notify({ message: `Deleted ${email}` })
      shown.value = false
    } catch (problem) {
      const failure = /** @type {import('../lib/api.js').ApiError} */ (problem)
      if (failure.code !== 'CANCELLED') $q.notify({ type: 'negative', message: failure.message })
    } finally {
      busy.value = null
    }
  })
}

/** @param {string | null} method */
const methodName = (method) =>
  ({ passkey: 'Passkey', 'email-otp': 'Email code', 'magic-link': 'Email link' })[method ?? ''] ??
  'Signed in'

const clipboard = useClipboard()
async function copyId() {
  await clipboard.copy(id.value)
  $q.notify({ message: 'User ID copied', timeout: 1500 })
}
</script>

<style scoped lang="scss">
.sheet {
  width: 520px;
  max-width: 100vw;
  background: var(--paper);
}
.sheet__top {
  position: sticky;
  top: 0;
}
.self {
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--hover);
}
.neutral {
  color: var(--ink);
  &:before {
    border-color: var(--line);
  }
}
.block {
  margin-top: 20px;
  padding: 16px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 10px;
}
.block--banned {
  border-color: color-mix(in srgb, var(--q-negative) 40%, var(--line));
  .section-title {
    color: var(--q-negative);
  }
}
.figures {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line);
}
.figures__value {
  font-size: 1.125rem;
  font-weight: 650;
}
.figures__link {
  color: inherit;
  text-decoration: none;
}
.toggle {
  min-height: 0;
  padding-top: 8px;
}
.list {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  li + li {
    margin-top: 10px;
  }
}
.facts {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 6px 16px;
  margin: 10px 0 0;
  div {
    display: contents;
  }
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
}
.facts--meta {
  margin-top: 24px;
}
.copy {
  display: inline-flex;
  gap: 4px;
  align-items: center;
  padding: 0;
  font: inherit;
  color: inherit;
  text-align: left;
  background: none;
  border: 0;
  cursor: pointer;
  overflow-wrap: anywhere;
}
</style>

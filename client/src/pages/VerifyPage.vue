<template>
  <div v-if="mode === 'loading'" class="row justify-center q-pa-lg">
    <q-spinner size="28px" color="primary" />
  </div>
  <div v-else>
    <q-icon :name="passkeyIcon" size="40px" color="primary" />
    <h1 class="page-title q-mt-md">{{ mode === 'add' ? 'Add a passkey' : 'Use your passkey' }}</h1>
    <p v-if="mode === 'add'" class="muted q-mt-sm">
      Admin access needs a passkey, so you'll use one each time you sign in here. Add one on this
      device to finish setting up.
    </p>
    <p v-else class="muted q-mt-sm">
      Admin access needs a passkey sign-in. Confirm with your passkey to continue.
    </p>

    <div v-if="error" class="text-negative q-mb-md" role="alert">{{ error }}</div>

    <q-btn
      unelevated
      color="primary"
      class="full-width q-mt-sm"
      size="md"
      :label="mode === 'add' ? 'Add a passkey' : 'Use passkey'"
      :loading="busy"
      :disable="!auth.passkeysSupported"
      @click="mode === 'add' ? addThenUse() : use()"
    />
    <p v-if="!auth.passkeysSupported" class="muted small q-mt-sm">
      This browser can't use passkeys. Open the panel in a current version of Chrome, Edge, Firefox,
      or Safari.
    </p>

    <q-expansion-item
      v-if="mode === 'use'"
      dense
      dense-toggle
      label="Lost your passkey?"
      header-class="text-primary small q-px-none q-mt-md"
    >
      <p class="muted small q-mt-sm q-mb-none">
        Ask another admin to open your account under Users and choose Reset passkeys. If you're the
        only admin, run <code>npm run reset-passkeys -- {{ auth.user?.email }} --remote</code>
        from the project. Then sign in with an email code and add a new passkey.
      </p>
    </q-expansion-item>

    <div class="row justify-between items-center q-mt-lg small">
      <span class="muted ellipsis">{{ auth.user?.email }}</span>
      <q-btn flat dense no-caps color="primary" label="Use another account" @click="signOut" />
    </div>
  </div>
</template>

<script setup>
import { onMounted, shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useBetterAuthStore } from 'quasar-app-extension-better-auth-quasar'
import { passkeyIcon } from '../lib/icons.js'
import { STAFF_ROLES } from '../lib/roles.js'

const auth = useBetterAuthStore()
const route = useRoute()
const router = useRouter()

/** @type {import('vue').ShallowRef<'loading' | 'add' | 'use'>} */
const mode = shallowRef('loading')
const busy = shallowRef(false)
const error = shallowRef('')

/** Back to the page they wanted, inside the panel only. */
function goOn() {
  const target = typeof route.query.redirect === 'string' ? route.query.redirect : '/'
  const safe = target.startsWith('/') && !target.startsWith('//') ? target : '/'
  return router.replace(safe)
}

onMounted(async () => {
  await auth.ready()
  if (!auth.hasRole([...STAFF_ROLES])) return void router.replace({ name: 'me' })
  if (auth.session?.signInMethod === 'passkey') return void goOn()
  const { data } = await auth.listPasskeys()
  mode.value = data?.length ? 'use' : 'add'
})

async function use() {
  busy.value = true
  error.value = ''
  const result = await auth.signInWithPasskey()
  busy.value = false
  if (result.error) return void (error.value = result.error.message)
  await goOn()
}

async function addThenUse() {
  busy.value = true
  error.value = ''
  const added = await auth.addPasskey()
  busy.value = false
  if (added.error) return void (error.value = added.error.message)
  // A first passkey counts as a passkey sign-in (see src/auth.js), so no second prompt.
  await auth.refresh()
  if (auth.session?.signInMethod === 'passkey') return void goOn()
  mode.value = 'use'
  await use()
}

async function signOut() {
  await auth.signOut()
  await router.replace({ name: 'sign-in' })
}
</script>

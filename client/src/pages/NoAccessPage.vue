<template>
  <div>
    <h1 class="page-title">This account isn't an admin</h1>
    <p class="muted q-mt-sm">
      You're signed in as <strong>{{ auth.user?.email ?? 'someone else' }}</strong>, which can't
      open the admin panel. Ask an admin to give this account the admin role, or sign in with
      another account.
    </p>
    <q-btn
      unelevated
      color="primary"
      class="full-width q-mt-md"
      label="Sign in with another account"
      @click="signOut"
    />
  </div>
</template>

<script setup>
import { useRouter } from 'vue-router'
import { useBetterAuthStore } from 'quasar-app-extension-better-auth-quasar'

const auth = useBetterAuthStore()
const router = useRouter()

async function signOut() {
  await auth.signOut()
  await router.replace({ name: 'sign-in' })
}
</script>

<template>
  <q-dialog ref="dialogRef" @hide="onDialogHide">
    <q-card class="sudo surface q-pa-lg">
      <div class="row items-center no-wrap q-gutter-md">
        <q-icon :name="passkeyIcon" size="32px" color="primary" />
        <h2 class="page-title" style="font-size: 1.25rem">Confirm it's you</h2>
      </div>
      <p class="q-mt-md q-mb-lg muted">
        Changes need a passkey sign-in from the last {{ minutes }} minutes. Use your passkey and the
        change goes ahead.
      </p>
      <q-banner v-if="error" dense rounded class="q-mb-md text-negative bg-transparent q-pa-none">
        {{ error }}
      </q-banner>
      <div class="row justify-end q-gutter-sm">
        <q-btn flat label="Cancel" @click="onDialogCancel" />
        <q-btn
          unelevated
          color="primary"
          label="Use passkey"
          :loading="busy"
          autofocus
          @click="confirm"
        />
      </div>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed, shallowRef } from 'vue'
import { useDialogPluginComponent } from 'quasar'
import { useBetterAuthStore } from 'quasar-app-extension-better-auth-quasar'
import { passkeyIcon } from '../lib/icons.js'
import { useServerStore } from '../stores/server.js'

defineEmits([...useDialogPluginComponent.emits])

const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } = useDialogPluginComponent()
const auth = useBetterAuthStore()
const server = useServerStore()
const minutes = computed(() => server.info?.sudoMinutes ?? 15)
const busy = shallowRef(false)
const error = shallowRef('')

async function confirm() {
  busy.value = true
  error.value = ''
  const result = await auth.signInWithPasskey()
  busy.value = false
  if (result.error) error.value = result.error.message
  else onDialogOK()
}
</script>

<style scoped>
.sudo {
  width: 420px;
  max-width: 100%;
}
</style>

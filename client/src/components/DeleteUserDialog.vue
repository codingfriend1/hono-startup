<template>
  <q-dialog ref="dialogRef" @hide="onDialogHide">
    <q-card class="dialog surface q-pa-lg">
      <h2 class="page-title" style="font-size: 1.25rem">Delete this account?</h2>
      <p class="muted q-mt-sm">
        <strong class="text-body">{{ email }}</strong> and everything in it are deleted for good:
        their data, sessions, and passkeys. The audit log keeps its record. This can't be undone.
      </p>
      <q-form @submit="matches && onDialogOK()">
        <q-input
          v-model="typed"
          outlined
          autofocus
          :label="`Type ${email} to confirm`"
          autocomplete="off"
          spellcheck="false"
        />
        <div class="row justify-end q-gutter-sm q-pt-lg">
          <q-btn flat label="Cancel" @click="onDialogCancel" />
          <q-btn
            unelevated
            color="negative"
            type="submit"
            label="Delete account"
            :disable="!matches"
          />
        </div>
      </q-form>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed, shallowRef } from 'vue'
import { useDialogPluginComponent } from 'quasar'

const props = defineProps({ email: { type: String, required: true } })
defineEmits([...useDialogPluginComponent.emits])

const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } = useDialogPluginComponent()
const typed = shallowRef('')
const matches = computed(() => typed.value.trim().toLowerCase() === props.email.toLowerCase())
</script>

<style scoped>
.dialog {
  width: 460px;
  max-width: 100%;
}
.text-body {
  color: var(--ink);
}
</style>

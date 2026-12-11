<template>
  <q-dialog ref="dialogRef" @hide="onDialogHide">
    <q-card class="dialog surface q-pa-lg">
      <h2 class="page-title" style="font-size: 1.25rem">
        {{ count > 1 ? `Delete ${count} accounts?` : 'Delete this account?' }}
      </h2>
      <p v-if="count > 1" class="muted q-mt-sm">
        <strong class="text-body">{{ count }} accounts</strong> and everything in them are deleted
        for good: their data, sessions, and passkeys. The audit log keeps its record. This can't be
        undone.
      </p>
      <p v-else class="muted q-mt-sm">
        <strong class="text-body">{{ email }}</strong> and everything in it are deleted for good:
        their data, sessions, and passkeys. The audit log keeps its record. This can't be undone.
      </p>
      <q-form @submit="matches && onDialogOK()">
        <q-input
          v-model="typed"
          outlined
          autofocus
          :label="`Type ${confirmation} to confirm`"
          autocomplete="off"
          spellcheck="false"
        />
        <div class="row justify-end q-gutter-sm q-pt-lg">
          <q-btn flat label="Cancel" @click="onDialogCancel" />
          <q-btn
            unelevated
            color="negative"
            type="submit"
            :label="count > 1 ? `Delete ${count} accounts` : 'Delete account'"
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

const props = defineProps({
  email: { type: String, default: '' },
  // More than one: a bulk delete, confirmed by typing "delete N accounts".
  count: { type: Number, default: 1 },
})
defineEmits([...useDialogPluginComponent.emits])

const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } = useDialogPluginComponent()
const typed = shallowRef('')
const confirmation = computed(() =>
  props.count > 1 ? `delete ${props.count} accounts` : props.email,
)
const matches = computed(
  () => typed.value.trim().toLowerCase() === confirmation.value.toLowerCase(),
)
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

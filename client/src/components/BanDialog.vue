<template>
  <q-dialog ref="dialogRef" @hide="onDialogHide">
    <q-card class="dialog surface q-pa-lg">
      <h2 class="page-title" style="font-size: 1.25rem">Ban {{ email }}?</h2>
      <p class="muted q-mt-sm">
        They're signed out everywhere and can't sign in until the ban ends. You can unban them at
        any time.
      </p>
      <q-form class="q-gutter-md" @submit="onDialogOK({ reason: reason.trim(), days })">
        <q-input
          v-model="reason"
          outlined
          autofocus
          label="Reason"
          hint="Kept with the ban and in the audit log. They don't see it."
          maxlength="200"
        />
        <div>
          <div class="small muted q-mb-xs">How long</div>
          <q-btn-toggle
            v-model="days"
            no-caps
            unelevated
            toggle-color="primary"
            class="lengths"
            :options="[
              { label: '1 day', value: 1 },
              { label: '7 days', value: 7 },
              { label: '30 days', value: 30 },
              { label: 'Until unbanned', value: 0 },
            ]"
          />
        </div>
        <div class="row justify-end q-gutter-sm q-pt-sm">
          <q-btn flat label="Cancel" @click="onDialogCancel" />
          <q-btn unelevated color="negative" type="submit" label="Ban" />
        </div>
      </q-form>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { shallowRef } from 'vue'
import { useDialogPluginComponent } from 'quasar'

defineProps({ email: { type: String, required: true } })
defineEmits([...useDialogPluginComponent.emits])

const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } = useDialogPluginComponent()
const reason = shallowRef('')
const days = shallowRef(0)
</script>

<style scoped>
.dialog {
  width: 460px;
  max-width: 100%;
}
.lengths {
  flex-wrap: wrap;
  border: 1px solid var(--line);
}
</style>

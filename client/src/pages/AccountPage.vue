<template>
  <q-page class="page">
    <div class="page-header">
      <div>
        <h1>Your account</h1>
        <p class="muted q-mt-xs q-mb-none">Your email, passkeys, and sign-out.</p>
      </div>
    </div>
    <div class="account surface q-pa-lg">
      <BetterAuthAccount />
    </div>
  </q-page>
</template>

<style scoped>
.account {
  max-width: 640px;
}
</style>

<template>
  <div>
    <h1 class="page-title">There's nothing here</h1>
    <p class="muted q-mt-sm">The address may be mistyped, or the page has moved.</p>
    <q-btn
      unelevated
      color="primary"
      class="full-width q-mt-md"
      label="Go to the overview"
      :to="{ name: 'overview' }"
    />
  </div>
</template>

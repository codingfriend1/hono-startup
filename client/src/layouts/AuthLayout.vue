<template>
  <q-layout view="hHh lpR fFf">
    <q-page-container>
      <q-page class="auth column items-center justify-center q-pa-lg">
        <div class="auth__mark row items-center no-wrap q-mb-lg">
          <img :src="mark" alt="" width="32" height="32" />
          <span class="q-ml-sm">Admin</span>
        </div>
        <div class="auth__card surface">
          <router-view />
        </div>
      </q-page>
    </q-page-container>
  </q-layout>
</template>

<script setup>
import mark from '../assets/mark.svg'
</script>

<style scoped>
.auth {
  min-height: 100vh;
}
.auth__mark {
  font-size: 1.125rem;
  font-weight: 650;
}
.auth__card {
  width: 100%;
  max-width: 440px;
  padding: 32px;
}
@media (max-width: 599px) {
  .auth__card {
    padding: 24px 20px;
    border: 0;
    background: transparent;
  }
}
</style>

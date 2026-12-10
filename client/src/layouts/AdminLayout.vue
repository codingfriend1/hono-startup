<template>
  <q-layout view="lHh LpR lFf">
    <q-header v-if="!$q.screen.gt.sm" class="topbar" bordered>
      <q-toolbar>
        <q-btn flat round :icon="menuIcon" aria-label="Menu" @click="drawer = !drawer" />
        <q-toolbar-title class="section-title">{{ $route.meta.title }}</q-toolbar-title>
        <q-btn flat round :icon="searchIcon" aria-label="Find a user" @click="palette = true" />
      </q-toolbar>
    </q-header>

    <q-drawer v-model="drawer" show-if-above :width="232" :breakpoint="1023" bordered class="nav">
      <div class="column full-height no-wrap">
        <div class="nav__brand row items-center no-wrap q-px-md">
          <img :src="mark" alt="" width="28" height="28" />
          <div class="col q-ml-sm ellipsis">
            <div class="nav__app ellipsis">{{ server.info?.appName ?? 'Admin' }}</div>
            <div class="muted small">{{ server.info ? roleLabel(server.info.role) : 'Admin' }}</div>
          </div>
        </div>

        <button type="button" class="nav__search" @click="palette = true">
          <q-icon :name="searchIcon" size="18px" />
          <span class="col">Find a user</span>
          <kbd>{{ isMac ? '⌘' : 'Ctrl' }} K</kbd>
        </button>

        <nav class="q-px-sm" aria-label="Main">
          <q-list>
            <q-item
              v-for="link in links"
              :key="link.name"
              :to="{ name: link.name }"
              :exact="link.name === 'overview'"
              class="nav__link"
              active-class="nav__link--active"
              clickable
            >
              <q-item-section avatar><q-icon :name="link.icon" size="20px" /></q-item-section>
              <q-item-section>{{ link.label }}</q-item-section>
            </q-item>
          </q-list>
        </nav>

        <q-space />

        <div
          v-if="environment && environment !== 'production'"
          class="nav__env q-mx-md q-mb-sm small"
        >
          <strong>{{ environmentLabel }}</strong>
          <div>Changes here don't affect production.</div>
        </div>

        <q-separator />
        <q-item clickable class="q-py-md">
          <q-item-section avatar>
            <UserAvatar :email="auth.user?.email ?? ''" :name="auth.user?.name ?? ''" />
          </q-item-section>
          <q-item-section>
            <q-item-label class="ellipsis">{{ auth.user?.name || auth.user?.email }}</q-item-label>
            <q-item-label v-if="auth.user?.name" caption class="ellipsis">{{
              auth.user?.email
            }}</q-item-label>
          </q-item-section>
          <q-item-section side><q-icon :name="moreIcon" size="20px" /></q-item-section>
          <q-menu anchor="top right" self="bottom right" :offset="[0, 8]">
            <q-list style="min-width: 220px">
              <q-item v-close-popup clickable :to="{ name: 'account' }">
                <q-item-section avatar><q-icon :name="accountIcon" /></q-item-section>
                <q-item-section>Your account</q-item-section>
              </q-item>
              <q-item>
                <q-item-section avatar><q-icon :name="themeIcon" /></q-item-section>
                <q-item-section>
                  <q-btn-toggle
                    v-model="theme"
                    dense
                    unelevated
                    no-caps
                    toggle-color="primary"
                    size="sm"
                    aria-label="Theme"
                    :options="[
                      { label: 'Auto', value: 'auto' },
                      { label: 'Light', value: 'light' },
                      { label: 'Dark', value: 'dark' },
                    ]"
                  />
                </q-item-section>
              </q-item>
              <q-separator />
              <q-item v-close-popup clickable @click="signOut">
                <q-item-section avatar><q-icon :name="signOutIcon" /></q-item-section>
                <q-item-section>Sign out</q-item-section>
              </q-item>
            </q-list>
          </q-menu>
        </q-item>
      </div>
    </q-drawer>

    <q-page-container>
      <router-view />
    </q-page-container>

    <CommandPalette v-model="palette" />
  </q-layout>
</template>

<script setup>
import { computed, onMounted, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import { useQuasar } from 'quasar'
import { onKeyStroke, useLocalStorage } from '@vueuse/core'
import { useBetterAuthStore } from 'quasar-app-extension-better-auth-quasar'
import mark from '../assets/mark.svg'
import CommandPalette from '../components/CommandPalette.vue'
import UserAvatar from '../components/UserAvatar.vue'
import { roleLabel } from '../lib/roles.js'
import { useServerStore } from '../stores/server.js'
import {
  accountIcon,
  auditIcon,
  autoThemeIcon,
  darkIcon,
  healthIcon,
  lightIcon,
  menuIcon,
  moreIcon,
  overviewIcon,
  reviewIcon,
  searchIcon,
  signOutIcon,
  usersIcon,
} from '../lib/icons.js'

const $q = useQuasar()
const auth = useBetterAuthStore()
const server = useServerStore()
const router = useRouter()

const drawer = shallowRef(false)
const palette = shallowRef(false)
const theme = useLocalStorage('admin:theme', /** @type {'auto' | 'light' | 'dark'} */ ('auto'))
const themeIcon = computed(
  () => ({ auto: autoThemeIcon, light: lightIcon, dark: darkIcon })[theme.value],
)
const isMac = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '')

const links = [
  { name: 'overview', label: 'Overview', icon: overviewIcon },
  { name: 'users', label: 'Users', icon: usersIcon },
  { name: 'audit', label: 'Audit log', icon: auditIcon },
  { name: 'access-review', label: 'Access review', icon: reviewIcon },
  { name: 'health', label: 'Health', icon: healthIcon },
]

const environment = computed(() => server.info?.environment)
const environmentLabel = computed(() => {
  const name = environment.value ?? ''
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} environment`
})

onMounted(() => void server.load().catch(() => {}))

// Ctrl+K or ⌘K anywhere opens the search.
onKeyStroke('k', (event) => {
  if (!(event.metaKey || event.ctrlKey)) return
  event.preventDefault()
  palette.value = !palette.value
})

async function signOut() {
  await auth.signOut()
  await router.replace({ name: 'sign-in' })
}
</script>

<style scoped lang="scss">
.topbar {
  background: var(--surface);
  color: var(--ink);
  border-color: var(--line);
}
.nav {
  background: var(--surface);
}
:deep(.q-drawer--bordered) {
  border-color: var(--line);
}
.nav__brand {
  height: 64px;
}
.nav__app {
  font-weight: 650;
}
.nav__search {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 4px 12px 12px;
  padding: 7px 10px;
  font: inherit;
  color: var(--muted);
  text-align: left;
  background: var(--paper);
  border: 1px solid var(--line);
  border-radius: 8px;
  cursor: pointer;
  &:hover {
    border-color: color-mix(in srgb, var(--q-primary) 40%, var(--line));
  }
}
.nav__link {
  min-height: 38px;
  margin-bottom: 2px;
  border-radius: 8px;
  color: var(--ink);
  :deep(.q-item__section--avatar) {
    min-width: 32px;
    color: var(--muted);
  }
}
.nav__link--active {
  font-weight: 600;
  color: var(--q-primary);
  background: color-mix(in srgb, var(--q-primary) 10%, transparent);
  :deep(.q-item__section--avatar) {
    color: var(--q-primary);
  }
}
.nav__env {
  padding: 10px 12px;
  border-radius: 8px;
  color: var(--q-warning);
  background: color-mix(in srgb, var(--q-warning) 10%, transparent);
}
</style>

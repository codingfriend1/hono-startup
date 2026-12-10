<template>
  <q-dialog v-model="open" position="top" @show="onShow">
    <q-card class="palette surface">
      <q-input
        ref="input"
        v-model="query"
        borderless
        class="q-px-md"
        placeholder="Find a user by email or name, or go to a page"
        aria-label="Search"
        @keydown.down.prevent="move(1)"
        @keydown.up.prevent="move(-1)"
        @keydown.enter.prevent="choose(results[active])"
      >
        <template #prepend><q-icon :name="searchIcon" size="20px" /></template>
        <template #append><q-spinner v-if="searching" size="18px" color="primary" /></template>
      </q-input>
      <q-separator />
      <q-list class="q-py-sm" role="listbox">
        <q-item
          v-for="(result, index) in results"
          :key="result.key"
          clickable
          role="option"
          :aria-selected="index === active"
          :active="index === active"
          active-class="palette__active"
          class="q-mx-sm palette__item"
          @mouseenter="active = index"
          @click="choose(result)"
        >
          <q-item-section avatar>
            <UserAvatar
              v-if="result.user"
              :email="result.user.email"
              :name="result.user.name"
              :size="28"
            />
            <q-icon v-else :name="result.icon" size="20px" class="muted" />
          </q-item-section>
          <q-item-section>
            <q-item-label class="ellipsis">{{ result.label }}</q-item-label>
            <q-item-label v-if="result.caption" caption class="ellipsis">{{
              result.caption
            }}</q-item-label>
          </q-item-section>
          <q-item-section v-if="result.user" side>
            <UserBadges :user="result.user" />
          </q-item-section>
        </q-item>
        <div v-if="!results.length" class="q-pa-md muted text-center">
          No users match "{{ query }}".
        </div>
      </q-list>
      <div class="palette__hint muted small q-px-md q-py-sm">
        <kbd>↑</kbd> <kbd>↓</kbd> to move, <kbd>Enter</kbd> to open, <kbd>Esc</kbd> to close
      </div>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed, shallowRef, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { watchDebounced } from '@vueuse/core'
import { api, request } from '../lib/api.js'
import { accountIcon, auditIcon, overviewIcon, searchIcon, usersIcon } from '../lib/icons.js'
import UserAvatar from './UserAvatar.vue'
import UserBadges from './UserBadges.vue'

const open = defineModel({ type: Boolean, default: false })
const router = useRouter()
const input = useTemplateRef('input')

const query = shallowRef('')
const active = shallowRef(0)
const searching = shallowRef(false)
/** @type {import('vue').ShallowRef<import('../stores/users.js').UserSummary[]>} */
const users = shallowRef([])

const pages = [
  { key: 'overview', label: 'Overview', icon: overviewIcon, to: { name: 'overview' } },
  { key: 'users', label: 'Users', icon: usersIcon, to: { name: 'users' } },
  {
    key: 'banned',
    label: 'Banned users',
    icon: usersIcon,
    to: { name: 'users', query: { status: 'banned' } },
  },
  { key: 'audit', label: 'Audit log', icon: auditIcon, to: { name: 'audit' } },
  {
    key: 'failures',
    label: 'Failed sign-ins',
    icon: auditIcon,
    to: { name: 'audit', query: { outcome: 'failure', action: 'auth /sign-in' } },
  },
  { key: 'account', label: 'Your account', icon: accountIcon, to: { name: 'account' } },
]

/**
 * @typedef {{ key: string, label: string, caption?: string, icon?: string, user?: import('../stores/users.js').UserSummary, to: import('vue-router').RouteLocationRaw }} Result
 */

/** @type {import('vue').ComputedRef<Result[]>} */
const results = computed(() => {
  const text = query.value.trim().toLowerCase()
  const matchingPages = pages.filter((page) => !text || page.label.toLowerCase().includes(text))
  const people = users.value.map((user) => ({
    key: user.id,
    label: user.name || user.email,
    caption: user.name ? user.email : undefined,
    user,
    to: { name: 'user', params: { id: user.id } },
  }))
  return text ? [...people, ...matchingPages] : matchingPages
})

watch(results, () => (active.value = 0))

watchDebounced(
  query,
  async (text) => {
    if (!text.trim()) return void (users.value = [])
    searching.value = true
    try {
      const page = await request(() =>
        api.api.admin.users.$get({ query: { q: text.trim(), limit: '6' } }),
      )
      if (text === query.value) users.value = page.items
    } catch {
      users.value = []
    } finally {
      searching.value = false
    }
  },
  { debounce: 150 },
)

function onShow() {
  query.value = ''
  users.value = []
  input.value?.focus()
}

/** @param {number} step */
function move(step) {
  const count = results.value.length
  if (count) active.value = (active.value + step + count) % count
}

/** @param {Result | undefined} result */
function choose(result) {
  if (!result) return
  open.value = false
  void router.push(result.to)
}
</script>

<style scoped>
.palette {
  width: 600px;
  max-width: calc(100vw - 32px);
  margin-top: 12vh;
}
.palette__item {
  border-radius: 8px;
}
.palette__active {
  color: inherit;
  background: var(--hover);
}
.palette__hint {
  border-top: 1px solid var(--line);
}
</style>

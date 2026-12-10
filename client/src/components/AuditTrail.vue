<template>
  <div class="trail">
    <section v-for="day in days" :key="day.key" class="day">
      <h3 class="day__label">
        <span>{{ dayLabel(day.key) }}</span>
        <span class="muted num">{{ day.entries.length }}</span>
      </h3>
      <ol class="day__entries">
        <li
          v-for="entry in day.entries"
          :key="entry.id"
          class="entry"
          :class="[`entry--${entry.outcome}`, { 'entry--open': open === entry.id }]"
        >
          <button
            type="button"
            class="entry__row"
            :aria-expanded="open === entry.id"
            @click="open = open === entry.id ? null : entry.id"
          >
            <time
              class="entry__time muted num"
              :datetime="entry.createdAt"
              :title="fullDateTime(entry.createdAt)"
            >
              {{ time(entry.createdAt) }}
            </time>
            <span class="entry__node" :title="OUTCOMES[entry.outcome].label" />
            <span class="entry__text">
              <span class="entry__what">{{ describe(entry) }}</span>
              <span class="entry__who muted small">
                <span>{{ who(entry) }}</span>
                <span v-if="entry.targetEmail || entry.targetId" class="entry__target">
                  Affected {{ entry.targetEmail ?? 'a deleted account' }}
                </span>
              </span>
            </span>
            <span
              v-if="entry.outcome !== 'success'"
              class="entry__outcome small"
              :class="`text-${OUTCOMES[entry.outcome].color}`"
            >
              {{ OUTCOMES[entry.outcome].label }}
            </span>
          </button>

          <q-slide-transition>
            <dl v-if="open === entry.id" class="entry__details small">
              <div>
                <dt>When</dt>
                <dd>{{ fullDateTime(entry.createdAt) }}</dd>
              </div>
              <div>
                <dt>Result</dt>
                <dd>
                  {{ OUTCOMES[entry.outcome].label
                  }}<span v-if="entry.status" class="muted"> ({{ entry.status }})</span>
                </dd>
              </div>
              <div v-if="entry.actorId">
                <dt>By</dt>
                <dd>
                  <router-link
                    v-if="entry.actorEmail"
                    :to="{ name: 'user', params: { id: entry.actorId } }"
                    >{{ entry.actorEmail }}</router-link
                  >
                  <span v-else class="muted">Deleted account</span>
                </dd>
              </div>
              <div v-if="entry.targetId">
                <dt>Affected</dt>
                <dd>
                  <router-link
                    v-if="entry.targetEmail"
                    :to="{ name: 'user', params: { id: entry.targetId } }"
                    >{{ entry.targetEmail }}</router-link
                  >
                  <span v-else class="muted">Deleted account</span>
                </dd>
              </div>
              <div v-for="[key, value] in detailRows(entry)" :key="key">
                <dt>{{ key }}</dt>
                <dd>{{ value }}</dd>
              </div>
              <div>
                <dt>IP address</dt>
                <dd>{{ entry.ip ?? 'Unknown' }}</dd>
              </div>
              <div>
                <dt>Device</dt>
                <dd :title="entry.userAgent ?? ''">{{ deviceName(entry.userAgent) }}</dd>
              </div>
              <div>
                <dt>Request</dt>
                <dd class="ellipsis">{{ entry.method }} {{ entry.path }}</dd>
              </div>
              <div v-if="entry.requestId">
                <dt>Request ID</dt>
                <dd>
                  <button
                    type="button"
                    class="copy"
                    title="Copy request ID"
                    @click="copy(entry.requestId)"
                  >
                    {{ entry.requestId }}
                    <q-icon :name="copyIcon" size="14px" />
                  </button>
                </dd>
              </div>
            </dl>
          </q-slide-transition>
        </li>
      </ol>
    </section>
  </div>
</template>

<script setup>
import { computed, shallowRef } from 'vue'
import { useClipboard } from '@vueuse/core'
import { Notify } from 'quasar'
import { OUTCOMES, describe } from '../lib/actions.js'
import { dayKey, dayLabel, deviceName, fullDateTime, time } from '../lib/format.js'
import { copyIcon } from '../lib/icons.js'

const props = defineProps({
  entries: {
    type: /** @type {import('vue').PropType<import('../stores/audit.js').AuditEntry[]>} */ (Array),
    required: true,
  },
})

/** @type {import('vue').ShallowRef<string | null>} */
const open = shallowRef(null)

/** Entries grouped by the viewer's calendar day, newest first. */
const days = computed(() => {
  /** @type {{ key: string, entries: import('../stores/audit.js').AuditEntry[] }[]} */
  const groups = []
  for (const entry of props.entries) {
    const key = dayKey(entry.createdAt)
    const last = groups.at(-1)
    if (last?.key === key) last.entries.push(entry)
    else groups.push({ key, entries: [entry] })
  }
  return groups
})

/** Who did it: the signed-in person, or the email a sign-in was for. @param {import('../stores/audit.js').AuditEntry} entry */
function who(entry) {
  if (entry.actorEmail) return entry.actorEmail
  if (entry.actorId) return 'A deleted account'
  const tried = entry.details?.email
  return typeof tried === 'string' ? `Someone using ${tried}` : 'Someone signed out'
}

const LABELS = /** @type {Record<string, string>} */ ({
  email: 'Email',
  newEmail: 'New email',
  type: 'Code type',
  role: 'Role',
  banReason: 'Ban reason',
  banExpiresIn: 'Ban length',
  changed: 'Changed',
  emailSignInEnabled: 'Email sign-in',
})

/** The details the server kept, in words. @param {import('../stores/audit.js').AuditEntry} entry */
function detailRows(entry) {
  return Object.entries(entry.details ?? {}).map(([key, value]) => {
    let text = Array.isArray(value) ? value.join(', ') : String(value)
    if (key === 'banExpiresIn' && typeof value === 'number')
      text = `${Math.round(value / 86_400)} days`
    if (key === 'emailSignInEnabled') text = value ? 'On' : 'Off'
    return [LABELS[key] ?? key, text]
  })
}

const clipboard = useClipboard()
/** @param {string} text */
async function copy(text) {
  await clipboard.copy(text)
  Notify.create({ message: 'Request ID copied', timeout: 1500 })
}
</script>

<style scoped lang="scss">
.day + .day {
  margin-top: 8px;
}
.day__label {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  gap: 8px;
  align-items: baseline;
  margin: 0;
  padding: 10px 0 6px;
  font-size: 0.857rem;
  font-weight: 650;
  background: var(--trail-bg, var(--paper));
}
.day__entries {
  list-style: none;
  margin: 0;
  padding: 0;
}

// The trail: a line down the left, with a node for each entry colored by its outcome.
.entry {
  position: relative;
  --node: var(--trail);
}
.entry--failure {
  --node: var(--q-warning);
}
.entry--denied {
  --node: var(--q-negative);
}
.entry__row {
  display: grid;
  grid-template-columns: 72px 20px 1fr auto;
  align-items: start;
  width: 100%;
  padding: 8px 12px 8px 0;
  font: inherit;
  color: inherit;
  text-align: left;
  background: none;
  border: 0;
  border-radius: 8px;
  cursor: pointer;
  &:hover {
    background: var(--hover);
  }
}
.entry__time {
  padding-top: 1px;
  white-space: nowrap;
  padding-right: 8px;
  text-align: right;
  font-size: 0.857rem;
}
.entry__node {
  position: relative;
  align-self: stretch;
  &::before {
    content: '';
    position: absolute;
    top: -8px;
    bottom: -8px;
    left: 50%;
    width: 2px;
    margin-left: -1px;
    background: var(--trail);
  }
  &::after {
    content: '';
    position: absolute;
    top: 6px;
    left: 50%;
    width: 10px;
    height: 10px;
    margin-left: -5px;
    border-radius: 50%;
    background: var(--node);
    box-shadow: 0 0 0 3px var(--trail-bg, var(--paper));
  }
}
.entry--success .entry__node::after {
  background: var(--surface);
  border: 2px solid color-mix(in srgb, var(--q-positive) 70%, var(--trail));
}
.entry__text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding-left: 8px;
}
.entry__what {
  font-weight: 550;
}
.entry__who {
  display: flex;
  flex-wrap: wrap;
  column-gap: 12px;
  overflow-wrap: anywhere;
}
.entry__outcome {
  font-weight: 650;
  padding-top: 1px;
}
.entry__details {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 10px 24px;
  margin: 2px 12px 12px 100px;
  padding: 14px 16px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 8px;
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
}
.copy {
  display: inline-flex;
  gap: 4px;
  align-items: center;
  padding: 0;
  font: inherit;
  color: inherit;
  background: none;
  border: 0;
  cursor: pointer;
  text-align: left;
  overflow-wrap: anywhere;
}
@media (max-width: 599px) {
  .entry__row {
    grid-template-columns: 64px 16px 1fr;
  }
  .entry__outcome {
    grid-column: 3;
    padding-left: 8px;
  }
  .entry__details {
    margin-left: 12px;
  }
}
</style>

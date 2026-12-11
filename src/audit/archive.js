/**
 * A tamper-proof copy of the audit log, for the Safeguards Rule's activity logging
 * (16 CFR 314.4(c)(8)). The daily job writes each finished UTC day's entries to R2 as one
 * file, `audit-log/YYYY/MM/DD.ndjson` (one JSON entry per line).
 *
 * Protect the bucket with an R2 bucket lock, so nobody, admins included, can change or
 * delete a day once it's written; see docs/operations.md. Each file also records the
 * SHA-256 of its contents and of the day before, so a missing or edited day shows.
 *
 * The archive is optional: without the AUDIT_ARCHIVE binding the job skips it, and the
 * health page says so.
 */
import { and, asc, gte, lt } from 'drizzle-orm'
import { auditLog } from './audit-log.table.js'
import { DAY } from '../time.js'

/** How many finished days the job looks back over, to fill gaps after a failed run. */
export const ARCHIVE_DAYS_BACK = 7

/**
 * The parts of an R2 bucket the archive uses.
 *
 * @typedef {object} ArchiveBucket
 * @property {(key: string) => Promise<{ customMetadata?: Record<string, string> } | null>} head
 * @property {(key: string, value: string, options: { httpMetadata?: { contentType?: string }, customMetadata?: Record<string, string> }) => Promise<unknown>} put
 */

/** @param {Date} day */
export const archiveKey = (day) => {
  const date = day.toISOString().slice(0, 10)
  return `audit-log/${date.slice(0, 4)}/${date.slice(5, 7)}/${date.slice(8, 10)}.ndjson`
}

/** @param {string} text */
async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Writes each finished day in the last `ARCHIVE_DAYS_BACK` days that isn't archived yet,
 * oldest first. Days already in the bucket are left alone: with a bucket lock they can't be
 * replaced anyway.
 *
 * @param {any} db Drizzle database.
 * @param {ArchiveBucket} bucket
 * @param {{ now?: Date }} [options]
 * @returns {Promise<{ days: string[], entries: number }>} The days written, and their entries.
 */
export async function archiveAuditLog(db, bucket, { now = new Date() } = {}) {
  const today = new Date(Math.floor(now.getTime() / DAY) * DAY)
  const written = { days: /** @type {string[]} */ ([]), entries: 0 }
  let previousHash = ''
  for (let back = ARCHIVE_DAYS_BACK; back >= 1; back--) {
    const start = new Date(today.getTime() - back * DAY)
    const key = archiveKey(start)
    const existing = await bucket.head(key)
    if (existing) {
      previousHash = existing.customMetadata?.sha256 ?? ''
      continue
    }
    const rows = await db
      .select()
      .from(auditLog)
      .where(
        and(
          gte(auditLog.createdAt, start),
          lt(auditLog.createdAt, new Date(start.getTime() + DAY)),
        ),
      )
      .orderBy(asc(auditLog.createdAt), asc(auditLog.id))
    const text = rows
      .map((/** @type {any} */ row) =>
        JSON.stringify({ ...row, createdAt: row.createdAt.toISOString() }),
      )
      .join('\n')
    const hash = await sha256(text)
    await bucket.put(key, text, {
      httpMetadata: { contentType: 'application/x-ndjson' },
      customMetadata: { sha256: hash, previousSha256: previousHash, entries: String(rows.length) },
    })
    previousHash = hash
    written.days.push(start.toISOString().slice(0, 10))
    written.entries += rows.length
  }
  return written
}

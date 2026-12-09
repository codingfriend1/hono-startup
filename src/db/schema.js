/**
 * Every table in the app. Drizzle Kit reads this file to generate migrations.
 * Add a line here when you add a table to a feature.
 */
export * from '../auth/user.table.js'
export * from '../auth/session.table.js'
export * from '../auth/account.table.js'
export * from '../auth/verification.table.js'
export * from '../auth/passkey.table.js'
export * from '../auth/rate-limit.table.js'
export * from '../notes/note.table.js'

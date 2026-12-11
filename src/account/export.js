/**
 * A copy of everything this app stores about one person, for access requests: their
 * account, passkeys (without key material), sessions (without tokens), notes, and the audit
 * log entries about them. Columns are listed one by one, so a new secret column is never
 * exported by accident. When you add a table that holds someone's data, add it here too.
 */

/**
 * @param {import('@codingfriend1/hono-kit/types').Db} db
 * @param {string} userId
 * @returns {Promise<Record<string, unknown> | null>} Null when there is no such user.
 */
export async function exportUserData(db, userId) {
  const [person, activity] = await Promise.all([
    db.query.user.findFirst({
      where: { id: userId },
      columns: {
        id: true,
        name: true,
        email: true,
        emailVerified: true,
        image: true,
        role: true,
        banned: true,
        banReason: true,
        banExpires: true,
        emailSignInEnabled: true,
        createdAt: true,
        updatedAt: true,
      },
      with: {
        passkeys: {
          columns: { id: true, name: true, deviceType: true, backedUp: true, createdAt: true },
        },
        sessions: {
          columns: {
            id: true,
            signInMethod: true,
            ipAddress: true,
            userAgent: true,
            createdAt: true,
            updatedAt: true,
            expiresAt: true,
          },
        },
        notes: {
          columns: { id: true, title: true, body: true, createdAt: true, updatedAt: true },
          orderBy: { id: 'asc' },
        },
      },
    }),
    db.query.auditLog.findMany({
      where: { OR: [{ actorId: userId }, { targetId: userId }] },
      columns: {
        action: true,
        outcome: true,
        ip: true,
        userAgent: true,
        details: true,
        createdAt: true,
      },
      orderBy: { id: 'asc' },
    }),
  ])
  if (!person) return null
  const { passkeys, sessions, notes, ...account } = person
  // Dates become ISO 8601 strings when sent as JSON.
  return { exportedAt: new Date(), account, passkeys, sessions, notes, activity }
}

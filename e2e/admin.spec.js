import { expect, test } from '@playwright/test'
import { ageSessions, codeFrom, linkFrom, signUp } from './helpers.js'

/**
 * The admin journey end to end: first sign-in with an email code, adding a passkey, then
 * managing a user and finding it all in the audit log. The browser's passkeys come from a
 * virtual authenticator, so no device is needed.
 */
test('an admin signs in with a passkey, bans and unbans someone, and audits it', async ({
  page,
  request,
}) => {
  await signUp(request, 'ada@example.com')
  await signUp(request, 'bob@example.com', { failFirst: true })

  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })

  // First sign-in: an email code, then a passkey, which admin access needs.
  await page.goto('/admin/')
  await expect(page).toHaveURL(/\/admin\/sign-in/)
  await page.getByLabel('Email').fill('admin@example.com')
  const adminCode = await codeFrom('admin@example.com', () =>
    page.getByRole('button', { name: 'Continue', exact: true }).click(),
  )
  // A full code submits itself.
  await page.getByRole('textbox', { name: 'Passcode' }).fill(adminCode)
  await page.getByRole('button', { name: 'Create passkey' }).click()
  await expect(page.getByRole('heading', { name: 'Use your passkey' })).toBeVisible()
  await page.getByRole('button', { name: 'Use passkey' }).click()

  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()
  await expect(page.getByText('3 accounts')).toBeVisible()

  // Find Bob and ban him.
  await page.getByRole('link', { name: 'Users' }).click()
  await page.getByLabel('Search users').fill('bob')
  await page.getByRole('link', { name: 'bob@example.com' }).click()
  const panel = page.getByRole('region', { name: 'User bob@example.com' })
  await expect(panel.getByText('Failed attempts, 30 days')).toBeVisible()
  await panel.getByRole('button', { name: 'Ban' }).click()
  await page.getByLabel('Reason').fill('Spam')
  await page.getByRole('button', { name: 'Ban', exact: true }).last().click()
  await expect(page.getByText('Banned bob@example.com')).toBeVisible()
  await expect(panel.getByRole('heading', { name: 'Banned' })).toBeVisible()

  await panel.getByRole('button', { name: 'Unban' }).click()
  await expect(page.getByText('Unbanned bob@example.com')).toBeVisible()

  // Later, a change needs the passkey again (sudo mode), then goes ahead.
  await ageSessions(20)
  await panel.getByRole('button', { name: 'Ban', exact: true }).click()
  await page.getByLabel('Reason').fill('Spam again')
  await page.getByRole('button', { name: 'Ban', exact: true }).last().click()
  await expect(page.getByRole('heading', { name: "Confirm it's you" })).toBeVisible()
  await page.getByRole('button', { name: 'Use passkey' }).click()
  await expect(panel.getByRole('heading', { name: 'Banned' })).toBeVisible()
  await panel.getByRole('button', { name: 'Unban', exact: true }).click()
  await expect(panel.getByRole('heading', { name: 'Banned' })).toBeHidden()

  // His activity shows the ban, the unban, and the failed sign-in.
  await expect(panel.getByText('Unbanned a user').first()).toBeVisible()
  await panel.getByRole('tab', { name: 'Failed', exact: true }).click()
  await expect(panel.getByText('Email code sign-in failed')).toBeVisible()

  // And so does the audit log.
  await panel.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('link', { name: 'Audit log', exact: true }).click()
  await page.getByLabel('Search the audit log').fill('bob@example.com')
  await expect(page.getByText('Banned a user').first()).toBeVisible()

  // Give Ada the support role from the role menu.
  await page.getByRole('link', { name: 'Users', exact: true }).click()
  await page.getByLabel('Search users').fill('ada')
  await page.getByRole('link', { name: 'ada@example.com' }).click()
  const ada = page.getByRole('region', { name: 'User ada@example.com' })
  await ada.getByRole('button', { name: 'Role: User' }).click()
  await page.getByRole('button', { name: /^Support/ }).click()
  await expect(page.getByText('ada@example.com now has the Support role')).toBeVisible()
  await ada.getByRole('button', { name: 'Close' }).click()

  // Sign several people out at once.
  await page.getByLabel('Search users').fill('')
  await page.getByRole('checkbox').first().click() // select all on the page
  await page.getByRole('button', { name: 'Sign out everywhere' }).click()
  await expect(page.getByText(/^Signed out \d people$/)).toBeVisible()

  // The access review lists staff and records a review.
  await page.getByRole('link', { name: 'Access review' }).click()
  await expect(page.getByRole('cell', { name: /ada@example.com/ })).toBeVisible()
  await page.getByRole('button', { name: 'Mark review done' }).click()
  await page.getByLabel('Notes (optional)').fill('Ada joined support')
  await page.getByRole('button', { name: 'Mark done' }).click()
  await expect(page.getByText('Notes: Ada joined support')).toBeVisible()

  // The health page shows the checks.
  await page.getByRole('link', { name: 'Health' }).click()
  await expect(page.getByText('Security alerts')).toBeVisible()
  await expect(page.getByText('Database migrations')).toBeVisible()

  // Deleting your own account is confirmed by email: you stay signed in until you open the
  // link, which deletes the account and returns to sign-in.
  await page.goto('/admin/account')
  await page.getByRole('button', { name: 'Delete account' }).click()
  const link = await linkFrom('admin@example.com', () =>
    page.getByRole('button', { name: 'Yes, delete account' }).click(),
  )
  await expect(page.getByText('Check your email.')).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/account/)
  await page.goto(link)
  await expect(page).toHaveURL(/\/admin\/sign-in/)
  const after = await request.get('/api/auth/get-session', {
    headers: {
      cookie: (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join('; '),
    },
  })
  expect(await after.json()).toBeNull()
})

test("someone who isn't staff only gets their own account page", async ({ page, request }) => {
  await signUp(request, 'carol@example.com')
  await page.goto('/admin/sign-in')
  await page.getByLabel('Email').fill('carol@example.com')
  const carolCode = await codeFrom('carol@example.com', () =>
    page.getByRole('button', { name: 'Continue', exact: true }).click(),
  )
  // A full code submits itself.
  await page.getByRole('textbox', { name: 'Passcode' }).fill(carolCode)
  await page.getByRole('button', { name: 'Skip for now' }).click()
  await expect(page).toHaveURL(/\/admin\/me/)
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible()
  await page.goto('/admin/users')
  await expect(page).toHaveURL(/\/admin\/me/)

  // They can still delete their own account.
  await page.getByRole('button', { name: 'Delete account' }).click()
  const link = await linkFrom('carol@example.com', () =>
    page.getByRole('button', { name: 'Yes, delete account' }).click(),
  )
  await expect(page.getByText('Check your email.')).toBeVisible()
  await page.goto(link)
  await expect(page).toHaveURL(/\/admin\/sign-in/)
})

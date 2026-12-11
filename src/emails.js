/**
 * Wording of the emails that sign-in sends. Each function returns one email's subject and
 * text. Change the wording here; src/auth.js decides when each one is sent.
 */

/** How long sign-in codes and magic links last. */
export const SIGN_IN_MINUTES = 5

const ignore = "If you didn't ask for it, you can ignore this email."

/** @param {{ appName: string, otp: string }} values */
export const signInCode = ({ appName, otp }) => ({
  subject: `Your ${appName} sign-in code`,
  text: `Your sign-in code is ${otp}\n\nIt expires in ${SIGN_IN_MINUTES} minutes. ${ignore}`,
})

/** @param {{ appName: string, otp: string }} values */
export const changeEmailCode = ({ appName, otp }) => ({
  subject: `Confirm your new ${appName} email`,
  text: `Your code to confirm this as your new ${appName} email address is ${otp}\n\nIt expires in ${SIGN_IN_MINUTES} minutes. ${ignore}`,
})

/**
 * The email for any code the Email OTP plugin sends, picked by the code's type.
 *
 * @param {{ appName: string, otp: string, type: string }} values
 */
export const code = ({ type, ...values }) =>
  type === 'change-email' ? changeEmailCode(values) : signInCode(values)

/** @param {{ appName: string, url: string }} values */
export const magicLink = ({ appName, url }) => ({
  subject: `Sign in to ${appName}`,
  text: `Sign in to ${appName}:\n\n${url}\n\nThe link expires in ${SIGN_IN_MINUTES} minutes. ${ignore}`,
})

/**
 * Sent instead of a code or link when email sign-in is turned off for the account.
 * Replies go to SUPPORT_EMAIL.
 *
 * @param {{ appName: string }} values
 */
export const accountRecovery = ({ appName }) => ({
  subject: `Your ${appName} sign-in request`,
  text: `Someone asked to sign in to your ${appName} account by email, but email sign-in is turned off for it.\n\nIf you've lost your passkeys and need to get back in, reply to this email to ask for account recovery. An account representative needs to confirm that the request is genuine before they can send you a sign-in code.\n\n${ignore}`,
})

/** How long the link to confirm deleting an account lasts. */
export const DELETE_ACCOUNT_MINUTES = 30

/** @param {{ appName: string, url: string }} values */
export const deleteAccount = ({ appName, url }) => ({
  subject: `Confirm deleting your ${appName} account`,
  text: `To permanently delete your ${appName} account and everything in it, open this link on a device where you're signed in:\n\n${url}\n\nThe link expires in ${DELETE_ACCOUNT_MINUTES} minutes. If you didn't ask to delete your account, ignore this email and consider signing out of your other devices.`,
})

/** @param {{ appName: string }} values */
export const passkeyAdded = ({ appName }) => ({
  subject: `A passkey was added to your ${appName} account`,
  text: `A new passkey was just added to your ${appName} account. You can now use it to sign in.\n\nIf you didn't add it, sign in, remove the passkey from your account settings, and sign out of your other devices.`,
})

const notYou = 'If this was you, there is nothing to do.'

/** @param {{ appName: string }} values */
export const passkeyRemoved = ({ appName }) => ({
  subject: `A passkey was removed from your ${appName} account`,
  text: `A passkey was just removed from your ${appName} account, so it can no longer sign in.\n\n${notYou} If it wasn't, sign in, check your passkeys in your account settings, and sign out of your other devices.`,
})

/** @param {{ appName: string }} values */
export const passkeysReset = ({ appName }) => ({
  subject: `Your ${appName} passkeys were reset`,
  text: `An admin removed all passkeys from your ${appName} account and signed you out, usually because a passkey was lost.\n\nTo get back in, sign in with an email code, then add a new passkey when asked.\n\nIf you didn't ask for this, contact your ${appName} admin right away.`,
})

/**
 * Sent when someone signs in from a browser and system the account hasn't used lately.
 *
 * @param {{ appName: string, device: string, ip: string | null, when: Date }} values
 */
export const newDeviceSignIn = ({ appName, device, ip, when }) => ({
  subject: `New sign-in to your ${appName} account`,
  text: `Your ${appName} account was just signed in to from ${device}${ip ? ` (IP address ${ip})` : ''} at ${when.toUTCString()}.\n\n${notYou} If it wasn't, sign in, sign out of your other devices from your account settings, and check your passkeys.`,
})

/**
 * Sent to the old address after an email change, so the owner hears about it even if
 * someone else took the account.
 *
 * @param {{ appName: string, newEmail: string, supportEmail: string, byStaff: boolean }} values
 */
export const emailChanged = ({ appName, newEmail, supportEmail, byStaff }) => ({
  subject: `Your ${appName} email address was changed`,
  text: `The email address on your ${appName} account was ${byStaff ? 'changed by our support team' : 'changed'} to ${newEmail}. Emails about the account will go there from now on.\n\n${notYou} If it wasn't, reply to this email or write to ${supportEmail} right away.`,
})

/**
 * @param {{ appName: string, enabled: boolean, byStaff: boolean }} values
 */
export const emailSignInChanged = ({ appName, enabled, byStaff }) => ({
  subject: `Email sign-in was turned ${enabled ? 'on' : 'off'} for your ${appName} account`,
  text: enabled
    ? `${byStaff ? 'Our support team turned' : 'You turned'} on email sign-in for your ${appName} account, so sign-in codes and links sent to this address can sign in again.${byStaff ? ' This is usually how we help someone who lost their passkeys.' : ''}\n\n${notYou} If it wasn't, sign in with your passkey and turn email sign-in off in your account settings.`
    : `${byStaff ? 'Our support team turned' : 'You turned'} off email sign-in for your ${appName} account. From now on only your passkeys can sign in.\n\n${notYou} If it wasn't, sign in with a passkey and check your account settings.`,
})

/**
 * Sent when a person's staff role changes, so they know what they can now do.
 *
 * @param {{ appName: string, role: string }} values
 */
export const staffRoleChanged = ({ appName, role }) => ({
  subject: `Your ${appName} access changed`,
  text: `Your ${appName} account now has the role "${role}".\n\n${notYou} If you didn't expect it, reply to this email.`,
})

/**
 * A security alert for the people in SECURITY_EMAIL.
 *
 * @param {{ appName: string, title: string, lines: string[] }} values
 */
export const securityAlert = ({ appName, title, lines }) => ({
  subject: `[${appName} security] ${title}`,
  text: `${lines.join('\n')}\n\nSee the audit log in the admin panel for details.`,
})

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

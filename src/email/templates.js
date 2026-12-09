/**
 * @param {{ appName: string, otp: string }} params
 * @returns {{ subject: string, text: string }}
 */
export const signInCodeEmail = ({ appName, otp }) => ({
  subject: `Your ${appName} sign-in code`,
  text: `Your sign-in code is ${otp}\n\nIt expires in 5 minutes. If you didn't ask for it, you can ignore this email.`,
})

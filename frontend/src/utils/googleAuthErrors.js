/** Map Google / backend auth errors to user-facing copy (no secrets). */

export function formatGoogleAuthError(err) {
  if (!err) return "Unable to sign in with Google. Please try again."
  if (err.code === "GOOGLE_CANCELLED" || err.message?.includes("cancelled")) {
    return "Google sign-in was cancelled."
  }
  const apiMsg = err.response?.data?.message
  const code = err.response?.data?.code || err.code
  if (code === "GOOGLE_AUTH_NOT_CONFIGURED") {
    return "Google sign-in is not configured. Please use email and password."
  }
  if (apiMsg && typeof apiMsg === "string" && apiMsg.length < 200) {
    return apiMsg
  }
  if (err.message && !String(err.message).includes("status code")) {
    return err.message
  }
  return "Google sign-in failed. Please try again."
}

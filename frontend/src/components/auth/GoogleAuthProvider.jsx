import { GoogleOAuthProvider } from "@react-oauth/google"

/**
 * Provides Google Identity Services only when a public Client ID is configured.
 */
export default function GoogleAuthProvider({ children }) {
  const clientId = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim()
  if (!clientId) {
    return children
  }
  return <GoogleOAuthProvider clientId={clientId}>{children}</GoogleOAuthProvider>
}

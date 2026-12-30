import { useEffect, useRef, useState } from "react"
import { useGoogleOAuth } from "@react-oauth/google"
import { Loader2 } from "lucide-react"
import { useI18n } from "../../context/I18nContext"

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3.1l5.7-5.7C34.2 6.1 29.4 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.2-.1-2.3-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 16 19 12 24 12c3.1 0 5.8 1.2 8 3.1l5.7-5.7C34.2 6.1 29.4 4 24 4 16.3 4 9.6 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 10-2 13.6-5.2l-6.3-5.3C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-1.1 3.2-3.5 5.7-6.7 7.2l6.3 5.3C37.4 38.4 44 33 44 24c0-1.2-.1-2.3-.4-3.5z" />
    </svg>
  )
}

/**
 * Opens Google's account window from this button's click.
 * The rendered GIS iframe was ignoring clicks, so sign-in never started.
 */
function GoogleSignInButton({ onCredential, disabled = false, label }) {
  const clientRef = useRef(null)
  const finishRef = useRef(null)
  const onCredentialRef = useRef(onCredential)
  onCredentialRef.current = onCredential
  const { clientId, scriptLoadedSuccessfully } = useGoogleOAuth()

  useEffect(() => {
    const oauth2 = window.google?.accounts?.oauth2
    if (!scriptLoadedSuccessfully || !oauth2) return undefined
    const finish = (value) => {
      const deliver = finishRef.current
      finishRef.current = null
      deliver?.(value)
    }
    clientRef.current = oauth2.initTokenClient({
      client_id: clientId,
      scope: "openid email profile",
      callback: (response) => {
        if (response?.access_token) finish({ accessToken: response.access_token })
        else finish(null)
      },
      error_callback: (error) => finish(error?.type === "popup_failed_to_open" ? { blocked: true } : null),
    })
    return () => {
      clientRef.current = null
      finishRef.current = null
    }
  }, [clientId, scriptLoadedSuccessfully])

  const start = () => {
    const client = clientRef.current
    if (!client || disabled) {
      onCredentialRef.current?.(null)
      return
    }
    let settled = false
    finishRef.current = (value) => {
      if (settled) return
      settled = true
      onCredentialRef.current?.(value)
    }
    try {
      client.requestAccessToken({ prompt: "select_account" })
    } catch {
      finishRef.current?.(null)
      finishRef.current = null
    }
  }

  return (
    <button
      type="button"
      onClick={start}
      disabled={disabled || !scriptLoadedSuccessfully}
      className="flex h-11 w-full items-center justify-center gap-3 rounded-lg border border-[#dadce0] bg-white px-4 text-sm font-medium text-[#3c4043] shadow-sm transition hover:bg-[#f8f9fa] disabled:cursor-not-allowed disabled:opacity-60"
    >
      <GoogleMark />
      {label}
    </button>
  )
}

export default function ContinueWithGoogle({ onCredential, disabled = false, label = "Continue with Google" }) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const clientId = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim()

  if (!clientId) {
    return (
      <p className="text-center text-xs text-muted-foreground py-2">
        {t("auth.googleUnavailable")}
      </p>
    )
  }

  const handleCredential = async (credential) => {
    if (busy || disabled) return
    if (!credential) {
      onCredential?.(null)
      return
    }
    setBusy(true)
    try {
      await onCredential?.(credential)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative w-full">
      {(busy || disabled) && (
        <div
          className="absolute inset-0 z-10 flex items-center justify-center rounded-lg bg-background/60"
          aria-busy="true"
          aria-live="polite"
        >
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          <span className="sr-only">{label}…</span>
        </div>
      )}
      <GoogleSignInButton onCredential={handleCredential} disabled={busy || disabled} label={label} />
    </div>
  )
}

export function AuthDivider({ label = "OR" }) {
  return (
    <div className="relative my-5">
      <div className="absolute inset-0 flex items-center" aria-hidden>
        <div className="w-full border-t border-border" />
      </div>
      <div className="relative flex justify-center text-xs uppercase tracking-wide">
        <span className="bg-card px-3 text-muted-foreground font-medium">{label}</span>
      </div>
    </div>
  )
}

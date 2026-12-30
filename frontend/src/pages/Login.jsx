import { useState } from "react"
import { useNavigate, useLocation, Link, useSearchParams } from "react-router-dom"
import { Mail, Lock, Eye, EyeOff } from "lucide-react"
import { useToast } from "../hooks/useToast"
import { useAuth } from "../context/AuthContext"
import { useI18n } from "../context/I18nContext"
import ContinueWithGoogle, { AuthDivider } from "../components/auth/ContinueWithGoogle"
import AuthLayout from "../components/auth/AuthLayout"
import { formatGoogleAuthError } from "../utils/googleAuthErrors"

const Login = () => {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [error, setError] = useState("")
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const { login, loginWithGoogle } = useAuth()
  const { t } = useI18n()
  const { showSuccess, showError } = useToast()

  const redirectMessage =
    location.state?.message ||
    (searchParams.get("session") === "expired" ? t("auth.sessionExpired") : "")
  const returnPath = searchParams.get("from")
  const busy = isLoading || googleLoading

  const redirectAfterAuth = () => {
    const from = location.state?.from
    if (from?.pathname) {
      navigate(`${from.pathname}${from.search || ""}`, {
        replace: true,
        state: from.state,
      })
    } else if (returnPath && returnPath.startsWith("/")) {
      navigate(returnPath, { replace: true })
    } else {
      navigate("/", { replace: true })
    }
  }

  const handleGoogle = async (credential) => {
    setError("")
    if (credential?.blocked) {
      setError("The Google window was blocked. Allow popups for this site, then try again.")
      return
    }
    if (!credential?.accessToken) {
      setError("Google sign-in was cancelled.")
      return
    }
    setGoogleLoading(true)
    try {
      await loginWithGoogle(credential)
      showSuccess("Login successful!")
      redirectAfterAuth()
    } catch (err) {
      const msg = formatGoogleAuthError(err)
      setError(msg)
      showError(msg)
    } finally {
      setGoogleLoading(false)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError("")

    if (!email || !password) {
      setError("Please fill in all fields")
      return
    }

    if (!/\S+@\S+\.\S+/.test(email)) {
      setError("Please enter a valid email address")
      return
    }

    setIsLoading(true)

    try {
      await login({ email, password })
      showSuccess("Login successful!")
      redirectAfterAuth()
    } catch (err) {
      const errorMessage = err.response?.data?.message || err.message || "Login failed. Please try again."
      setError(errorMessage)
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <AuthLayout
      title={t("auth.welcome")}
      subtitle={t("auth.signInLead")}
      footer={
        <>
          <p className="text-center text-muted-foreground text-sm">
            {t("auth.noAccount")}{" "}
            <Link to="/signup" className="text-[color:var(--tp-blue)] hover:underline font-semibold">
              {t("auth.createNow")}
            </Link>
          </p>
          <p className="text-center text-muted-foreground mt-2 text-sm">
            <Link to="/forgot-password" className="text-[color:var(--tp-blue)] hover:underline font-semibold">
              {t("auth.forgot")}
            </Link>
          </p>
        </>
      }
    >
      <div className="space-y-5">
          {redirectMessage && (
            <div className="bg-sky-50 border border-sky-100 text-foreground px-4 py-3 rounded-xl text-sm dark:bg-sky-500/10 dark:border-sky-500/20">
              {redirectMessage}
            </div>
          )}
          {error && (
            <div
              role="alert"
              className="bg-red-50 border border-red-100 text-red-700 px-4 py-3 rounded-xl text-sm font-medium"
            >
              {error}
            </div>
          )}

          <ContinueWithGoogle onCredential={handleGoogle} disabled={busy} />
          <AuthDivider />

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-1">
              <label htmlFor="email" className="form-label">
                {t("auth.email")}
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-[18px] w-[18px] text-gray-400 pointer-events-none" />
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="form-input pl-10"
                  disabled={busy}
                  autoComplete="email"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="password" className="form-label">
                {t("auth.password")}
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-[18px] w-[18px] text-gray-400 pointer-events-none" />
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t("auth.passwordPlaceholder")}
                  className="form-input pl-10 pr-11"
                  disabled={busy}
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1 rounded-md hover:bg-gray-100 transition-colors"
                  disabled={busy}
                  aria-label={showPassword ? t("auth.hidePassword") : t("auth.showPassword")}
                >
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full h-11 bg-[color:var(--tp-blue)] text-[#062810] py-2.5 rounded-xl font-semibold shadow-sm hover:bg-[color:var(--tp-blue-hover)] transition-all disabled:opacity-50 disabled:cursor-not-allowed mt-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#067a32]"
            >
              {isLoading ? t("auth.signingIn") : t("auth.signIn")}
            </button>
          </form>
      </div>
    </AuthLayout>
  )
}

export default Login

import { useState } from "react"
import { useNavigate, useLocation, Link } from "react-router-dom"
import { Mail, Lock, User, Eye, EyeOff } from "lucide-react"
import { useToast } from "../hooks/useToast"
import { useAuth } from "../context/AuthContext"
import { useI18n } from "../context/I18nContext"
import ContinueWithGoogle, { AuthDivider } from "../components/auth/ContinueWithGoogle"
import AuthLayout from "../components/auth/AuthLayout"
import { formatGoogleAuthError } from "../utils/googleAuthErrors"

const Signup = () => {
  const { t } = useI18n()
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    confirmPassword: "",
  })
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [error, setError] = useState("")
  const navigate = useNavigate()
  const location = useLocation()
  const { signup, loginWithGoogle } = useAuth()
  const { showSuccess, showError } = useToast()
  const busy = isLoading || googleLoading

  const handleChange = (e) => {
    const { name, value } = e.target
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }))
  }

  const redirectAfterAuth = () => {
    const from = location.state?.from
    if (from?.pathname) {
      navigate(`${from.pathname}${from.search || ""}`, { replace: true })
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
      showSuccess("Account ready — signed in with Google")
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

    if (!formData.name || !formData.email || !formData.password || !formData.confirmPassword) {
      setError("Please fill in all fields")
      return
    }

    if (formData.name.length < 2) {
      setError("Name must be at least 2 characters long")
      return
    }

    if (!/\S+@\S+\.\S+/.test(formData.email)) {
      setError("Please enter a valid email address")
      return
    }

    if (formData.password.length < 6) {
      setError("Password must be at least 6 characters long")
      return
    }

    if (formData.password !== formData.confirmPassword) {
      setError("Passwords do not match")
      return
    }

    setIsLoading(true)

    try {
      await signup({
        name: formData.name,
        email: formData.email,
        password: formData.password,
        confirmPassword: formData.confirmPassword,
      })
      showSuccess("Account created successfully!")
      redirectAfterAuth()
    } catch (err) {
      const errorMessage = err.response?.data?.message || err.message || "Sign up failed. Please try again."
      setError(errorMessage)
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <AuthLayout
      title={t("auth.createTitle")}
      subtitle={t("auth.createLead")}
      footer={
        <p className="text-center text-muted-foreground text-sm">
          {t("auth.haveAccount")}{" "}
          <Link to="/login" className="text-[color:var(--tp-blue)] hover:underline font-semibold">
            {t("navigation.signIn")}
          </Link>
        </p>
      }
    >
      <div className="space-y-5">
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
            <label htmlFor="name" className="form-label">
              Full Name
            </label>
            <div className="relative">
              <User className="absolute left-3.5 top-1/2 -translate-y-1/2 h-[18px] w-[18px] text-gray-400 pointer-events-none" />
              <input
                id="name"
                name="name"
                type="text"
                value={formData.name}
                onChange={handleChange}
                placeholder="Enter your full name"
                className="form-input pl-10"
                disabled={busy}
                autoComplete="name"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="email" className="form-label">
              Email Address
            </label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-[18px] w-[18px] text-gray-400 pointer-events-none" />
              <input
                id="email"
                name="email"
                type="email"
                value={formData.email}
                onChange={handleChange}
                placeholder="name@example.com"
                className="form-input pl-10"
                disabled={busy}
                autoComplete="email"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="password" className="form-label">
              Password
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-[18px] w-[18px] text-gray-400 pointer-events-none" />
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                value={formData.password}
                onChange={handleChange}
                placeholder="Create a password"
                className="form-input pl-10 pr-11"
                disabled={busy}
                autoComplete="new-password"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1 rounded-md hover:bg-gray-100 transition-colors"
                disabled={busy}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
            <p className="text-xs text-muted-foreground">At least 6 characters</p>
          </div>

          <div className="space-y-1">
            <label htmlFor="confirmPassword" className="form-label">
              Confirm Password
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-[18px] w-[18px] text-gray-400 pointer-events-none" />
              <input
                id="confirmPassword"
                name="confirmPassword"
                type={showConfirmPassword ? "text" : "password"}
                value={formData.confirmPassword}
                onChange={handleChange}
                placeholder="Confirm your password"
                className="form-input pl-10 pr-11"
                disabled={busy}
                autoComplete="new-password"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1 rounded-md hover:bg-gray-100 transition-colors"
                disabled={busy}
                aria-label={showConfirmPassword ? "Hide password" : "Show password"}
              >
                {showConfirmPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full h-11 bg-[color:var(--tp-blue)] text-[#062810] py-2.5 rounded-xl font-semibold shadow-sm hover:bg-[color:var(--tp-blue-hover)] transition-all disabled:opacity-50 disabled:cursor-not-allowed mt-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#067a32]"
          >
            {isLoading ? "Creating Account..." : "Sign Up"}
          </button>
        </form>
      </div>
    </AuthLayout>
  )
}

export default Signup

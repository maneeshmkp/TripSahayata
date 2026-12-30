import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { ArrowLeft, Lock, ShieldCheck } from "lucide-react"
import { premiumAPI, paymentAPI } from "../services/api"
import { useAuth } from "../context/AuthContext"
import { useI18n } from "../context/I18nContext"
import { fill } from "../i18n/translate.js"
import { formatPremiumCheckoutError } from "../utils/premiumCheckoutErrors"
import {
  planDisplayName,
  isRecommendedPlan,
  assertCheckoutAmountSafe,
  cancellationBannerCopy,
  failureBannerCopy,
  PREMIUM_UI_STATES,
  isRazorpayTestKey,
  buildRazorpayMethodOptions,
} from "../utils/premiumPlanUi"
import PremiumHero from "../components/premium/PremiumHero"
import PremiumBenefits from "../components/premium/PremiumBenefits"
import PremiumPlanCard from "../components/premium/PremiumPlanCard"
import PremiumPlanComparison from "../components/premium/PremiumPlanComparison"
import PremiumFaq from "../components/premium/PremiumFaq"
import SeoHead from "../components/landing/SeoHead"
import CouponInput from "../components/premium/CouponInput"
import PaymentDetailsPanel from "../components/premium/PaymentDetailsPanel"
import BillingCyclePicker from "../components/premium/BillingCyclePicker"
import {
  TrialOfferCard,
  TrialStatusCard,
  TrialExpiredCard,
  PremiumStatusCard,
} from "../components/premium/TrialStatusCard"
import PaymentStatusBanner from "../components/premium/PaymentStatusBanner"
import PaymentHistory from "../components/premium/PaymentHistory"
import {
  FALLBACK_PLANS,
  PREMIUM_GREEN as G,
  formatInrFromPaise,
  planShortName,
  sortPlansForPricingGrid,
} from "../components/premium/premiumCopy"

const UI = PREMIUM_UI_STATES

function loadRazorpayScript() {
  return new Promise((resolve, reject) => {
    if (typeof window !== "undefined" && window.Razorpay) {
      resolve(window.Razorpay)
      return
    }
    const existing = document.querySelector('script[data-razorpay="checkout"]')
    if (existing) {
      if (window.Razorpay) {
        resolve(window.Razorpay)
        return
      }
      existing.addEventListener("load", () => resolve(window.Razorpay))
      existing.addEventListener("error", () => reject(new Error("Failed to load Razorpay")))
      return
    }
    const script = document.createElement("script")
    script.src = "https://checkout.razorpay.com/v1/checkout.js"
    script.async = true
    script.dataset.razorpay = "checkout"
    script.onload = () => resolve(window.Razorpay)
    script.onerror = () => reject(new Error("Failed to load Razorpay Checkout"))
    document.body.appendChild(script)
  })
}

function newIdempotencyKey(prefix = "prem") {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return `${prefix}-${crypto.randomUUID()}`
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * TravelPlan Premium — pricing (plans) → checkout (billing + coupon + Razorpay).
 */
export default function PremiumUpgrade() {
  const navigate = useNavigate()
  const { user, isAuthenticated } = useAuth()
  const { t } = useI18n()
  const localizedPlan = (plan) => {
    const key = plan?.planKey || String(plan?.code || "").replace(/^premium_/, "")
    if (key === "annual") return t("premium.plan.annual")
    if (key === "half_yearly") return t("premium.plan.halfYearly")
    if (key === "quarterly") return t("premium.plan.quarterly")
    return planShortName(plan)
  }
  const [view, setView] = useState("plans")
  const [plans, setPlans] = useState(FALLBACK_PLANS)
  const [status, setStatus] = useState(null)
  const [loadError, setLoadError] = useState("")
  const [selectedPlanCode, setSelectedPlanCode] = useState("premium_annual")
  const [uiState, setUiState] = useState(UI.PLAN_SELECTED)
  const [banner, setBanner] = useState({ tone: "", text: "" })
  const [trialBusy, setTrialBusy] = useState(false)
  const [couponBusy, setCouponBusy] = useState(false)
  const [couponQuote, setCouponQuote] = useState(null)
  const [couponError, setCouponError] = useState("")
  const [recommendedCoupons, setRecommendedCoupons] = useState([])
  const [payMethod, setPayMethod] = useState("upi")
  const [phone, setPhone] = useState("")
  const [phoneError, setPhoneError] = useState("")
  const [payPanelError, setPayPanelError] = useState("")
  const [checkoutIsTestKey, setCheckoutIsTestKey] = useState(false)
  const pollRef = useRef(null)
  const checkoutOpenRef = useRef(false)

  const refreshStatus = useCallback(async () => {
    if (!isAuthenticated) return null
    const res = await premiumAPI.status()
    const data = res.data?.data || null
    setStatus(data)
    if (data?.plans?.length) setPlans(data.plans)
    return data
  }, [isAuthenticated])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const plansRes = await premiumAPI.plans()
        const list = plansRes.data?.data
        if (!cancelled && Array.isArray(list) && list.length) {
          setPlans(list)
          const annual = list.find((p) => isRecommendedPlan(p) || p.recommended)
          if (annual) setSelectedPlanCode(annual.code)
        }
      } catch {
        /* FALLBACK_PLANS */
      }

      if (!isAuthenticated) {
        if (!cancelled) setUiState(UI.PLAN_SELECTED)
        return
      }

      try {
        const data = await refreshStatus()
        if (cancelled) return
        if (data?.premiumActive && data?.state === "PAID_ACTIVE") {
          setUiState(UI.PREMIUM_ACTIVE)
        } else {
          setUiState(UI.PLAN_SELECTED)
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err.response?.data?.message || err.message || "Unable to load Premium status")
        }
      }
    })()
    return () => {
      cancelled = true
      if (pollRef.current) clearInterval(pollRef.current)
    }
  }, [isAuthenticated, refreshStatus])

  const gridPlans = useMemo(() => sortPlansForPricingGrid(plans), [plans])
  const selectedPlan = useMemo(
    () => plans.find((p) => p.code === selectedPlanCode) || gridPlans[0] || null,
    [plans, gridPlans, selectedPlanCode],
  )

  const entitlement = status?.entitlement
  const expiresAt = entitlement?.expiresAt || entitlement?.trialEndAt
  const accessState = status?.state || (isAuthenticated ? "FREE_ELIGIBLE_FOR_TRIAL" : "GUEST")
  const showTrialCta = isAuthenticated && accessState === "FREE_ELIGIBLE_FOR_TRIAL"
  const isPaidActive = accessState === "PAID_ACTIVE"
  const isTrialing = accessState === "TRIALING"
  const isTrialExpired = accessState === "TRIAL_EXPIRED"

  const checkoutLocked =
    uiState === UI.CHECKOUT_LOADING ||
    uiState === UI.PAYMENT_VERIFYING ||
    checkoutOpenRef.current

  const clearCoupon = () => {
    setCouponQuote(null)
    setCouponError("")
  }

  const goCheckout = (plan) => {
    if (isPaidActive && view === "plans") {
      setView("checkout")
      return
    }
    if (plan?.code) setSelectedPlanCode(plan.code)
    clearCoupon()
    setView("checkout")
    setBanner({ tone: "", text: "" })
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  const pollUntilActiveOrTimeout = useCallback(
    async (paymentId) => {
      setUiState(UI.PAYMENT_VERIFYING)
      setBanner({ tone: "info", text: "Verifying payment..." })
      let attempts = 0
      return new Promise((resolve) => {
        if (pollRef.current) clearInterval(pollRef.current)
        pollRef.current = setInterval(async () => {
          attempts += 1
          try {
            if (paymentId) await paymentAPI.get(paymentId).catch(() => null)
            const data = await refreshStatus()
            if (data?.premiumActive && data?.state === "PAID_ACTIVE") {
              clearInterval(pollRef.current)
              pollRef.current = null
              setUiState(UI.PAYMENT_SUCCESS)
              setBanner({
                tone: "success",
                text: "Payment successful. Your Premium access is now active.",
              })
              setView("plans")
              resolve(true)
              return
            }
          } catch {
            /* keep polling */
          }
          if (attempts >= 24) {
            clearInterval(pollRef.current)
            pollRef.current = null
            setUiState(UI.PLAN_SELECTED)
            setBanner({
              tone: "info",
              text: "Payment verification pending. Refresh this page in a moment if Premium is not active yet.",
            })
            resolve(false)
          }
        }, 2500)
      })
    },
    [refreshStatus],
  )

  const startTrial = async () => {
    if (!isAuthenticated) {
      navigate("/login", { state: { from: { pathname: "/premium" } } })
      return
    }
    setBanner({ tone: "", text: "" })
    setTrialBusy(true)
    try {
      await premiumAPI.startTrial()
      await refreshStatus()
      setBanner({
        tone: "success",
        text: "Your 3-day free trial is active. No payment was charged.",
      })
    } catch (err) {
      const text = formatPremiumCheckoutError(err, { isDev: Boolean(import.meta.env.DEV) })
      setBanner({ tone: "error", text: text || "Unable to start free trial." })
    } finally {
      setTrialBusy(false)
    }
  }

  const validateCoupon = async (code) => {
    if (!selectedPlan) return
    if (!isAuthenticated) {
      navigate("/login", { state: { from: { pathname: "/premium" } } })
      return
    }
    setCouponBusy(true)
    setCouponError("")
    try {
      const res = await premiumAPI.validateCoupon({
        couponCode: code,
        planId: selectedPlan.code,
      })
      const data = res.data?.data
      setCouponQuote(data)
      setRecommendedCoupons(data?.recommended || [])
    } catch (err) {
      setCouponQuote(null)
      setCouponError(err.response?.data?.message || err.message || "Invalid coupon")
    } finally {
      setCouponBusy(false)
    }
  }

  // Re-validate coupon when plan changes on checkout
  useEffect(() => {
    if (view !== "checkout") return
    if (!couponQuote?.couponCode || !selectedPlan) return
    ;(async () => {
      try {
        const res = await premiumAPI.validateCoupon({
          couponCode: couponQuote.couponCode,
          planId: selectedPlan.code,
        })
        setCouponQuote(res.data?.data)
        setCouponError("")
      } catch (err) {
        setCouponQuote(null)
        setCouponError(err.response?.data?.message || "Coupon not valid for this plan")
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when plan code changes
  }, [selectedPlanCode, view])

  const continueToPayment = async () => {
    if (!selectedPlan || checkoutLocked || isPaidActive) return

    if (!isAuthenticated) {
      navigate("/login", { state: { from: { pathname: "/premium" } } })
      return
    }

    setPhoneError("")
    setPayPanelError("")
    if (payMethod === "upi") {
      if (!/^\d{10}$/.test(phone)) {
        setPhoneError("Enter a valid 10-digit mobile number")
        return
      }
    }

    setBanner({ tone: "info", text: "Preparing secure payment..." })
    setUiState(UI.CHECKOUT_LOADING)
    checkoutOpenRef.current = true

    try {
      const createRes = await premiumAPI.checkout(
        {
          planId: selectedPlan.code,
          couponCode: couponQuote?.valid ? couponQuote.couponCode : undefined,
        },
        { idempotencyKey: newIdempotencyKey("premium-pay") },
      )
      const payload = createRes.data?.data
      if (payload?.alreadyPaid) {
        await refreshStatus()
        setUiState(UI.PAYMENT_SUCCESS)
        setBanner({
          tone: "success",
          text: "Payment successful. Your Premium access is now active.",
        })
        setView("plans")
        return
      }

      const checkout = payload?.checkout
      const payment = payload?.payment
      const plan = payload?.plan
      const pricing = payload?.pricing
      const finalAmount = Number(pricing?.finalAmountPaise ?? checkout?.amount)
      const catalogAmount = Number(pricing?.catalogAmountPaise ?? plan?.amount ?? selectedPlan.amount)

      if (!checkout?.keyId || !checkout?.orderId) {
        throw new Error("Payment checkout was not created")
      }
      if (Number(checkout.amount) !== finalAmount) {
        throw new Error("Checkout amount does not match server quote")
      }
      if (!assertCheckoutAmountSafe(checkout.amount, { catalogAmount })) {
        throw new Error("Unexpected authorization amount — refusing to open checkout")
      }

      const testKey = isRazorpayTestKey(checkout.keyId)
      setCheckoutIsTestKey(testKey)
      if (testKey && payMethod === "upi") {
        setBanner({
          tone: "info",
          text: "Razorpay Test Mode: UPI QR may be blurred. Use Show QR carefully, or switch to Other Options (card).",
        })
      } else {
        setBanner({ tone: "info", text: "Waiting for payment..." })
      }

      const Razorpay = await loadRazorpayScript()
      const methodOpts = buildRazorpayMethodOptions(payMethod, checkout.keyId)
      const contact = payMethod === "upi" && phone ? `+91${phone}` : undefined

      await new Promise((resolve, reject) => {
        const rzp = new Razorpay({
          key: checkout.keyId,
          amount: Number(checkout.amount),
          currency: checkout.currency || "INR",
          order_id: checkout.orderId,
          name: "TravelPlan",
          description: `${planDisplayName(selectedPlan)} Premium`,
          prefill: {
            name: user?.name || "",
            email: user?.email || "",
            ...(contact ? { contact } : {}),
          },
          notes: {
            productCode: selectedPlan.code,
            paymentId: payment?.id || "",
            couponCode: pricing?.couponCode || "",
            preferredMethod: payMethod,
          },
          theme: { color: G.main },
          ...(methodOpts.method ? { method: methodOpts.method } : {}),
          ...(methodOpts.config ? { config: methodOpts.config } : {}),
          handler: async (response) => {
            try {
              setUiState(UI.PAYMENT_VERIFYING)
              setBanner({ tone: "info", text: "Verifying payment..." })
              if (payment?.id && response?.razorpay_payment_id) {
                await paymentAPI.verify(payment.id, {
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_signature: response.razorpay_signature,
                })
              }
              await pollUntilActiveOrTimeout(payment?.id)
              resolve()
            } catch (err) {
              setUiState(UI.PAYMENT_FAILED)
              reject(err)
            }
          },
          modal: {
            ondismiss: () => reject(new Error("Checkout closed")),
          },
        })
        rzp.on("payment.failed", () => reject(new Error("PAYMENT_FAILED")))
        rzp.open()
      })
    } catch (err) {
      const msg = err?.message || ""
      if (msg === "Checkout closed" || msg === "Checkout dismissed") {
        setUiState(UI.PAYMENT_CANCELLED)
        setPayPanelError(cancellationBannerCopy())
        setBanner({ tone: "neutral", text: cancellationBannerCopy() })
      } else if (msg === "PAYMENT_FAILED") {
        setUiState(UI.PAYMENT_FAILED)
        setBanner({ tone: "error", text: failureBannerCopy() })
      } else {
        setUiState(UI.PAYMENT_FAILED)
        const text = formatPremiumCheckoutError(err, { isDev: Boolean(import.meta.env.DEV) })
        setBanner({ tone: "error", text: text || failureBannerCopy() })
      }
    } finally {
      checkoutOpenRef.current = false
      setUiState((prev) => (prev === UI.CHECKOUT_LOADING ? UI.PLAN_SELECTED : prev))
    }
  }

  /* ---------- Checkout view (billing + coupon) ---------- */
  if (view === "checkout") {
    const saveLine =
      selectedPlan?.saveVsQuarterlyYearPaise > 0
        ? formatInrFromPaise(selectedPlan.saveVsQuarterlyYearPaise)
        : null
    const totalPay = couponQuote?.valid
      ? couponQuote.finalAmountPaise
      : selectedPlan?.amount

    return (
      <div className="min-h-screen bg-background pb-24 text-foreground">
        <div className="max-w-5xl mx-auto px-4 py-8 sm:py-12">
          <button
            type="button"
            onClick={() => setView("plans")}
            className="mb-6 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Back to plans
          </button>

          <h1 className="mb-8 font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Upgrade to Premium
          </h1>

          <PaymentStatusBanner
            tone={banner.tone}
            text={banner.text}
            loading={uiState === UI.CHECKOUT_LOADING || uiState === UI.PAYMENT_VERIFYING}
          />

          <div className="grid lg:grid-cols-2 gap-8 lg:gap-12 items-start">
            <section aria-labelledby="billing-heading">
              <h2 id="billing-heading" className="mb-4 text-lg font-bold text-foreground">
                Choose a billing cycle
              </h2>
              <BillingCyclePicker
                plans={plans}
                selectedCode={selectedPlanCode}
                onSelect={(code) => {
                  setSelectedPlanCode(code)
                  clearCoupon()
                }}
                disabled={checkoutLocked || isPaidActive}
              />

              {selectedPlan ? (
                <div className="mt-6 flex items-end justify-between border-t border-border pt-5">
                  <div>
                    <p className="text-sm font-medium text-muted-foreground">Total</p>
                    {saveLine && !couponQuote?.valid ? (
                      <p className="text-sm font-semibold" style={{ color: G.main }}>
                        {saveLine} saved vs quarterly
                      </p>
                    ) : null}
                    {couponQuote?.valid ? (
                      <p className="text-sm font-semibold" style={{ color: G.main }}>
                        {formatInrFromPaise(couponQuote.discountPaise)} coupon savings
                      </p>
                    ) : null}
                  </div>
                  <p className="text-xl font-bold text-foreground">
                    {formatInrFromPaise(totalPay)}
                    <span className="text-sm font-medium text-muted-foreground">
                      {" "}
                      /{" "}
                      {selectedPlan.durationMonths === 12
                        ? "year"
                        : `${selectedPlan.durationMonths} mo`}
                    </span>
                  </p>
                </div>
              ) : null}

              <div className="mt-6 border-t border-border pt-5">
                <CouponInput
                  planCode={selectedPlan?.code}
                  quote={couponQuote}
                  error={couponError}
                  busy={couponBusy}
                  onValidate={validateCoupon}
                  onClear={clearCoupon}
                  recommended={
                    recommendedCoupons.length
                      ? recommendedCoupons
                      : selectedPlanCode === "premium_annual"
                        ? [
                            {
                              code: "TRAVEL200",
                              label: "₹200 OFF",
                              blurb: "Extra ₹200 off when billed annually.",
                            },
                            {
                              code: "GOPREMIUM",
                              label: "20% OFF",
                              blurb: "Extra 20% off when billed annually.",
                            },
                          ]
                        : [{ code: "SAVE10", label: "10% OFF", blurb: "10% off any Premium plan." }]
                  }
                />
              </div>
            </section>

            <section
              aria-labelledby="payment-heading"
              className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6 lg:sticky lg:top-20"
            >
              <PaymentDetailsPanel
                plan={selectedPlan}
                quote={couponQuote}
                payMethod={payMethod}
                onPayMethodChange={(m) => {
                  setPayMethod(m)
                  setPhoneError("")
                  setPayPanelError("")
                }}
                phone={phone}
                onPhoneChange={(v) => {
                  setPhone(v)
                  setPhoneError("")
                }}
                phoneError={phoneError}
                onPay={continueToPayment}
                payDisabled={checkoutLocked || isPaidActive || !selectedPlan}
                isAuthenticated={isAuthenticated}
                localError={payPanelError}
                isTestModeHint={checkoutIsTestKey || import.meta.env.DEV}
                payLabel={
                  uiState === UI.CHECKOUT_LOADING
                    ? "Preparing secure payment..."
                    : isPaidActive
                      ? "Premium already active"
                      : undefined
                }
              />
            </section>
          </div>
        </div>
      </div>
    )
  }

  /* ---------- Plans view ---------- */
  return (
    <div className="min-h-screen bg-[#f7faf7] pb-28 text-foreground dark:bg-background">
      <SeoHead
        title="Premium — Tripसहायता"
        description={t("premium.seoDescription")}
        path="/premium"
      />
      <div className="mx-auto max-w-6xl px-4 py-8 sm:py-10">
        <PremiumHero
          onPrimary={isPaidActive ? undefined : isTrialing || isTrialExpired ? () => document.getElementById("pricing")?.scrollIntoView({ behavior: "smooth", block: "start" }) : startTrial}
          primaryLabel={
            isPaidActive ? null : isTrialing ? t("premium.seePlans") : isTrialExpired ? t("premium.choosePlan") : t("premium.startTrial")
          }
          busy={trialBusy}
          disabled={checkoutLocked}
          note={
            isPaidActive
              ? t("premium.noteActive")
              : isTrialing
                ? t("premium.noteTrial")
                : isTrialExpired
                  ? t("premium.noteExpired")
                  : t("premium.noteStart")
          }
        />

        {loadError ? (
          <PaymentStatusBanner tone="error" text={loadError} />
        ) : (
          <PaymentStatusBanner
            tone={banner.tone}
            text={banner.text}
            loading={uiState === UI.CHECKOUT_LOADING || uiState === UI.PAYMENT_VERIFYING}
          />
        )}

        {isPaidActive ? (
          <PremiumStatusCard
            planLabel={
              entitlement?.plan
                ? `${planShortName({ code: entitlement.plan })} Premium`
                : "TravelPlan Premium"
            }
            expiresAt={expiresAt}
            onManage={() => goCheckout(selectedPlan)}
          />
        ) : null}

        {isTrialing ? <TrialStatusCard endsAt={expiresAt} /> : null}
        {isTrialExpired && !isPaidActive ? <TrialExpiredCard /> : null}
        {showTrialCta ? (
          <TrialOfferCard onStart={startTrial} busy={trialBusy} disabled={checkoutLocked} />
        ) : null}
        {!isAuthenticated ? (
          <div className="mb-8 flex flex-col gap-3 rounded-2xl border border-border bg-card px-5 py-4 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <p>{t("premium.browse")}</p>
            <div className="flex gap-2">
              <Link
                to="/login"
                state={{ from: { pathname: "/premium" } }}
                className="rounded-full px-4 py-2 text-sm font-semibold text-[#062810]"
                style={{ backgroundColor: G.fill }}
              >
                {t("premium.logIn")}
              </Link>
              <Link
                to="/signup"
                state={{ from: { pathname: "/premium" } }}
                className="rounded-full border px-4 py-2 text-sm font-semibold"
                style={{ borderColor: G.main, color: G.main }}
              >
                {t("premium.signUp")}
              </Link>
            </div>
          </div>
        ) : null}

        <PremiumBenefits />

        <section id="pricing" aria-labelledby="pricing-heading" className="mb-4 scroll-mt-24">
          <h2 id="pricing-heading" className="text-center font-heading text-2xl font-semibold text-foreground">
            {t("premium.chooseHeading")}
          </h2>
          <p className="mb-4 mt-2 text-center text-sm text-muted-foreground">
            {t("premium.chooseLead")}
          </p>
          <ul className="mb-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm text-foreground">
            {[t("premium.badgeOnce"), t("premium.badgeNoRenew"), t("premium.badgeRazorpay"), t("premium.badgeManual")].map((item) => (
              <li key={item} className="inline-flex items-center gap-1.5">
                <span aria-hidden style={{ color: G.main }}>
                  ✓
                </span>
                {item}
              </li>
            ))}
          </ul>

          <div className="grid items-stretch gap-4 md:grid-cols-3 lg:gap-5">
            {gridPlans.map((plan) => (
              <PremiumPlanCard
                key={plan.code}
                plan={plan}
                selected={selectedPlanCode === plan.code}
                disabled={checkoutLocked}
                ctaLabel={
                  isPaidActive
                    ? String(entitlement?.plan) === plan.code
                      ? t("premium.currentPlan")
                      : t("premium.active")
                    : fill(t("premium.chooseNamed"), { name: localizedPlan(plan) })
                }
                onChoose={(p) => {
                  if (isPaidActive) return
                  goCheckout(p)
                }}
              />
            ))}
          </div>
        </section>

        <PremiumPlanComparison />

        <section
          className="mt-10 flex flex-col gap-4 rounded-2xl border border-[#d9eadb] bg-[#f4faf5] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 dark:border-border dark:bg-card"
          aria-labelledby="secure-checkout-heading"
        >
          <div className="flex min-w-0 items-start gap-3">
            <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#e5f6e8] text-[#16805a] dark:bg-primary/15 dark:text-primary">
              <ShieldCheck className="h-6 w-6" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 id="secure-checkout-heading" className="text-base font-semibold text-[#17352a] dark:text-foreground">
                {t("premium.secureTitle")}
              </h2>
              <p className="mt-1 max-w-xl text-sm leading-relaxed text-[#5f7467] dark:text-muted-foreground">
                {t("premium.secureLead")}
              </p>
            </div>
          </div>
          <div className="inline-flex w-fit shrink-0 items-center gap-3 self-start rounded-xl bg-[#e7f6ea] px-3 py-2 sm:self-center">
            <img src="/branding/razorpay-logo.svg" alt="Razorpay" className="h-7 w-auto" width="132" height="28" />
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#5f7467]">
              <Lock className="h-3.5 w-3.5" aria-hidden />
              {t("premium.secureCheckout")}
            </span>
          </div>
        </section>

        <PremiumFaq />

        {isPaidActive ? (
          <section className="mt-10 rounded-2xl bg-primary/10 px-5 py-6 text-center">
            <h2 className="font-heading text-2xl font-semibold text-foreground">You&apos;re on Premium</h2>
            <p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">
              Your account already has Premium access. Renew or change plan only when you want another paid period.
            </p>
          </section>
        ) : (
          <section className="mt-10 rounded-2xl bg-primary/10 px-5 py-6 text-center">
            <h2 className="font-heading text-2xl font-semibold text-foreground">{t("premium.ready")}</h2>
            <p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">
              {t("premium.readyLead")}
            </p>
            <button
              type="button"
              onClick={isTrialing || isTrialExpired ? () => document.getElementById("pricing")?.scrollIntoView({ behavior: "smooth", block: "start" }) : startTrial}
              disabled={checkoutLocked || trialBusy}
              className="mt-4 inline-flex min-h-11 items-center justify-center rounded-full px-6 text-sm font-semibold text-[#062810] focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60"
              style={{ backgroundColor: G.fill }}
            >
              {isTrialing || isTrialExpired ? t("premium.choosePlan") : t("premium.startTrial")}
            </button>
          </section>
        )}

        <PaymentHistory payments={status?.recentPayments || []} />
      </div>
    </div>
  )
}

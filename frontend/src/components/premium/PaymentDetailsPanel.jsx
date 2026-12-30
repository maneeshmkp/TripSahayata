import { Link } from "react-router-dom"
import { CreditCard, Info, PauseCircle } from "lucide-react"
import { PREMIUM_GREEN as G, formatInrFromPaise, planShortName } from "./premiumCopy"

/** Simple UPI wordmark-style mark (not a third-party logo asset). */
function UpiMark({ className = "h-4" }) {
  return (
    <span
      className={`inline-flex items-center font-bold tracking-tight ${className}`}
      style={{ color: "#097939", fontSize: "0.7rem", letterSpacing: "0.04em" }}
      aria-hidden
    >
      UPI
    </span>
  )
}

/**
 * Quillbot-style payment details: UPI vs Other Options, phone for UPI,
 * then Proceed → Razorpay Standard Checkout (QR / cards / netbanking).
 */
export default function PaymentDetailsPanel({
  plan,
  quote,
  payMethod,
  onPayMethodChange,
  phone,
  onPhoneChange,
  phoneError,
  onPay,
  payDisabled,
  payLabel,
  isAuthenticated,
  localError,
  isTestModeHint = false,
}) {
  if (!plan) return null

  const catalog = Number(plan.amount)
  const discount = quote?.valid ? Number(quote.discountPaise) : 0
  const total = quote?.valid ? Number(quote.finalAmountPaise) : catalog
  const isUpi = payMethod === "upi"

  return (
    <div className="space-y-5">
      <h2 id="payment-heading" className="text-lg font-bold text-slate-900">
        Payment details
      </h2>

      <div className="flex border-b border-slate-200" role="tablist" aria-label="Payment method">
        <button
          type="button"
          role="tab"
          aria-selected={isUpi}
          onClick={() => onPayMethodChange?.("upi")}
          className="flex-1 pb-3 text-sm font-semibold inline-flex items-center justify-center gap-2 border-b-2 -mb-px transition-colors"
          style={{
            borderColor: isUpi ? G.main : "transparent",
            color: isUpi ? G.main : "#64748b",
          }}
        >
          <UpiMark />
          UPI
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={!isUpi}
          onClick={() => onPayMethodChange?.("other")}
          className="flex-1 pb-3 text-sm font-semibold inline-flex items-center justify-center gap-2 border-b-2 -mb-px transition-colors"
          style={{
            borderColor: !isUpi ? G.main : "transparent",
            color: !isUpi ? G.main : "#64748b",
          }}
        >
          <CreditCard className="h-4 w-4" aria-hidden />
          Other Options
        </button>
      </div>

      {!isAuthenticated ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
          <p className="font-medium text-slate-900">Sign in to pay</p>
          <p className="mt-1 text-slate-600">
            Create an account or log in, then return here to complete checkout.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              to="/login"
              state={{ from: { pathname: "/premium" } }}
              className="inline-flex rounded-lg px-3 py-2 text-sm font-semibold text-white"
              style={{ backgroundColor: G.fill, color: G.onFill }}
            >
              Log in
            </Link>
            <Link
              to="/signup"
              state={{ from: { pathname: "/premium" } }}
              className="inline-flex rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
            >
              Sign up
            </Link>
          </div>
        </div>
      ) : isUpi ? (
        <div>
          <label htmlFor="premium-upi-phone" className="sr-only">
            Phone number for UPI
          </label>
          <div
            className={`flex items-stretch rounded-lg border bg-white overflow-hidden focus-within:ring-2 focus-within:ring-offset-1 ${
              phoneError ? "border-red-400" : "border-slate-300"
            }`}
            style={{ outlineColor: G.main }}
          >
            <span className="inline-flex items-center px-3 text-sm font-medium text-slate-600 bg-slate-50 border-r border-slate-200">
              IN (+91)
            </span>
            <input
              id="premium-upi-phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder="Phone Number"
              value={phone}
              onChange={(e) => onPhoneChange?.(e.target.value.replace(/\D/g, "").slice(0, 10))}
              className="flex-1 px-3 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
              aria-invalid={Boolean(phoneError)}
              aria-describedby={phoneError ? "premium-upi-phone-error" : "premium-upi-phone-hint"}
            />
          </div>
          {phoneError ? (
            <p id="premium-upi-phone-error" role="alert" className="mt-1.5 text-sm text-red-600">
              {phoneError}
            </p>
          ) : (
            <p id="premium-upi-phone-hint" className="mt-1.5 text-xs text-slate-500">
              Used to open Razorpay UPI checkout (QR / UPI apps).
            </p>
          )}
          {isTestModeHint ? (
            <p className="mt-2 text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
              Razorpay Test Mode: UPI QR may look blurred or unusable. Prefer Other Options (card)
              or UPI ID <span className="font-mono">success@razorpay</span> for testing.
            </p>
          ) : null}
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
          <p className="font-medium text-slate-900 mb-1">Cards, netbanking & wallets</p>
          <p>
            Proceed to open Razorpay with debit/credit cards, net banking, wallets, and other
            available payment methods.
          </p>
        </div>
      )}

      <div className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-3 text-sm space-y-1.5">
        <div className="flex justify-between">
          <span className="text-slate-600">
            {planShortName(plan)} · {plan.durationMonths} months
          </span>
          <span className="font-medium">{formatInrFromPaise(catalog)}</span>
        </div>
        {discount > 0 ? (
          <div className="flex justify-between">
            <span className="text-slate-600">Coupon {quote.couponCode}</span>
            <span style={{ color: G.main }}>−{formatInrFromPaise(discount)}</span>
          </div>
        ) : null}
        <div className="flex justify-between font-semibold text-slate-900 pt-1 border-t border-slate-200">
          <span>You pay</span>
          <span>{formatInrFromPaise(total)}</span>
        </div>
      </div>

      {localError ? (
        <p role="alert" className="text-sm text-red-600">
          {localError}
        </p>
      ) : null}

      <button
        type="button"
        disabled={payDisabled}
        onClick={onPay}
        className="w-full rounded-lg py-3.5 text-sm font-semibold text-white disabled:opacity-60 transition hover:opacity-95"
        style={{ backgroundColor: G.fill, color: G.onFill }}
      >
        {payLabel ||
          (isAuthenticated ? "Proceed to Checkout" : "Sign in & Proceed to Checkout")}
      </button>

      <p className="text-xs text-slate-500 leading-relaxed">
        You will be charged {formatInrFromPaise(total)} once for {plan.durationMonths} months of
        TravelPlan Premium. This is a one-time payment — it does not auto-renew. Access starts only
        after TravelPlan verifies your payment. By continuing you agree to our{" "}
        <Link to="/terms" className="underline" style={{ color: "#2563eb" }}>
          Terms of Service
        </Link>{" "}
        and{" "}
        <Link to="/privacy" className="underline" style={{ color: "#2563eb" }}>
          Privacy Policy
        </Link>
        .
      </p>

      <div className="flex items-center gap-2 pt-1 border-t border-slate-100 text-sm text-slate-600">
        <PauseCircle className="h-4 w-4 shrink-0" aria-hidden />
        <span>Pause or cancel anytime</span>
        <span title="Simply do not renew when Premium ends. No automatic charge.">
          <Info className="h-3.5 w-3.5 text-slate-400" aria-label="No automatic renewal" />
        </span>
      </div>
    </div>
  )
}

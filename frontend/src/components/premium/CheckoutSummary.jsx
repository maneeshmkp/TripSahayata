import { PREMIUM_GREEN as G, formatInrFromPaise, planShortName } from "./premiumCopy"

export default function CheckoutSummary({
  plan,
  quote,
  onPay,
  payDisabled,
  payLabel,
  isAuthenticated,
}) {
  if (!plan) return null
  const catalog = Number(plan.amount)
  const discount = quote?.valid ? Number(quote.discountPaise) : 0
  const total = quote?.valid ? Number(quote.finalAmountPaise) : catalog

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 space-y-3">
      <h3 className="text-sm font-semibold text-slate-900">Your Premium plan</h3>
      <div className="flex justify-between text-sm">
        <span className="text-slate-600">
          {planShortName(plan)} Premium · {plan.durationMonths} months
        </span>
        <span className="font-medium text-slate-900">{formatInrFromPaise(catalog)}</span>
      </div>
      {discount > 0 ? (
        <div className="flex justify-between text-sm">
          <span className="text-slate-600">Coupon {quote.couponCode}</span>
          <span className="font-medium" style={{ color: G.main }}>
            −{formatInrFromPaise(discount)}
          </span>
        </div>
      ) : null}
      <div className="flex justify-between border-t border-slate-200 pt-3">
        <span className="font-semibold text-slate-900">Total</span>
        <span className="text-lg font-bold text-slate-900">{formatInrFromPaise(total)}</span>
      </div>
      <p className="text-xs text-slate-500">
        Premium access: {plan.durationMonths} months after payment is verified. You&apos;ll be
        redirected to Razorpay&apos;s secure checkout to complete your payment.
      </p>
      <button
        type="button"
        disabled={payDisabled}
        onClick={onPay}
        className="w-full rounded-lg py-3.5 text-sm font-semibold text-white disabled:opacity-60"
        style={{ backgroundColor: G.fill, color: G.onFill }}
      >
        {payLabel ||
          (isAuthenticated
            ? `Continue to secure payment · ${formatInrFromPaise(total)}`
            : "Sign in & continue to payment")}
      </button>
    </div>
  )
}

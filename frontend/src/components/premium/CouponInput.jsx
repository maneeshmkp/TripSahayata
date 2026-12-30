import { useState } from "react"
import { Loader2, Ticket, CheckCircle2 } from "lucide-react"
import { PREMIUM_GREEN as G, formatInrFromPaise } from "./premiumCopy"

export default function CouponInput({
  planCode,
  quote,
  error,
  busy,
  onValidate,
  onClear,
  recommended = [],
}) {
  const [code, setCode] = useState(quote?.couponCode || "")

  const apply = (value) => {
    const next = String(value || code || "").trim()
    if (!next || !planCode || busy) return
    onValidate?.(next)
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-900 inline-flex items-center gap-2">
          <Ticket className="h-4 w-4" style={{ color: G.main }} aria-hidden />
          Apply discount code
        </p>
        <span className="text-xs text-slate-500">Validated by TravelPlan</span>
      </div>

      <div className="flex gap-2">
        <label className="sr-only" htmlFor="premium-coupon">
          Coupon code
        </label>
        <input
          id="premium-coupon"
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              apply()
            }
          }}
          placeholder="Enter code"
          disabled={busy}
          className="flex-1 rounded-lg border border-slate-300 px-3 py-2.5 text-sm uppercase tracking-wide focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1"
          style={{ focusRingColor: G.main }}
          autoComplete="off"
        />
        <button
          type="button"
          disabled={busy || !code.trim()}
          onClick={() => apply()}
          className="rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          style={{ backgroundColor: G.fill, color: G.onFill }}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Apply"}
        </button>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}

      {quote?.valid ? (
        <div
          role="status"
          className="rounded-lg border px-3 py-3 text-sm"
          style={{ borderColor: G.border, backgroundColor: G.soft }}
        >
          <p className="font-semibold inline-flex items-center gap-1.5" style={{ color: G.text }}>
            <CheckCircle2 className="h-4 w-4" /> Coupon applied · {quote.couponCode}
          </p>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-slate-700">
            <dt>Plan price</dt>
            <dd className="text-right">{formatInrFromPaise(quote.catalogAmountPaise)}</dd>
            <dt>Discount</dt>
            <dd className="text-right" style={{ color: G.main }}>
              −{formatInrFromPaise(quote.discountPaise)}
            </dd>
            <dt className="font-semibold">You pay</dt>
            <dd className="text-right font-bold">{formatInrFromPaise(quote.finalAmountPaise)}</dd>
          </dl>
          <button
            type="button"
            className="mt-2 text-xs font-semibold underline"
            style={{ color: G.main }}
            onClick={() => {
              setCode("")
              onClear?.()
            }}
          >
            Remove coupon
          </button>
        </div>
      ) : null}

      {!quote?.valid && recommended.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-500">Coupon recommended for you</p>
          {recommended.map((r) => (
            <div
              key={r.code}
              className="flex items-center gap-3 rounded-xl border border-sky-100 bg-sky-50 px-3 py-3"
            >
              <div className="text-sky-700 font-bold text-sm leading-tight w-16 shrink-0">
                {r.label || "OFF"}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-900 text-sm">{r.code}</p>
                <p className="text-xs text-slate-600">{r.blurb || r.description}</p>
              </div>
              <button
                type="button"
                className="text-sm font-semibold shrink-0"
                style={{ color: G.main }}
                onClick={() => {
                  setCode(r.code)
                  apply(r.code)
                }}
              >
                Apply
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

import { Crown, Loader2, Sparkles } from "lucide-react"
import {
  PREMIUM_GREEN as G,
  formatDateOnly,
  remainingDurationLabel,
} from "./premiumCopy"

export function TrialOfferCard({ onStart, busy, disabled }) {
  return (
    <div
      className="mb-8 flex flex-col gap-4 rounded-2xl border bg-card px-5 py-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:px-6"
      style={{ borderColor: G.border }}
    >
      <div>
        <h2 className="inline-flex items-center gap-2 text-lg font-semibold text-foreground">
          <Sparkles className="h-5 w-5" style={{ color: G.main }} aria-hidden />
          3-day free trial
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">Explore Premium before you pay. No payment is required to start.</p>
        <p className="mt-2 text-sm text-muted-foreground">No automatic renewal. Trial access lasts 3 days.</p>
      </div>
      <button
        type="button"
        disabled={busy || disabled}
        onClick={onStart}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60"
        style={{ backgroundColor: G.fill, color: G.onFill }}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crown className="h-4 w-4" />}
        Start Free Trial
      </button>
    </div>
  )
}

export function TrialStatusCard({ endsAt }) {
  return (
    <div className="mb-8 rounded-2xl border border-primary/20 bg-primary/10 px-5 py-5 shadow-sm">
      <p className="text-sm font-semibold" style={{ color: G.text }}>
        Premium trial active
      </p>
      <p className="mt-1 text-lg font-bold text-foreground">3 days free</p>
      <p className="mt-2 text-sm text-foreground">
        Trial ends: {formatDateOnly(endsAt)}
        {remainingDurationLabel(endsAt) ? (
          <span className="block mt-1">Remaining: {remainingDurationLabel(endsAt)}</span>
        ) : null}
      </p>
      <p className="mt-3 text-sm text-muted-foreground">
        Choose a plan to continue Premium after your trial. You will not be charged automatically.
      </p>
    </div>
  )
}

export function TrialExpiredCard() {
  return (
    <div className="mb-8 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-5">
      <p className="font-semibold text-amber-950">Your Premium trial has ended.</p>
      <p className="mt-1 text-sm text-amber-900">
        Choose a plan to continue using Premium features. No automatic payment.
      </p>
    </div>
  )
}

export function PremiumStatusCard({ planLabel, expiresAt, onManage }) {
  return (
    <div className="mb-8 flex flex-col gap-4 rounded-2xl border border-primary/20 bg-primary/10 px-5 py-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-sm font-semibold" style={{ color: G.text }}>
          You&apos;re on Premium
        </p>
        <p className="mt-1 text-lg font-bold text-foreground">{planLabel || "TravelPlan Premium"}</p>
        {expiresAt ? (
          <p className="mt-1 text-sm text-foreground">Active until: {formatDateOnly(expiresAt)}</p>
        ) : null}
      </div>
      <button
        type="button"
        onClick={onManage}
        className="min-h-11 rounded-full border-2 bg-card px-5 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        style={{ borderColor: G.main, color: G.main }}
      >
        Renew / Change Plan
      </button>
    </div>
  )
}

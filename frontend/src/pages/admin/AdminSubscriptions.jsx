"use client"

import { useCallback, useEffect, useState } from "react"
import { CreditCard, Loader2, RefreshCw, AlertTriangle } from "lucide-react"
import { adminAPI, subscriptionAPI } from "../../services/api"
import { useAuth } from "../../context/AuthContext"
import { isAdminLike } from "../../utils/rbac"
import { formatSubscriptionCheckoutError } from "../../utils/subscriptionCheckoutErrors"

function formatInrFromPaise(paise) {
  const n = Number(paise || 0) / 100
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n)
}

function formatDt(v) {
  if (!v) return "—"
  try {
    return new Date(v).toLocaleString()
  } catch {
    return String(v)
  }
}

function loadRazorpayScript() {
  return new Promise((resolve, reject) => {
    if (typeof window !== "undefined" && window.Razorpay) {
      resolve(window.Razorpay)
      return
    }
    const existing = document.querySelector('script[data-razorpay="checkout"]')
    if (existing) {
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

function newIdempotencyKey() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID()
  return `sub-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * Admin / Super Admin only — Razorpay subscription management & TEST plan.
 * Does not expose secrets or raw payment method details.
 */
export default function AdminSubscriptions() {
  const { user } = useAuth()
  const [plans, setPlans] = useState([])
  const [rows, setRows] = useState([])
  const [selected, setSelected] = useState(null)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [loading, setLoading] = useState(true)
  const [busyPlan, setBusyPlan] = useState("")

  const allowed = isAdminLike(user)

  const load = useCallback(async () => {
    if (!allowed) return
    setLoading(true)
    setError("")
    try {
      const [cat, list] = await Promise.all([
        subscriptionAPI.catalog({ audience: "admin" }),
        adminAPI.listSubscriptions({ limit: 50 }),
      ])
      setPlans((cat.data?.data || []).filter((p) => p.testOnly))
      setRows(list.data?.data || [])
    } catch (err) {
      setError(err.response?.data?.message || err.message || "Failed to load subscriptions")
    } finally {
      setLoading(false)
    }
  }, [allowed])

  useEffect(() => {
    load()
  }, [load])

  const startCheckout = async (planCode) => {
    setBusyPlan(planCode)
    setError("")
    setMessage("")
    try {
      const res = await subscriptionAPI.create(
        { planCode },
        { headers: { "Idempotency-Key": newIdempotencyKey() } },
      )
      const checkout = res.data?.data?.checkout
      if (!checkout?.keyId || !checkout?.subscriptionId) {
        throw new Error("Checkout payload missing keyId or subscriptionId")
      }
      const Razorpay = await loadRazorpayScript()
      await new Promise((resolve, reject) => {
        const rzp = new Razorpay({
          key: checkout.keyId,
          subscription_id: checkout.subscriptionId,
          name: "TravelPlan",
          description: `TEST ONLY subscription ${planCode}`,
          handler: async () => {
            // Provider Checkout success ≠ Premium entitlement. Webhook is authoritative.
            try {
              await load()
              setMessage(
                "Razorpay Checkout reported a completed authorization/payment callback. Premium entitlement still waits for a verified webhook. Note: Razorpay may charge a refundable UPI mandate authorization (often ₹5) before the ₹1 recurring cycle — that amount is provider-side, not our plan price.",
              )
              resolve()
            } catch (e) {
              reject(e)
            }
          },
          modal: { ondismiss: () => reject(new Error("Checkout dismissed")) },
        })
        rzp.on("payment.failed", (resp) => {
          reject(new Error(resp?.error?.description || "Payment failed"))
        })
        rzp.open()
      })
    } catch (err) {
      const text = formatSubscriptionCheckoutError(err, { isDev: Boolean(import.meta.env.DEV) })
      if (text) setError(text)
    } finally {
      setBusyPlan("")
    }
  }

  const cancelSub = async (id) => {
    if (!window.confirm("Cancel this subscription with the provider?")) return
    setError("")
    try {
      await subscriptionAPI.cancel(id, { cancelAtCycleEnd: false })
      setMessage("Subscription cancelled")
      setSelected(null)
      await load()
    } catch (err) {
      setError(err.response?.data?.message || err.message)
    }
  }

  const openDetail = async (id) => {
    try {
      const res = await adminAPI.getSubscription(id)
      setSelected(res.data?.data || null)
    } catch (err) {
      setError(err.response?.data?.message || err.message)
    }
  }

  if (!allowed) {
    return (
      <p className="text-sm text-red-600">Admin or Super Admin access required for subscriptions.</p>
    )
  }

  if (loading) {
    return (
      <p className="flex items-center gap-2 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading subscriptions…
      </p>
    )
  }

  return (
    <div className="space-y-8">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-serif text-3xl text-slate-900">Subscriptions</h2>
          <p className="mt-1 text-sm text-slate-500">
            Admin test area — ₹1 TEST ONLY plan. Production plans are on /premium for users.
            Entitlement updates from verified webhooks only. Razorpay may show a separate refundable
            UPI mandate authorization (commonly ₹5) before recurring ₹1 charges — that is Razorpay
            behavior, not a ₹5 plan in our catalog.
          </p>
          {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}
          {message ? <p className="mt-2 text-sm text-emerald-700">{message}</p> : null}
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
        >
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </header>

      <section>
        <h3 className="text-lg font-semibold text-slate-900">Test subscription</h3>
        {plans.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">
            No test plan available. Ensure non-production and{" "}
            <code className="text-xs">PAYMENT_ENABLE_TEST_SUBSCRIPTION=true</code>.
          </p>
        ) : null}
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {plans.map((p) => (
            <div
              key={p.code}
              className={`rounded-2xl border p-4 ${
                p.testOnly ? "border-amber-300 bg-amber-50/80" : "border-slate-200 bg-white/90"
              }`}
            >
              {p.testOnly ? (
                <p className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-amber-800">
                  <AlertTriangle className="h-3 w-3" /> Test only
                </p>
              ) : null}
              <p className="font-medium text-slate-900">{p.name}</p>
              <p className="mt-1 text-2xl font-serif text-slate-900">{formatInrFromPaise(p.amount)}</p>
              <p className="mt-1 text-xs text-slate-500">
                Every {p.billingIntervalCount} {p.billingInterval}
                {p.billingIntervalCount > 1 ? "s" : ""} · {p.trialDays}-day trial
              </p>
              <button
                type="button"
                disabled={Boolean(busyPlan)}
                onClick={() => startCheckout(p.code)}
                className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm text-white disabled:opacity-50"
              >
                {busyPlan === p.code ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
                Start checkout
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm">
        <h3 className="font-semibold text-slate-900">Recent subscriptions</h3>
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-3">Plan</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Provider sub ID</th>
                <th className="py-2 pr-3">Trial end</th>
                <th className="py-2 pr-3">Next billing</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-4 text-slate-500">
                    No subscriptions yet
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="border-t border-slate-100">
                    <td className="py-2 pr-3">{r.localPlanCode}</td>
                    <td className="py-2 pr-3">{r.status}</td>
                    <td className="py-2 pr-3 font-mono text-xs">{r.providerSubscriptionId || "—"}</td>
                    <td className="py-2 pr-3">{formatDt(r.trialEndAt)}</td>
                    <td className="py-2 pr-3">{formatDt(r.nextBillingAt)}</td>
                    <td className="py-2">
                      <button
                        type="button"
                        className="text-xs text-slate-700 underline"
                        onClick={() => openDetail(r.id)}
                      >
                        Details
                      </button>
                      {r.status !== "cancelled" && r.status !== "completed" ? (
                        <button
                          type="button"
                          className="ml-3 text-xs text-red-700 underline"
                          onClick={() => cancelSub(r.id)}
                        >
                          Cancel
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {selected ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-start justify-between">
            <h3 className="font-semibold text-slate-900">Subscription detail</h3>
            <button type="button" className="text-xs text-slate-500" onClick={() => setSelected(null)}>
              Close
            </button>
          </div>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-slate-500">Status</dt>
              <dd>{selected.status}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Plan</dt>
              <dd>{selected.localPlanCode}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Amount</dt>
              <dd>
                {formatInrFromPaise(selected.amount)} {selected.currency}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Provider</dt>
              <dd>{selected.provider}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Razorpay subscription ID</dt>
              <dd className="font-mono text-xs">{selected.providerSubscriptionId || "—"}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Razorpay plan ID</dt>
              <dd className="font-mono text-xs">{selected.providerPlanId || "—"}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Trial start</dt>
              <dd>{formatDt(selected.trialStartAt)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Trial end</dt>
              <dd>{formatDt(selected.trialEndAt)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Period start</dt>
              <dd>{formatDt(selected.currentPeriodStart)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Period end</dt>
              <dd>{formatDt(selected.currentPeriodEnd)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Next billing</dt>
              <dd>{formatDt(selected.nextBillingAt)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Cancelled at</dt>
              <dd>{formatDt(selected.cancelledAt)}</dd>
            </div>
          </dl>
        </section>
      ) : null}
    </div>
  )
}

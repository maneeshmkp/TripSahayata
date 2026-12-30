import { formatDateOnly, formatInrFromPaise, planShortName } from "./premiumCopy"

export default function PaymentHistory({ payments = [] }) {
  if (!payments.length) return null

  return (
    <section className="mt-12" aria-labelledby="payment-history-heading">
      <h2 id="payment-history-heading" className="mb-4 text-lg font-semibold text-foreground">
        Payment history
      </h2>
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {payments.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 text-sm">
            <div>
              <p className="font-medium text-foreground">
                {planShortName({ code: p.productCode, planKey: String(p.productCode || "").replace(/^premium_/, "") })}{" "}
                Premium
              </p>
              <p className="text-sm text-muted-foreground">{formatDateOnly(p.paidAt)}</p>
            </div>
            <div className="text-right">
              <p className="font-semibold text-foreground">{formatInrFromPaise(p.amount)}</p>
              <p className="text-xs capitalize text-emerald-700">{p.status || "paid"}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

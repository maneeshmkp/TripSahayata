import { CheckCircle2, Minus } from "lucide-react"
import { COMPARE_ROWS, PREMIUM_GREEN as G } from "./premiumCopy"

function Cell({ value }) {
  if (value === true) {
    return <CheckCircle2 className="mx-auto h-5 w-5" style={{ color: G.main }} aria-label="Included" />
  }
  if (value === false) {
    return <Minus className="mx-auto h-5 w-5 text-muted-foreground" aria-label="Not included" />
  }
  return <span className="text-sm text-foreground">{value}</span>
}

export default function PremiumPlanComparison() {
  return (
    <section className="mt-12" aria-labelledby="compare-heading">
      <h2 id="compare-heading" className="font-heading text-2xl font-semibold text-foreground">
        Compare Premium with Free
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Free includes the travel workspace. Premium is a timed account upgrade for the tools listed here.
      </p>
      <div className="mt-4 overflow-x-auto rounded-2xl border border-border bg-card shadow-sm">
        <table className="w-full min-w-[32rem] text-sm">
          <thead className="sticky top-0 bg-muted">
            <tr className="text-foreground">
              <th className="px-4 py-3 text-left font-semibold">Feature</th>
              <th className="px-4 py-3 text-center font-semibold">Free</th>
              <th className="px-4 py-3 text-center font-semibold" style={{ color: G.main }}>
                Premium
              </th>
            </tr>
          </thead>
          <tbody>
            {COMPARE_ROWS.map((row, i) => (
              <tr key={row.label} className={i % 2 === 0 ? "bg-card" : "bg-muted/50"}>
                <th scope="row" className="px-4 py-3 text-left font-medium text-foreground">
                  {row.label}
                </th>
                <td className="px-4 py-3 text-center">
                  <Cell value={row.free} />
                </td>
                <td className="bg-primary/5 px-4 py-3 text-center">
                  <Cell value={row.premium} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

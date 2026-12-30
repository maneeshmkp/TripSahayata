"use client"
import { useFx } from "../../context/FxContext"

import { CATEGORY_LABELS } from "../../constants/budgetOptimization"

export default function OptimizationTimeline({ categoryBreakdown = [], currency }) {
  const { formatDisplay } = useFx()
  if (!categoryBreakdown.length) return null

  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold">Optimization timeline by category</p>
      {categoryBreakdown.map((row) => {
        const pct = row.current > 0 ? Math.min(100, (row.savings / row.current) * 100) : 0
        return (
          <div key={row.category} className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="font-medium">{CATEGORY_LABELS[row.category] || row.category}</span>
              <span className="text-emerald-600">-{formatDisplay(row.savings, currency).label}</span>
            </div>
            <div className="h-2 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full bg-emerald-500 rounded-full transition-all"
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{formatDisplay(row.current, currency).label}</span>
              <span>{formatDisplay(row.optimized, currency).label} optimized</span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

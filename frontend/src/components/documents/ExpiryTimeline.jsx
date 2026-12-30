"use client"

import { AlertTriangle, CalendarClock, CheckCircle2, Clock } from "lucide-react"
import { expiryBadge, documentTypeLabel } from "../../constants/documentTypes"
import StatusBadge from "../ui/StatusBadge"
import Skeleton from "../ui/Skeleton"

const EXPIRY_ICONS = { danger: AlertTriangle, warning: Clock, success: CheckCircle2 }

export default function ExpiryTimeline({ items = [], loading }) {
  if (loading) {
    return (
      <div className="space-y-2" role="status" aria-live="polite">
        <span className="sr-only">Loading expiry dates…</span>
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-14 rounded-xl" />
        ))}
      </div>
    )
  }

  if (!items.length) {
    return (
      <p className="rounded-xl border border-dashed border-border py-5 text-center text-sm text-muted-foreground">
        No documents with expiry dates yet.
      </p>
    )
  }

  return (
    <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
      {items.map((doc) => {
        const expiry = expiryBadge(doc.expiryStatus, doc.expiryDate)
        return (
          <li key={doc.id || doc._id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border px-3 py-2.5 text-sm">
            <CalendarClock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-foreground">{doc.title}</p>
              <p className="text-[0.8125rem] text-muted-foreground">{documentTypeLabel(doc.documentType)}</p>
            </div>
            <StatusBadge tone={expiry.tone} icon={EXPIRY_ICONS[expiry.tone]} className="shrink-0">
              {expiry.label}
            </StatusBadge>
          </li>
        )
      })}
    </ul>
  )
}

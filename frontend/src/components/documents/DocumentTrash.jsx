"use client"

import { Trash2, RotateCcw, AlertTriangle } from "lucide-react"
import { documentTypeLabel, formatDocDate } from "../../constants/documentTypes"

function formatDeletedAgo(deletedAt) {
  if (!deletedAt) return "Recently deleted"
  const ms = Date.now() - new Date(deletedAt).getTime()
  const days = Math.max(0, Math.floor(ms / (24 * 60 * 60 * 1000)))
  if (days <= 0) return "Deleted today"
  if (days === 1) return "Deleted 1 day ago"
  return `Deleted ${days} days ago`
}

export default function DocumentTrash({
  items = [],
  loading,
  saving,
  onRestore,
  onPermanentDelete,
}) {
  if (loading) {
    return <p className="text-sm text-muted-foreground py-2">Loading recently deleted…</p>
  }

  if (!items.length) {
    return (
      <p className="text-sm text-muted-foreground flex items-center gap-2 py-2">
        <Trash2 className="h-4 w-4" />
        No documents in Recently Deleted.
      </p>
    )
  }

  return (
    <ul className="space-y-3">
      {items.map((doc) => {
        const id = doc.id || doc._id
        const remaining =
          typeof doc.daysRemaining === "number"
            ? doc.daysRemaining
            : null
        return (
          <li
            key={id}
            className="rounded-lg border border-border bg-background/60 p-3 flex flex-col gap-2"
          >
            <div className="min-w-0">
              <p className="font-medium text-sm text-foreground truncate">{doc.title}</p>
              <p className="text-xs text-muted-foreground">
                {documentTypeLabel(doc.documentType)} · {formatDeletedAgo(doc.deletedAt)}
              </p>
              <p className="text-xs text-amber-700 dark:text-amber-400 mt-1 flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {remaining == null
                  ? `Permanent deletion by ${formatDocDate(doc.permanentDeleteAt)}`
                  : remaining === 0
                    ? "Permanent deletion due today"
                    : `${remaining} day${remaining === 1 ? "" : "s"} remaining`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => onRestore?.(doc)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-border text-xs font-medium hover:bg-muted disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Restore
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => onPermanentDelete?.(doc)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Permanently
              </button>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

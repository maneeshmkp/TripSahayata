"use client"

import { AlertTriangle, CheckCircle2, Clock, FileText, Image as ImageIcon, Star, Download, Eye, Trash2 } from "lucide-react"
import { documentTypeLabel, expiryBadge } from "../../constants/documentTypes"
import StatusBadge from "../ui/StatusBadge"

const EXPIRY_ICONS = { danger: AlertTriangle, warning: Clock, success: CheckCircle2 }

const ACTION =
  "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"

export default function DocumentCard({ doc, onOpen, onFavorite, onDownload, onDelete, compact }) {
  const isImage = doc.mimeType?.startsWith("image/")
  const Icon = isImage ? ImageIcon : FileText
  const expiry = doc.expiryDate ? expiryBadge(doc.expiryStatus, doc.expiryDate) : null

  return (
    <article className={`tp-card tp-card-interactive ${compact ? "p-3" : "p-4"}`}>
      <div className="flex gap-3">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/60">
          {doc.thumbnail ? (
            <img src={doc.thumbnail} alt="" loading="lazy" className="h-full w-full object-cover" />
          ) : (
            <Icon className="h-6 w-6 text-muted-foreground" aria-hidden />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="truncate text-base font-semibold text-foreground">{doc.title}</h3>
              <p className="text-sm text-muted-foreground">{documentTypeLabel(doc.documentType)}</p>
            </div>
            <button
              type="button"
              onClick={() => onFavorite?.(doc)}
              className="-mr-2 -mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-amber-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={doc.isFavorite ? `Remove ${doc.title} from favorites` : `Add ${doc.title} to favorites`}
              aria-pressed={Boolean(doc.isFavorite)}
            >
              <Star className={`h-5 w-5 ${doc.isFavorite ? "fill-amber-400 text-amber-500" : ""}`} aria-hidden />
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {expiry ? (
              <StatusBadge tone={expiry.tone} icon={EXPIRY_ICONS[expiry.tone]}>
                {expiry.label}
              </StatusBadge>
            ) : null}
            {doc.country ? <StatusBadge tone="neutral">{doc.country}</StatusBadge> : null}
          </div>
          {!compact ? (
            <div className="-ml-2 mt-2 flex flex-wrap gap-1">
              <button type="button" onClick={() => onOpen?.(doc)} className={`${ACTION} font-semibold text-primary hover:bg-primary/5`}>
                <Eye className="h-4 w-4" aria-hidden />
                Preview
              </button>
              <button type="button" onClick={() => onDownload?.(doc)} className={`${ACTION} text-foreground hover:bg-muted`}>
                <Download className="h-4 w-4" aria-hidden />
                Download
              </button>
              {onDelete ? (
                <button type="button" onClick={() => onDelete(doc)} className={`${ACTION} ml-auto text-destructive hover:bg-danger-soft`}>
                  <Trash2 className="h-4 w-4" aria-hidden />
                  Delete
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </article>
  )
}

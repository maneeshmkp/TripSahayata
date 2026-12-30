"use client"

import { useMemo, useState } from "react"
import { AlertTriangle, CheckCircle2, FileWarning, Loader2, Save } from "lucide-react"
import { DOCUMENT_TYPE_IDS, DOCUMENT_TYPE_LABELS } from "../../constants/documentTypes"

const FIELD_LABELS = {
  travelerName: "Passenger / guest",
  airline: "Airline",
  flightNumber: "Flight number",
  origin: "Origin",
  destination: "Destination",
  departureAt: "Departure",
  trainNumber: "Train number",
  trainName: "Train name",
  busOperator: "Bus operator",
  boardingPoint: "Boarding",
  dropPoint: "Drop-off",
  hotelName: "Property",
  city: "City",
  checkIn: "Check-in",
  checkOut: "Check-out",
  bookingReference: "Booking reference",
  passportNumber: "Passport number",
  visaNumber: "Visa number",
  issueDate: "Issue date",
  expiryDate: "Expiry date",
}

function displayValue(value) {
  if (value == null || value === "") return "Not found in document"
  if (typeof value === "string" && !value.trim()) return "Not found in document"
  return String(value)
}

function fieldsForType(documentType) {
  switch (documentType) {
    case "flight_ticket":
    case "boarding_pass":
      return ["airline", "travelerName", "origin", "destination", "departureAt", "flightNumber", "bookingReference"]
    case "train_ticket":
      return ["trainNumber", "trainName", "origin", "destination", "departureAt", "travelerName", "bookingReference"]
    case "bus_ticket":
      return ["busOperator", "boardingPoint", "dropPoint", "departureAt", "travelerName", "bookingReference"]
    case "hotel_voucher":
      return ["hotelName", "city", "checkIn", "checkOut", "travelerName", "bookingReference"]
    case "visa":
      return ["travelerName", "visaNumber", "expiryDate"]
    case "passport":
      return ["travelerName", "passportNumber", "expiryDate"]
    case "travel_insurance":
      return ["travelerName", "bookingReference", "expiryDate"]
    default:
      return ["travelerName", "bookingReference", "issueDate", "expiryDate"]
  }
}

export default function DocumentImportPreview({
  preview,
  saving = false,
  onChange,
  onSave,
  onCancel,
  onSaveAnyway,
}) {
  const [draft, setDraft] = useState(() => ({
    title: preview?.title || "",
    documentType: preview?.documentType || "other",
    country: preview?.country || "",
    tripId: preview?.tripId || "",
    ocrFields: { ...(preview?.ocrFields || {}) },
  }))

  const keys = useMemo(() => fieldsForType(draft.documentType), [draft.documentType])
  const duplicates = preview?.duplicates || []
  const extractionFailed = preview?.extractionStatus === "failed" || preview?.extractionStatus === "skipped"

  const patch = (next) => {
    const merged = typeof next === "function" ? next(draft) : { ...draft, ...next }
    setDraft(merged)
    onChange?.(merged)
  }

  const patchField = (key, value) => {
    patch((prev) => ({
      ...prev,
      ocrFields: { ...prev.ocrFields, [key]: value },
    }))
  }

  if (!preview) return null

  return (
    <div className="rounded-2xl border border-[color:var(--tp-border)] bg-[color:var(--tp-surface)] p-5 sm:p-6 space-y-5 shadow-[var(--tp-shadow-subtle)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="tp-eyebrow text-[color:var(--tp-forest)]">Import preview</p>
          <h2 className="font-heading text-xl text-[color:var(--tp-navy)] mt-1">Review before saving</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Extraction does not verify a booking. Only save after you confirm the details.
          </p>
        </div>
        <div className="text-xs text-muted-foreground space-y-1 text-right">
          <p>
            Source: <span className="text-foreground">{preview.importSource === "uploaded_file" ? "Uploaded file" : preview.importSource}</span>
          </p>
          <p>
            Extraction:{" "}
            <span className="text-foreground capitalize">{preview.extractionStatus || "unknown"}</span>
            {preview.extractionSource && preview.extractionSource !== "none"
              ? ` · ${preview.extractionSource}`
              : ""}
          </p>
          <p>
            Booking verification:{" "}
            <span className="text-foreground">
              {preview.bookingVerification === "provider_verified" ? "Provider verified" : "Not verified"}
            </span>
          </p>
        </div>
      </div>

      {extractionFailed ? (
        <div className="flex gap-2 rounded-xl border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <FileWarning className="h-4 w-4 mt-0.5 shrink-0" aria-hidden />
          <p>
            {preview.recoveryHint ||
              "Automatic extraction could not read this file. Enter the details manually, then save."}
          </p>
        </div>
      ) : (
        <div className="flex gap-2 rounded-xl border border-emerald-300/50 bg-emerald-50/80 px-3 py-2 text-sm text-emerald-950">
          <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" aria-hidden />
          <p>Fields below were read from the file where possible. Blank values mean they were not found.</p>
        </div>
      )}

      {duplicates.length ? (
        <div className="rounded-xl border border-amber-400/50 bg-amber-50 px-3 py-3 text-sm space-y-2">
          <div className="flex gap-2 font-medium text-amber-950">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden />
            Possible duplicates found
          </div>
          <ul className="space-y-1 text-amber-950/90">
            {duplicates.map((dup) => (
              <li key={dup.id}>
                {dup.title} · {dup.documentTypeLabel || dup.documentType}
                {dup.matchReason ? ` · ${String(dup.matchReason).replace(/_/g, " ")}` : ""}
              </li>
            ))}
          </ul>
          <p className="text-xs text-amber-900/80">
            Saving will keep both documents unless you cancel. Nothing is overwritten automatically.
          </p>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm space-y-1">
          <span className="text-muted-foreground">Document type</span>
          <select
            value={draft.documentType}
            onChange={(e) => patch({ documentType: e.target.value })}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            {DOCUMENT_TYPE_IDS.map((id) => (
              <option key={id} value={id}>
                {DOCUMENT_TYPE_LABELS[id]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm space-y-1">
          <span className="text-muted-foreground">Title</span>
          <input
            value={draft.title}
            onChange={(e) => patch({ title: e.target.value })}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {keys.map((key) => (
          <label key={key} className="text-sm space-y-1">
            <span className="text-muted-foreground">{FIELD_LABELS[key] || key}</span>
            <input
              value={draft.ocrFields?.[key] ?? ""}
              placeholder="Not found in document"
              onChange={(e) => patchField(key, e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            />
            {!draft.ocrFields?.[key] ? (
              <span className="text-[0.6875rem] text-muted-foreground">{displayValue("")}</span>
            ) : null}
          </label>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          disabled={saving}
          onClick={() => onSave?.(draft, { force: false })}
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save to My Documents
        </button>
        {duplicates.length ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => onSaveAnyway?.(draft)}
            className="inline-flex min-h-11 items-center rounded-full border border-amber-500/50 bg-amber-50 px-4 text-sm font-medium text-amber-950 disabled:opacity-60"
          >
            Save anyway
          </button>
        ) : null}
        <button
          type="button"
          disabled={saving}
          onClick={() => onCancel?.()}
          className="inline-flex min-h-11 items-center rounded-full border border-border bg-background px-4 text-sm font-medium disabled:opacity-60"
        >
          Cancel
        </button>
      </div>
    </div>
  )
}

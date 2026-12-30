"use client"

import { useRef, useState } from "react"
import { Upload, Loader2 } from "lucide-react"
import { ACCEPT_UPLOAD, DOCUMENT_TYPE_IDS, DOCUMENT_TYPE_LABELS, MAX_DOCUMENT_MB } from "../../constants/documentTypes"
import DocumentImportPreview from "./DocumentImportPreview"
import { trackProductEvent } from "../../utils/productAnalytics"

export default function DocumentUpload({
  onPreview,
  onConfirm,
  onCancelPreview,
  saving,
  tripId,
  defaultType = "other",
}) {
  const inputRef = useRef(null)
  const [documentType, setDocumentType] = useState(defaultType)
  const [title, setTitle] = useState("")
  const [country, setCountry] = useState("")
  const [error, setError] = useState("")
  const [preview, setPreview] = useState(null)
  const [draft, setDraft] = useState(null)
  const [scanning, setScanning] = useState(false)

  const handleFile = async (file) => {
    if (!file) return
    setError("")
    if (file.size > MAX_DOCUMENT_MB * 1024 * 1024) {
      setError(`Max file size is ${MAX_DOCUMENT_MB}MB`)
      return
    }
    setScanning(true)
    trackProductEvent("document_import_started", {
      documentType,
      mimeType: file.type || "unknown",
      fileSize: file.size,
    })
    try {
      const result = await onPreview?.(file, {
        documentType,
        title: title || file.name,
        country,
        tripId,
        isPersonal: !tripId,
      })
      setPreview(result)
      setDraft({
        title: result?.title || title || file.name,
        documentType: result?.documentType || documentType,
        country: result?.country || country,
        tripId: result?.tripId || tripId || "",
        ocrFields: { ...(result?.ocrFields || {}) },
      })
      if (result?.extractionStatus === "failed" || result?.extractionStatus === "skipped") {
        trackProductEvent("document_extraction_failed", {
          documentType: result?.documentType || documentType,
          extractionStatus: result?.extractionStatus,
        })
      } else {
        trackProductEvent("document_extraction_succeeded", {
          documentType: result?.documentType || documentType,
          extractionStatus: result?.extractionStatus,
        })
      }
      if (result?.duplicates?.length) {
        trackProductEvent("document_duplicate_detected", {
          documentType: result.documentType,
          duplicateCount: result.duplicates.length,
        })
      }
      setTitle("")
      setCountry("")
      if (inputRef.current) inputRef.current.value = ""
    } catch (e) {
      setError(e.message || "Import preview failed")
      trackProductEvent("document_extraction_failed", { documentType })
    } finally {
      setScanning(false)
    }
  }

  const handleSave = async (nextDraft, { force = false } = {}) => {
    setError("")
    try {
      await onConfirm?.(preview.importId, {
        ...nextDraft,
        ...(draft || {}),
        ...nextDraft,
        force,
        confirmDuplicates: force,
      })
      trackProductEvent("document_saved", {
        documentType: nextDraft?.documentType || preview?.documentType,
        extractionStatus: preview?.extractionStatus,
        bookingVerification: "not_verified",
      })
      setPreview(null)
      setDraft(null)
    } catch (e) {
      if (e.code === "DOCUMENT_DUPLICATE" || e.response?.status === 409) {
        const duplicates = e.duplicates || e.response?.data?.duplicates || []
        setPreview((prev) => (prev ? { ...prev, duplicates } : prev))
        setError(e.message || "Possible duplicate found")
        trackProductEvent("document_duplicate_detected", {
          documentType: nextDraft?.documentType || preview?.documentType,
          duplicateCount: duplicates.length,
        })
        return
      }
      setError(e.message || "Save failed")
    }
  }

  const handleCancel = async () => {
    try {
      if (preview?.importId) await onCancelPreview?.(preview.importId)
    } catch {
      /* ignore cancel errors */
    }
    setPreview(null)
    setDraft(null)
    setError("")
  }

  if (preview) {
    return (
      <div className="space-y-3">
        <DocumentImportPreview
          preview={preview}
          saving={saving}
          onChange={setDraft}
          onSave={(d) => handleSave(d, { force: false })}
          onSaveAnyway={(d) => handleSave(d, { force: true })}
          onCancel={handleCancel}
        />
        {error ? <p className="text-sm text-red-600 dark:text-red-400">{error}</p> : null}
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-dashed border-[color:var(--tp-border)] p-4 sm:p-5 space-y-3 bg-[color:var(--tp-surface-muted)]/40">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-sm space-y-1">
          <span className="text-muted-foreground">Document type</span>
          <select
            value={documentType}
            onChange={(e) => setDocumentType(e.target.value)}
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
          <span className="text-muted-foreground">Title (optional)</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Flight confirmation"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
        </label>
        <label className="text-sm space-y-1 sm:col-span-2">
          <span className="text-muted-foreground">Country (optional)</span>
          <input
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            placeholder="e.g. India"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
        </label>
      </div>
      <label className="flex flex-col items-center justify-center gap-2 py-6 cursor-pointer rounded-xl border border-border bg-background hover:bg-muted/30 transition-colors">
        {scanning || saving ? (
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        ) : (
          <Upload className="h-8 w-8 text-primary" />
        )}
        <span className="text-sm font-medium text-foreground">
          {scanning ? "Reading document…" : "Choose a PDF or image to import"}
        </span>
        <span className="text-xs text-muted-foreground text-center px-4">
          Max {MAX_DOCUMENT_MB}MB · You will review extracted details before anything is saved
        </span>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT_UPLOAD}
          className="hidden"
          disabled={scanning || saving}
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
      </label>
      {error ? <p className="text-sm text-red-600 dark:text-red-400">{error}</p> : null}
      <p className="text-xs text-muted-foreground">
        TripSahayata stores your file privately. It does not validate visas or confirm tickets with airlines or hotels.
      </p>
    </div>
  )
}

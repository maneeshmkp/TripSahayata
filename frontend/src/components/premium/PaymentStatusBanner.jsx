import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react"

const TONE = {
  error: "border-red-200 bg-red-50 text-red-800",
  success: "border-green-200 bg-green-50 text-green-900",
  neutral: "border-slate-200 bg-slate-50 text-slate-700",
  info: "border-sky-200 bg-sky-50 text-sky-900",
}

export default function PaymentStatusBanner({ tone = "info", text, loading = false }) {
  if (!text) return null
  return (
    <div role="status" aria-live="polite" className={`mb-6 flex gap-2 rounded-xl border px-4 py-3 text-sm ${TONE[tone] || TONE.info}`}>
      {loading ? (
        <Loader2 className="h-4 w-4 mt-0.5 animate-spin shrink-0" />
      ) : tone === "error" ? (
        <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
      ) : (
        <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
      )}
      <span>{text}</span>
    </div>
  )
}

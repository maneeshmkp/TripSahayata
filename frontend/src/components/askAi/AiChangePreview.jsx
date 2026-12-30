"use client"

import { useState } from "react"
import { copilotAPI } from "../../services/copilotApi"
import { formatTravelEstimate, previewStatusLabel } from "../../utils/aiPreview"
import TpButton from "../ui/TpButton"

export default function AiChangePreview({ preview, onApplied }) {
  const [status, setStatus] = useState("idle")
  const [error, setError] = useState("")
  const travel = formatTravelEstimate(preview?.travel)

  async function apply() {
    setStatus("applying")
    setError("")
    try {
      await copilotAPI.applyAgent({ token: preview.token })
      setStatus("applied")
      onApplied?.()
    } catch (err) {
      setStatus("error")
      setError(err?.response?.data?.message || "The change could not be applied.")
    }
  }

  async function cancel() {
    setStatus("cancelled")
    try {
      await copilotAPI.cancelAgent()
    } catch {
      /* Cancelling locally is enough if the request fails. */
    }
  }

  return (
    <div className="mt-3 rounded-2xl border border-border bg-card p-3 text-foreground">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{previewStatusLabel(status)}</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold text-muted-foreground">Current</p>
          <ul className="mt-1 space-y-1 text-sm">
            {(preview.current || []).map((item) => (
              <li key={`c-${item.id || item.title}`}>{item.time ? `${item.time} ` : ""}{item.title}</li>
            ))}
          </ul>
        </div>
        <div>
          <p className="text-xs font-semibold text-muted-foreground">Proposed</p>
          <ul className="mt-1 space-y-1 text-sm">
            {(preview.proposed || []).map((item) => (
              <li key={`p-${item.id || item.title}`}>{item.time ? `${item.time} ` : ""}{item.title}</li>
            ))}
          </ul>
        </div>
      </div>
      {preview.changes?.length ? (
        <ul className="mt-2 space-y-1 text-sm">
          {preview.changes.map((change) => (
            <li key={change.summary}>{change.summary}</li>
          ))}
        </ul>
      ) : null}
      {travel ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Estimated travel {travel.before} → {travel.after}
          {travel.saved ? ` · saved ${travel.saved}` : ""}. This is not live traffic.
        </p>
      ) : null}
      {preview.cost ? (
        <p className="mt-1 text-xs text-muted-foreground">
          Planned activity cost {preview.cost.before} → {preview.cost.after} {preview.cost.currency || ""}
        </p>
      ) : null}
      {error ? <p className="mt-2 text-sm text-rose-700">{error}</p> : null}
      {status === "idle" || status === "error" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <TpButton type="button" onClick={apply} disabled={status === "applying"}>
            Apply changes
          </TpButton>
          <TpButton type="button" variant="secondary" onClick={cancel}>
            Cancel
          </TpButton>
        </div>
      ) : null}
    </div>
  )
}

import { useState } from "react"
import AiChangePreview from "./AiChangePreview"
import { candidateFacts, candidateListLayout, candidatePreviewLabel, candidateSelectControl, formatReportedPrice } from "../../utils/alternativeDisplay"
import TpButton from "../ui/TpButton"

export default function AlternativesCard({ alternatives, onApplied, selectedPosition = null, onSelect }) {
  const [preview, setPreview] = useState(null)
  const currentPrice = formatReportedPrice(alternatives?.current?.price, alternatives?.current?.currency)
  const candidates = alternatives?.candidates || []

  return (
    <section className="ml-9 mt-3 max-w-full min-w-0 rounded-2xl border border-border bg-card p-4 text-foreground" aria-label="Trip alternatives">
      <h3 className="font-heading text-base font-semibold">Options from discovery</h3>
      <p className="mt-2 text-sm">
        Current: {alternatives?.current?.name || "Item"}
        {currentPrice ? ` · ${currentPrice}` : ""}
      </p>
      {alternatives?.warning ? <p className="mt-2 text-sm text-amber-800">{alternatives.warning}</p> : null}
      {!candidates.length ? (
        <p className="mt-3 text-sm text-muted-foreground">No matching provider results were returned.</p>
      ) : (
        <ul className={candidateListLayout}>
          {candidates.map((candidate, index) => {
            const facts = candidateFacts(candidate)
            const position = index + 1
            const picked = selectedPosition === position
            const selectControl = candidateSelectControl(position, candidate.name)
            return (
              <li
                key={`${position}-${candidate.name}`}
                className={`min-w-0 rounded-xl border p-3 motion-safe:transition-colors ${
                  picked ? "border-[color:var(--tp-navy)]" : "border-border"
                }`}
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border text-sm font-semibold" aria-hidden="true">
                    {position}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="break-words font-medium">{candidate.name}</p>
                      {picked ? <span className="rounded-full border border-border px-2 py-0.5 text-xs font-semibold uppercase tracking-wide">Selected</span> : null}
                    </div>
                    <p className="mt-1 break-words text-sm text-muted-foreground">
                      {facts.price ? `Provider-reported price ${facts.price}` : "Provider price not returned"}
                      {facts.rating ? ` · Rating ${facts.rating}` : ""}
                      {facts.distance ? ` · ${facts.distance}` : ""}
                    </p>
                    {(candidate.reasons || []).map((reason) => (
                      <p key={reason} className="mt-1 text-xs text-muted-foreground">{reason}</p>
                    ))}
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type={selectControl.type}
                        aria-pressed={picked}
                        aria-label={selectControl.ariaLabel}
                        onClick={() => onSelect?.(position)}
                        className="h-9 rounded-xl border border-border bg-card px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--tp-blue)]"
                      >
                        {picked ? "Selected" : "Select"}
                      </button>
                      {candidate.preview?.token ? (
                        <TpButton
                          type="button"
                          variant="secondary"
                          aria-label={candidatePreviewLabel(position, candidate.name)}
                          onClick={() => setPreview(candidate.preview)}
                        >
                          Preview replacement
                        </TpButton>
                      ) : null}
                    </div>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {preview ? <AiChangePreview preview={preview} onApplied={onApplied} /> : null}
    </section>
  )
}

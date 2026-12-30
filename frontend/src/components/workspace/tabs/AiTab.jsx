"use client"

import { MessageCircle, Sparkles, Loader2, Backpack, ShieldAlert, HelpCircle, Copy } from "lucide-react"
import { tpButtonClass } from "../../ui/buttonStyles"
import PackingTripPanel from "../../packing/PackingTripPanel"
import RiskTripPanel from "../../risk/RiskTripPanel"
import CollapsibleSection from "../CollapsibleSection"
import { useI18n } from "../../../context/I18nContext"

const SUGGESTED = [
  "Is my trip safe?",
  "What should I change?",
  "Can I reduce travel time?",
  "How can I save money on this trip?",
  "Summarize my whole trip.",
]

export default function AiTab({ ctx }) {
  const { itinerary, openAskAi, handleAiTripSummary, aiSummaryLoading, refreshItinerary } = ctx
  const { t } = useI18n()

  return (
    <div className="space-y-6">
      <div>
        <h2 className="tp-h2">{t("workspace.aiTitle")}</h2>
        <p className="mt-1 text-[0.9375rem] text-muted-foreground">{t("workspace.aiLead")}</p>
      </div>

      {/* Copilot launcher */}
      <section className="tp-ai-surface p-5 sm:p-6" aria-labelledby="ai-copilot-title">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Sparkles className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h3 id="ai-copilot-title" className="tp-h3">
              Trip Copilot
            </h3>
            <p className="mt-0.5 text-[0.9375rem] text-muted-foreground">
              Ask anything about this trip: replanning, risks, budget or bookings.
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {SUGGESTED.map((q) => (
            <button key={q} type="button" onClick={() => openAskAi(q)} className="tp-ai-chip">
              <HelpCircle className="h-4 w-4 text-primary" aria-hidden />
              {q}
            </button>
          ))}
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" onClick={() => openAskAi("")} className={tpButtonClass()}>
            <MessageCircle className="h-4 w-4" aria-hidden />
            Open Copilot
          </button>
          <button
            type="button"
            onClick={handleAiTripSummary}
            disabled={aiSummaryLoading}
            className={tpButtonClass({ variant: "secondary", className: "border-primary/30 text-primary" })}
          >
            {aiSummaryLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
            Copy AI trip summary
          </button>
        </div>
      </section>

      <CollapsibleSection
        title="AI Packing Assistant"
        description="Auto-generated, weather-aware packing checklist."
        icon={Backpack}
        defaultOpen={false}
      >
        <div id="packing">
          <PackingTripPanel tripId={itinerary._id} tripTitle={itinerary.title} startDate={itinerary.startDate} />
        </div>
      </CollapsibleSection>

      <CollapsibleSection
        title="AI Risk Detection & Replanning"
        description="Detects conflicts, weather and budget risks, and suggests fixes."
        icon={ShieldAlert}
        defaultOpen={false}
      >
        <div id="risks">
          <RiskTripPanel tripId={itinerary._id} tripTitle={itinerary.title} onItineraryRefresh={refreshItinerary} />
        </div>
      </CollapsibleSection>
    </div>
  )
}

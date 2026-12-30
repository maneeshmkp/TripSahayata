"use client"

import { Compass } from "lucide-react"
import ItineraryMap from "../../ItineraryMap"
import NearbyRecommendations from "../../nearby/NearbyRecommendations"
import CollapsibleSection from "../CollapsibleSection"
import { useI18n } from "../../../context/I18nContext"

export default function MapTab({ ctx }) {
  const { itinerary, lookupByActivity, mapFocus } = ctx
  const { t } = useI18n()

  return (
    <div className="space-y-6">
      <div>
        <h2 className="tp-h2">{t("workspace.mapsTitle")}</h2>
        <p className="mt-1 text-[0.9375rem] text-muted-foreground">{t("workspace.mapsLead")}</p>
      </div>

      <div id="trip-map" className="tp-card p-4 sm:p-5">
        <ItineraryMap
          days={itinerary.days}
          destination={itinerary.destination}
          lookupByActivity={lookupByActivity}
          mapFocus={mapFocus}
        />
      </div>

      <CollapsibleSection
        title="Nearby recommendations"
        description="Discover places around your stops."
        icon={Compass}
        defaultOpen
      >
        <div id="nearby">
          <NearbyRecommendations
            itineraryId={itinerary._id}
            tripDestination={itinerary.destination}
            tripTitle={itinerary.title}
          />
        </div>
      </CollapsibleSection>
    </div>
  )
}

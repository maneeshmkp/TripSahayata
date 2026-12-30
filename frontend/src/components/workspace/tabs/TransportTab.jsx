"use client"

import { Plane, Radar } from "lucide-react"
import TripAvailability from "../../availability/TripAvailability"
import FlightDashboard from "../../flights/FlightDashboard"
import CollapsibleSection from "../CollapsibleSection"
import { useI18n } from "../../../context/I18nContext"

export default function TransportTab({ ctx }) {
  const {
    itinerary,
    availabilityLoading,
    availabilityError,
    availabilityWarning,
    availabilityHotels,
    availabilityFlights,
    availabilityTrains,
    availabilityBuses,
    availabilityActivities,
    availabilityIsReal,
    availabilitySource,
  } = ctx
  const { t } = useI18n()

  return (
    <div className="space-y-6" id="transport">
      <div>
        <h2 className="tp-h2">{t("workspace.transport")}</h2>
        <p className="mt-1 text-[0.9375rem] text-muted-foreground">{t("workspace.transportLead")}</p>
      </div>

      <CollapsibleSection
        title="Flights, trains & bus options"
        description="Live availability and pricing for your route."
        icon={Plane}
        defaultOpen
      >
        <div id="availability">
          <TripAvailability
            loading={availabilityLoading}
            error={availabilityError}
            warning={availabilityWarning}
            hotels={availabilityHotels}
            flights={availabilityFlights}
            trains={availabilityTrains}
            buses={availabilityBuses}
            activities={availabilityActivities}
            isRealData={availabilityIsReal}
            dataSource={availabilitySource}
            destination={itinerary?.destination}
          />
        </div>
      </CollapsibleSection>

      <CollapsibleSection
        title="Live flight tracking & airport info"
        description="Real-time status, gates, baggage and boarding timeline."
        icon={Radar}
        defaultOpen={false}
      >
        <div id="flights">
          <FlightDashboard tripId={itinerary._id} tripTitle={itinerary.title} />
        </div>
      </CollapsibleSection>
    </div>
  )
}

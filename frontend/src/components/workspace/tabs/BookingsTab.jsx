"use client"

import { CalendarCheck } from "lucide-react"
import BookingTracker from "../../bookings/BookingTracker"
import CalendarTripPanel from "../../calendar/CalendarTripPanel"
import CollapsibleSection from "../CollapsibleSection"
import { DEFAULT_CURRENCY } from "../../../utils/budgetCalculations"
import { useI18n } from "../../../context/I18nContext"

export default function BookingsTab({ ctx }) {
  const { itinerary } = ctx
  const { t } = useI18n()
  const currency = itinerary.budget?.currency || itinerary.budgetInsight?.currency || DEFAULT_CURRENCY

  return (
    <div className="space-y-6">
      <div>
        <h2 className="tp-h2">{t("workspace.bookings")}</h2>
        <p className="mt-1 text-[0.9375rem] text-muted-foreground">{t("workspace.bookingsLead")}</p>
      </div>

      <div id="bookings" className="tp-card p-4 sm:p-5">
        <BookingTracker tripId={itinerary._id} tripTitle={itinerary.title} defaultCurrency={currency} />
      </div>

      <CollapsibleSection
        title="Booking calendar & sync"
        description="Sync confirmed bookings and activities to your calendar."
        icon={CalendarCheck}
        defaultOpen={false}
      >
        <div id="calendar">
          <CalendarTripPanel tripId={itinerary._id} tripTitle={itinerary.title} />
        </div>
      </CollapsibleSection>
    </div>
  )
}

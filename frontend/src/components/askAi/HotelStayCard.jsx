import { hotelStayDuration, hotelStayLabel, hotelStayRange } from "../../utils/hotelStayDisplay"

function StayIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M4 20V10M20 20V10M4 20h16M7 20v-4h4v4M3 10l9-6 9 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export default function HotelStayCard({ stays = [] }) {
  if (!stays.length) return null
  return (
    <div className="ml-9 mt-3 flex max-w-full min-w-0 flex-col gap-2">
      {stays.map((stay) => {
        const range = hotelStayRange(stay)
        const duration = hotelStayDuration(stay)
        const label = hotelStayLabel(stay)
        return (
          <article
            key={`${stay.startDay}-${stay.endDay}-${stay.hotelName}`}
            className="rounded-2xl border border-border bg-card p-4 text-foreground"
            aria-label={label ? `Planned stay, ${label}` : "Planned stay"}
          >
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[color:var(--tp-blue)]">
              <span className="flex h-7 w-7 items-center justify-center rounded-full border border-border">
                <StayIcon />
              </span>
              Planned stay
            </p>
            <h3 className="mt-3 font-heading text-base font-semibold">{stay.hotelName}</h3>
            {stay.location ? <p className="mt-1 text-sm">{stay.location}</p> : null}
            {range ? <p className="mt-3 text-sm font-medium">{range}</p> : null}
            {duration ? <p className="text-sm text-muted-foreground">{duration}</p> : null}
          </article>
        )
      })}
    </div>
  )
}

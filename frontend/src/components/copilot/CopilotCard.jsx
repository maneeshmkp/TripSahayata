"use client"
import { useFx } from "../../context/FxContext"
import { listedHotelPrice } from "../../utils/copilotPrice"

import {
  Cloud,
  Plane,
  Hotel,
  MapPin,
  Wallet,
  Utensils,
  Map,
  Sparkles,
} from "lucide-react"
function CardShell({ icon: Icon, title, children, className = "" }) {
  return (
    <div className={`overflow-hidden rounded-xl border border-primary/15 bg-card ${className}`}>
      <div className="flex items-center gap-2 border-b border-primary/10 bg-primary/5 px-3 py-2">
        <Icon className="h-4 w-4 text-primary shrink-0" />
        <span className="text-sm font-semibold text-foreground">{title}</span>
      </div>
      <div className="p-3 text-sm">{children}</div>
    </div>
  )
}

function WeatherCard({ data }) {
  const f = data.forecast
  const daily = f?.daily || f?.days || (Array.isArray(f) ? f : null)
  return (
    <CardShell icon={Cloud} title={`Weather — ${data.destination || ""}`}>
      {daily?.length ? (
        <ul className="space-y-1.5 text-sm text-muted-foreground">
          {daily.slice(0, 5).map((d, i) => (
            <li key={i} className="flex justify-between gap-2">
              <span>{d.date || d.dt || `Day ${i + 1}`}</span>
              <span className="text-foreground font-medium">
                {d.tempMin ?? d.min}° – {d.tempMax ?? d.max}° {d.condition || d.summary || ""}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{data.tip || JSON.stringify(f).slice(0, 120)}</p>
      )}
    </CardShell>
  )
}

function FlightCard({ data }) {
  const { formatDisplay } = useFx()
  const flights = data.flights || []
  return (
    <CardShell icon={Plane} title={`Flights — ${data.destination || ""}`}>
      {flights.length === 0 ? (
        <p className="text-sm text-muted-foreground">No flights found.</p>
      ) : (
        <ul className="space-y-2">
          {flights.map((f, i) => (
            <li key={i} className="border-b border-border/40 pb-2 text-sm last:border-0">
              <div className="flex justify-between gap-2">
                <span className="text-foreground">{f.airline || f.name || f.departure || "Flight"}</span>
                <span className="shrink-0 font-semibold text-primary">
                  {f.price != null && Number(f.price) > 0 ? formatDisplay(f.price, f.currency || data.currency || "INR").label : "Price not returned"}
                </span>
              </div>
              {String(f.bookingLink || f.link || "").startsWith("https://") ? (
                <a href={f.bookingLink || f.link} target="_blank" rel="noreferrer" className="text-xs font-semibold text-primary hover:underline">
                  View source
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {data.source ? <p className="mt-2 text-xs text-muted-foreground">Source: {data.source}</p> : null}
    </CardShell>
  )
}

function HotelCard({ data }) {
  const { formatDisplay } = useFx()
  const hotels = data.hotels || []
  return (
    <CardShell icon={Hotel} title={`Hotels — ${data.destination || ""}`}>
      <ul className="space-y-2">
        {hotels.map((h, i) => {
          const amount = listedHotelPrice(h)
          return (
          <li key={i} className="text-sm border-b border-border/40 pb-2 last:border-0">
            <div className="font-medium text-foreground">{h.name || h.title}</div>
            <div className="flex justify-between text-muted-foreground mt-0.5">
              <span>★ {h.rating || "—"}</span>
              <span className="text-primary font-semibold">
                {amount != null ? formatDisplay(amount, h.currency || data.currency || "INR").label : "Price not returned"}
              </span>
            </div>
            {String(h.bookingLink || h.bookingUrl || "").startsWith("https://") ? (
              <a href={h.bookingLink || h.bookingUrl} target="_blank" rel="noreferrer" className="text-xs font-semibold text-primary hover:underline">
                View source
              </a>
            ) : null}
          </li>
          )
        })}
      </ul>
      {data.source ? <p className="mt-2 text-xs text-muted-foreground">Source: {data.source}</p> : null}
    </CardShell>
  )
}

function BudgetCard({ data }) {
  const { formatDisplay } = useFx()
  return (
    <CardShell icon={Wallet} title="Budget summary">
      <dl className="space-y-1 text-sm">
        {data.planned && (
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Planned</dt>
            <dd>
              {formatDisplay(data.planned.min, data.currency).label} – {formatDisplay(data.planned.max, data.currency).label}
            </dd>
          </div>
        )}
        {data.totalEstimated != null && (
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Estimated activities</dt>
            <dd className="font-medium">{formatDisplay(data.totalEstimated, data.currency || "INR").label}</dd>
          </div>
        )}
        {data.costPerDay != null && (
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Per day</dt>
            <dd>{formatDisplay(data.costPerDay, data.currency || "INR").label}</dd>
          </div>
        )}
        {data.expenses && (
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Spent</dt>
            <dd className="text-destructive">{formatDisplay(data.expenses.totalSpent, data.expenses.currency).label}</dd>
          </div>
        )}
        {data.remaining != null && (
          <div className="flex justify-between font-semibold text-primary pt-1 border-t border-border/50">
            <dt>Remaining</dt>
            <dd>{formatDisplay(data.remaining, data.currency || "INR").label}</dd>
          </div>
        )}
      </dl>
    </CardShell>
  )
}

function PlaceCard({ data }) {
  const places = data.places || []
  return (
    <CardShell icon={Utensils} title={`${data.query || "Places"} near ${data.near || ""}`}>
      <ul className="space-y-1.5 text-sm">
        {places.map((p, i) => (
          <li key={i}>
            <div className="font-medium text-foreground">{p.name}</div>
            <div className="text-muted-foreground">{p.address} {p.rating ? `· ★${p.rating}` : ""}</div>
          </li>
        ))}
      </ul>
    </CardShell>
  )
}

function MapCard({ data }) {
  return (
    <CardShell icon={Map} title="Map preview">
      <p className="text-sm text-muted-foreground mb-2">{data.markers?.length || 0} locations · {data.action}</p>
      <div className="flex flex-wrap gap-1">
        {(data.markers || []).slice(0, 4).map((m, i) => (
          <span key={i} className="text-sm rounded-full bg-primary/10 text-primary px-2 py-0.5">
            {m.label}
          </span>
        ))}
      </div>
    </CardShell>
  )
}

function ItineraryCard({ data }) {
  const it = data.itinerary
  return (
    <CardShell icon={Sparkles} title="Itinerary updated">
      <p className="text-sm text-muted-foreground">
        {it?.title} — {it?.days?.length || 0} days refreshed
      </p>
    </CardShell>
  )
}

export default function CopilotCard({ card }) {
  if (!card?.type) return null
  switch (card.type) {
    case "weather":
      return <WeatherCard data={card.data} />
    case "flight":
      return <FlightCard data={card.data} />
    case "hotel":
      return <HotelCard data={card.data} />
    case "budget":
      return <BudgetCard data={card.data} />
    case "place":
      return <PlaceCard data={card.data} />
    case "map":
      return <MapCard data={card.data} />
    case "itinerary":
      return <ItineraryCard data={card.data} />
    case "destination":
      return (
        <CardShell icon={MapPin} title={card.data?.name || "Destination"}>
          <p className="text-sm text-muted-foreground">{card.data?.description}</p>
        </CardShell>
      )
    default:
      return null
  }
}

export function CopilotCardList({ cards }) {
  if (!cards?.length) return null
  return (
    <div className="space-y-2 mt-2">
      {cards.map((c, i) => (
        <CopilotCard key={i} card={c} />
      ))}
    </div>
  )
}

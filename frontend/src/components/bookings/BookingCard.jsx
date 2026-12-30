"use client"
import { useFx } from "../../context/FxContext"

import { Link } from "react-router-dom"
import { CalendarCheck, CheckCircle2, CircleDashed, Clock, XCircle } from "lucide-react"
import { bookingTypeMeta, formatBookingDate } from "../../constants/bookingTypes"
import { bookingRouteLabel, bookingReferenceLabel } from "../../utils/bookingPresentation"
import StatusBadge from "../ui/StatusBadge"

const STATUS = {
  upcoming: { tone: "info", icon: CalendarCheck, label: "Upcoming" },
  confirmed: { tone: "success", icon: CheckCircle2, label: "Confirmed" },
  pending: { tone: "warning", icon: Clock, label: "Pending" },
  cancelled: { tone: "danger", icon: XCircle, label: "Cancelled" },
  completed: { tone: "neutral", icon: CircleDashed, label: "Completed" },
}

export default function BookingCard({ booking, compact = false, onEdit, onDelete }) {
  const { formatDisplay } = useFx()
  const meta = bookingTypeMeta(booking.bookingType)
  const status = STATUS[booking.status] || STATUS.pending

  return (
    <article className="tp-card tp-card-interactive min-w-0 p-4">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-base" aria-hidden>
            {meta.icon}
          </span>
          <span className="text-sm font-medium text-muted-foreground">{meta.label}</span>
          <StatusBadge tone={status.tone} icon={status.icon}>
            {status.label}
          </StatusBadge>
        </div>
        {booking.price > 0 ? (
          <p className="ml-auto shrink-0 text-base font-semibold tabular-nums text-foreground">
            {formatDisplay(booking.price, booking.currency).label}
          </p>
        ) : null}
      </div>

      <h3 className="mt-3 break-words text-[1.0625rem] font-semibold leading-snug text-foreground">
        {booking.provider || "Booking"}
      </h3>
      {bookingRouteLabel(booking) ? (
        <p className="mt-1 text-sm font-medium text-foreground">{bookingRouteLabel(booking)}</p>
      ) : null}
      {booking.flightNumber || booking.transportNumber ? (
        <p className="text-xs text-muted-foreground">{booking.flightNumber || booking.transportNumber}</p>
      ) : null}

      {!compact && (booking.bookingReference || booking.confirmationNumber) ? (
        <p className="text-xs text-muted-foreground mt-1 break-all">
          {booking.bookingReference || booking.confirmationNumber}
        </p>
      ) : null}

      <p className="mt-1.5 text-sm text-muted-foreground">{formatBookingDate(booking.primaryDate)}</p>
      {bookingReferenceLabel(booking) ? (
        <p className="mt-1 text-sm font-medium text-foreground">{bookingReferenceLabel(booking)}</p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-border pt-2">
        <Link
          to={`/bookings/${booking.id}`}
          className="-ml-2 inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-semibold text-primary hover:bg-primary/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          View details
        </Link>
        {onEdit ? (
          <button
            type="button"
            onClick={() => onEdit(booking)}
            className="inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-medium text-foreground hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Edit
          </button>
        ) : null}
        {onDelete ? (
          <button
            type="button"
            onClick={() => onDelete(booking)}
            className="ml-auto inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-medium text-destructive hover:bg-danger-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-destructive"
          >
            Delete
          </button>
        ) : null}
      </div>
    </article>
  )
}

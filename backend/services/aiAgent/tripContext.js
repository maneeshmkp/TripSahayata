const SECRET_KEYS = /password|token|jwt|secret|storagekey|documentnumber|apikey|authorization/i

function compactHotel(hotel) {
  if (!hotel || typeof hotel !== "object") return null
  const name = String(hotel.name || "").trim()
  const discovery = hotel.discovery || {}
  const hasStay =
    name ||
    hotel.location ||
    hotel.checkIn ||
    hotel.checkOut ||
    hotel.plannedCost != null ||
    discovery.source ||
    discovery.sourceId ||
    discovery.provider
  if (!hasStay) return null
  return {
    name,
    location: hotel.location || "",
    plannedCost: hotel.plannedCost == null ? null : Number(hotel.plannedCost),
    currency: hotel.currency || null,
    checkIn: hotel.checkIn || "",
    checkOut: hotel.checkOut || "",
    latitude: hotel.latitude ?? null,
    longitude: hotel.longitude ?? null,
    discovery: {
      source: discovery.source || "",
      sourceId: discovery.sourceId || "",
      provider: discovery.provider || "",
    },
  }
}

function scrub(value, depth = 0) {
  if (value == null || depth > 4) return value
  if (Array.isArray(value)) return value.slice(0, 20).map((row) => scrub(row, depth + 1))
  if (typeof value !== "object") return value
  const out = {}
  for (const [key, item] of Object.entries(value)) {
    if (SECRET_KEYS.test(key)) continue
    out[key] = scrub(item, depth + 1)
  }
  return out
}

export function compactTripContext({ itinerary, bookings = [], expenses = null, saved = [], documents = [], weather = null } = {}) {
  if (!itinerary) return null
  const days = (itinerary.days || []).slice(0, 14).map((day) => ({
    dayNumber: day.dayNumber,
    label: day.dayLabel || "",
    hotel: compactHotel(day.hotel),
    activities: (day.activities || []).slice(0, 12).map((activity) => ({
      id: String(activity._id || activity.id || ""),
      name: activity.name,
      time: activity.time || "",
      category: activity.category || "",
      cost: activity.cost == null ? null : Number(activity.cost),
      latitude: activity.latitude ?? null,
      longitude: activity.longitude ?? null,
    })),
    transfers: (day.transfers || []).slice(0, 6).map((transfer) => ({
      from: transfer.from,
      to: transfer.to,
      mode: transfer.mode,
      time: transfer.time || "",
    })),
  }))

  return scrub({
    trip: {
      id: String(itinerary._id || itinerary.id || ""),
      title: itinerary.title || "",
      destination: itinerary.destination || "",
      startDate: itinerary.startDate || null,
      totalDays: itinerary.totalDays || days.length,
      budget: itinerary.budget || null,
    },
    days,
    bookings: bookings.slice(0, 20).map((booking) => ({
      id: String(booking._id || booking.id || ""),
      type: booking.bookingType,
      status: booking.status,
      title: booking.locationName || booking.provider || "",
      plannedCost: booking.plannedCost == null ? null : Number(booking.plannedCost),
      actualBookingCost: booking.actualBookingCost == null ? null : Number(booking.actualBookingCost),
      planLink: booking.planLink?.activityId ? { activityId: String(booking.planLink.activityId) } : null,
    })),
    expenses: expenses
      ? {
          total: expenses.totalSpent ?? expenses.total ?? null,
          currency: expenses.currency || itinerary.budget?.currency || null,
          count: expenses.count ?? (expenses.items || []).length,
        }
      : null,
    saved: saved.slice(0, 10).map((item) => ({
      type: item.type,
      name: item.name,
      source: item.source,
      sourceId: item.sourceId,
    })),
    documents: documents.slice(0, 8).map((doc) => ({
      id: String(doc.id || doc._id || ""),
      type: doc.documentType,
      title: doc.title,
    })),
    weather: weather?.demo ? { available: false } : weather ? { available: true, summary: weather.condition || weather.summary || null } : null,
  })
}

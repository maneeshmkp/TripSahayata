export const DOCUMENT_TYPE_IDS = [
  "passport",
  "visa",
  "aadhaar",
  "driving_license",
  "travel_insurance",
  "flight_ticket",
  "boarding_pass",
  "hotel_voucher",
  "train_ticket",
  "bus_ticket",
  "rental_car",
  "vaccination_certificate",
  "travel_permit",
  "expense_receipt",
  "other",
]

export const DOCUMENT_TYPE_LABELS = {
  passport: "Passport",
  visa: "Visa",
  aadhaar: "Aadhaar",
  driving_license: "Driving License",
  travel_insurance: "Travel Insurance",
  flight_ticket: "Flight Ticket",
  boarding_pass: "Boarding Pass",
  hotel_voucher: "Hotel Voucher",
  train_ticket: "Train Ticket",
  bus_ticket: "Bus Ticket",
  rental_car: "Rental Car Agreement",
  vaccination_certificate: "Vaccination Certificate",
  travel_permit: "Travel Permit",
  expense_receipt: "Expense Receipt",
  other: "Other",
}

export const ALLOWED_MIME_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]

export const ACCEPT_UPLOAD = ".pdf,.png,.jpg,.jpeg,.webp,.docx,application/pdf,image/*"

export const MAX_DOCUMENT_MB = 20

export const TRIP_ESSENTIAL_TYPES = ["passport", "visa", "travel_insurance", "flight_ticket", "hotel_voucher"]

export function documentTypeLabel(type) {
  return DOCUMENT_TYPE_LABELS[type] || "Document"
}

export function expiryBadgeClass(status) {
  if (status === "expired") return "bg-danger-soft text-destructive border-destructive/25"
  if (status === "expiring_soon") return "bg-warning-soft text-warning border-warning/30"
  return "bg-success-soft text-success border-success/25"
}

/** Badge tone plus wording, so expiry never relies on color alone. */
export function expiryBadge(status, date) {
  const when = formatDocDate(date)
  if (status === "expired") return { tone: "danger", label: `Expired ${when}` }
  if (status === "expiring_soon") return { tone: "warning", label: `Expires soon · ${when}` }
  return { tone: "success", label: `Valid until ${when}` }
}

export function formatDocDate(d) {
  if (!d) return "—"
  return new Date(d).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
}

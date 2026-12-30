import { itineraryAPI } from "../services/api"
import { getPublicItineraryUrl, itineraryPdfFilename } from "./shareUrl"

export function copilotSearchMessage(action = {}) {
  const id = action.id
  if (id !== "show_hotels" && id !== "show_flights") return ""
  const label = String(action.label || "").trim()
  const place = String(action.payload?.destination || "").trim()
  if (label && !/^show hotels$/i.test(label) && !/^show flights$/i.test(label)) return label
  if (id === "show_hotels") return place ? `Show hotels in ${place}` : "Show hotels"
  return place ? `Show flights to ${place}` : "Show flights"
}

export function followUpMessage(item) {
  if (typeof item === "string") return item.trim()
  return String(item?.prompt || item?.label || item?.text || "").trim()
}

export async function executeCopilotQuickAction(action, ctx = {}) {
  const { navigate, showSuccess, showError, itineraryId, planDraft, onMapFocus, onRefresh } = ctx
  const id = action.payload?.itineraryId || itineraryId

  switch (action.id) {
    case "open_map":
      onMapFocus?.(action.payload)
      return { handled: true }
    case "show_flights":
    case "show_hotels":
      return { handled: false, message: copilotSearchMessage(action) }
    case "hotel_pref":
      return { handled: false, message: String(action.label || "").trim() }
    case "book_flight":
    case "book_hotel":
      if (id && navigate) {
        navigate(`/itineraries/${id}#availability`)
        return { handled: true }
      }
      return { handled: false }
    case "download_pdf":
      if (!id) return { handled: false }
      try {
        const res = await itineraryAPI.downloadPdf(id)
        const blob = new Blob([res.data], { type: "application/pdf" })
        const url = URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = url
        a.download = itineraryPdfFilename(id)
        a.click()
        URL.revokeObjectURL(url)
        showSuccess?.("PDF downloaded")
        return { handled: true }
      } catch (e) {
        showError?.(e.message || "PDF download failed")
        return { handled: false }
      }
    case "share_trip":
      if (!id) return { handled: false }
      try {
        await navigator.clipboard.writeText(getPublicItineraryUrl(id))
        showSuccess?.("Trip link copied!")
        return { handled: true }
      } catch {
        showError?.("Could not copy link")
        return { handled: false }
      }
    case "optimize_route":
      if (!id) return { handled: false }
      try {
        await itineraryAPI.optimize(id)
        showSuccess?.("Route optimized")
        onRefresh?.()
        return { handled: true }
      } catch (e) {
        showError?.(e.message || "Optimize failed")
        return { handled: false }
      }
    case "generate_itinerary":
      return { handled: false, planDraft: action.payload || planDraft }
    default:
      return { handled: false }
  }
}

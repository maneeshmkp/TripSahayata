export const candidateListLayout = "mt-3 flex w-full min-w-0 flex-col gap-3"

export function alternativeLoadingLabel(message = "") {
  if (/\b(first|second|third|fourth|option|that one|this one|the last one)\b/i.test(message)) {
    return "Looking at that option..."
  }
  if (/cheaper|similar|rain|indoor|outdoor|less expensive|indoors/i.test(message)) {
    return "Checking available alternatives..."
  }
  return "Understanding your request..."
}

export function candidateSelectControl(position, name) {
  return {
    type: "button",
    ariaLabel: `Select option ${position}, ${name}`,
    activatesOn: ["Enter", " "],
  }
}

export function candidatePreviewLabel(position, name) {
  return `Preview replacement for option ${position}, ${name}`
}

export function isExpiredContextMessage(text) {
  return String(text || "").includes("can't use that earlier option anymore")
}

export function clarificationPrompt(option) {
  if (option === "hotel") return "Find me a cheaper hotel"
  if (option === "activity") return "Find a cheaper activity"
  return ""
}

export function formatReportedPrice(price, currency) {
  if (price == null || price === "") return null
  const amount = Number(price)
  if (!Number.isFinite(amount)) return null
  return `${currency || ""} ${amount}`.trim()
}

export function candidateFacts(candidate = {}) {
  return {
    price: formatReportedPrice(candidate.price, candidate.currency),
    rating: candidate.rating == null ? null : `${candidate.rating}`,
    distance: candidate.distanceKm == null ? null : `About ${candidate.distanceKm} km from available coordinates`,
  }
}

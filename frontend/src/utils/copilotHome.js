/** Prompts the existing Copilot can answer. Nothing is sent until the traveler clicks. */

export const GENERAL_PROMPTS = [
  "Plan a 5-day trip to Goa",
  "Find budget hotels in Manali",
  "Best things to do in Tokyo",
  "Compare hotels for days 3 and 4",
  "Create an itinerary for my family trip",
]

export const TRIP_PROMPTS = [
  "What is my destination?",
  "What hotel is planned?",
  "What's my trip budget?",
  "Find me a cheaper hotel",
  "What should I do if it rains?",
]

export function hasSavedPreferences(profile) {
  if (!profile || typeof profile !== "object") return false
  return Object.values(profile).some((value) => (Array.isArray(value) ? value.length > 0 : String(value || "").trim()))
}

function preferencePrompts(profile) {
  const prompts = []
  const interests = Array.isArray(profile?.interests) ? profile.interests : []
  const style = `${profile?.travelStyle || ""} ${profile?.budgetPreference || ""}`.toLowerCase()
  const companions = String(profile?.companions || "").toLowerCase()
  if (interests.some((item) => /food/i.test(String(item)))) prompts.push("Find food-focused trips for me")
  if (style.includes("budget")) prompts.push("Find budget-friendly destinations")
  if (companions.includes("family")) prompts.push("Plan a family trip")
  if (interests.some((item) => /culture|history/i.test(String(item)))) prompts.push("Find culture and history trips for me")
  return prompts
}

export function copilotPrompts(hasTrip, profile) {
  if (hasTrip) return TRIP_PROMPTS
  if (!hasSavedPreferences(profile)) return GENERAL_PROMPTS
  const personal = preferencePrompts(profile)
  return [...personal, ...GENERAL_PROMPTS.filter((prompt) => !personal.includes(prompt))].slice(0, 5)
}

export function copilotWelcomeNote(profile, hasTrip) {
  if (hasTrip) return "Ask about this trip, compare stays, or find a better option."
  if (hasSavedPreferences(profile)) return "Your travel profile helps me tailor ideas to your style and interests."
  return "Add your travel preferences to get more personalized ideas."
}

export function copilotContextLabel(snapshot) {
  if (!snapshot) return ""
  const title = String(snapshot.title || "").trim()
  const destination = String(snapshot.destination || "").trim()
  if (title && destination) return `${title} · ${destination}`
  return title || destination
}

export function firstName(name) {
  const part = String(name || "").trim().split(/\s+/)[0]
  return part || "there"
}

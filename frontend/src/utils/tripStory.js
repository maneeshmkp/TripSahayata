export function travelerPhotoAlt(memory, destination = "") {
  const day = memory?.dayNumber ? `Day ${memory.dayNumber}` : ""
  const place = memory?.placeName || String(destination || "").split(",")[0].trim()
  if (day && place) return `Traveler photo from ${day} in ${place}`
  if (day) return `Traveler photo from ${day}`
  if (place) return `Traveler photo in ${place}`
  return "Traveler photo"
}

export function photoLayout(count) {
  if (count <= 1) return "single"
  if (count === 2) return "pair"
  return "strip"
}

export function storyMemoriesFlat(story) {
  if (!story) return []
  const days = story.days || []
  return [...days.flatMap((day) => day.memories || []), ...(story.loose || [])]
}

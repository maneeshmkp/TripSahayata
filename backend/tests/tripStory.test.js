import test from "node:test"
import assert from "node:assert/strict"
import {
  STORY_MEMORY_LIMIT,
  applyNarrative,
  buildStoryContext,
  chooseHero,
  presentStory,
  sourceVersion,
  storyAccessError,
  storyMemories,
  storyQuotaKey,
  unknownTokens,
} from "../services/story/storyFacts.js"

const owner = "507f1f77bcf86cd799439011"
const other = "507f1f77bcf86cd799439012"
const dayId = "6ac466b68f1cefd8fc2dbe44"
const activityId = "6ac466b68f1cefd8fc2dbe42"
const memoryA = "6ac466b68f1cefd8fc2dbe51"
const memoryB = "6ac466b68f1cefd8fc2dbe52"

function trip() {
  return {
    title: "Barcelona memory probe",
    destination: "Barcelona, Spain",
    description: "A walking trip.",
    startDate: "2026-10-03T00:00:00.000Z",
    totalDays: 2,
    updatedAt: "2026-10-06T00:00:00.000Z",
    budget: { max: 99999 },
    days: [
      {
        _id: dayId,
        dayNumber: 1,
        dayLabel: "Arrival",
        hotel: { name: "Hotel Neri", plannedCost: 400 },
        activities: [{ _id: activityId, name: "Gothic Quarter", time: "11:00", location: "Old town", skipped: false, cost: 20 }],
        transfers: [{ from: "Airport", to: "Hotel Neri", plannedCost: 30 }],
      },
      {
        _id: "6ac466b68f1cefd8fc2dbe45",
        dayNumber: 2,
        dayLabel: "",
        hotel: { name: "Hotel Neri" },
        activities: [{ _id: "6ac466b68f1cefd8fc2dbe43", name: "Skipped museum", skipped: true }],
      },
    ],
  }
}

function memories() {
  return [
    {
      id: memoryA,
      caption: "First evening walking around the old town.",
      dayId,
      dayNumber: 1,
      activityId,
      placeName: "Gothic Quarter",
      takenAt: "2026-10-03T18:00:00.000Z",
      createdAt: "2026-10-03T18:00:00.000Z",
      byteSize: 100,
      includeInStory: true,
      thumbnailUrl: "https://example.test/thumb",
    },
    {
      id: memoryB,
      caption: "",
      dayNumber: 2,
      createdAt: "2026-10-04T12:00:00.000Z",
      byteSize: 900,
      includeInStory: true,
    },
  ]
}

test("a stranger cannot open another traveler's story", () => {
  const owned = { ownerId: owner, collaborators: [] }
  assert.equal(storyAccessError(owned, { id: other }), "You cannot view this story")
  assert.equal(storyAccessError(owned, { id: owner }), null)
  assert.equal(storyQuotaKey("trip", owner) === storyQuotaKey("trip", other), false)
})

test("a place is visited in the story only after the traveler marks it", () => {
  const plain = buildStoryContext(trip(), memories())
  assert.equal(plain.days[0].activities[0].visit, "planned")
  assert.equal(plain.prompt.includes("visited"), false)
  const marked = trip()
  marked.days[0].activities[0].visitStatus = "visited"
  const context = buildStoryContext(marked, memories())
  assert.equal(context.days[0].activities[0].visit, "visited")
  assert.equal(context.prompt.includes("visited"), true)
  assert.equal(context.days[1].factual.includes("Skipped museum"), false)
})

test("story context keeps real facts and drops money, documents, and skipped plans", () => {
  const context = buildStoryContext(trip(), memories())
  assert.equal(context.prompt.includes("99999"), false)
  assert.equal(context.prompt.includes("400"), false)
  assert.equal(context.prompt.includes("passport"), false)
  assert.equal(context.days[0].factual.includes("Gothic Quarter"), true)
  assert.equal(context.days[0].factual.includes("Hotel Neri"), true)
  assert.equal(context.days[1].factual.includes("Skipped"), false)
  assert.equal(context.heroId, memoryA)
  assert.deepEqual(context.days[0].memoryIds, [memoryA])
})

test("ai wording that invents a place is replaced with the real day facts", () => {
  const context = buildStoryContext(trip(), memories())
  const narrative = applyNarrative(context, {
    title: "Sunset at the Eiffel Tower",
    subtitle: "You watched the sunset with your friends.",
    days: [
      { dayNumber: 1, title: "Incredible evening", summary: "You watched the sunset over the Eiffel Tower.", memoryIds: ["not-a-real-memory"], activityIds: ["not-a-real-activity"] },
      { dayNumber: 9, title: "Invented", summary: "A secret restaurant." },
    ],
  })
  assert.equal(narrative.title, "Your Barcelona story")
  assert.equal(narrative.days[0].summary.includes("Eiffel"), false)
  assert.equal(narrative.days[0].summary.includes("Gothic Quarter"), true)
  assert.deepEqual(narrative.days[0].memoryIds, [memoryA])
  assert.deepEqual(narrative.days[0].activityIds, [activityId])
  assert.equal(narrative.days.some((day) => day.dayNumber === 9), false)
  assert.equal(narrative.heroMemoryId, memoryA)
  assert.equal(unknownTokens("First evening walking around the old town.", context.corpus).length, 0)
})

test("a caption the traveler wrote can stay in the story", () => {
  const context = buildStoryContext(trip(), memories())
  const narrative = applyNarrative(context, {
    title: "Your Barcelona story",
    days: [{ dayNumber: 1, title: "Arrival", summary: "First evening walking around the old town." }],
  })
  assert.equal(narrative.aiKept, true)
  assert.equal(narrative.days[0].summary, "First evening walking around the old town.")
  const presented = presentStory({
    narrative,
    context,
    memories: memories(),
    kind: "ai",
    generated: true,
    stale: false,
    currentVersion: context.version,
  })
  assert.equal(presented.story.kind, "ai")
  assert.equal(presented.story.days[0].memories[0].alt, "Traveler photo from Day 1 in Gothic Quarter")
  assert.equal(presented.story.days[0].notes[0], "First evening walking around the old town.")
})

test("hidden memories leave the story and the version changes", () => {
  const before = sourceVersion(trip(), memories())
  const hidden = memories().map((memory) => (memory.id === memoryA ? { ...memory, includeInStory: false } : memory))
  assert.notEqual(sourceVersion(trip(), hidden), before)
  assert.equal(storyMemories(hidden).some((memory) => memory.id === memoryA), false)
  const context = buildStoryContext(trip(), hidden)
  assert.equal(context.heroId, memoryB)
})

test("memory selection is capped, stable, and spread across days", () => {
  const rows = []
  for (let index = 0; index < 60; index += 1) {
    rows.push({
      id: `6ac466b68f1cefd8fc2dbe${String(index).padStart(2, "0")}`.slice(0, 24),
      dayNumber: (index % 3) + 1,
      caption: index % 2 === 0 ? "caption" : "",
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
      includeInStory: true,
    })
  }
  const first = storyMemories(rows).map((memory) => memory.id)
  const second = storyMemories(rows).map((memory) => memory.id)
  assert.equal(first.length, STORY_MEMORY_LIMIT)
  assert.deepEqual(first, second)
  const days = new Set(storyMemories(rows).map((memory) => memory.dayNumber))
  assert.equal(days.size, 3)
})

test("the hero is a captioned memory, not the largest file", () => {
  const hero = chooseHero([
    { id: "b", caption: "", byteSize: 5000, createdAt: "2026-10-01T00:00:00.000Z" },
    { id: "a", caption: "First chai", byteSize: 10, createdAt: "2026-10-02T00:00:00.000Z" },
  ])
  assert.equal(hero.id, "a")
})

test("a stale story does not pretend a removed memory is still current", () => {
  const context = buildStoryContext(trip(), memories().filter((memory) => memory.id === memoryB))
  const presented = presentStory({
    narrative: {
      title: "Your Barcelona story",
      heroMemoryId: memoryA,
      days: [{ dayNumber: 1, title: "Arrival", summary: "Hotel Neri · Gothic Quarter", memoryIds: [memoryA], activityIds: [activityId] }],
    },
    context,
    memories: memories().filter((memory) => memory.id === memoryB),
    kind: "recap",
    generated: true,
    stale: true,
    currentVersion: context.version,
  })
  assert.equal(presented.stale, true)
  assert.equal(presented.story.days[0].memories.length, 0)
  assert.notEqual(presented.story.hero?.id, memoryA)
})

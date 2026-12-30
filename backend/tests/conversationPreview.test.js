import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { conversationPreview, conversationSubject } from "../services/copilot/conversationPreview.js"

const sriLankaHotel = {
  name: "Colombo Court",
  image: "https://images.example.com/colombo-court.jpg",
}
const otherHotel = {
  name: "Unrelated Inn",
  image: "https://images.example.com/unrelated.jpg",
}

function session(title, messages) {
  return { title, messages }
}

describe("recent conversation preview", () => {
  it("uses the saved hotel from a price question and does not mark it as a comparison", () => {
    const preview = conversationPreview(session("What is the current hotel price in Sri Lanka?", [
      { role: "user", content: "What is the current hotel price in Sri Lanka?" },
      { role: "assistant", content: "Live results", cards: [{ type: "hotel", data: { destination: "Sri Lanka", hotels: [sriLankaHotel] } }] },
    ]))
    assert.equal(preview.plan, false)
    assert.equal(preview.compare, false)
    assert.equal(preview.subject, "hotel")
    assert.equal(preview.thumbnail.src, sriLankaHotel.image)
    assert.match(preview.thumbnail.alt, /Colombo Court/)
  })

  it("keeps a Jammu and Kashmir trip plan on a destination image", () => {
    const preview = conversationPreview(session("Plan a trip for Jammu Kashmir.", [
      { role: "user", content: "Plan a trip for Jammu Kashmir." },
      { role: "assistant", content: "Here is a plan", planDraft: { destination: "Jammu and Kashmir" } },
      { role: "assistant", content: "Hotels", cards: [{ type: "hotel", data: { destination: "Srinagar", hotels: [otherHotel] } }] },
    ]))
    assert.equal(preview.plan, true)
    assert.equal(preview.compare, false)
    assert.equal(preview.subject, "plan")
    assert.equal(preview.thumbnail.src.includes("unrelated"), false)
    assert.match(preview.thumbnail.alt, /Kashmir|Dal Lake|mountain/i)
    assert.ok(preview.thumbnail.src.startsWith("https://"))
  })

  it("uses a compared hotel and still recognizes an older title-only comparison", () => {
    const compared = conversationPreview(session("Compare these hotels.", [
      { role: "user", content: "Compare these hotels." },
      {
        role: "assistant",
        content: "Comparison",
        cards: [
          { type: "hotel", data: { destination: "Srinagar", preference: "compare", hotels: [sriLankaHotel, otherHotel] } },
        ],
      },
    ]))
    assert.equal(compared.compare, true)
    assert.equal(compared.plan, false)
    assert.equal(compared.thumbnail.src, sriLankaHotel.image)

    const legacy = conversationPreview(session("Compare my options", []))
    assert.equal(legacy.compare, true)
    assert.equal(legacy.thumbnail.src, "")
    assert.equal(conversationSubject(session("What is the current hotel price in Sri Lanka?", [])), "hotel")
  })

  it("does not treat a priced hotel search as a comparison when no comparison was saved", () => {
    const priced = conversationPreview(session("What is the current hotel price in Sri Lanka?", [
      { role: "user", content: "What is the current hotel price in Sri Lanka?" },
      {
        role: "assistant",
        content: "Live results",
        followUps: ["Compare my options"],
        cards: [{
          type: "hotel",
          data: {
            destination: "Sri Lanka",
            preference: "cheapest_available",
            comparison: null,
            hotels: [sriLankaHotel, otherHotel],
          },
        }],
      },
    ]))
    assert.equal(priced.compare, false)
    assert.equal(priced.subject, "hotel")
    assert.equal(priced.thumbnail.src, sriLankaHotel.image)

    const emptyComparison = conversationPreview(session("Show hotels in Colombo", [
      { role: "user", content: "Show hotels in Colombo" },
      { role: "assistant", cards: [{ type: "hotel", data: { comparison: { names: ["Colombo Court"] }, hotels: [sriLankaHotel] } }] },
    ]))
    assert.equal(emptyComparison.compare, false)
  })

  it("does not treat a hotel search as a comparison and allows both filters when both happened", () => {
    const search = conversationPreview(session("Show hotels in Srinagar", [
      { role: "user", content: "Show hotels in Srinagar" },
      { role: "assistant", cards: [{ type: "hotel", data: { destination: "Srinagar", hotels: [otherHotel] } }] },
    ]))
    assert.equal(search.compare, false)
    assert.equal(search.plan, false)

    const both = conversationPreview(session("Plan a trip for Goa", [
      { role: "user", content: "Plan a trip for Goa" },
      { role: "user", content: "Compare these hotels" },
      { role: "assistant", cards: [{ type: "hotel", data: { preference: "compare", hotels: [otherHotel] } }] },
    ]))
    assert.equal(both.plan, true)
    assert.equal(both.compare, true)
    assert.equal(both.subject, "plan")
    assert.equal(both.thumbnail.src.includes("unrelated"), false)
  })
})

import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { parseAgentIntent } from "../services/aiAgent/agentIntent.js"
import { runCopilotChat } from "../services/copilot/copilotService.js"
import {
  classifyTravelRequest,
  copilotRequestSkipsAiMeter,
  describeProviderFailure,
  resolveTravelRequest,
  templateItineraryFromText,
} from "../services/copilot/copilotTravelActions.js"
import { copilotGuideOverride } from "../services/knowledge/guideAnswer.js"
import { meterCopilotAi } from "../routes/chatRoutes.js"
import { responseMetersAiUsage } from "../middlewares/tenant.js"
import { PLANS } from "../constants/plans.js"
import { formatGeminiHttpError, formatOpenAiHttpError, providerFallbackResult } from "../services/aiService.js"

const HISTORICAL = "The group estimated the historical cost at approximately ₹9,000–₹10,000 per person."

function user(content) {
  return { role: "user", content }
}

describe("copilot travel actions", () => {
  it("routes hotel and flight suggestion text to the matching search", () => {
    const hotels = classifyTravelRequest("Show hotels in Srinagar")
    assert.equal(hotels.name, "search_hotels")
    assert.equal(hotels.destination, "Srinagar")
    assert.deepEqual(hotels.missing, ["dates", "guests"])

    const flights = classifyTravelRequest("Show flights to Srinagar")
    assert.equal(flights.name, "search_flights")
    assert.equal(flights.destination, "Srinagar")
    assert.ok(flights.missing.includes("origin"))
    assert.ok(flights.missing.includes("date"))
    assert.equal(parseAgentIntent("Show hotels in Srinagar").name, "search_hotels")
    assert.equal(parseAgentIntent("Show flights to Srinagar").name, "search_flights")
    assert.equal(parseAgentIntent("What hotel is currently planned for this trip?").name, "get_hotel")
    assert.equal(parseAgentIntent("Find me a cheaper hotel").name, "find_cheaper_hotel")
  })

  it("answers a hotel follow-up without the welcome message and asks for dates", async () => {
    let searched = false
    let modelCalled = false
    const result = await runCopilotChat({
      messages: [user("What are the best hotels in Srinagar?")],
      llm: async () => {
        modelCalled = true
        return { demo: true, parsed: null }
      },
      travel: undefined,
      searchHotels: async () => {
        searched = true
        return { ok: true, source: "serpapi", hotels: [] }
      },
    })
    assert.equal(modelCalled, false)
    assert.equal(searched, false)
    assert.equal(result.demo, false)
    assert.match(result.reply, /Srinagar/)
    assert.match(result.reply, /check-in/i)
    assert.doesNotMatch(result.reply, /demo mode/i)
    assert.doesNotMatch(result.reply, /I'm your \*\*Travel Copilot\*\*/)
  })

  it("keeps dates from a follow-up and reports provider failures without fake hotels", async () => {
    const merged = resolveTravelRequest([
      user("What are the best hotels in Srinagar?"),
      user("2026-11-01 to 2026-11-03, 2 guests"),
    ])
    assert.equal(merged.destination, "Srinagar")
    assert.equal(merged.checkIn, "2026-11-01")
    assert.equal(merged.checkOut, "2026-11-03")
    assert.equal(merged.guests, 2)
    assert.deepEqual(merged.missing, [])

    const failed = await runCopilotChat({
      messages: [
        user("What are the best hotels in Srinagar?"),
        user("2026-11-01 to 2026-11-03, 2 guests"),
      ],
      llm: async () => {
        throw new Error("model should not run")
      },
      travel: (input) => import("../services/copilot/copilotTravelActions.js").then(({ answerTravelQuestion }) => answerTravelQuestion({
        ...input,
        searchHotels: async () => ({ ok: false, message: "Live hotel search is unavailable, so I have not shown any hotels." }),
      })),
    })
    assert.doesNotMatch(failed.reply, /demo mode/i)
    assert.doesNotMatch(failed.reply, /₹9,000/)
    assert.match(failed.reply, /Live hotel search|unavailable|SERPAPI_KEY|not shown/i)
  })

  it("shows provider hotels and does not replace an ordinary question with the welcome", async () => {
    const found = await runCopilotChat({
      messages: [user("Show hotels in Srinagar from 2026-11-01 to 2026-11-03, 2 guests")],
      llm: async () => {
        throw new Error("model should not run")
      },
      travel: (input) => import("../services/copilot/copilotTravelActions.js").then(({ answerTravelQuestion }) => answerTravelQuestion({
        ...input,
        searchHotels: async () => ({
          ok: true,
          source: "serpapi",
          hotels: [{ name: "Dal View", price: 4500, currency: "INR", rating: 4.4, bookingLink: "https://www.google.com/travel/hotels/example" }],
        }),
      })),
    })
    assert.match(found.reply, /Dal View/)
    assert.match(found.reply, /https:\/\/www\.google\.com\/travel\/hotels\/example/)
    assert.match(found.reply, /not a historical guide estimate/)
    assert.equal(found.cards[0].type, "hotel")
    assert.doesNotMatch(found.reply, /demo mode/i)

    const ordinary = await runCopilotChat({
      messages: [user("Tell me a joke about packing")],
      llm: async () => ({ demo: true, parsed: null }),
    })
    assert.doesNotMatch(ordinary.reply, /demo mode/i)
    assert.match(ordinary.reply, /unavailable/i)
    assert.equal(ordinary.demo, false)

    const combined = providerFallbackResult([
      "Google AI quota or rate limit reached.",
      "OpenAI usage limit reached.",
    ], 429)
    assert.equal(combined.fallbackStatus, 429)
    assert.match(combined.fallbackReason, /Google AI quota/)
    assert.match(combined.fallbackReason, /OpenAI usage limit/)

    await assert.rejects(
      () => runCopilotChat({
        messages: [user("Tell me a joke about packing")],
        llm: async () => ({
          demo: true,
          parsed: null,
          fallbackReason: "Google AI quota or rate limit reached. OpenAI usage limit reached.",
          fallbackStatus: 429,
        }),
      }),
      (err) => err.clientStatus === 429
        && err.code === "AI_PROVIDER_ERROR"
        && /Google AI quota/.test(err.message)
        && /OpenAI usage limit/.test(err.message)
        && !/travel assistant is unavailable/i.test(err.message),
    )

    let planCalls = 0
    const template = await runCopilotChat({
      messages: [user("Plan a 5 days trip to Manali from Delhi")],
      llm: async () => {
        planCalls += 1
        return {
          demo: true,
          parsed: null,
          fallbackReason: "Google AI quota or rate limit reached. OpenAI usage limit reached.",
          fallbackStatus: 429,
        }
      },
    })
    assert.equal(planCalls, 1)
    assert.match(template.reply, /template outline/i)
    assert.match(template.reply, /not an AI-generated/i)
    assert.match(template.reply, /Manali/)
    assert.match(template.reply, /Delhi/)
    assert.equal(template.planDraft.days.length, 5)
    const fiveDay = templateItineraryFromText("Create a five-day trip from New Delhi to Manali")
    assert.equal(fiveDay.planDraft.days.length, 5)
    assert.equal(fiveDay.planDraft.destination, "Manali")
  })

  it("asks for flight details, keeps a published guide answer, and ignores historical prices", async () => {
    const flights = await runCopilotChat({
      messages: [user("Can you search for flights to Srinagar?")],
      llm: async () => ({ demo: true, parsed: null }),
    })
    assert.match(flights.reply, /flying from/i)
    assert.match(flights.reply, /Srinagar/)
    assert.doesNotMatch(flights.reply, /demo mode/i)
    assert.equal(parseAgentIntent("Can you search for flights to Srinagar?").name, "search_flights")

    const previous = process.env.KNOWLEDGE_RETRIEVAL_ENABLED
    process.env.KNOWLEDGE_RETRIEVAL_ENABLED = "true"
    try {
      let retrieved = false
      const guide = await runCopilotChat({
        messages: [user("What places did our Jammu & Kashmir guide cover?")],
        retrieve: async () => {
          retrieved = true
          return {
            status: "ok",
            results: [{
              text: "The group visited Katra and Srinagar.",
              sourceTitle: "Jammu Kashmir & Vaishno Devi Spiritual + Scenic Trip",
              sourceKey: "tripsahayata:guide:jammu-kashmir-vaishno-devi",
            }],
          }
        },
        llm: async () => {
          throw new Error("guide question should not call the model")
        },
      })
      assert.equal(retrieved, true)
      assert.equal(guide.citations[0].sourceKey, "tripsahayata:guide:jammu-kashmir-vaishno-devi")
      assert.doesNotMatch(guide.reply, /demo mode/i)

      const price = await runCopilotChat({
        messages: [user("What is the current hotel price in Srinagar?")],
        retrieve: async () => {
          throw new Error("current hotel price must not retrieve the guide")
        },
        llm: async () => ({ demo: true, parsed: { reply: HISTORICAL } }),
      })
      assert.match(price.reply, /check-in/i)
      assert.doesNotMatch(price.reply, /9,000/)
      assert.equal(await copilotGuideOverride("What is the current hotel price in Srinagar?", { enabled: true, retrieve: async () => ({ status: "ok", results: [] }) }), null)
    } finally {
      if (previous === undefined) delete process.env.KNOWLEDGE_RETRIEVAL_ENABLED
      else process.env.KNOWLEDGE_RETRIEVAL_ENABLED = previous
    }
  })

  it("routes weather, attractions, budget, and route requests without a greeting", async () => {
    assert.equal(parseAgentIntent("What's the weather like in Srinagar?").name, "get_weather")
    assert.equal(parseAgentIntent("Tell me about Srinagar attractions.").name, "search_attractions")
    assert.equal(parseAgentIntent("Reduce budget.").name, "reduce_budget")
    assert.equal(parseAgentIntent("Optimize route.").name, "optimize_route")

    const weather = await runCopilotChat({
      messages: [user("What's the weather like in Srinagar?")],
      llm: async () => {
        throw new Error("model should not run")
      },
      travel: (input) => import("../services/copilot/copilotTravelActions.js").then(({ answerTravelQuestion }) => answerTravelQuestion({
        ...input,
        getWeather: async () => ({ ok: false, message: "Live weather is unavailable for Srinagar, so I don't have a forecast to show." }),
      })),
    })
    assert.match(weather.reply, /Live weather is unavailable/)
    assert.doesNotMatch(weather.reply, /demo mode/i)

    const budget = await runCopilotChat({
      messages: [user("Reduce budget.")],
      llm: async () => ({ demo: true, parsed: null }),
    })
    assert.match(budget.reply, /have not changed a budget/i)
    assert.doesNotMatch(budget.reply, /demo mode/i)
  })

  it("searches hotels after a natural-language date reply and keeps Srinagar", async () => {
    let query = null
    const result = await runCopilotChat({
      messages: [
        user("What is the current hotel price in Srinagar?"),
        { role: "assistant", content: "I can search live hotels in Srinagar. What are the check-in and check-out dates?" },
        user("Check-in: 1 November 2026, check-out: 3 November 2026, guests: 2"),
      ],
      llm: async () => {
        throw new Error("model should not run")
      },
      travel: (input) => import("../services/copilot/copilotTravelActions.js").then(({ answerTravelQuestion }) => answerTravelQuestion({
        ...input,
        searchHotels: async (value) => {
          query = value
          return { ok: true, source: "serpapi", hotels: [{ name: "Dal View", price: 5100, currency: "INR", bookingLink: "https://www.google.com/travel/hotels/dal" }] }
        },
      })),
    })
    assert.equal(query.destination, "Srinagar")
    assert.equal(query.checkIn, "2026-11-01")
    assert.equal(query.checkOut, "2026-11-03")
    assert.equal(query.nights, 2)
    assert.equal(query.guests, 2)
    assert.match(result.reply, /Dal View/)
    assert.doesNotMatch(result.reply, /travel assistant is unavailable/i)
    assert.doesNotMatch(result.reply, /9,000/)
  })

  it("keeps a hotel search pending when the user answers with only the city", async () => {
    const result = await runCopilotChat({
      messages: [
        user("Show hotels"),
        { role: "assistant", content: "Which city should I search for hotels?" },
        user("Srinagar"),
      ],
      llm: async () => {
        throw new Error("model should not run")
      },
    })
    assert.match(result.reply, /Srinagar/)
    assert.match(result.reply, /check-in/i)
    assert.doesNotMatch(result.reply, /travel assistant is unavailable/i)
    assert.equal(result.cards.length, 0)
  })

  it("keeps a flight search pending and does not invent a departure city", async () => {
    let searched = false
    const result = await runCopilotChat({
      messages: [
        user("Show flights"),
        { role: "assistant", content: "Which city are you flying to?" },
        user("Srinagar"),
      ],
      llm: async () => {
        throw new Error("model should not run")
      },
      travel: (input) => import("../services/copilot/copilotTravelActions.js").then(({ answerTravelQuestion }) => answerTravelQuestion({
        ...input,
        searchFlights: async () => {
          searched = true
          return { ok: true, source: "serpapi", flights: [] }
        },
      })),
    })
    assert.equal(searched, false)
    assert.match(result.reply, /Srinagar/)
    assert.match(result.reply, /flying from/i)
    assert.doesNotMatch(result.reply, /Delhi|DEL/)
    assert.doesNotMatch(result.reply, /travel assistant is unavailable/i)
  })

  it("reports timeout, rejection, and empty provider results without fake listings", async () => {
    assert.match(describeProviderFailure("hotel", { code: "PROVIDER_TIMEOUT", message: "Provider request timed out" }), /timed out/)
    assert.match(describeProviderFailure("flight", { message: "SerpAPI request failed (401): Invalid API key" }), /401/)
    assert.doesNotMatch(describeProviderFailure("hotel", { message: "failed api_key=secret-value" }), /secret-value/)

    const empty = await runCopilotChat({
      messages: [user("Show hotels in Srinagar from 2026-11-01 to 2026-11-03, 2 guests")],
      llm: async () => {
        throw new Error("model should not run")
      },
      travel: (input) => import("../services/copilot/copilotTravelActions.js").then(({ answerTravelQuestion }) => answerTravelQuestion({
        ...input,
        searchHotels: async () => ({ ok: true, source: "serpapi", hotels: [], warning: "The live hotel search returned no stays in Srinagar for 2026-11-01 to 2026-11-03." }),
      })),
    })
    assert.match(empty.reply, /no stays/i)
    assert.equal(empty.cards[0]?.data?.hotels?.length || 0, 0)
  })

  it("answers a hotel price question without a model call when the AI plan is exhausted", async () => {
    const body = { messages: [user("What is the current hotel price in Srinagar?")] }
    assert.equal(copilotRequestSkipsAiMeter(body), true)
    const passed = await runMeter(body)
    assert.equal(passed.statusCode, 200)
    assert.equal(passed.req.skipAiUsage, true)
    assert.equal(responseMetersAiUsage(passed.req, 200), false)

    let called = false
    const result = await runCopilotChat({
      messages: body.messages,
      llm: async () => {
        called = true
        throw Object.assign(new Error("model should not run"), { clientStatus: 402 })
      },
    })
    assert.equal(called, false)
    assert.match(result.reply, /check-in/i)
    assert.match(result.reply, /Srinagar/)
    assert.doesNotMatch(result.reply, /402|unavailable/i)
  })

  it("keeps a completed hotel or flight follow-up on the live search path", async () => {
    const hotelBody = {
      messages: [
        user("What is the current hotel price in Srinagar?"),
        { role: "assistant", content: "What are the check-in and check-out dates?" },
        user("Check-in: 1 November 2026, check-out: 3 November 2026, guests: 2"),
      ],
    }
    const flightBody = {
      messages: [
        user("Show flights"),
        { role: "assistant", content: "Which city are you flying to?" },
        user("Srinagar"),
        user("from Mumbai on 1 November 2026"),
      ],
    }
    assert.equal(copilotRequestSkipsAiMeter(hotelBody), true)
    assert.equal(copilotRequestSkipsAiMeter(flightBody), true)
    assert.equal((await runMeter(hotelBody)).statusCode, 200)
    assert.equal((await runMeter(flightBody)).statusCode, 200)

    let hotelQuery = null
    let flightQuery = null
    await runCopilotChat({
      messages: hotelBody.messages,
      llm: async () => { throw new Error("model should not run") },
      travel: (input) => import("../services/copilot/copilotTravelActions.js").then(({ answerTravelQuestion }) => answerTravelQuestion({
        ...input,
        searchHotels: async (query) => {
          hotelQuery = query
          return { ok: true, source: "serpapi", hotels: [{ name: "Dal View", price: 4500, currency: "INR" }] }
        },
      })),
    })
    await runCopilotChat({
      messages: flightBody.messages,
      llm: async () => { throw new Error("model should not run") },
      travel: (input) => import("../services/copilot/copilotTravelActions.js").then(({ answerTravelQuestion }) => answerTravelQuestion({
        ...input,
        searchFlights: async (query) => {
          flightQuery = query
          return { ok: true, source: "serpapi", flights: [{ airline: "IndiGo", price: 5200, currency: "INR" }] }
        },
      })),
    })
    assert.equal(hotelQuery.destination, "Srinagar")
    assert.equal(hotelQuery.guests, 2)
    assert.equal(flightQuery.destination, "Srinagar")
    assert.equal(flightQuery.origin, "Mumbai")
    assert.notEqual(flightQuery.origin, "Delhi")
  })

  it("keeps a hotel refinement chip on the live search path when the AI quota is exhausted", async () => {
    const refined = {
      messages: [
        user("What is the current hotel price in Srinagar?"),
        { role: "assistant", content: "What are the check-in and check-out dates?" },
        user("Check-in: 1 November 2026, check-out: 3 November 2026, guests: 2"),
        { role: "assistant", content: "Live hotel results for Srinagar." },
        user("Cheapest decent option"),
      ],
    }
    assert.equal(copilotRequestSkipsAiMeter(refined), true)
    assert.equal(resolveTravelRequest(refined.messages).preference, "cheapest_decent")
    const passed = await runMeter(refined)
    assert.equal(passed.statusCode, 200)
    assert.equal(passed.req.skipAiUsage, true)
    assert.equal(responseMetersAiUsage(passed.req, 200), false)

    let called = false
    let hotelQuery = null
    await runCopilotChat({
      messages: refined.messages,
      llm: async () => {
        called = true
        throw new Error("model should not run")
      },
      travel: (input) => import("../services/copilot/copilotTravelActions.js").then(({ answerTravelQuestion }) => answerTravelQuestion({
        ...input,
        searchHotels: async (query) => {
          hotelQuery = query
          return {
            ok: true,
            source: "serpapi",
            hotels: [
              { name: "Budget Inn", price: 1200, currency: "INR", rating: 3.2 },
              { name: "Apple Orchard", price: 24459, currency: "INR", rating: 4.5 },
            ],
          }
        },
      })),
    })
    assert.equal(called, false)
    assert.equal(hotelQuery.destination, "Srinagar")
    assert.equal(hotelQuery.preference, "cheapest_decent")
    assert.equal(hotelQuery.guests, 2)

    const joke = { messages: [...refined.messages, user("Tell me a joke about packing")] }
    assert.equal(copilotRequestSkipsAiMeter(joke), false)
    const blocked = await runMeter(joke)
    assert.equal(blocked.statusCode, 402)
    assert.equal(blocked.body.code, "PLAN_LIMIT_EXCEEDED")

    const value = {
      messages: [...refined.messages.slice(0, -1), user("Value for money")],
    }
    assert.equal(copilotRequestSkipsAiMeter(value), true)
    const valuePassed = await runMeter(value, { hostname: "127.0.0.1" })
    assert.equal(valuePassed.statusCode, 200)
    assert.equal(valuePassed.req.skipAiUsage, true)
  })

  it("keeps a new itinerary on the quota path unless the local development bypass is enabled", async () => {
    const plan = { messages: [user("Plan a 5 days trip to Manali from Delhi")] }
    assert.equal(copilotRequestSkipsAiMeter(plan), false)
    const blocked = await withDevBypass(
      () => runMeter(plan, { hostname: "127.0.0.1" }),
      { DEV_AI_QUOTA_BYPASS: "false" },
    )
    assert.equal(blocked.statusCode, 402)
    assert.equal(blocked.body.code, "PLAN_LIMIT_EXCEEDED")
    assert.equal(responseMetersAiUsage(blocked.req, 402), false)

    const passed = await withDevBypass(() => runMeter(plan, { hostname: "127.0.0.1" }))
    assert.equal(passed.statusCode, 200)
    assert.equal(passed.req.skipAiUsage, true)
    assert.equal(responseMetersAiUsage(passed.req, 200), false)
    assert.equal(copilotRequestSkipsAiMeter(plan), false)

    const production = await withDevBypass(
      () => runMeter(plan, { hostname: "127.0.0.1" }),
      { NODE_ENV: "production" },
    )
    assert.equal(production.statusCode, 402)
    assert.equal(production.body.code, "PLAN_LIMIT_EXCEEDED")
  })

  it("keeps a genuine 402 for model billing and for non-travel chat", async () => {
    const guide = { messages: [user("What places did our Jammu & Kashmir guide cover?")] }
    assert.equal(copilotRequestSkipsAiMeter(guide), false)
    const blocked = await runMeter(guide)
    assert.equal(blocked.statusCode, 402)
    assert.equal(blocked.body.code, "PLAN_LIMIT_EXCEEDED")
    assert.match(blocked.body.message, /aiRequests/)
    assert.equal(responseMetersAiUsage({ skipAiUsage: false }, 402), false)

    const gemini = formatGeminiHttpError(JSON.stringify({ error: { message: "prepayment credits depleted api_key=secret-value", status: "RESOURCE_EXHAUSTED" } }), 402)
    const openai = formatOpenAiHttpError(JSON.stringify({ error: { message: "billing hard limit", code: "insufficient_quota" } }), 402)
    assert.equal(gemini.clientStatus, 402)
    assert.equal(openai.clientStatus, 402)
    assert.match(gemini.message, /credits/i)
    assert.doesNotMatch(gemini.message, /secret-value/)

    await assert.rejects(
      () => runCopilotChat({
        messages: [user("Tell me a joke about packing")],
        llm: async () => {
          throw Object.assign(new Error(gemini.message), { clientStatus: 402 })
        },
      }),
      (err) => err.clientStatus === 402 && err.code === "PROVIDER_BILLING" && /credits/i.test(err.message),
    )
  })

  it("parses flight routes, corrections, dates, and resumes a pending search", async () => {
    const route = resolveTravelRequest([
      user("Show flights"),
      user("New Delhi to Manali"),
    ])
    assert.equal(route.origin, "New Delhi")
    assert.equal(route.destination, "Manali")
    assert.deepEqual(route.missing, ["date"])

    const corrected = resolveTravelRequest([
      user("Show flights"),
      user("New Delhi to Manali"),
      user("Delhi to Jammu"),
    ])
    assert.equal(corrected.origin, "Delhi")
    assert.equal(corrected.destination, "Jammu")

    const dated = resolveTravelRequest([
      user("Find flights from Delhi to Jammu"),
      user("1 November 2026"),
      user("Can you search?"),
    ])
    assert.equal(dated.origin, "Delhi")
    assert.equal(dated.destination, "Jammu")
    assert.equal(dated.date, "2026-11-01")
    assert.deepEqual(dated.missing, [])

    const hindiDate = resolveTravelRequest([
      user("Find a train from Delhi to Agra"),
      user("kal"),
    ])
    assert.equal(hindiDate.name, "search_trains")
    assert.equal(hindiDate.origin, "Delhi")
    assert.equal(hindiDate.destination, "Agra")
    assert.match(hindiDate.date, /^20\d{2}-\d{2}-\d{2}$/)

    let flightQuery = null
    const blocked = await runCopilotChat({
      messages: [user("Show flights"), user("New Delhi to Manali"), user("1 Nov 2026")],
      llm: async () => { throw new Error("model should not run") },
      travel: (input) => import("../services/copilot/copilotTravelActions.js").then(({ answerTravelQuestion }) => answerTravelQuestion({
        ...input,
        searchFlights: async (query) => {
          flightQuery = query
          return { ok: true, source: "serpapi", flights: [] }
        },
      })),
    })
    assert.equal(flightQuery, null)
    assert.match(blocked.reply, /Bhuntar/)
    assert.match(blocked.reply, /have not searched/i)

    const empty = await runCopilotChat({
      messages: [user("Show flights"), user("Delhi to Jammu"), user("1 Nov 2026")],
      llm: async () => { throw new Error("model should not run") },
      travel: (input) => import("../services/copilot/copilotTravelActions.js").then(({ answerTravelQuestion }) => answerTravelQuestion({
        ...input,
        searchFlights: async (query) => {
          flightQuery = query
          return { ok: true, source: "serpapi", flights: [] }
        },
      })),
    })
    assert.equal(flightQuery.origin, "Delhi")
    assert.equal(flightQuery.destination, "Jammu")
    assert.equal(flightQuery.date, "2026-11-01")
    assert.match(empty.reply, /no flights/i)

    const booking = await runCopilotChat({
      messages: [user("Book a flight from Delhi to Jammu on 1 Nov 2026")],
      llm: async () => { throw new Error("model should not run") },
      travel: (input) => import("../services/copilot/copilotTravelActions.js").then(({ answerTravelQuestion }) => answerTravelQuestion({
        ...input,
        searchFlights: async () => ({ ok: true, source: "serpapi", flights: [{ airline: "Test Air", price: 1000 }] }),
      })),
    })
    assert.match(booking.reply, /not a booked ticket/i)
    assert.doesNotMatch(booking.reply, /ticket is booked|booking confirmed/i)

    const train = classifyTravelRequest("Delhi se Agra ki train batao")
    assert.equal(train.name, "search_trains")
    assert.equal(train.origin, "Delhi")
    assert.equal(train.destination, "Agra")
    const trainBooking = await runCopilotChat({
      messages: [user("Book a train ticket from Delhi to Agra on 1 Nov 2026")],
      llm: async () => { throw new Error("model should not run") },
      travel: (input) => import("../services/copilot/copilotTravelActions.js").then(({ answerTravelQuestion }) => answerTravelQuestion({
        ...input,
        searchTrains: async () => ({ ok: false, message: "Live train search is not configured, so I have not listed any trains." }),
      })),
    })
    assert.match(trainBooking.reply, /cannot book a ticket|not configured/i)
    assert.doesNotMatch(trainBooking.reply, /PNR [A-Z0-9]{6,}/)

    const otherChat = resolveTravelRequest([user("Show hotels in Agra")])
    assert.equal(otherChat.name, "search_hotels")
    assert.equal(otherChat.destination, "Agra")
    assert.equal(otherChat.origin, "")
  })
})

function runMeter(body, { hostname } = {}) {
  return new Promise((resolve) => {
    const req = {
      body,
      hostname,
      tenantBypass: false,
      originalUrl: "/api/chat",
      tenant: { plan: PLANS.FREE, usage: { aiRequests: 50 } },
    }
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code
        return this
      },
      json(payload) {
        this.body = payload
        resolve({ statusCode: this.statusCode, body: payload, req })
        return this
      },
    }
    meterCopilotAi(req, res, () => resolve({ statusCode: res.statusCode, body: res.body, req }))
  })
}

async function withDevBypass(run, overrides = {}) {
  const keys = ["NODE_ENV", "DEV_AI_QUOTA_BYPASS", "TRUST_PROXY", "RENDER", "VERCEL"]
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  process.env.NODE_ENV = "development"
  process.env.DEV_AI_QUOTA_BYPASS = "true"
  delete process.env.TRUST_PROXY
  delete process.env.RENDER
  delete process.env.VERCEL
  Object.assign(process.env, overrides)
  try {
    return await run()
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  }
}

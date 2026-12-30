import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { itineraryRequestErrorMessage } from "./itineraryRequestError"

const here = dirname(fileURLToPath(import.meta.url))
const createPage = readFileSync(join(here, "../pages/CreateItinerary.jsx"), "utf8")
const quickEdit = readFileSync(join(here, "../components/ItineraryQuickEdit.jsx"), "utf8")

describe("itinerary request errors", () => {
  it("shows the first field detail instead of the generic validation error", () => {
    const error = {
      message: "Request failed with status code 400",
      response: {
        status: 400,
        data: {
          error: "Validation failed",
          details: [
            { msg: "Hotel name is required", path: "days[0].hotel.name", value: "" },
            { msg: "Hotel location is required", path: "days[0].hotel.location" },
          ],
        },
      },
    }
    expect(itineraryRequestErrorMessage(error, "Failed to create itinerary. Please try again.")).toBe(
      "Day 1: Hotel name is required",
    )
  })

  it("shows error when the server does not send message", () => {
    const error = {
      message: "Request failed with status code 403",
      response: {
        status: 403,
        data: { success: false, error: "You do not have permission to edit this itinerary" },
      },
    }
    expect(itineraryRequestErrorMessage(error, "Could not save changes")).toBe(
      "You do not have permission to edit this itinerary",
    )
  })

  it("prefers message over error when both are present and there are no details", () => {
    const error = {
      response: {
        status: 400,
        data: { message: "Number of nights must be between 1 and 30", error: "Validation failed" },
      },
    }
    expect(itineraryRequestErrorMessage(error, "Could not save changes")).toBe(
      "Number of nights must be between 1 and 30",
    )
  })

  it("uses a network fallback and does not repeat a host or driver error", () => {
    const error = { message: "getaddrinfo ENOTFOUND cluster.example.mongodb.net" }
    const shown = itineraryRequestErrorMessage(error, "Failed to create itinerary. Please try again.")
    expect(shown).toBe("Network error. Please check your connection.")
    expect(shown).not.toMatch(/mongodb|ENOTFOUND|cluster/i)
  })

  it("uses a timeout fallback without the raw client message", () => {
    const error = { code: "ECONNABORTED", message: "timeout of 15000ms exceeded" }
    expect(itineraryRequestErrorMessage(error, "Could not save changes")).toBe(
      "Request timed out. Please check your connection and try again.",
    )
  })

  it("hides stacks, tokens, and connection strings on an unexpected server error", () => {
    const leaked = "connect ECONNREFUSED 10.0.0.8:27017 mongodb://appuser:secret-pass@host/db"
    const error = {
      message: leaked,
      response: {
        status: 500,
        data: {
          error: leaked,
          message: leaked,
          stack: "Error: boom\n    at createItinerary (itineraryController.js:300:11)",
        },
      },
    }
    const shown = itineraryRequestErrorMessage(error, "Failed to create itinerary. Please try again.")
    expect(shown).toBe("Server error. Please try again later.")
    expect(shown).not.toMatch(/secret-pass|mongodb:\/\/|ECONNREFUSED|at createItinerary/)
  })

  it("keeps a fixed safe server message", () => {
    const error = {
      response: { status: 503, data: { error: "Database error", message: "Database error" } },
    }
    expect(itineraryRequestErrorMessage(error, "Could not save changes")).toBe("Database error")
  })

  it("falls back when the body has no usable text", () => {
    expect(itineraryRequestErrorMessage({ response: { status: 400, data: {} } }, "Failed to create itinerary. Please try again.")).toBe(
      "Failed to create itinerary. Please try again.",
    )
    expect(itineraryRequestErrorMessage(null, "Could not save changes")).toBe("Could not save changes")
  })

  it("is what create and quick edit show", () => {
    expect(createPage).toContain('itineraryRequestErrorMessage(error, "Failed to create itinerary. Please try again.")')
    expect(quickEdit).toContain('itineraryRequestErrorMessage(err, "Could not save changes")')
  })
})

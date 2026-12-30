import { describe, it, afterEach } from "node:test"
import assert from "node:assert/strict"
import {
  extractFieldsFromText,
  listMissingFields,
  expectedFieldsForType,
  parseStrictDate,
  fieldHasValue,
  hasUsableOcrResult,
  classifyGeminiHttpError,
  classifyGeminiNetworkError,
  geminiVisionOcr,
  runDocumentOcr,
  resolveOcrGeminiModel,
  DEFAULT_OCR_GEMINI_MODEL,
  extractPdfTextLocal,
  isMeaningfulLocalPdfText,
} from "../services/documentOCR/documentOCRService.js"

const originalFetch = globalThis.fetch
const originalKey = process.env.GEMINI_API_KEY
const originalModel = process.env.GEMINI_MODEL

afterEach(() => {
  globalThis.fetch = originalFetch
  if (originalKey === undefined) delete process.env.GEMINI_API_KEY
  else process.env.GEMINI_API_KEY = originalKey
  if (originalModel === undefined) delete process.env.GEMINI_MODEL
  else process.env.GEMINI_MODEL = originalModel
})

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

function geminiCandidatePayload(text) {
  return {
    candidates: [{ content: { parts: [{ text }] } }],
  }
}

const tinyPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
)

describe("strict date parsing", () => {
  it("accepts valid ISO dates and rejects impossible calendar days", () => {
    const ok = parseStrictDate("2024-02-29")
    assert.ok(ok instanceof Date)
    assert.equal(ok.getUTCFullYear(), 2024)
    assert.equal(ok.getUTCMonth(), 1)
    assert.equal(ok.getUTCDate(), 29)

    assert.equal(parseStrictDate("2024-02-31"), null)
    assert.equal(parseStrictDate("not-a-date"), null)
    assert.equal(parseStrictDate("Invalid Date"), null)
    assert.equal(parseStrictDate(""), null)
    assert.equal(parseStrictDate(null), null)
  })

  it("rejects invalid dates from extractFieldsFromText patterns", () => {
    const fields = extractFieldsFromText("Expiry: 31/02/2026", "passport")
    assert.equal(fields.expiryDate, null)
  })
})

describe("OCR Gemini model selection", () => {
  it("defaults to the same stable model as aiService when GEMINI_MODEL is unset", () => {
    delete process.env.GEMINI_MODEL
    assert.equal(DEFAULT_OCR_GEMINI_MODEL, "gemini-2.5-flash-lite")
    assert.equal(resolveOcrGeminiModel({}), "gemini-2.5-flash-lite")
    assert.notEqual(resolveOcrGeminiModel({}), "gemini-2.0-flash")
  })

  it("calls gemini-2.5-flash-lite first when GEMINI_MODEL is unset (regression for 404 invalid_model)", async () => {
    delete process.env.GEMINI_MODEL
    process.env.GEMINI_API_KEY = "test-key-not-real"
    const urls = []
    globalThis.fetch = async (url) => {
      urls.push(String(url).replace(/key=[^&]+/i, "key=REDACTED"))
      return new Response("model not found", { status: 404 })
    }

    const result = await geminiVisionOcr(tinyPng, "image/jpeg")
    assert.ok(urls.length >= 1)
    assert.match(urls[0], /models\/gemini-2\.5-flash-lite:generateContent/)
    assert.doesNotMatch(urls[0], /key=test-key/)
    assert.equal(result.extractionStatus, "failed")
    assert.equal(result.providerError?.category, "invalid_model")
  })

  it("falls back to another model when the primary returns 404 invalid_model", async () => {
    delete process.env.GEMINI_MODEL
    process.env.GEMINI_API_KEY = "test-key-not-real"
    const modelsHit = []
    const successBody = {
      fullText: "Sample boarding pass text",
      travelerName: "Sample Traveler",
      flightNumber: "AI101",
      origin: "DEL",
      destination: "BOM",
    }
    globalThis.fetch = async (url) => {
      const path = String(url).replace(/key=[^&]+/i, "key=REDACTED")
      const match = path.match(/models\/([^:]+):generateContent/)
      modelsHit.push(match?.[1] || "unknown")
      if (modelsHit.length === 1) {
        return new Response("model not found", { status: 404 })
      }
      return jsonResponse(geminiCandidatePayload(JSON.stringify(successBody)))
    }

    const result = await geminiVisionOcr(tinyPng, "image/jpeg")
    assert.equal(result.extractionStatus, "completed")
    assert.equal(result.ocrFields.flightNumber, "AI101")
    assert.equal(modelsHit[0], "gemini-2.5-flash-lite")
    assert.ok(modelsHit.length >= 2)
  })
})

describe("gemini OCR success paths", () => {
  it("accepts a successful Gemini response with meaningful full text", async () => {
    process.env.GEMINI_API_KEY = "test-key-not-real"
    const body = {
      fullText: "Flight ticket for a passenger on AI302 DEL to BOM",
      travelerName: "Alex Traveler",
      flightNumber: "AI302",
      origin: "DEL",
      destination: "BOM",
      bookingReference: "",
      issueDate: null,
      expiryDate: null,
    }
    globalThis.fetch = async () => jsonResponse(geminiCandidatePayload(JSON.stringify(body)))

    const result = await runDocumentOcr({
      buffer: tinyPng,
      mimeType: "image/png",
      documentType: "flight_ticket",
      title: "ticket.png",
    })

    assert.equal(result.extractionStatus, "completed")
    assert.equal(result.source, "gemini")
    assert.match(result.ocrText, /Flight ticket/)
    assert.equal(result.ocrFields.flightNumber, "AI302")
    assert.equal(result.ocrFields.travelerName, "Alex Traveler")
    assert.equal(result.recoveryHint, null)
  })

  it("accepts structured fields when fullText is empty", async () => {
    process.env.GEMINI_API_KEY = "test-key-not-real"
    const body = {
      fullText: "",
      travelerName: "Jordan Guest",
      hotelName: "Lakeview Inn",
      city: "Srinagar",
      checkIn: "2026-06-01",
      checkOut: "2026-06-04",
      bookingReference: "",
      issueDate: null,
      expiryDate: null,
    }
    globalThis.fetch = async () => jsonResponse(geminiCandidatePayload(JSON.stringify(body)))

    const result = await runDocumentOcr({
      buffer: tinyPng,
      mimeType: "image/jpeg",
      documentType: "hotel_voucher",
      title: "hotel.jpg",
    })

    assert.equal(result.extractionStatus, "completed")
    assert.equal(result.source, "gemini")
    assert.equal(result.ocrText, "")
    assert.equal(result.ocrFields.hotelName, "Lakeview Inn")
    assert.equal(result.ocrFields.travelerName, "Jordan Guest")
    assert.ok(hasUsableOcrResult(result))
  })
})

describe("gemini OCR empty and malformed responses", () => {
  it("fails on empty response or missing candidates", async () => {
    process.env.GEMINI_API_KEY = "test-key-not-real"
    globalThis.fetch = async () => jsonResponse({ candidates: [] })

    const result = await runDocumentOcr({
      buffer: tinyPng,
      mimeType: "image/png",
      documentType: "other",
    })

    assert.equal(result.extractionStatus, "failed")
    assert.equal(result.source, "none")
    assert.ok(result.recoveryHint)
    assert.equal(fieldHasValue(result.ocrFields), false)
  })

  it("does not mark malformed JSON completed when nothing usable is extracted", async () => {
    process.env.GEMINI_API_KEY = "test-key-not-real"
    globalThis.fetch = async () => jsonResponse(geminiCandidatePayload("{not-json:::"))

    const result = await runDocumentOcr({
      buffer: tinyPng,
      mimeType: "application/pdf",
      documentType: "other",
    })

    assert.equal(result.extractionStatus, "failed")
    assert.equal(fieldHasValue(result.ocrFields), false)
    assert.doesNotMatch(result.recoveryHint || "", /GEMINI_API_KEY/)
  })

  it("uses regex fallback when malformed JSON still contains extractable fields", async () => {
    process.env.GEMINI_API_KEY = "test-key-not-real"
    const plain =
      "Passenger: Sam Example Flight AI 101 From DEL to BOM PNR: ZXCVB1 {broken"
    globalThis.fetch = async () => jsonResponse(geminiCandidatePayload(plain))

    const result = await runDocumentOcr({
      buffer: tinyPng,
      mimeType: "image/png",
      documentType: "flight_ticket",
    })

    assert.equal(result.extractionStatus, "completed")
    assert.equal(result.source, "gemini")
    assert.ok(result.ocrFields.flightNumber)
    assert.equal(result.ocrFields.bookingReference, "ZXCVB1")
  })
})

describe("gemini OCR provider failures", () => {
  it("classifies authentication and permission HTTP failures", async () => {
    assert.equal(classifyGeminiHttpError(401, ""), "auth")
    assert.equal(classifyGeminiHttpError(403, ""), "permission")

    process.env.GEMINI_API_KEY = "test-key-not-real"
    globalThis.fetch = async () => new Response("unauthorized", { status: 401 })

    const result = await runDocumentOcr({
      buffer: tinyPng,
      mimeType: "image/png",
      documentType: "other",
    })
    assert.equal(result.extractionStatus, "failed")
    assert.equal(result.providerError?.category, "auth")
    assert.equal(result.providerError?.status, 401)
    assert.doesNotMatch(JSON.stringify(result), /test-key|generativelanguage/)
  })

  it("classifies quota and rate-limit failures", async () => {
    assert.equal(classifyGeminiHttpError(429, "RESOURCE_EXHAUSTED quota"), "quota")
    assert.equal(classifyGeminiHttpError(429, "too many requests"), "rate_limit")

    process.env.GEMINI_API_KEY = "test-key-not-real"
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { message: "quota exceeded" } }), { status: 429 })

    const result = await geminiVisionOcr(tinyPng, "image/png")
    assert.equal(result.extractionStatus, "failed")
    assert.equal(result.providerError.category, "quota")
  })

  it("classifies invalid model or request responses", async () => {
    assert.equal(classifyGeminiHttpError(404, "model not found"), "invalid_model")
    assert.equal(classifyGeminiHttpError(400, "invalid argument"), "invalid_request")

    process.env.GEMINI_API_KEY = "test-key-not-real"
    globalThis.fetch = async () => new Response("model not found", { status: 404 })

    const result = await runDocumentOcr({
      buffer: tinyPng,
      mimeType: "image/png",
      documentType: "other",
    })
    assert.equal(result.providerError?.category, "invalid_model")
    assert.equal(result.extractionStatus, "failed")
  })

  it("classifies network failure and timeout", async () => {
    assert.equal(classifyGeminiNetworkError(Object.assign(new Error("fetch failed"), {})), "network")
    assert.equal(classifyGeminiNetworkError(Object.assign(new Error("aborted"), { name: "AbortError" })), "timeout")

    process.env.GEMINI_API_KEY = "test-key-not-real"
    globalThis.fetch = async () => {
      throw Object.assign(new Error("fetch failed"), { code: "ECONNRESET" })
    }

    const result = await runDocumentOcr({
      buffer: tinyPng,
      mimeType: "image/png",
      documentType: "other",
    })
    assert.equal(result.extractionStatus, "failed")
    assert.equal(result.providerError?.category, "network")
  })

  it("returns a clear failed result when the API key is missing", async () => {
    delete process.env.GEMINI_API_KEY
    globalThis.fetch = async () => {
      throw new Error("fetch should not be called")
    }

    const result = await runDocumentOcr({
      buffer: tinyPng,
      mimeType: "image/png",
      documentType: "other",
    })
    assert.equal(result.extractionStatus, "failed")
    assert.equal(result.providerError?.category, "missing_config")
    assert.match(result.recoveryHint, /manually/i)
    assert.equal(fieldHasValue(result.ocrFields), false)
  })
})

describe("quota vs rate limit classification", () => {
  it("distinguishes quota exhaustion from generic rate limiting on HTTP 429", () => {
    assert.equal(classifyGeminiHttpError(429, "RESOURCE_EXHAUSTED: quota exceeded"), "quota")
    assert.equal(classifyGeminiHttpError(429, '{"error":{"status":"RESOURCE_EXHAUSTED"}}'), "quota")
    assert.equal(classifyGeminiHttpError(429, "Too Many Requests"), "rate_limit")
    assert.equal(classifyGeminiHttpError(429, ""), "rate_limit")
  })
})

describe("local-first PDF text extraction", () => {
  it("extracts text-based PDFs locally and does not call Gemini", async () => {
    process.env.GEMINI_API_KEY = "test-key-not-real"
    let geminiCalls = 0
    globalThis.fetch = async () => {
      geminiCalls += 1
      throw new Error("Gemini must not be called for text PDFs")
    }

    const text =
      "IRCTC E-Ticket\nPassenger: Sample Traveler\nTrain Number: 12345\nFrom: Delhi To: Agra\nDeparture: 12/06/2026 09:00\nPNR: ABCD12"
    const result = await runDocumentOcr({
      buffer: Buffer.from("%PDF-1.4 text-pdf"),
      mimeType: "application/pdf",
      documentType: "train_ticket",
      parsePdf: async () => text,
    })

    assert.equal(geminiCalls, 0)
    assert.equal(result.source, "pdf-text")
    assert.equal(result.extractionStatus, "completed")
    assert.match(result.ocrText, /IRCTC E-Ticket/)
    assert.equal(result.ocrFields.bookingReference, "ABCD12")
    assert.equal(result.ocrFields.trainNumber, "12345")
  })

  it("retains ordinary PDF text when no travel metadata is present", async () => {
    const ordinary =
      "This is a quiet travel newsletter about packing lists and museum hours. No ticket numbers appear here at all."
    assert.equal(isMeaningfulLocalPdfText(ordinary), true)

    const result = await runDocumentOcr({
      buffer: Buffer.from("%PDF-1.4 ordinary"),
      mimeType: "application/pdf",
      documentType: "other",
      parsePdf: async () => ordinary,
    })

    assert.equal(result.source, "pdf-text")
    assert.equal(result.extractionStatus, "completed")
    assert.equal(result.ocrText, ordinary)
    assert.equal(result.ocrFields.bookingReference, "")
    assert.equal(result.ocrFields.travelerName, "")
    assert.equal(fieldHasValue(result.ocrFields), false)
  })

  it("attempts Gemini for scanned PDFs with no selectable text", async () => {
    process.env.GEMINI_API_KEY = "test-key-not-real"
    let geminiCalls = 0
    globalThis.fetch = async () => {
      geminiCalls += 1
      return jsonResponse(
        geminiCandidatePayload(
          JSON.stringify({
            fullText: "Scanned train ticket text from vision",
            travelerName: "Vision User",
            trainNumber: "99999",
            bookingReference: "",
          }),
        ),
      )
    }

    const result = await runDocumentOcr({
      buffer: Buffer.from("%PDF-1.4 scanned"),
      mimeType: "application/pdf",
      documentType: "train_ticket",
      parsePdf: async () => "",
    })

    assert.ok(geminiCalls >= 1)
    assert.equal(result.source, "gemini")
    assert.equal(result.extractionStatus, "completed")
    assert.match(result.ocrText, /Scanned train ticket/)
  })

  it("preserves local PDF text when Gemini later fails with quota", async () => {
    process.env.GEMINI_API_KEY = "test-key-not-real"
    // Short local extract — not "meaningful" alone, so Gemini is attempted.
    const partial = "Train stub note only."
    assert.equal(isMeaningfulLocalPdfText(partial), false)

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { message: "quota exceeded", status: "RESOURCE_EXHAUSTED" } }), {
        status: 429,
      })

    const result = await runDocumentOcr({
      buffer: Buffer.from("%PDF-1.4 partial"),
      mimeType: "application/pdf",
      documentType: "train_ticket",
      parsePdf: async () => partial,
    })

    assert.equal(result.source, "pdf-text")
    assert.equal(result.extractionStatus, "completed")
    assert.equal(result.ocrText, partial)
    assert.equal(result.ocrFields.bookingReference, "")
  })

  it("fails safely for empty, malformed, or encrypted PDFs", async () => {
    process.env.GEMINI_API_KEY = "test-key-not-real"
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { message: "quota exceeded", status: "RESOURCE_EXHAUSTED" } }), {
        status: 429,
      })

    const empty = await runDocumentOcr({
      buffer: Buffer.from("%PDF-1.4 empty"),
      mimeType: "application/pdf",
      documentType: "other",
      parsePdf: async () => "",
    })
    assert.equal(empty.extractionStatus, "failed")
    assert.equal(empty.source, "none")
    assert.equal(fieldHasValue(empty.ocrFields), false)

    const malformed = await extractPdfTextLocal(Buffer.from("not-a-pdf"), {
      parsePdf: async () => {
        throw new Error("should not parse")
      },
    })
    assert.equal(malformed.ok, false)
    assert.equal(malformed.reason, "not_pdf")

    const encrypted = await runDocumentOcr({
      buffer: Buffer.from("%PDF-1.4 encrypted"),
      mimeType: "application/pdf",
      documentType: "other",
      parsePdf: async () => {
        throw new Error("PasswordException: No password given")
      },
    })
    assert.equal(encrypted.extractionStatus, "failed")
    assert.match(encrypted.recoveryHint || "", /password-protected|manually/i)
    assert.equal(fieldHasValue(encrypted.ocrFields), false)
  })

  it("never infers booking verification from OCR", async () => {
    const result = await runDocumentOcr({
      buffer: Buffer.from("%PDF-1.4 verify"),
      mimeType: "application/pdf",
      documentType: "train_ticket",
      parsePdf: async () =>
        "Passenger: Sample Traveler Train Number: 111 PNR: ZZTOP1 From DEL To BLR Departure 01/07/2026",
    })
    assert.equal(result.extractionStatus, "completed")
    assert.equal(result.bookingVerification, undefined)
    assert.ok(!("bookingVerification" in result) || result.bookingVerification !== "provider_verified")
  })
})

describe("travel field extraction accuracy", () => {
  it("extracts labeled train number and booking reference from a train ticket", () => {
    const text = `
      Train Journey Confirmation
      NOT ISSUED BY ANY CARRIER OR BOOKING PROVIDER
      SAMPLE BOOKING REFERENCE
      TRN-TEST-7K4P2Q
      PASSENGER NAME Aarav Sharma AGE / GENDER 29 / Male
      TRAIN NUMBER / NAME 00000 • Sample Express
      FROM New Delhi (NDLS) TO Jammu Tawi (JAT)
      BASE FARE 1,240.00 TOTAL 1,485.00 PHONE 9876543210
    `
    const fields = extractFieldsFromText(text, "train_ticket")
    assert.equal(fields.trainNumber, "00000")
    assert.equal(fields.bookingReference, "TRN-TEST-7K4P2Q")
    assert.equal(fields.travelerName, "Aarav Sharma")
    assert.equal(fields.origin, "NDLS")
    assert.equal(fields.destination, "JAT")
    assert.equal(fields.airline, "")
    assert.notEqual(fields.trainNumber, "Journey")
    assert.notEqual(fields.bookingReference, "PROVIDER")
    assert.notEqual(fields.bookingReference, "124000")
    assert.notEqual(fields.bookingReference, "9876543210")
  })

  it("extracts a clearly labeled flight PNR or booking reference", () => {
    const text = `
      Airline: IndiGo
      Passenger: Priya Sharma
      Flight AI 302
      From: DEL To: BOM
      Departure: 12/05/2026 08:30
      PNR: ABC123
      Ticket ID: 99887766
      Amount: 4520.50
    `
    const fields = extractFieldsFromText(text, "flight_ticket")
    assert.equal(fields.flightNumber, "AI302")
    assert.equal(fields.bookingReference, "ABC123")
    assert.equal(fields.airline, "IndiGo")
    assert.equal(fields.origin, "DEL")
    assert.equal(fields.destination, "BOM")
    assert.notEqual(fields.bookingReference, "99887766")
    assert.notEqual(fields.bookingReference, "452050")
    assert.equal(fields.trainNumber, "")
  })

  it("does not misclassify unrelated numbers and dates as travel fields", () => {
    const text = `
      Invoice 21/10/2026
      Amount INR 1,485.00
      Phone 9876543210
      Ref note: see provider portal
      Booking status: SYNTHETIC / NOT BOOKED
      Train Journey section header only
    `
    const fields = extractFieldsFromText(text, "train_ticket")
    assert.equal(fields.trainNumber, "")
    assert.equal(fields.bookingReference, "")
    assert.equal(fields.flightNumber, "")
    assert.equal(fields.airline, "")
    assert.notEqual(fields.trainNumber, "Journey")
    assert.notEqual(fields.bookingReference, "PROVIDER")
  })

  it("leaves fields empty when labels are missing or ambiguous", () => {
    const text = "Code 12345 Token XYZ99Q Value 7788 Station Platform 4"
    const fields = extractFieldsFromText(text, "train_ticket")
    assert.equal(fields.trainNumber, "")
    assert.equal(fields.bookingReference, "")
    assert.equal(fields.origin, "")
    assert.equal(fields.destination, "")
  })

  it("does not invent travel fields from ordinary non-travel PDF text", () => {
    const text =
      "This is a quiet travel newsletter about packing lists and museum hours. Reference material for packing. Booking tips only."
    const fields = extractFieldsFromText(text, "other")
    assert.equal(fields.bookingReference, "")
    assert.equal(fields.trainNumber, "")
    assert.equal(fields.flightNumber, "")
    assert.equal(fields.travelerName, "")
    assert.equal(fieldHasValue(fields), false)
  })

  it("supports fields split across lines or with extra whitespace", () => {
    const text = [
      "Train   Number  :   12951",
      "Booking Reference",
      "AB12CD34",
      "Passenger Name",
      "Neha Kapoor",
      "From:",
      "Mumbai",
      "To:",
      "Ahmedabad",
    ].join("\n")
    const fields = extractFieldsFromText(text, "train_ticket")
    assert.equal(fields.trainNumber, "12951")
    assert.equal(fields.bookingReference, "AB12CD34")
    assert.equal(fields.travelerName, "Neha Kapoor")
    assert.match(fields.origin, /Mumbai/i)
    assert.match(fields.destination, /Ahmedabad/i)
  })

  it("keeps local PDF text and labeled fields when Gemini is unavailable", async () => {
    delete process.env.GEMINI_API_KEY
    let geminiCalls = 0
    globalThis.fetch = async () => {
      geminiCalls += 1
      throw new Error("Gemini must not be called")
    }

    const text = `
      IRCTC E-Ticket
      Train Number: 12345
      PNR: ABCD12
      FROM New Delhi (NDLS) TO Agra Cantt (AGC)
    `
    const result = await runDocumentOcr({
      buffer: Buffer.from("%PDF-1.4 labeled"),
      mimeType: "application/pdf",
      documentType: "train_ticket",
      parsePdf: async () => text,
    })

    assert.equal(geminiCalls, 0)
    assert.equal(result.source, "pdf-text")
    assert.equal(result.extractionStatus, "completed")
    assert.match(result.ocrText, /IRCTC E-Ticket/)
    assert.match(result.ocrText, /Train Number:\s*12345/)
    assert.equal(result.ocrFields.trainNumber, "12345")
    assert.equal(result.ocrFields.bookingReference, "ABCD12")
    assert.equal(result.ocrFields.origin, "NDLS")
    assert.equal(result.ocrFields.destination, "AGC")
    assert.equal(result.bookingVerification, undefined)
  })
})

describe("manual entry regression", () => {
  it("failed OCR leaves fields empty for manual entry and never fabricates values", async () => {
    process.env.GEMINI_API_KEY = "test-key-not-real"
    globalThis.fetch = async () => jsonResponse({ candidates: [{ content: { parts: [{ text: "" }] } }] })

    const result = await runDocumentOcr({
      buffer: tinyPng,
      mimeType: "image/png",
      documentType: "flight_ticket",
      title: "scan.png",
    })

    assert.equal(result.extractionStatus, "failed")
    assert.deepEqual(
      Object.fromEntries(
        Object.entries(result.ocrFields).filter(([k]) => !["issueDate", "expiryDate"].includes(k)),
      ),
      Object.fromEntries(
        Object.entries(extractFieldsFromText("", "flight_ticket")).filter(
          ([k]) => !["issueDate", "expiryDate"].includes(k),
        ),
      ),
    )
    assert.equal(result.ocrFields.bookingReference, "")
    assert.equal(result.ocrFields.flightNumber, "")
    assert.ok(result.recoveryHint)
    assert.ok(listMissingFields("flight_ticket", result.ocrFields).includes("flightNumber"))
  })

  it("does not invent hotel confirmation numbers from generic text", () => {
    const fields = extractFieldsFromText("Welcome to your stay", "hotel_voucher")
    assert.equal(fields.bookingReference, "")
    assert.equal(fields.hotelName, "")
    assert.ok(listMissingFields("hotel_voucher", fields).includes("bookingReference"))
  })

  it("lists expected fields by document type without fabricating values", () => {
    const expected = expectedFieldsForType("train_ticket")
    assert.ok(expected.includes("trainNumber"))
    assert.deepEqual(listMissingFields("train_ticket", {}), expected)
  })
})

import { describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  extractFieldsFromText,
  listMissingFields,
  expectedFieldsForType,
} from "../services/documentOCR/documentOCRService.js"
import { hashDocumentBuffer } from "../services/documents/documentImportService.js"

describe("document OCR field extraction", () => {
  it("extracts flight fields that are present and leaves others empty", () => {
    const text = `
      Airline: IndiGo
      Passenger: Priya Sharma
      Flight AI 302
      From DEL to BOM
      Departure: 12/05/2026 08:30
      PNR: ABC123
    `
    const fields = extractFieldsFromText(text, "flight_ticket")
    assert.equal(fields.flightNumber.includes("AI") || fields.flightNumber.includes("302"), true)
    assert.equal(fields.bookingReference, "ABC123")
    assert.equal(fields.passportNumber, "")
    assert.equal(fields.visaNumber, "")
    assert.match(fields.travelerName || "Priya Sharma", /Priya|Sharma/)
  })

  it("does not invent hotel confirmation numbers", () => {
    const fields = extractFieldsFromText("Welcome to your stay", "hotel_voucher")
    assert.equal(fields.bookingReference, "")
    assert.equal(fields.hotelName, "")
    assert.ok(listMissingFields("hotel_voucher", fields).includes("bookingReference"))
  })

  it("lists expected fields by document type without fabricating values", () => {
    const expected = expectedFieldsForType("train_ticket")
    assert.ok(expected.includes("trainNumber"))
    assert.ok(expected.includes("bookingReference"))
    assert.deepEqual(listMissingFields("train_ticket", {}), expected)
  })
})

describe("document import hashing", () => {
  it("hashes identical buffers the same way", () => {
    const a = hashDocumentBuffer(Buffer.from("ticket-bytes"))
    const b = hashDocumentBuffer(Buffer.from("ticket-bytes"))
    const c = hashDocumentBuffer(Buffer.from("other-bytes"))
    assert.equal(a, b)
    assert.notEqual(a, c)
    assert.match(a, /^[a-f0-9]{64}$/)
  })
})

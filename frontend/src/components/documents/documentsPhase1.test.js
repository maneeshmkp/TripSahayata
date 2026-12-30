import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const root = dirname(fileURLToPath(import.meta.url))
const hub = readFileSync(join(root, "../../pages/DocumentsHub.jsx"), "utf8")
const upload = readFileSync(join(root, "DocumentUpload.jsx"), "utf8")
const preview = readFileSync(join(root, "DocumentImportPreview.jsx"), "utf8")
const analytics = readFileSync(join(root, "../../utils/productAnalytics.js"), "utf8")
const strip = readFileSync(join(root, "../landing/FeatureStrip.jsx"), "utf8")
const app = readFileSync(join(root, "../../App.jsx"), "utf8")

describe("documents library phase 1", () => {
  it("routes Store documents and /documents through auth", () => {
    expect(strip).toContain('to: "/documents"')
    expect(app).toContain('path="/documents"')
    expect(app).toContain("DocumentsHub")
    expect(app).toContain("ProtectedRoute")
  })

  it("requires explicit save confirmation after preview", () => {
    expect(upload).toContain("onPreview")
    expect(upload).toContain("onConfirm")
    expect(upload).toContain("review extracted details before anything is saved")
    expect(preview).toContain("Save to My Documents")
    expect(preview).toContain("Not verified")
    expect(preview).toContain("Not found in document")
    expect(hub).toContain("confirmDocumentImport")
  })

  it("keeps analytics free of sensitive document payloads", () => {
    expect(analytics).toContain("document_import_started")
    expect(analytics).toContain("external_provider_link_clicked")
    expect(analytics).toContain("countsAsBooking: false")
    expect(analytics).toMatch(/passport|pnr|bookingReference|ocrText|filename/i)
    expect(analytics).toContain("SENSITIVE_KEYS")
  })
})

import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { resolveSigningSecret } from "../utils/signingSecret.js"
import { createSignedDownloadToken, verifySignedDownloadToken } from "../utils/signedUrl.js"
import { encryptToken, decryptToken } from "../utils/tokenEncryption.js"
import { signPreview, verifyPreview } from "../services/aiAgent/agentPreview.js"

const NAMES = ["NODE_ENV", "JWT_SECRET", "DOCUMENT_SIGNING_SECRET", "CALENDAR_TOKEN_SECRET"]

function savedEnv() {
  return Object.fromEntries(NAMES.map((name) => [name, process.env[name]]))
}

function restoreEnv(previous) {
  for (const name of NAMES) {
    if (previous[name] === undefined) delete process.env[name]
    else process.env[name] = previous[name]
  }
}

describe("production signing secrets", () => {
  it("uses a configured secret and keeps the local development fallback", () => {
    const previous = savedEnv()
    try {
      delete process.env.NODE_ENV
      delete process.env.JWT_SECRET
      delete process.env.DOCUMENT_SIGNING_SECRET
      delete process.env.CALENDAR_TOKEN_SECRET
      assert.equal(resolveSigningSecret(["JWT_SECRET"], "dev-fallback"), "dev-fallback")

      const token = createSignedDownloadToken("doc-1", "user-1")
      assert.equal(verifySignedDownloadToken(token, "doc-1", "user-1"), true)
      assert.equal(decryptToken(encryptToken("calendar-token")), "calendar-token")
      const preview = signPreview({ userId: "user-1", tripId: "trip-1", operations: [] })
      assert.equal(verifyPreview(preview, "user-1").tripId, "trip-1")

      process.env.JWT_SECRET = "production-jwt-secret-value"
      process.env.NODE_ENV = "production"
      assert.equal(resolveSigningSecret(["DOCUMENT_SIGNING_SECRET", "JWT_SECRET"], "dev-fallback"), "production-jwt-secret-value")
    } finally {
      restoreEnv(previous)
    }
  })

  it("fails closed in production when document, calendar, and preview secrets are missing", () => {
    const previous = savedEnv()
    try {
      process.env.NODE_ENV = "production"
      delete process.env.JWT_SECRET
      delete process.env.DOCUMENT_SIGNING_SECRET
      delete process.env.CALENDAR_TOKEN_SECRET
      assert.throws(() => createSignedDownloadToken("doc-1", "user-1"), (err) => err.code === "SIGNING_SECRET_MISSING")
      assert.throws(() => encryptToken("calendar-token"), (err) => err.code === "SIGNING_SECRET_MISSING")
      assert.throws(() => signPreview({ userId: "user-1", tripId: "trip-1", operations: [] }), (err) => err.code === "SIGNING_SECRET_MISSING")
      process.env.DOCUMENT_SIGNING_SECRET = "document-signing-secret"
      const token = createSignedDownloadToken("doc-1", "user-1")
      assert.equal(verifySignedDownloadToken(token, "doc-1", "user-1"), true)
    } finally {
      restoreEnv(previous)
    }
  })
})

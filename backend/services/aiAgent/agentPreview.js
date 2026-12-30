import crypto from "crypto"
import { resolveSigningSecret } from "../../utils/signingSecret.js"

function secret() {
  return resolveSigningSecret(
    ["JWT_SECRET", "DOCUMENT_SIGNING_SECRET"],
    "dev-document-signing-secret",
  )
}

export function signPreview(body, ttlSec = 15 * 60) {
  const payload = {
    ...body,
    exp: Math.floor(Date.now() / 1000) + ttlSec,
    nonce: crypto.randomBytes(8).toString("hex"),
  }
  const json = Buffer.from(JSON.stringify(payload)).toString("base64url")
  const sig = crypto.createHmac("sha256", secret()).update(json).digest("base64url")
  return `${json}.${sig}`
}

export function verifyPreview(token, userId) {
  if (!token || typeof token !== "string" || !token.includes(".")) {
    const err = new Error("Preview is invalid")
    err.statusCode = 400
    throw err
  }
  const [json, sig] = token.split(".")
  const expected = crypto.createHmac("sha256", secret()).update(json).digest("base64url")
  const left = Buffer.from(sig)
  const right = Buffer.from(expected)
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) {
    const err = new Error("Preview is invalid")
    err.statusCode = 400
    throw err
  }
  const payload = JSON.parse(Buffer.from(json, "base64url").toString("utf8"))
  if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
    const err = new Error("Preview expired")
    err.statusCode = 400
    throw err
  }
  if (String(payload.userId) !== String(userId)) {
    const err = new Error("Not authorized for this preview")
    err.statusCode = 403
    throw err
  }
  return payload
}

export function buildChangePreview({ beforeItems = [], afterItems = [], changes = [], travel = null, cost = null }) {
  return {
    current: beforeItems,
    proposed: afterItems,
    changes,
    travel,
    cost,
  }
}

const localClaims = new Set()

export async function claimPreviewNonce(nonce, redis) {
  if (!nonce) return { claimed: false, reason: "missing" }
  if (redis && typeof redis.set === "function") {
    try {
      const ok = await redis.set(`travelplan:ai:preview:${nonce}`, "1", "EX", 60 * 30, "NX")
      if (ok) return { claimed: true, shared: true }
      return { claimed: false, reason: "duplicate", shared: true }
    } catch {
      /* Redis down: fall through to a single-process guard. */
    }
  }
  if (localClaims.has(nonce)) return { claimed: false, reason: "duplicate", shared: false }
  localClaims.add(nonce)
  return { claimed: true, shared: false }
}

export function resetPreviewClaims() {
  localClaims.clear()
}

const TRANSIENT = new Set([408, 429, 500, 502, 503, 504])

export function isTransientStatus(status) {
  return TRANSIENT.has(Number(status))
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Fetch a known provider URL with a timeout.
 * Retries only network failures, timeouts, and transient HTTP statuses.
 * Does not retry 4xx client errors other than 408/429.
 */
export async function fetchWithTimeout(url, { timeoutMs = 12000, retries = 1, init = {} } = {}) {
  let lastError = null
  const attempts = Math.max(0, retries) + 1

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(url, { ...init, signal: controller.signal })
      if (attempt < attempts - 1 && isTransientStatus(response.status)) {
        await delay(200 * 2 ** attempt)
        continue
      }
      return response
    } catch (err) {
      lastError = err
      const timedOut = err?.name === "AbortError"
      const retryable = timedOut || err?.name === "TypeError"
      if (attempt < attempts - 1 && retryable) {
        await delay(200 * 2 ** attempt)
        continue
      }
      if (timedOut) {
        const timeout = new Error("Provider request timed out")
        timeout.statusCode = 504
        timeout.code = "PROVIDER_TIMEOUT"
        throw timeout
      }
      throw err
    } finally {
      clearTimeout(timer)
    }
  }

  throw lastError || new Error("Provider request failed")
}

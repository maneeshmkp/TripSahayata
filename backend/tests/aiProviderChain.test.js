import { describe, it, beforeEach } from "node:test"
import assert from "node:assert/strict"
import { runLlmProviderChain } from "../services/aiService.js"
import {
  clearProviderCooldowns,
  parseProviderOrder,
  redactSecrets,
} from "../services/ai/providerChain.js"

const SECRET = "sk-testsecretvalue123456"
const GEMINI_SECRET = "AIzaTESTSECRETVALUE123456"

function jsonResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, async text() { return JSON.stringify(body) } }
}

function chatOk(reply) {
  return jsonResponse(200, { choices: [{ message: { content: JSON.stringify({ reply }) } }] })
}

function env(overrides = {}) {
  return {
    GEMINI_API_KEY: "gemini-test-key",
    OPENAI_API_KEY: "openai-test-key",
    XAI_API_KEY: "xai-test-key",
    GEMINI_MODEL: "gemini-2.5-flash-lite",
    OPENAI_MODEL: "gpt-4o-mini",
    XAI_MODEL: "grok-4.7",
    AI_PROVIDER_ORDER: "gemini,openai,grok",
    ...overrides,
  }
}

describe("AI provider chain", () => {
  beforeEach(() => clearProviderCooldowns())

  it("keeps the default order and accepts a custom order", () => {
    assert.deepEqual(parseProviderOrder(""), ["gemini", "openai", "grok"])
    assert.deepEqual(parseProviderOrder("grok, gemini, nope"), ["grok", "gemini"])
  })

  it("redacts keys from provider errors", () => {
    const cleaned = redactSecrets(`failed key=${SECRET} Bearer ${SECRET} api_key=${GEMINI_SECRET} ${GEMINI_SECRET}`)
    assert.equal(cleaned.includes(SECRET), false)
    assert.equal(cleaned.includes(GEMINI_SECRET), false)
    assert.match(cleaned, /redacted/)
  })

  it("uses OpenAI when Gemini reports exhausted quota", async () => {
    const calls = []
    const result = await runLlmProviderChain({
      system: "json",
      user: "plan",
      env: env(),
      fetchImpl: async (url) => {
        calls.push(new URL(url).host)
        if (String(url).includes("generativelanguage")) {
          return jsonResponse(429, { error: { message: `Quota exceeded ${GEMINI_SECRET}`, status: "RESOURCE_EXHAUSTED" } })
        }
        if (String(url).includes("api.openai.com")) return chatOk("from openai")
        throw new Error(`unexpected ${url}`)
      },
    })
    assert.equal(result.provider, "openai")
    assert.equal(result.parsed.reply, "from openai")
    assert.deepEqual(calls, ["generativelanguage.googleapis.com", "api.openai.com"])
  })

  it("uses Grok when Gemini and OpenAI are unavailable", async () => {
    const calls = []
    const result = await runLlmProviderChain({
      system: "json",
      user: "plan",
      env: env(),
      fetchImpl: async (url) => {
        const host = new URL(url).host
        calls.push(host)
        if (host.includes("generativelanguage")) {
          return jsonResponse(429, { error: { message: "Quota exceeded", status: "RESOURCE_EXHAUSTED" } })
        }
        if (host === "api.openai.com") {
          return jsonResponse(429, { error: { message: `usage limit ${SECRET}`, code: "insufficient_quota" } })
        }
        if (host === "api.x.ai") return chatOk("from grok")
        throw new Error(`unexpected ${host}`)
      },
    })
    assert.equal(result.provider, "grok")
    assert.equal(result.parsed.reply, "from grok")
    assert.deepEqual(calls, ["generativelanguage.googleapis.com", "api.openai.com", "api.x.ai"])
    assert.equal(JSON.stringify(result).includes(SECRET), false)
  })

  it("returns every provider failure without a fabricated itinerary", async () => {
    const result = await runLlmProviderChain({
      system: "json",
      user: "plan",
      env: env(),
      fetchImpl: async (url) => {
        const host = new URL(url).host
        if (host.includes("generativelanguage")) {
          return jsonResponse(429, { error: { message: `quota ${GEMINI_SECRET}`, status: "RESOURCE_EXHAUSTED" } })
        }
        if (host === "api.openai.com") return jsonResponse(429, { error: { message: "billing hard limit", code: "insufficient_quota" } })
        return jsonResponse(503, { error: { message: "Grok temporarily unavailable" } })
      },
    })
    assert.equal(result.demo, true)
    assert.equal(result.parsed, null)
    assert.match(result.fallbackReason, /Google AI quota/)
    assert.match(result.fallbackReason, /OpenAI usage limit/)
    assert.match(result.fallbackReason, /Grok/)
    assert.equal(result.fallbackReason.includes(GEMINI_SECRET), false)
    assert.equal(result.itinerary, undefined)
  })

  it("skips providers whose keys are missing", async () => {
    const calls = []
    const result = await runLlmProviderChain({
      system: "json",
      user: "plan",
      env: env({ GEMINI_API_KEY: "", OPENAI_API_KEY: "  ", XAI_API_KEY: "xai-test-key" }),
      fetchImpl: async (url) => {
        calls.push(new URL(url).host)
        return chatOk("only grok")
      },
    })
    assert.deepEqual(calls, ["api.x.ai"])
    assert.equal(result.provider, "grok")
  })

  it("returns no model result when no provider key is configured", async () => {
    let called = false
    const result = await runLlmProviderChain({
      system: "json",
      user: "plan",
      env: env({ GEMINI_API_KEY: "", OPENAI_API_KEY: "", XAI_API_KEY: "" }),
      fetchImpl: async () => {
        called = true
        return chatOk("nope")
      },
    })
    assert.equal(called, false)
    assert.equal(result.demo, true)
    assert.equal(result.parsed, null)
    assert.equal(result.fallbackReason, undefined)
  })

  it("moves to the next provider after a timeout", async () => {
    const calls = []
    const result = await runLlmProviderChain({
      system: "json",
      user: "plan",
      env: env({ XAI_API_KEY: "" }),
      timeoutMs: 20,
      fetchImpl: async (url, options) => {
        calls.push(new URL(url).host)
        if (String(url).includes("generativelanguage")) {
          await new Promise((resolve, reject) => {
            options.signal.addEventListener("abort", () => {
              const err = new Error("aborted")
              err.name = "AbortError"
              reject(err)
            })
          })
        }
        return chatOk("after timeout")
      },
    })
    assert.equal(result.provider, "openai")
    assert.deepEqual(calls, ["generativelanguage.googleapis.com", "api.openai.com"])
  })

  it("does not switch providers for a request the model rejected", async () => {
    const calls = []
    await assert.rejects(
      () => runLlmProviderChain({
        system: "json",
        user: "plan",
        env: env(),
        fetchImpl: async (url) => {
          calls.push(new URL(url).host)
          return jsonResponse(400, { error: { message: "blocked by SAFETY", status: "INVALID_ARGUMENT" } })
        },
      }),
      (err) => err.clientStatus === 400 && /safety/i.test(err.message),
    )
    assert.deepEqual(calls, ["generativelanguage.googleapis.com"])
  })

  it("does not call a provider again while its quota cooldown is active", async () => {
    const calls = []
    const fetchImpl = async (url) => {
      calls.push(new URL(url).host)
      if (String(url).includes("generativelanguage")) {
        return jsonResponse(429, { error: { message: "Quota exceeded", status: "RESOURCE_EXHAUSTED" } })
      }
      return chatOk("openai")
    }
    await runLlmProviderChain({ system: "json", user: "plan", env: env({ XAI_API_KEY: "" }), fetchImpl })
    calls.length = 0
    const second = await runLlmProviderChain({ system: "json", user: "plan", env: env({ XAI_API_KEY: "" }), fetchImpl })
    assert.equal(second.provider, "openai")
    assert.deepEqual(calls, ["api.openai.com"])
  })
})

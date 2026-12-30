import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { devAiQuotaBypassEnabled } from "../config/devAiQuota.js"

function env(overrides = {}) {
  return {
    NODE_ENV: "development",
    DEV_AI_QUOTA_BYPASS: "true",
    ...overrides,
  }
}

describe("development AI quota bypass", () => {
  it("stays off unless local development is explicit", () => {
    assert.equal(devAiQuotaBypassEnabled(env(), "127.0.0.1"), true)
    assert.equal(devAiQuotaBypassEnabled(env(), "localhost"), true)
    assert.equal(devAiQuotaBypassEnabled(env(), "::1"), true)
    assert.equal(devAiQuotaBypassEnabled(env({ DEV_AI_QUOTA_BYPASS: undefined }), "127.0.0.1"), false)
    assert.equal(devAiQuotaBypassEnabled(env({ DEV_AI_QUOTA_BYPASS: "false" }), "127.0.0.1"), false)
    assert.equal(devAiQuotaBypassEnabled(env({ DEV_AI_QUOTA_BYPASS: " TRUE " }), "127.0.0.1"), false)
  })

  it("rejects production, staging, test, and an unset environment", () => {
    for (const NODE_ENV of ["production", "staging", "test", undefined, ""]) {
      assert.equal(devAiQuotaBypassEnabled(env({ NODE_ENV }), "127.0.0.1"), false)
    }
  })

  it("rejects a trusted proxy, a hosted marker, and a non-loopback host", () => {
    assert.equal(devAiQuotaBypassEnabled(env({ TRUST_PROXY: "true" }), "127.0.0.1"), false)
    assert.equal(devAiQuotaBypassEnabled(env({ RENDER: "true" }), "localhost"), false)
    assert.equal(devAiQuotaBypassEnabled(env({ VERCEL: "1" }), "localhost"), false)
    assert.equal(devAiQuotaBypassEnabled(env(), "example.com"), false)
    assert.equal(devAiQuotaBypassEnabled(env(), ""), false)
  })
})

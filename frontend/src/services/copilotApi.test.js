import { describe, expect, it } from "vitest"
import { shouldRetryCopilotStream } from "./copilotApi"

describe("copilot billing errors", () => {
  it("does not hide a plan-limit or provider 402 behind another request", () => {
    expect(shouldRetryCopilotStream({ status: 402, message: "Plan limit reached for aiRequests (Free: 50/50)", code: "PLAN_LIMIT_EXCEEDED" })).toBe(false)
    expect(shouldRetryCopilotStream({ status: 402, code: "PROVIDER_BILLING", message: "The AI provider rejected this request because billing or credits are unavailable." })).toBe(false)
    expect(shouldRetryCopilotStream({ status: 429, code: "AI_PROVIDER_ERROR", message: "Google AI quota or rate limit reached. OpenAI usage limit reached." })).toBe(false)
    expect(shouldRetryCopilotStream({ status: 503, message: "Stream failed (503)" })).toBe(true)
    expect(shouldRetryCopilotStream({ message: "Cancelled" })).toBe(false)
  })
})

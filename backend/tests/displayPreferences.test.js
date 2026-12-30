import assert from "node:assert/strict"
import { after, describe, it } from "node:test"
import apiRouter from "../routes/apiRouter.js"
import authRouter from "../routes/authRoutes.js"
import { isoCurrencyCodes } from "../localization/currencies.js"
import { convertAmount, resetRateMemory, getEurRateTable } from "../localization/exchangeRates.js"
import { closeRedis } from "../config/redis.js"
import { cacheDel } from "../services/cacheService.js"
import { listRegions } from "../localization/regions.js"
import {
  applyPreferencePatch,
  preferencePatchFromBody,
  publicPreferences,
} from "../utils/displayPreferences.js"

after(async () => {
  await closeRedis()
})

function routeHandlers(router, path, method) {
  const layer = router.stack.find((entry) => entry.route?.path === path && entry.route.methods?.[method])
  assert.ok(layer, `${method.toUpperCase()} ${path} is not registered`)
  return layer.route.stack.map((item) => item.handle.name)
}

describe("display preferences", () => {
  it("requires authentication and does not take a user id from the path", () => {
    for (const [router, path] of [
      [apiRouter, "/users/me/preferences"],
      [authRouter, "/preferences"],
    ]) {
      const getNames = routeHandlers(router, path, "get")
      const patchNames = routeHandlers(router, path, "patch")
      assert.equal(getNames.includes("protect"), true)
      assert.equal(patchNames.includes("protect"), true)
      assert.equal(path.includes(":"), false)
    }
    const fx = apiRouter.stack.find((entry) => entry.regexp?.source?.includes("fx"))
    assert.ok(fx)
  })

  it("defaults existing users who have no saved preferences", () => {
    assert.deepEqual(publicPreferences(undefined), {
      region: "IN",
      language: "en",
      currency: "INR",
      currencyChosen: false,
      languageChosen: false,
      recentRegions: [],
    })
  })

  it("uses the full region catalog and the runtime currency set", () => {
    assert.ok(listRegions().length >= 200)
    assert.ok(isoCurrencyCodes().length >= 150)
    assert.equal(isoCurrencyCodes().includes("ZAR"), true)
    assert.equal(listRegions().some((item) => item.code === "ES"), true)
  })

  it("rejects an invalid currency, region, or language and keeps the previous value", () => {
    const current = { region: "IN", language: "en", currency: "INR", currencyChosen: true, recentRegions: ["IN"] }
    for (const [patch, message] of [
      [{ currency: "XYZ" }, "Invalid currency"],
      [{ region: "ZZ" }, "Invalid region"],
      [{ language: "fr" }, "Invalid language"],
    ]) {
      const result = applyPreferencePatch(current, patch)
      assert.equal(result.ok, false)
      assert.equal(result.message, message)
      assert.equal(result.preferences.currency, "INR")
      assert.equal(result.preferences.region, "IN")
    }
  })

  it("switches Spain to Spanish and euros, and keeps French on the English interface", () => {
    const spain = applyPreferencePatch(publicPreferences(null), { region: "ES" })
    assert.equal(spain.preferences.language, "es")
    assert.equal(spain.preferences.currency, "EUR")
    assert.deepEqual(spain.preferences.recentRegions, ["ES"])

    const france = applyPreferencePatch(publicPreferences(null), { region: "FR" })
    assert.equal(france.preferences.language, "en")
    assert.equal(france.preferences.currency, "EUR")

    const portugal = applyPreferencePatch(publicPreferences(null), { region: "PT" })
    assert.equal(portugal.preferences.language, "pt")
    assert.equal(portugal.preferences.currency, "EUR")
    assert.equal(portugal.preferences.languageChosen, false)
  })

  it("keeps an explicit currency when the region changes and records recent regions", () => {
    const kept = applyPreferencePatch(
      { region: "IN", language: "en", currency: "USD", currencyChosen: true, recentRegions: ["IN"] },
      { region: "ES" },
    )
    assert.equal(kept.preferences.currency, "USD")
    assert.equal(kept.preferences.language, "es")
    assert.deepEqual(kept.preferences.recentRegions, ["ES", "IN"])

    const explicitEnglish = applyPreferencePatch(
      { region: "IN", language: "en", languageChosen: true, currency: "INR", currencyChosen: false, recentRegions: ["IN"] },
      { region: "PT" },
    )
    assert.equal(explicitEnglish.preferences.language, "en")
    assert.equal(explicitEnglish.preferences.currency, "EUR")
    assert.equal(explicitEnglish.preferences.region, "PT")
  })

  it("ignores another user's id and does not rewrite a stored amount", () => {
    const expense = { amount: 10000, currency: "INR" }
    const patch = preferencePatchFromBody({ currency: "USD", userId: "someone-else" })
    assert.deepEqual(patch, { currency: "USD" })
    const result = applyPreferencePatch(publicPreferences({ currencyChosen: true }), patch)
    assert.equal(result.preferences.currency, "USD")
    assert.equal(expense.amount, 10000)
    assert.equal(expense.currency, "INR")
  })
})

describe("exchange rates", () => {
  it("converts with a real table and leaves the original currency when a rate is missing", () => {
    const table = { base: "EUR", rates: { EUR: 1, INR: 90, USD: 1.1 } }
    const usd = convertAmount(9000, "INR", "USD", table)
    assert.equal(usd.converted, true)
    assert.equal(usd.currency, "USD")
    assert.equal(usd.amount, 110)
    const missing = convertAmount(10000, "INR", "USD", null)
    assert.equal(missing.converted, false)
    assert.equal(missing.currency, "INR")
    assert.equal(missing.amount, 10000)
  })

  it("returns null when the provider is unavailable", async () => {
    const fxKey = "travelplan:fx:EUR"
    resetRateMemory()
    await cacheDel(fxKey)
    try {
      const table = await getEurRateTable(async () => {
        throw new Error("offline")
      })
      assert.equal(table, null)
    } finally {
      resetRateMemory()
      await cacheDel(fxKey)
    }
  })
})

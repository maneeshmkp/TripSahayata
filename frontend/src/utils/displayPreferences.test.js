import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { isoCurrencyCodes } from "../i18n/currencies.js"
import { convertAmount } from "../i18n/convert.js"
import { catalogs, translate } from "../i18n/translate.js"
import { localeTag } from "../i18n/languages.js"
import { listRegions } from "../i18n/regions.js"
import {
  applyPreferencePatch,
  commitPreference,
  PREFERENCE_SAVE_ERROR,
  publicPreferences,
} from "./displayPreferences.js"

const root = dirname(fileURLToPath(import.meta.url))

describe("display preferences", () => {
  it("defaults missing preferences to India, English, and INR", () => {
    expect(publicPreferences(null)).toMatchObject({
      region: "IN",
      language: "en",
      currency: "INR",
      currencyChosen: false,
      languageChosen: false,
      recentRegions: [],
    })
  })

  it("ships English and Spanish, and falls back instead of rendering a missing key", () => {
    expect(translate("es", "navigation.trips")).toBe("Viajes")
    expect(translate("es", "navigation.bookings")).toBe("Reservas")
    expect(translate("es", "navigation.discover")).toBe("Descubrir")
    expect(translate("es", "navigation.planWithAi")).toBe("Planificar con IA")
    expect(translate("es", "navigation.search")).toBe("Buscar")
    expect(translate("es", "navigation.hotels")).toBe("Hoteles")
    expect(translate("es", "navigation.flights")).toBe("Vuelos")
    expect(translate("es", "navigation.expenses")).toBe("Gastos")
    expect(translate("es", "navigation.documents")).toBe("Documentos")
    expect(translate("es", "navigation.settings")).toBe("Configuración")
    expect(translate("es", "navigation.preferences")).toBe("Preferencias")
    expect(translate("es", "navigation.travelMode")).toBe("Modo de viaje")
    expect(translate("es", "not.a.real.key")).toBe("not.a.real.key")
    expect(translate("es", "navigation.premium")).toBe("Premium")
    expect(translate("fr", "navigation.trips")).toBe("Trips")
    expect(translate("pt", "navigation.trips")).toBe("Viagens")
    expect(translate("pt", "navigation.bookings")).toBe("Reservas")
    expect(translate("pt", "navigation.discover")).toBe("Descobrir")
    expect(translate("pt", "navigation.planWithAi")).toBe("Planear com IA")
    expect(translate("pt", "navigation.search")).toBe("Pesquisar")
    expect(translate("pt", "navigation.hotels")).toBe("Hotéis")
    expect(translate("pt", "navigation.restaurants")).toBe("Restaurantes")
    expect(translate("pt", "navigation.flights")).toBe("Voos")
    expect(translate("pt", "navigation.expenses")).toBe("Despesas")
    expect(translate("pt", "navigation.documents")).toBe("Documentos")
    expect(translate("pt", "navigation.preferences")).toBe("Preferências")
    expect(localeTag("pt", "PT")).toBe("pt-PT")
    expect(localeTag("pt", "BR")).toBe("pt-BR")
    expect(localeTag("en", "IN")).toBe("en-IN")
    const enKeys = Object.keys(catalogs.en)
    for (const lang of ["es", "pt"]) {
      const missing = enKeys.filter((key) => !catalogs[lang][key])
      expect(missing).toEqual([])
    }
  })

  it("selects Spanish for Spain and keeps an untranslated language on English", () => {
    expect(listRegions().length).toBeGreaterThan(200)
    expect(isoCurrencyCodes().length).toBeGreaterThan(150)
    const spain = applyPreferencePatch(publicPreferences(null), { region: "ES" })
    expect(spain.preferences.language).toBe("es")
    expect(spain.preferences.currency).toBe("EUR")
    expect(spain.preferences.recentRegions).toEqual(["ES"])
    const france = applyPreferencePatch(spain.preferences, { region: "FR" })
    expect(france.preferences.language).toBe("en")
    expect(france.preferences.recentRegions[0]).toBe("FR")
    expect(france.preferences.recentRegions).toContain("ES")
    const portugal = applyPreferencePatch(publicPreferences(null), { region: "PT" })
    expect(portugal.preferences.language).toBe("pt")
    expect(portugal.preferences.currency).toBe("EUR")
    expect(portugal.preferences.languageChosen).toBe(false)
    const keptEnglish = applyPreferencePatch(
      { region: "IN", language: "en", languageChosen: true, currency: "INR", currencyChosen: true, recentRegions: [] },
      { region: "PT", currency: "USD" },
    )
    expect(keptEnglish.preferences.language).toBe("en")
    expect(keptEnglish.preferences.currency).toBe("USD")
    expect(keptEnglish.preferences.region).toBe("PT")
  })

  it("keeps the previous value when saving fails and does not invent a conversion", async () => {
    const current = publicPreferences({ currency: "INR", currencyChosen: true })
    const result = await commitPreference({
      current,
      patch: { currency: "EUR" },
      persist: async () => {
        throw new Error("offline")
      },
    })
    expect(result.ok).toBe(false)
    expect(result.message).toBe(PREFERENCE_SAVE_ERROR)
    expect(result.preferences.currency).toBe("INR")
    const missing = convertAmount(10000, "INR", "USD", null)
    expect(missing.converted).toBe(false)
    expect(missing.currency).toBe("INR")
    const converted = convertAmount(9000, "INR", "USD", { base: "EUR", rates: { EUR: 1, INR: 90, USD: 1.1 } })
    expect(converted).toEqual({ amount: 110, currency: "USD", converted: true })
  })
})

describe("preferences navbar", () => {
  const navbar = readFileSync(join(root, "../components/Navbar.jsx"), "utf8")
  const dialog = readFileSync(join(root, "../components/nav/PreferencesDialog.jsx"), "utf8")

  it("keeps the preference control in the navbar and dialog", () => {
    expect(navbar).toContain("PreferenceControl")
    expect(navbar).toContain("labelKey")
    expect(dialog).toContain('role="dialog"')
    expect(dialog).toContain('aria-modal="true"')
    expect(dialog).toContain("preferences.recent")
    expect(dialog).toContain("listCurrencies")
    expect(dialog).toContain("dark:bg-[#173A29]")
  })
})

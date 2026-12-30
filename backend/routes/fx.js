import { Router } from "express"
import { getEurRateTable } from "../localization/exchangeRates.js"
import { publicApiRateLimiter } from "../middlewares/rateLimiter.js"

const router = Router()

/** One shared ECB table. Clients convert locally. Unavailable rates are omitted, never invented. */
router.get("/rates", publicApiRateLimiter, async (_req, res) => {
  const table = await getEurRateTable()
  if (!table) {
    return res.status(200).json({ success: true, available: false, base: "EUR", rates: null, source: null })
  }
  res.status(200).json({
    success: true,
    available: true,
    base: table.base,
    rates: table.rates,
    fetchedAt: table.fetchedAt,
    source: table.source,
  })
})

export default router

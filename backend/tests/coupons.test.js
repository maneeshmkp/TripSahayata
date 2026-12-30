/**
 * Coupon quote unit tests (no DB).
 * Run: node --test tests/coupons.test.js
 */
import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { getCouponDefinition, PREMIUM_COUPONS } from "../constants/coupons.js"
import { quoteCouponForTests } from "../services/premium/couponService.js"
import { getPaymentProduct } from "../constants/payments.js"

describe("Premium coupons", () => {
  it("TRAVEL200 is flat ₹200 off annual only", () => {
    const q = quoteCouponForTests("TRAVEL200", "premium_annual")
    assert.equal(q.catalogAmountPaise, 199900)
    assert.equal(q.discountPaise, 20000)
    assert.equal(q.finalAmountPaise, 179900)
    assert.equal(quoteCouponForTests("TRAVEL200", "premium_quarterly"), null)
  })

  it("GOPREMIUM is 20% off annual", () => {
    const q = quoteCouponForTests("GOPREMIUM", "premium_annual")
    assert.equal(q.discountPaise, Math.floor((199900 * 20) / 100))
    assert.equal(q.finalAmountPaise, 199900 - q.discountPaise)
  })

  it("SAVE10 works on all user-facing plans", () => {
    for (const code of ["premium_quarterly", "premium_half_yearly", "premium_annual"]) {
      const product = getPaymentProduct(code)
      const q = quoteCouponForTests("SAVE10", code)
      assert.ok(q)
      assert.equal(q.discountPaise, Math.floor((product.amount * 10) / 100))
      assert.equal(q.finalAmountPaise, product.amount - q.discountPaise)
    }
  })

  it("rejects unknown codes", () => {
    assert.equal(getCouponDefinition("FAKECODE"), null)
    assert.equal(quoteCouponForTests("FAKECODE", "premium_annual"), null)
  })

  it("never invents amounts above catalog", () => {
    for (const c of Object.values(PREMIUM_COUPONS)) {
      for (const plan of c.applicablePlans) {
        const q = quoteCouponForTests(c.code, plan)
        assert.ok(q.finalAmountPaise < q.catalogAmountPaise)
        assert.ok(q.finalAmountPaise >= 1)
      }
    }
  })
})

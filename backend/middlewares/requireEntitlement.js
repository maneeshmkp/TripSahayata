/**
 * Backend entitlement gate for future premium features.
 * Do NOT attach to existing routes in Phase 3A — existing access stays unchanged.
 */
import { userHasEntitlement } from "../services/payments/entitlementService.js"
import { ENTITLEMENT_CAPABILITIES } from "../constants/payments.js"

export function requireEntitlement(capability = ENTITLEMENT_CAPABILITIES.PREMIUM) {
  return async (req, res, next) => {
    try {
      if (!req.user?._id) {
        return res.status(401).json({
          success: false,
          code: "AUTHENTICATION_ERROR",
          message: "Authentication required",
        })
      }
      const ok = await userHasEntitlement(req.user._id, capability)
      if (!ok) {
        return res.status(403).json({
          success: false,
          code: "ENTITLEMENT_REQUIRED",
          message: "Premium entitlement required",
          capability,
        })
      }
      return next()
    } catch (err) {
      return next(err)
    }
  }
}

export default requireEntitlement

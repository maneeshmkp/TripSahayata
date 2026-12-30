import jwt from "jsonwebtoken"
import User from "../models/User.js"
import { attachAuthContext } from "./rbac.js"
import { resolveTenant } from "./tenant.js"
import { effectiveRoleForUser, resolvePermissions } from "../constants/rbac.js"
import { findActiveSession } from "../services/sessionService.js"
import { runWithAiLanguage } from "../localization/aiLocale.js"
import { recordSecurityEvent } from "../services/security/securityMetrics.js"
import { hotGetOrLoad } from "../services/hotCache.js"
import { classifyTokenLoadError } from "./authLoadError.js"

const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET
  if (!secret) {
    throw new Error("JWT_SECRET is not configured")
  }
  return secret
}

async function loadUserFromToken(token) {
  const decoded = jwt.verify(token, getJwtSecret())
  if (decoded.typ === "refresh") {
    const err = new Error("Refresh token cannot be used as access token")
    err.code = "INVALID_TOKEN_TYPE"
    throw err
  }

  const userId = decoded.id ?? decoded.userId
  if (!userId) return null

  // Session revocation check (new tokens carry sid)
  if (decoded.sid) {
    const session = await findActiveSession(decoded.sid)
    if (!session) {
      const err = new Error("Session revoked or expired")
      err.code = "SESSION_REVOKED"
      throw err
    }
  }

  const user = await hotGetOrLoad(`user:${userId}`, 15_000, () => User.findById(userId).select("-password"))
  if (!user) return null

  user._jwtClaims = {
    role: decoded.role || effectiveRoleForUser(user),
    permissions: Array.isArray(decoded.permissions)
      ? decoded.permissions
      : resolvePermissions({ ...user.toObject(), role: effectiveRoleForUser(user) }),
    tenantId: decoded.tenantId || (user.tenantId ? String(user.tenantId) : null),
    sid: decoded.sid || null,
  }
  return user
}

function rejectSuspended(user, res) {
  if (user?.status === "suspended") {
    res.status(403).json({
      success: false,
      message: "Account suspended",
    })
    return true
  }
  return false
}

function sendTokenLoadError(res, err, ip) {
  const failure = classifyTokenLoadError(err)
  if (failure.recordInvalidJwt) {
    recordSecurityEvent("invalid_jwt", { reason: err?.code || err?.name, ip })
  }
  return res.status(failure.statusCode).json(failure.body)
}

export const authDependencies = {
  loadUserFromToken,
  attachAuthContext,
  resolveTenant,
}

function nextWithLanguage(req, next) {
  return (err) => {
    if (err) return next(err)
    return runWithAiLanguage(req.user?.preferences?.language, () => next())
  }
}

/** Sets req.user when a valid Bearer token is present; otherwise continues anonymously. */
const optionalProtect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization
    if (!authHeader?.startsWith("Bearer ")) {
      return next()
    }

    const token = authHeader.split(" ")[1]
    if (!token) return next()

    const user = await loadUserFromToken(token)
    if (user && user.status !== "suspended") {
      req.user = user
      attachAuthContext(req, res, () => {})
      return resolveTenant(req, res, nextWithLanguage(req, next))
    }
  } catch {
    /* anonymous */
  }
  next()
}

const protect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        code: "NO_TOKEN",
        message: "No authentication token found",
      })
    }

    const token = authHeader.split(" ")[1]
    if (!token) {
      return res.status(401).json({
        success: false,
        code: "NO_TOKEN",
        message: "No authentication token found",
      })
    }

    let user
    try {
      user = await authDependencies.loadUserFromToken(token)
    } catch (err) {
      return sendTokenLoadError(res, err, req.ip)
    }

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "User not found",
      })
    }

    if (rejectSuspended(user, res)) return

    req.user = user
    authDependencies.attachAuthContext(req, res, () => {})
    return authDependencies.resolveTenant(req, res, nextWithLanguage(req, next))
  } catch (error) {
    return sendTokenLoadError(res, error, req.ip)
  }
}

export default protect
export { protect, optionalProtect }

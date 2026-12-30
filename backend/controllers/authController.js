import User from "../models/User.js"
import jwt from "jsonwebtoken"
import crypto from "crypto"
import { sendPasswordResetEmail, sendWelcomeEmail } from "../utils/mailService.js"
import { toAuthPrincipal } from "../constants/rbac.js"
import { logAuth } from "../logger/index.js"
import { AuditActions, writeAudit } from "../services/auditService.js"
import { publishAsync, DOMAIN_EVENTS } from "../events/index.js"
import { createPersonalTenantForUser, ensureUserTenant } from "../services/tenantService.js"
import { TENANT_ROLES } from "../constants/plans.js"
import {
  createSessionForUser,
  rotateRefreshToken,
  revokeSession,
  revokeAllUserSessions,
  listUserSessions,
  signAccessToken,
} from "../services/sessionService.js"
import { authenticateWithGoogle, authenticateWithGoogleAccessToken } from "../services/auth/googleAuthService.js"
import { setRefreshCookie, clearRefreshCookie } from "../middlewares/security.js"
import { publicTravelProfile, sanitizeTravelProfile } from "../utils/travelProfile.js"
import { applyPreferencePatch, preferencePatchFromBody, publicPreferences } from "../utils/displayPreferences.js"
import { recordSecurityEvent } from "../services/security/securityMetrics.js"
import { removeProfileAvatar, resolveDisplayAvatar, saveProfileAvatar } from "../services/profile/avatarService.js"
import { AVATAR_STORAGE_MESSAGE } from "../utils/avatarFile.js"

async function toPublicUser(user, tenant = null) {
  const principal = toAuthPrincipal(user)
  const avatar = await resolveDisplayAvatar(user)
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: principal.role,
    permissions: principal.permissions,
    status: user.status || "active",
    tenantId: principal.tenantId,
    tenantRole: principal.tenantRole || user.tenantRole || null,
    emailVerified: Boolean(user.emailVerified),
    avatarUrl: avatar.avatarUrl,
    hasUploadedAvatar: avatar.hasUploadedAvatar,
    authProviders: Array.isArray(user.authProviders) ? user.authProviders : ["local"],
    createdAt: user.createdAt || null,
    travelProfile: publicTravelProfile(user.travelProfile),
    preferences: publicPreferences(user.preferences),
    tenant: tenant
      ? {
          id: tenant._id,
          name: tenant.name,
          slug: tenant.slug,
          plan: tenant.plan,
          status: tenant.status,
        }
      : null,
  }
}

async function authResponse(res, { user, tenant, accessToken, refreshToken, session, message }) {
  setRefreshCookie(res, refreshToken)
  return res.json({
    success: true,
    message,
    token: accessToken,
    accessToken,
    refreshToken,
    expiresIn: process.env.ACCESS_TOKEN_EXPIRES || "15m",
    session,
    user: await toPublicUser(user, tenant),
  })
}

function readRefreshToken(req) {
  return (
    req.body?.refreshToken ||
    req.cookies?.refresh_token ||
    req.headers["x-refresh-token"] ||
    ""
  )
}

// @desc    Register user
// @route   POST /api/auth/signup
export const signup = async (req, res) => {
  try {
    const { name, email, password, confirmPassword } = req.body

    if (!name || !email || !password || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Please provide all required fields",
      })
    }

    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Passwords do not match",
      })
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters",
      })
    }

    const existingUser = await User.findOne({ email })
    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: "Email already registered",
      })
    }

    const user = await User.create({
      name,
      email,
      password,
      role: "user",
      status: "active",
      tenantRole: TENANT_ROLES.OWNER,
      authProviders: ["local"],
      emailVerified: false,
    })

    const tenant = await createPersonalTenantForUser(user)
    const { accessToken, refreshToken, session } = await createSessionForUser(user, req)

    await sendWelcomeEmail(user.email, user.name)
    await writeAudit({
      action: AuditActions.SIGNUP,
      actor: user,
      targetType: "User",
      targetId: user._id,
      metadata: { deviceId: session?.deviceId },
      req,
    })

    publishAsync(
      DOMAIN_EVENTS.USER_REGISTERED,
      {
        userId: String(user._id),
        email: user.email,
        name: user.name,
        tenantId: tenant?._id ? String(tenant._id) : null,
        auditAlreadyWritten: true,
        skipEventEmail: true,
      },
      { source: "authController.signup", userId: String(user._id), dedupeKey: `signup:${user._id}` },
    )

    return await authResponse(res.status(201), {
      user,
      tenant,
      accessToken,
      refreshToken,
      session,
      message: "Account created successfully",
    })
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message || "Error creating account",
    })
  }
}

// @desc    Login user
// @route   POST /api/auth/login
export const login = async (req, res) => {
  try {
    const { email, password } = req.body

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Please provide email and password",
      })
    }

    const user = await User.findOne({ email }).select("+password")
    if (!user) {
      recordSecurityEvent("failed_login", { email, ip: req.ip })
      await writeAudit({
        action: AuditActions.LOGIN_FAILED,
        metadata: { email },
        success: false,
        req,
      })
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
      })
    }

    if (!user.password) {
      return res.status(401).json({
        success: false,
        message: "This account uses Google sign-in. Please continue with Google.",
        code: "USE_GOOGLE_SIGN_IN",
      })
    }

    const isPasswordMatch = await user.matchPassword(password)
    if (!isPasswordMatch) {
      recordSecurityEvent("failed_login", { email, userId: String(user._id), ip: req.ip })
      await writeAudit({
        action: AuditActions.LOGIN_FAILED,
        actor: user,
        success: false,
        req,
      })
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
      })
    }

    if (user.status === "suspended") {
      return res.status(403).json({
        success: false,
        message: "Account suspended",
      })
    }

    const tenant = await ensureUserTenant(user)
    const { accessToken, refreshToken, session } = await createSessionForUser(user, req)
    logAuth.info("User login success", { userId: String(user._id), email: user.email })
    await writeAudit({
      action: AuditActions.LOGIN,
      actor: user,
      targetType: "User",
      targetId: user._id,
      metadata: { deviceId: session?.deviceId, sessionId: session?.id },
      req,
    })

    publishAsync(
      DOMAIN_EVENTS.USER_LOGGED_IN,
      {
        userId: String(user._id),
        email: user.email,
        auditAlreadyWritten: true,
        tenantId: String(tenant._id),
      },
      { source: "authController.login", userId: String(user._id) },
    )

    return await authResponse(res, {
      user,
      tenant,
      accessToken,
      refreshToken,
      session,
      message: "Login successful",
    })
  } catch (error) {
    logAuth.error("User login failed", { message: error.message })
    res.status(500).json({
      success: false,
      message: error.message || "Error logging in",
    })
  }
}

/**
 * @desc    Google Sign-In / Sign-Up (ID token credential)
 * @route   POST /api/auth/google
 */
export const googleAuth = async (req, res) => {
  try {
    const credential = req.body?.credential || req.body?.idToken || req.body?.token
    const accessToken = typeof req.body?.accessToken === "string" ? req.body.accessToken.trim() : ""
    if ((!credential || typeof credential !== "string") && !accessToken) {
      return res.status(400).json({
        success: false,
        code: "GOOGLE_CREDENTIAL_REQUIRED",
        message: "Google credential is required",
      })
    }

    const result = accessToken
      ? await authenticateWithGoogleAccessToken({ accessToken, req })
      : await authenticateWithGoogle({ credential, req })
    logAuth.info("Google auth success", {
      userId: String(result.user._id),
      created: result.created,
      linked: result.linked,
    })

    return await authResponse(res.status(result.created ? 201 : 200), {
      user: result.user,
      tenant: result.tenant,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      session: result.session,
      message: result.message,
    })
  } catch (error) {
    const status = error.statusCode || error.status || 500
    const code = error.code || "GOOGLE_AUTH_FAILED"
    if (status >= 500) {
      logAuth.error("Google auth failed", { message: error.message, code })
    } else {
      logAuth.warn("Google auth rejected", { message: error.message, code })
    }
    recordSecurityEvent("failed_google_login", { ip: req.ip, code })
    return res.status(status).json({
      success: false,
      code,
      message:
        status >= 500
          ? "Unable to sign in with Google. Please try again."
          : error.message || "Unable to sign in with Google. Please try again.",
    })
  }
}

/** POST /auth/refresh — rotate refresh token */
export const refresh = async (req, res) => {
  try {
    const raw = readRefreshToken(req)
    if (!raw) {
      return res.status(401).json({ success: false, message: "Refresh token required" })
    }
    const result = await rotateRefreshToken(raw, req)
    if (!result.ok) {
      clearRefreshCookie(res)
      return res.status(result.status || 401).json({ success: false, message: result.message })
    }

    let tenant = null
    try {
      tenant = await ensureUserTenant(result.user)
    } catch {
      /* optional */
    }

    await writeAudit({
      action: AuditActions.REFRESH,
      actor: result.user,
      targetType: "Session",
      targetId: result.session?.id,
      req,
    })

    return await authResponse(res, {
      user: result.user,
      tenant,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      session: result.session,
      message: "Token refreshed",
    })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || "Refresh failed" })
  }
}

/** POST /auth/logout — revoke current device session */
export const logout = async (req, res) => {
  try {
    const sid = req.user?._jwtClaims?.sid || req.body?.sessionId
    if (sid) await revokeSession(sid, "logout")
    clearRefreshCookie(res)
    await writeAudit({
      action: AuditActions.LOGOUT,
      actor: req.user,
      targetType: "Session",
      targetId: sid || "",
      req,
    })
    res.json({ success: true, message: "Logged out" })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

/** POST /auth/logout-all — revoke every device */
export const logoutAll = async (req, res) => {
  try {
    const count = await revokeAllUserSessions(req.user._id, "logout_all")
    clearRefreshCookie(res)
    await writeAudit({
      action: AuditActions.LOGOUT_ALL,
      actor: req.user,
      targetType: "User",
      targetId: req.user._id,
      metadata: { sessionsRevoked: count },
      req,
    })
    res.json({ success: true, message: "Logged out from all devices", data: { sessionsRevoked: count } })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

/** GET /auth/sessions */
export const listSessions = async (req, res) => {
  try {
    const currentSid = req.user?._jwtClaims?.sid || null
    const sessions = await listUserSessions(req.user._id, currentSid)
    res.json({ success: true, data: { sessions } })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

/** DELETE /auth/sessions/:id */
export const revokeOneSession = async (req, res) => {
  try {
    const Session = (await import("../models/Session.js")).default
    const session = await Session.findOne({ _id: req.params.id, userId: req.user._id })
    if (!session) return res.status(404).json({ success: false, message: "Session not found" })
    await revokeSession(session._id, "user_revoke")
    await writeAudit({
      action: AuditActions.SESSION_REVOKE,
      actor: req.user,
      targetType: "Session",
      targetId: session._id,
      req,
    })
    res.json({ success: true, message: "Session revoked" })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

// @desc    Forgot password
export const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body

    if (!email) {
      return res.status(400).json({
        success: false,
        message: "Please provide an email",
      })
    }

    const user = await User.findOne({ email })
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found with this email",
      })
    }

    const resetToken = user.getResetToken()
    await user.save({ validateBeforeSave: false })

    const resetUrl = `${process.env.FRONTEND_URL || "http://localhost:3000"}/reset-password/${resetToken}`
    const emailResult = await sendPasswordResetEmail(user.email, resetToken, resetUrl)

    if (emailResult.success) {
      return res.status(200).json({
        success: true,
        message: "Password reset link sent to your email",
      })
    }

    const isDev = process.env.NODE_ENV !== "production"
    if (isDev) {
      logAuth.warn("Password reset email failed; returning reset URL for development", {
        code: emailResult.code,
      })
      return res.status(200).json({
        success: true,
        message:
          "Email could not be sent (SMTP auth failed). Use the reset link below — development only.",
        resetUrl,
        emailDeliveryFailed: true,
      })
    }

    return res.status(500).json({
      success: false,
      message: "Failed to send email. Please try again later.",
    })
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message || "Error processing forgot password",
    })
  }
}

// @desc    Reset password
export const resetPassword = async (req, res) => {
  try {
    const { resetToken } = req.params
    const { password, confirmPassword } = req.body

    if (!password || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Please provide password and confirm password",
      })
    }

    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Passwords do not match",
      })
    }

    const hashedToken = crypto.createHash("sha256").update(resetToken).digest("hex")

    const user = await User.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpire: { $gt: Date.now() },
    })

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired reset token",
      })
    }

    user.password = password
    user.resetPasswordToken = undefined
    user.resetPasswordExpire = undefined
    await user.save()

    // Invalidate all prior sessions after password change
    await revokeAllUserSessions(user._id, "password_change")
    const { accessToken, refreshToken, session } = await createSessionForUser(user, req)

    await writeAudit({
      action: AuditActions.PASSWORD_CHANGE,
      actor: user,
      targetType: "User",
      targetId: user._id,
      req,
    })

    return await authResponse(res, {
      user,
      tenant: null,
      accessToken,
      refreshToken,
      session,
      message: "Password reset successful",
    })
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message || "Error resetting password",
    })
  }
}

/** PATCH /auth/profile — name and travel preferences for the signed-in user. */
export const updateProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
    if (!user) return res.status(404).json({ success: false, message: "User not found" })

    if (typeof req.body?.name === "string") {
      const name = req.body.name.trim()
      if (name.length < 2 || name.length > 80) {
        return res.status(400).json({ success: false, message: "Name must be between 2 and 80 characters" })
      }
      user.name = name
    }

    if (req.body?.travelProfile && typeof req.body.travelProfile === "object") {
      user.travelProfile = sanitizeTravelProfile(req.body.travelProfile)
      user.markModified("travelProfile")
    }

    user.updatedBy = user._id
    await user.save()

    res.status(200).json({
      success: true,
      user: await toPublicUser(user, req.tenant || null),
    })
  } catch (error) {
    res.status(500).json({ success: false, message: "Could not update profile" })
  }
}

/** GET /users/me/preferences — signed-in user only. Missing fields fall back to India / English / INR. */
export const getPreferences = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select("preferences")
    if (!user) return res.status(404).json({ success: false, message: "User not found" })
    res.status(200).json({ success: true, preferences: publicPreferences(user.preferences) })
  } catch {
    res.status(500).json({ success: false, message: "Could not load preferences" })
  }
}

/** PATCH /users/me/preferences — partial, idempotent, and scoped to the authenticated user. */
export const updatePreferences = async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
    if (!user) return res.status(404).json({ success: false, message: "User not found" })

    const result = applyPreferencePatch(user.preferences, preferencePatchFromBody(req.body))
    if (!result.ok) {
      return res.status(400).json({ success: false, message: result.message })
    }

    user.preferences = result.preferences
    user.markModified("preferences")
    user.updatedBy = user._id
    await user.save()

    res.status(200).json({
      success: true,
      preferences: publicPreferences(user.preferences),
      user: await toPublicUser(user, req.tenant || null),
    })
  } catch {
    res.status(500).json({ success: false, message: "Could not update preferences" })
  }
}

export const getCurrentUser = async (req, res) => {
  let tenant = null
  try {
    if (req.tenant) tenant = req.tenant
    else if (req.user?.tenantId) {
      const Tenant = (await import("../models/Tenant.js")).default
      tenant = await Tenant.findById(req.user.tenantId)
    }
  } catch {
    /* optional */
  }
  res.status(200).json({
    success: true,
    user: await toPublicUser(req.user, tenant),
  })
}

/** POST /auth/profile/avatar — the signed-in user only. Identity comes from the session. */
export const uploadAvatar = async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
    if (!user) return res.status(404).json({ success: false, message: "User not found" })
    const result = await saveProfileAvatar({
      user,
      buffer: req.file?.buffer,
      mimeType: req.file?.mimetype,
    })
    if (!result.ok) {
      return res.status(result.status || 400).json({ success: false, message: result.message })
    }
    res.status(200).json({ success: true, user: await toPublicUser(user, req.tenant || null) })
  } catch {
    res.status(500).json({ success: false, message: AVATAR_STORAGE_MESSAGE })
  }
}

/** DELETE /auth/profile/avatar — deletes only this user's stored avatar object. */
export const deleteAvatar = async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
    if (!user) return res.status(404).json({ success: false, message: "User not found" })
    const result = await removeProfileAvatar({ user })
    if (!result.ok) {
      return res.status(result.status || 400).json({ success: false, message: result.message })
    }
    res.status(200).json({ success: true, user: await toPublicUser(user, req.tenant || null) })
  } catch {
    res.status(500).json({ success: false, message: AVATAR_STORAGE_MESSAGE })
  }
}

/** @deprecated kept for internal tooling — prefer session tokens */
export function generateToken(user) {
  return signAccessToken(user)
}

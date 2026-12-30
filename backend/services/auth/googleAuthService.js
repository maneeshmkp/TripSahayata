/**
 * Google ID token verification + find/link/create TravelPlan users.
 * Never trust browser-supplied profile fields — only verified token claims.
 */
import { OAuth2Client } from "google-auth-library"
import crypto from "crypto"
import User from "../../models/User.js"
import AppError from "../../utils/AppError.js"
import logger from "../../logger/index.js"
import { TENANT_ROLES } from "../../constants/plans.js"
import { createPersonalTenantForUser, ensureUserTenant } from "../tenantService.js"
import { createSessionForUser } from "../sessionService.js"
import { sendWelcomeEmail } from "../../utils/mailService.js"
import { AuditActions, writeAudit } from "../auditService.js"
import { publishAsync, DOMAIN_EVENTS } from "../../events/index.js"

const log = logger.child({ domain: "auth.google" })

const AUTH_PROVIDERS = Object.freeze({
  LOCAL: "local",
  GOOGLE: "google",
})

function getGoogleClientId() {
  return String(process.env.GOOGLE_CLIENT_ID || "").trim()
}

function getOAuthClient() {
  const clientId = getGoogleClientId()
  if (!clientId) {
    throw new AppError("Google sign-in is not configured", 503, "GOOGLE_AUTH_NOT_CONFIGURED")
  }
  return { client: new OAuth2Client(clientId), clientId }
}

/**
 * Verify Google ID token with google-auth-library (signature, iss, aud, exp).
 * @returns {Promise<{ sub, email, emailVerified, name, picture, givenName, familyName }>}
 */
export async function verifyGoogleIdToken(credential) {
  const token = String(credential || "").trim()
  if (!token) {
    throw new AppError("Google credential is required", 400, "GOOGLE_CREDENTIAL_REQUIRED")
  }

  const { client, clientId } = getOAuthClient()

  let ticket
  try {
    ticket = await client.verifyIdToken({
      idToken: token,
      audience: clientId,
    })
  } catch (err) {
    log.warn("Google ID token verification failed", {
      reason: err?.message ? String(err.message).slice(0, 120) : "unknown",
    })
    throw new AppError("Google sign-in failed. Please try again.", 401, "GOOGLE_TOKEN_INVALID")
  }

  const payload = ticket.getPayload()
  if (!payload) {
    throw new AppError("Google sign-in failed. Please try again.", 401, "GOOGLE_TOKEN_INVALID")
  }

  const iss = String(payload.iss || "")
  if (iss !== "accounts.google.com" && iss !== "https://accounts.google.com") {
    throw new AppError("Google sign-in failed. Please try again.", 401, "GOOGLE_TOKEN_ISSUER")
  }

  if (payload.aud !== clientId) {
    throw new AppError("Google sign-in failed. Please try again.", 401, "GOOGLE_TOKEN_AUDIENCE")
  }

  const sub = String(payload.sub || "").trim()
  const email = String(payload.email || "")
    .trim()
    .toLowerCase()
  const emailVerified = Boolean(payload.email_verified)

  if (!sub) {
    throw new AppError("Google sign-in failed. Please try again.", 401, "GOOGLE_TOKEN_INVALID")
  }
  if (!email) {
    throw new AppError("Google account email is required", 400, "GOOGLE_EMAIL_REQUIRED")
  }
  if (!emailVerified) {
    throw new AppError(
      "Please verify your Google email address before signing in",
      403,
      "GOOGLE_EMAIL_UNVERIFIED",
    )
  }

  return {
    sub,
    email,
    emailVerified,
    name: String(payload.name || "").trim() || email.split("@")[0] || "Traveler",
    picture: payload.picture ? String(payload.picture) : null,
    givenName: payload.given_name ? String(payload.given_name) : null,
    familyName: payload.family_name ? String(payload.family_name) : null,
  }
}

function ensureProviderList(user, provider) {
  const list = Array.isArray(user.authProviders) ? [...user.authProviders] : []
  if (!list.includes(provider)) list.push(provider)
  // Legacy local accounts may have empty providers — keep local if password exists
  if (user.password && !list.includes(AUTH_PROVIDERS.LOCAL)) {
    list.unshift(AUTH_PROVIDERS.LOCAL)
  }
  user.authProviders = list
}

/**
 * Find or create/link user from an already-verified Google identity, then issue app session.
 * `deps` is for unit tests only (never pass from HTTP handlers).
 */
export async function completeGoogleAuth(identity, req, deps = {}) {
  if (!identity?.sub || !identity?.email || !identity.emailVerified) {
    throw new AppError("Google sign-in failed. Please try again.", 401, "GOOGLE_TOKEN_INVALID")
  }

  const createPersonal = deps.createPersonalTenantForUser || createPersonalTenantForUser
  const ensureTenant = deps.ensureUserTenant || ensureUserTenant
  const createSession = deps.createSessionForUser || createSessionForUser
  const UserModel = deps.User || User

  let user = await UserModel.findOne({ googleId: identity.sub }).select("+password")
  let created = false
  let linked = false

  if (!user) {
    user = await UserModel.findOne({ email: identity.email }).select("+password")
    if (user) {
      if (user.googleId && user.googleId !== identity.sub) {
        throw new AppError(
          "Unable to sign in with Google. Please try again.",
          409,
          "GOOGLE_IDENTITY_CONFLICT",
        )
      }
      user.googleId = identity.sub
      if (identity.picture && !user.avatarUrl) user.avatarUrl = identity.picture
      user.emailVerified = true
      ensureProviderList(user, AUTH_PROVIDERS.GOOGLE)
      await user.save()
      linked = true
      log.info("Linked Google identity to existing user", {
        userId: String(user._id),
      })
    }
  }

  if (!user) {
    user = await UserModel.create({
      name: identity.name,
      email: identity.email,
      googleId: identity.sub,
      avatarUrl: identity.picture || null,
      emailVerified: true,
      authProviders: [AUTH_PROVIDERS.GOOGLE],
      role: "user",
      status: "active",
      tenantRole: TENANT_ROLES.OWNER,
    })
    created = true
  }

  if (user.status === "suspended") {
    throw new AppError("Account suspended", 403, "ACCOUNT_SUSPENDED")
  }

  if (!created && !linked) {
    let dirty = false
    if (!user.googleId) {
      user.googleId = identity.sub
      dirty = true
    }
    if (identity.picture && user.avatarUrl !== identity.picture) {
      user.avatarUrl = identity.picture
      dirty = true
    }
    if (!user.emailVerified) {
      user.emailVerified = true
      dirty = true
    }
    ensureProviderList(user, AUTH_PROVIDERS.GOOGLE)
    if (dirty || !user.authProviders?.includes(AUTH_PROVIDERS.GOOGLE)) {
      await user.save()
    }
  }

  let tenant
  if (created) {
    tenant = await createPersonal(user)
    try {
      await sendWelcomeEmail(user.email, user.name)
    } catch {
      /* non-fatal */
    }
    try {
      await writeAudit({
        action: AuditActions.SIGNUP,
        actor: user,
        targetType: "User",
        targetId: user._id,
        metadata: { provider: AUTH_PROVIDERS.GOOGLE },
        req,
      })
    } catch {
      /* audit must not block auth */
    }
    publishAsync(
      DOMAIN_EVENTS.USER_REGISTERED,
      {
        userId: String(user._id),
        email: user.email,
        name: user.name,
        tenantId: tenant?._id ? String(tenant._id) : null,
        auditAlreadyWritten: true,
        skipEventEmail: true,
        provider: AUTH_PROVIDERS.GOOGLE,
      },
      { source: "googleAuth.signup", userId: String(user._id), dedupeKey: `signup:${user._id}` },
    )
  } else {
    tenant = await ensureTenant(user)
    try {
      await writeAudit({
        action: AuditActions.LOGIN,
        actor: user,
        targetType: "User",
        targetId: user._id,
        metadata: {
          provider: AUTH_PROVIDERS.GOOGLE,
          linked,
        },
        req,
      })
    } catch {
      /* audit must not block auth */
    }
    publishAsync(
      DOMAIN_EVENTS.USER_LOGGED_IN,
      {
        userId: String(user._id),
        email: user.email,
        auditAlreadyWritten: true,
        tenantId: tenant?._id ? String(tenant._id) : null,
        provider: AUTH_PROVIDERS.GOOGLE,
      },
      { source: "googleAuth.login", userId: String(user._id) },
    )
  }

  const { accessToken, refreshToken, session } = await createSession(user, req)

  return {
    user,
    tenant,
    accessToken,
    refreshToken,
    session,
    created,
    linked,
    message: created
      ? "Account created successfully"
      : linked
        ? "Google account linked. Login successful"
        : "Login successful",
  }
}

function isVerifiedEmail(value) {
  return value === true || value === "true"
}

/**
 * Verify an access token from the Google account popup.
 * The browser button cannot rely on the GIS iframe, so the server checks
 * audience with Google and reads the profile from Google. Client profile fields are ignored.
 */
export async function verifyGoogleAccessToken(accessToken, deps = {}) {
  const token = String(accessToken || "").trim()
  if (!token) {
    throw new AppError("Google credential is required", 400, "GOOGLE_CREDENTIAL_REQUIRED")
  }
  const clientId = getGoogleClientId()
  if (!clientId) {
    throw new AppError("Google sign-in is not configured", 503, "GOOGLE_AUTH_NOT_CONFIGURED")
  }

  const fetchImpl = deps.fetchImpl || globalThis.fetch
  let info
  let profile
  try {
    const infoResponse = await fetchImpl(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`,
    )
    info = await infoResponse.json().catch(() => null)
    if (!infoResponse.ok || !info || info.error) {
      throw new AppError("Google sign-in failed. Please try again.", 401, "GOOGLE_TOKEN_INVALID")
    }
    const profileResponse = await fetchImpl("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${token}` },
    })
    profile = await profileResponse.json().catch(() => null)
    if (!profileResponse.ok || !profile || profile.error) {
      throw new AppError("Google sign-in failed. Please try again.", 401, "GOOGLE_TOKEN_INVALID")
    }
  } catch (err) {
    if (err instanceof AppError) throw err
    throw new AppError("Google sign-in failed. Please try again.", 401, "GOOGLE_TOKEN_INVALID")
  }

  const audience = String(info.aud || info.azp || info.audience || info.issued_to || "")
  if (audience !== clientId) {
    throw new AppError("Google sign-in failed. Please try again.", 401, "GOOGLE_TOKEN_AUDIENCE")
  }

  const sub = String(profile.sub || info.sub || info.user_id || "").trim()
  const email = String(profile.email || info.email || "")
    .trim()
    .toLowerCase()
  const emailVerified = isVerifiedEmail(profile.email_verified ?? info.email_verified ?? info.verified_email)
  if (!sub) {
    throw new AppError("Google sign-in failed. Please try again.", 401, "GOOGLE_TOKEN_INVALID")
  }
  if (!email) {
    throw new AppError("Google account email is required", 400, "GOOGLE_EMAIL_REQUIRED")
  }
  if (!emailVerified) {
    throw new AppError(
      "Please verify your Google email address before signing in",
      403,
      "GOOGLE_EMAIL_UNVERIFIED",
    )
  }

  return {
    sub,
    email,
    emailVerified: true,
    name: String(profile.name || "").trim() || email.split("@")[0] || "Traveler",
    picture: profile.picture ? String(profile.picture) : null,
    givenName: profile.given_name ? String(profile.given_name) : null,
    familyName: profile.family_name ? String(profile.family_name) : null,
  }
}

export async function authenticateWithGoogle({ credential, req }) {
  const identity = await verifyGoogleIdToken(credential)
  return completeGoogleAuth(identity, req)
}

export async function authenticateWithGoogleAccessToken({ accessToken, req }, deps = {}) {
  const identity = await verifyGoogleAccessToken(accessToken, deps)
  return completeGoogleAuth(identity, req, deps)
}

/** Test helper — build a fake verified identity without network */
export function __testOnlyBuildIdentity(overrides = {}) {
  return {
    sub: overrides.sub || `google-sub-${crypto.randomBytes(8).toString("hex")}`,
    email: (overrides.email || "user@example.com").toLowerCase(),
    emailVerified: overrides.emailVerified !== false,
    name: overrides.name || "Test User",
    picture: overrides.picture || null,
    givenName: overrides.givenName || null,
    familyName: overrides.familyName || null,
  }
}

export { AUTH_PROVIDERS, getGoogleClientId }

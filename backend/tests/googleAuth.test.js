/**
 * Google auth unit tests — no real Google network calls.
 * Run: node --test tests/googleAuth.test.js
 */
import { after, describe, it } from "node:test"
import assert from "node:assert/strict"
import AppError from "../utils/AppError.js"
import { closeAllQueues } from "../queues/factory.js"
import { closeRedis } from "../config/redis.js"

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-google-auth-secret-key-32chars!"

after(async () => {
  try {
    await closeAllQueues()
  } finally {
    await closeRedis()
  }
})

describe("Google ID token verification guards", () => {
  it("rejects missing credential", async () => {
    process.env.GOOGLE_CLIENT_ID = "test-client-id.apps.googleusercontent.com"
    const { verifyGoogleIdToken } = await import("../services/auth/googleAuthService.js")
    await assert.rejects(
      () => verifyGoogleIdToken(""),
      (err) => {
        assert.ok(err instanceof AppError)
        assert.equal(err.code, "GOOGLE_CREDENTIAL_REQUIRED")
        return true
      },
    )
  })

  it("rejects when GOOGLE_CLIENT_ID is not configured", async () => {
    const prev = process.env.GOOGLE_CLIENT_ID
    process.env.GOOGLE_CLIENT_ID = ""
    const mod = await import("../services/auth/googleAuthService.js")
    await assert.rejects(
      () => mod.verifyGoogleIdToken("eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.aaa.bbb"),
      (err) => {
        assert.ok(err instanceof AppError)
        assert.equal(err.code, "GOOGLE_AUTH_NOT_CONFIGURED")
        return true
      },
    )
    process.env.GOOGLE_CLIENT_ID = prev || "test-client-id.apps.googleusercontent.com"
  })
})

function fakeUserModel({ byGoogle = null, byEmail = null, onCreate }) {
  return {
    findOne(q) {
      const chain = {
        select() {
          return this
        },
        then(resolve, reject) {
          return Promise.resolve(q.googleId != null ? byGoogle : byEmail).then(resolve, reject)
        },
      }
      // support await User.findOne().select()
      return Object.assign(Promise.resolve(q.googleId != null ? byGoogle : byEmail), {
        select() {
          return Promise.resolve(q.googleId != null ? byGoogle : byEmail)
        },
      })
    },
    create: onCreate,
  }
}

describe("completeGoogleAuth find / link / create (deps)", () => {
  it("creates a new Google-only user with role user", async () => {
    let createdPayload = null
    const UserModel = fakeUserModel({
      byGoogle: null,
      byEmail: null,
      onCreate: async (payload) => {
        createdPayload = payload
        assert.equal(payload.role, "user")
        assert.equal(payload.googleId, "sub-new-1")
        assert.deepEqual(payload.authProviders, ["google"])
        assert.equal(payload.password, undefined)
        return {
          ...payload,
          _id: "u_google_new",
          status: "active",
          async save() {
            return this
          },
        }
      },
    })

    const { completeGoogleAuth, __testOnlyBuildIdentity } = await import(
      "../services/auth/googleAuthService.js"
    )
    const result = await completeGoogleAuth(
      __testOnlyBuildIdentity({
        sub: "sub-new-1",
        email: "newgoogle@example.com",
        name: "New Google",
      }),
      { body: { deviceId: "d1" }, ip: "127.0.0.1" },
      {
        User: UserModel,
        createPersonalTenantForUser: async () => ({ _id: "t1", plan: "free", status: "active" }),
        createSessionForUser: async () => ({
          accessToken: "access-x",
          refreshToken: "refresh-x",
          session: { id: "s1", deviceId: "d1" },
        }),
      },
    )

    assert.equal(result.created, true)
    assert.equal(result.linked, false)
    assert.equal(result.accessToken, "access-x")
    assert.equal(createdPayload.role, "user")
    assert.ok(!JSON.stringify(result).toLowerCase().includes("ya29"))
  })

  it("links Google to existing email/password user without wiping password", async () => {
    const existing = {
      _id: "u_local",
      email: "same@example.com",
      password: "$2a$10$hashedpasswordvaluehere",
      googleId: null,
      authProviders: ["local"],
      emailVerified: false,
      status: "active",
      role: "user",
      premiumTrialConsumed: true,
      async save() {
        return this
      },
    }

    const UserModel = {
      findOne(q) {
        const doc = q.googleId != null ? null : existing
        return { select: async () => doc }
      },
      create: async () => {
        throw new Error("should not create duplicate")
      },
    }

    const { completeGoogleAuth, __testOnlyBuildIdentity } = await import(
      "../services/auth/googleAuthService.js"
    )
    const result = await completeGoogleAuth(
      __testOnlyBuildIdentity({
        sub: "sub-link-1",
        email: "same@example.com",
        name: "Same User",
      }),
      { ip: "127.0.0.1" },
      {
        User: UserModel,
        ensureUserTenant: async () => ({ _id: "t2", plan: "pro", status: "active" }),
        createSessionForUser: async () => ({
          accessToken: "access-y",
          refreshToken: "refresh-y",
          session: { id: "s2" },
        }),
      },
    )

    assert.equal(result.created, false)
    assert.equal(result.linked, true)
    assert.equal(existing.googleId, "sub-link-1")
    assert.equal(existing.password, "$2a$10$hashedpasswordvaluehere")
    assert.equal(existing.premiumTrialConsumed, true)
    assert.ok(existing.authProviders.includes("google"))
    assert.ok(existing.authProviders.includes("local"))
  })

  it("logs in existing Google user", async () => {
    const existing = {
      _id: "u_g",
      email: "g@example.com",
      googleId: "sub-existing",
      authProviders: ["google"],
      emailVerified: true,
      status: "active",
      role: "user",
      async save() {
        return this
      },
    }

    const UserModel = {
      findOne(q) {
        const doc = q.googleId === "sub-existing" ? existing : null
        return { select: async () => doc }
      },
    }

    const { completeGoogleAuth, __testOnlyBuildIdentity } = await import(
      "../services/auth/googleAuthService.js"
    )
    const result = await completeGoogleAuth(
      __testOnlyBuildIdentity({ sub: "sub-existing", email: "g@example.com" }),
      {},
      {
        User: UserModel,
        ensureUserTenant: async () => ({ _id: "t3", status: "active" }),
        createSessionForUser: async () => ({
          accessToken: "access-z",
          refreshToken: "refresh-z",
          session: { id: "s3" },
        }),
      },
    )

    assert.equal(result.created, false)
    assert.equal(result.linked, false)
    assert.equal(result.accessToken, "access-z")
  })
})

describe("Invalid Google token (mocked library)", () => {
  it("maps verifyIdToken failure to GOOGLE_TOKEN_INVALID", async () => {
    process.env.GOOGLE_CLIENT_ID = "test-client-id.apps.googleusercontent.com"
    const { mock } = await import("node:test")
    const gal = await import("google-auth-library")
    const verifyIdToken = mock.method(gal.OAuth2Client.prototype, "verifyIdToken", async () => {
      throw new Error("Wrong recipient, payload audience != requiredAudience")
    })

    const { verifyGoogleIdToken } = await import("../services/auth/googleAuthService.js")
    await assert.rejects(
      () => verifyGoogleIdToken("header.payload.sig"),
      (err) => {
        assert.ok(err instanceof AppError)
        assert.equal(err.code, "GOOGLE_TOKEN_INVALID")
        assert.equal(err.statusCode, 401)
        return true
      },
    )

    verifyIdToken.mock.restore()
  })
})

describe("Google access token verification", () => {
  const clientId = "test-client-id.apps.googleusercontent.com"

  it("accepts a token issued to this app and ignores any browser profile", async () => {
    const previous = process.env.GOOGLE_CLIENT_ID
    process.env.GOOGLE_CLIENT_ID = clientId
    const { verifyGoogleAccessToken } = await import("../services/auth/googleAuthService.js")
    try {
      const identity = await verifyGoogleAccessToken("ya29.access-token-value", {
        fetchImpl: async (url) => {
          if (String(url).includes("tokeninfo")) {
            return {
              ok: true,
              json: async () => ({
                aud: clientId,
                azp: clientId,
                sub: "sub-from-browser",
                email: "browser@example.com",
              }),
            }
          }
          return {
            ok: true,
            json: async () => ({
              sub: "sub-google",
              email: "Ada@Example.com",
              email_verified: true,
              name: "Ada Lovelace",
              picture: "https://example.com/ada.png",
              given_name: "Ada",
              family_name: "Lovelace",
            }),
          }
        },
      })
      assert.equal(identity.sub, "sub-google")
      assert.equal(identity.email, "ada@example.com")
      assert.equal(identity.emailVerified, true)
      assert.equal(identity.name, "Ada Lovelace")
    } finally {
      if (previous === undefined) delete process.env.GOOGLE_CLIENT_ID
      else process.env.GOOGLE_CLIENT_ID = previous
    }
  })

  it("rejects a token issued to another app", async () => {
    const previous = process.env.GOOGLE_CLIENT_ID
    process.env.GOOGLE_CLIENT_ID = clientId
    const { verifyGoogleAccessToken } = await import("../services/auth/googleAuthService.js")
    try {
      await assert.rejects(
        () =>
          verifyGoogleAccessToken("ya29.access-token-value", {
            fetchImpl: async (url) => {
              if (String(url).includes("tokeninfo")) {
                return { ok: true, json: async () => ({ aud: "other-client.apps.googleusercontent.com" }) }
              }
              return { ok: true, json: async () => ({ sub: "sub-google", email: "ada@example.com", email_verified: true }) }
            },
          }),
        (err) => err.code === "GOOGLE_TOKEN_AUDIENCE",
      )
    } finally {
      if (previous === undefined) delete process.env.GOOGLE_CLIENT_ID
      else process.env.GOOGLE_CLIENT_ID = previous
    }
  })
})

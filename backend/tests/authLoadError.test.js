import { afterEach, describe, it } from "node:test"
import assert from "node:assert/strict"
import jwt from "jsonwebtoken"
import { classifyTokenLoadError } from "../middlewares/authLoadError.js"
import { authDependencies, protect } from "../middlewares/authMiddleware.js"

const SECRET = "auth-load-error-test-secret"
const originalLoad = authDependencies.loadUserFromToken
const originalAttach = authDependencies.attachAuthContext
const originalResolve = authDependencies.resolveTenant

function captureError(fn) {
  try {
    fn()
    return null
  } catch (error) {
    return error
  }
}

function mockRes() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }
}

function request() {
  return { headers: { authorization: "Bearer test-token" }, ip: "127.0.0.1" }
}

afterEach(() => {
  authDependencies.loadUserFromToken = originalLoad
  authDependencies.attachAuthContext = originalAttach
  authDependencies.resolveTenant = originalResolve
})

describe("token load error classification", () => {
  it("keeps an expired JWT as 401 TOKEN_EXPIRED", () => {
    const err = captureError(() => jwt.verify(jwt.sign({ id: "user" }, SECRET, { expiresIn: -1 }), SECRET))
    const failure = classifyTokenLoadError(err)
    assert.equal(err.name, "TokenExpiredError")
    assert.equal(failure.statusCode, 401)
    assert.deepEqual(failure.body, {
      success: false,
      code: "TOKEN_EXPIRED",
      message: "Access token expired",
    })
  })

  it("keeps a malformed JWT as 401 INVALID_JWT", () => {
    const err = captureError(() => jwt.verify("not-a-token", SECRET))
    const failure = classifyTokenLoadError(err)
    assert.equal(err.name, "JsonWebTokenError")
    assert.equal(failure.statusCode, 401)
    assert.equal(failure.body.code, "INVALID_JWT")
    assert.equal(failure.body.success, false)
    assert.match(failure.body.message, /jwt malformed|invalid token/i)
  })

  it("keeps a not-yet-valid JWT as 401 INVALID_JWT", () => {
    const token = jwt.sign({ id: "user" }, SECRET, { notBefore: "1h" })
    const err = captureError(() => jwt.verify(token, SECRET))
    const failure = classifyTokenLoadError(err)
    assert.equal(err.name, "NotBeforeError")
    assert.equal(failure.statusCode, 401)
    assert.equal(failure.body.code, "INVALID_JWT")
  })

  it("keeps a revoked session as 401 SESSION_REVOKED", () => {
    const err = new Error("Session revoked or expired")
    err.code = "SESSION_REVOKED"
    const failure = classifyTokenLoadError(err)
    assert.equal(failure.statusCode, 401)
    assert.equal(failure.body.code, "SESSION_REVOKED")
    assert.equal(failure.body.message, "Session revoked or expired")
  })

  it("returns 503 for a database DNS or connection failure", () => {
    const err = new Error("getaddrinfo ENOTFOUND ac-example-shard.mongodb.net")
    err.name = "MongoServerSelectionError"
    err.code = "ENOTFOUND"
    const failure = classifyTokenLoadError(err)
    assert.equal(failure.statusCode, 503)
    assert.deepEqual(failure.body, {
      success: false,
      code: "DATABASE_ERROR",
      message: "Database error",
    })
    assert.equal(JSON.stringify(failure.body).includes("mongodb.net"), false)
    assert.equal(failure.recordInvalidJwt, false)
  })

  it("returns 503 for a database timeout", () => {
    const err = new Error("connection timed out")
    err.name = "MongoNetworkTimeoutError"
    err.code = "ETIMEDOUT"
    const failure = classifyTokenLoadError(err)
    assert.equal(failure.statusCode, 503)
    assert.equal(failure.body.code, "DATABASE_ERROR")
    assert.notEqual(failure.body.code, "INVALID_JWT")
  })

  it("hides an unexpected database exception behind a safe server error", () => {
    const err = new Error("mongodb://appuser:secret-pass@10.0.0.8/travel failed")
    err.name = "MongoAPIError"
    const failure = classifyTokenLoadError(err)
    assert.equal(failure.statusCode, 503)
    assert.equal(failure.body.message, "Database error")
    assert.equal(JSON.stringify(failure.body).includes("secret-pass"), false)
    assert.equal(JSON.stringify(failure.body).includes("mongodb://"), false)
  })

  it("does not label an ordinary exception as an invalid JWT", () => {
    const failure = classifyTokenLoadError(new TypeError("Cannot read properties of undefined"))
    assert.equal(failure.statusCode, 500)
    assert.deepEqual(failure.body, {
      success: false,
      code: "SERVER_ERROR",
      message: "Server Error",
    })
  })
})

describe("protect auth responses", () => {
  it("continues with the loaded user for a valid token", async () => {
    const user = { _id: "507f1f77bcf86cd799439011", status: "active" }
    let resolved = false
    authDependencies.loadUserFromToken = async () => user
    authDependencies.attachAuthContext = () => {}
    authDependencies.resolveTenant = (_req, _res, next) => {
      resolved = true
      next()
    }
    const res = mockRes()
    let nextCalled = false
    const req = request()
    await protect(req, res, () => {
      nextCalled = true
    })
    assert.equal(req.user, user)
    assert.equal(resolved, true)
    assert.equal(nextCalled, true)
    assert.equal(res.statusCode, null)
  })

  it("keeps the missing-user response", async () => {
    authDependencies.loadUserFromToken = async () => null
    const res = mockRes()
    await protect(request(), res, () => {
      throw new Error("next should not run")
    })
    assert.equal(res.statusCode, 401)
    assert.deepEqual(res.body, { success: false, message: "User not found" })
    assert.equal(Object.hasOwn(res.body, "code"), false)
  })

  it("answers an expired token from protect with 401 TOKEN_EXPIRED", async () => {
    const err = captureError(() => jwt.verify(jwt.sign({ id: "user" }, SECRET, { expiresIn: -1 }), SECRET))
    authDependencies.loadUserFromToken = async () => {
      throw err
    }
    const res = mockRes()
    await protect(request(), res, () => {})
    assert.equal(res.statusCode, 401)
    assert.equal(res.body.code, "TOKEN_EXPIRED")
  })

  it("answers a database failure from protect with 503, not 401 INVALID_JWT", async () => {
    const err = new Error("getaddrinfo ENOTFOUND ac-example-shard.mongodb.net")
    err.name = "MongoServerSelectionError"
    err.code = "ENOTFOUND"
    authDependencies.loadUserFromToken = async () => {
      throw err
    }
    const res = mockRes()
    await protect(request(), res, () => {})
    assert.equal(res.statusCode, 503)
    assert.equal(res.body.code, "DATABASE_ERROR")
    assert.equal(res.body.message, "Database error")
    assert.equal(JSON.stringify(res.body).includes("mongodb.net"), false)
  })
})

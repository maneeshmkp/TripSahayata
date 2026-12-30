const AUTH_CODES = new Set([
  "AUTHENTICATION_ERROR",
  "UNAUTHORIZED",
  "TOKEN_EXPIRED",
  "INVALID_JWT",
  "INVALID_TOKEN",
  "INVALID_TOKEN_TYPE",
  "SESSION_REVOKED",
  "NO_TOKEN",
])

const DATABASE_NAMES = new Set([
  "MongoServerError",
  "MongoNetworkError",
  "MongoServerSelectionError",
  "MongoNetworkTimeoutError",
  "MongoSystemError",
  "MongoAPIError",
  "MongooseError",
  "MongooseServerSelectionError",
])

const NETWORK_CODES = new Set(["ENOTFOUND", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "ESOCKETTIMEDOUT"])

function isDatabaseInfrastructureError(err) {
  const name = String(err?.name || "")
  if (DATABASE_NAMES.has(name) || /mongo/i.test(name)) return true
  if (err?.code === "DATABASE_ERROR") return true
  if (typeof err?.code === "string" && NETWORK_CODES.has(err.code)) return true
  return /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|server selection timed out|buffering timed out|getaddrinfo/i.test(
    String(err?.message || ""),
  )
}

/**
 * Map a token-load failure to an HTTP response.
 * JWT and session failures stay 401. Database and network failures stay off that path
 * and never include the exception text, which can contain hosts or credentials.
 */
export function classifyTokenLoadError(err) {
  if (err?.name === "TokenExpiredError") {
    return {
      statusCode: 401,
      recordInvalidJwt: false,
      body: { success: false, code: "TOKEN_EXPIRED", message: "Access token expired" },
    }
  }

  if (err?.name === "JsonWebTokenError" || err?.name === "NotBeforeError" || AUTH_CODES.has(err?.code)) {
    return {
      statusCode: 401,
      recordInvalidJwt: true,
      body: {
        success: false,
        code: err.code || "INVALID_JWT",
        message: err.message || "Invalid or expired token",
      },
    }
  }

  if (isDatabaseInfrastructureError(err)) {
    return {
      statusCode: 503,
      recordInvalidJwt: false,
      body: { success: false, code: "DATABASE_ERROR", message: "Database error" },
    }
  }

  return {
    statusCode: 500,
    recordInvalidJwt: false,
    body: { success: false, code: "SERVER_ERROR", message: "Server Error" },
  }
}

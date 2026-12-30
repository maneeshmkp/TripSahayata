/**
 * Smoke checks for APP_ROLE helpers (no secrets).
 * Run: node scripts/appRoleSmoke.js
 */
import assert from "node:assert/strict"
import { resolveAppRole, shouldRunApiSurface, shouldRunBackgroundJobs } from "../config/appRole.js"

assert.equal(resolveAppRole(undefined), "all")
assert.equal(resolveAppRole(""), "all")
assert.equal(resolveAppRole("api"), "api")
assert.equal(resolveAppRole("WORKER"), "worker")
assert.equal(shouldRunApiSurface("all"), true)
assert.equal(shouldRunApiSurface("api"), true)
assert.equal(shouldRunApiSurface("worker"), false)
assert.equal(shouldRunBackgroundJobs("all"), true)
assert.equal(shouldRunBackgroundJobs("api"), false)
assert.equal(shouldRunBackgroundJobs("worker"), true)
console.log("appRole tests ok")

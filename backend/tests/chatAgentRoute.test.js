import { describe, it, before, after } from "node:test"
import assert from "node:assert/strict"
import http from "node:http"
import express from "express"
import chatRoutes from "../routes/chatRoutes.js"
import { travelAgentTurn } from "../controllers/copilotController.js"
import { closeRedis } from "../config/redis.js"

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server))
  })
}

function postJson(server, path, body) {
  const { port } = server.address()
  const payload = JSON.stringify(body || {})
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path,
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) },
      },
      (res) => {
        let raw = ""
        res.on("data", (chunk) => {
          raw += chunk
        })
        res.on("end", () => {
          resolve({ status: res.statusCode, body: raw ? JSON.parse(raw) : {} })
        })
      },
    )
    req.on("error", reject)
    req.end(payload)
  })
}

function mockRes() {
  return {
    statusCode: 200,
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

describe("chat agent route", () => {
  let server

  before(async () => {
    const app = express()
    app.use(express.json())
    app.use("/api/v1/chat", chatRoutes)
    app.use("/api/chat", chatRoutes)
    app.use((req, res) => {
      res.status(404).json({ message: "Route not found" })
    })
    server = await listen(app)
  })

  after(async () => {
    if (server) {
      await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
    }
    await closeRedis()
  })

  it("mounts the agent, chat, and stream routes instead of returning 404", async () => {
    const agent = await postJson(server, "/api/chat/agent", { message: "What is my destination?", itineraryId: "6a41e93306e3c4bb2ce9fbec" })
    const versioned = await postJson(server, "/api/v1/chat/agent", { message: "What is my destination?", itineraryId: "6a41e93306e3c4bb2ce9fbec" })
    const chat = await postJson(server, "/api/chat", { messages: [{ role: "user", content: "hello" }] })
    const stream = await postJson(server, "/api/chat/stream", { messages: [{ role: "user", content: "hello" }] })
    const missing = await postJson(server, "/api/chat/missing", {})
    assert.equal(agent.status, 401)
    assert.equal(versioned.status, 401)
    assert.equal(chat.status, 401)
    assert.equal(stream.status, 401)
    assert.notEqual(agent.body.message, "Route not found")
    assert.equal(missing.status, 404)
    assert.equal(missing.body.message, "Route not found")
  })

  it("rejects a missing trip id and an invalid trip id before a generic chat fallback", async () => {
    const missing = mockRes()
    await travelAgentTurn({ body: { message: "What is my destination?" }, user: { _id: "64b000000000000000000001" } }, missing)
    assert.equal(missing.statusCode, 400)

    const invalid = mockRes()
    await travelAgentTurn(
      {
        body: { message: "What is my destination?", itineraryId: "not-a-trip" },
        user: { _id: "64b000000000000000000001" },
      },
      invalid,
    )
    assert.equal(invalid.statusCode, 400)
    assert.match(invalid.body.message, /Invalid trip id/)
  })
})

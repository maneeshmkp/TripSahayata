import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { EMBEDDING_BATCH_LIMITS, embedTexts } from "../services/knowledge/embeddings.js"

function withGemini(fn) {
  const previousProvider = process.env.EMBEDDING_PROVIDER
  const previousGemini = process.env.GEMINI_API_KEY
  const previousOpenAi = process.env.OPENAI_API_KEY
  process.env.EMBEDDING_PROVIDER = "gemini"
  process.env.GEMINI_API_KEY = "test-only"
  delete process.env.OPENAI_API_KEY
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      if (previousProvider === undefined) delete process.env.EMBEDDING_PROVIDER
      else process.env.EMBEDDING_PROVIDER = previousProvider
      if (previousGemini === undefined) delete process.env.GEMINI_API_KEY
      else process.env.GEMINI_API_KEY = previousGemini
      if (previousOpenAi === undefined) delete process.env.OPENAI_API_KEY
      else process.env.OPENAI_API_KEY = previousOpenAi
    })
}

describe("guide embedding batches", () => {
  it("returns no vectors for empty input", async () => {
    await withGemini(async () => {
      let called = 0
      const vectors = await embedTexts([], {
        fetchImpl: async () => {
          called += 1
          throw new Error("fetch should not run")
        },
      })
      assert.deepEqual(vectors, [])
      assert.equal(called, 0)
    })
  })

  it("keeps chunk order across multiple batches", async () => {
    await withGemini(async () => {
      const sizes = []
      const vectors = await embedTexts(["a", "bb", "ccc"], {
        batchSize: 2,
        fetchImpl: async (_url, options) => {
          const body = JSON.parse(options.body)
          sizes.push(body.requests.length)
          return {
            ok: true,
            async text() {
              return JSON.stringify({
                embeddings: body.requests.map((request) => ({ values: [request.content.parts[0].text.length, sizes.length] })),
              })
            },
          }
        },
      })
      assert.deepEqual(sizes, [2, 1])
      assert.deepEqual(vectors, [
        [1, 1],
        [2, 1],
        [3, 2],
      ])
    })
  })

  it("stops on a later batch timeout without returning a partial vector list", async () => {
    await withGemini(async () => {
      let calls = 0
      await assert.rejects(
        () =>
          embedTexts(["one", "two"], {
            batchSize: 1,
            fetchImpl: async () => {
              calls += 1
              if (calls === 2) {
                const err = new Error("timeout")
                err.name = "TimeoutError"
                throw err
              }
              return {
                ok: true,
                async text() {
                  return JSON.stringify({ embeddings: [{ values: [1, 0] }] })
                },
              }
            },
          }),
        (err) => err.code === "EMBEDDINGS_TIMEOUT",
      )
      assert.equal(calls, 2)
    })
  })

  it("splits inputs that exceed one provider request", async () => {
    await withGemini(async () => {
      const input = Array.from({ length: EMBEDDING_BATCH_LIMITS.gemini + 1 }, (_, index) => `chunk-${index}`)
      const sizes = []
      const vectors = await embedTexts(input, {
        fetchImpl: async (_url, options) => {
          const body = JSON.parse(options.body)
          sizes.push(body.requests.length)
          return {
            ok: true,
            async text() {
              return JSON.stringify({
                embeddings: body.requests.map((request, index) => ({
                  values: [sizes.length, index, request.content.parts[0].text.length],
                })),
              })
            },
          }
        },
      })
      assert.deepEqual(sizes, [EMBEDDING_BATCH_LIMITS.gemini, 1])
      assert.equal(vectors.length, input.length)
      assert.deepEqual(vectors[0], [1, 0, input[0].length])
      assert.deepEqual(vectors[EMBEDDING_BATCH_LIMITS.gemini - 1], [1, EMBEDDING_BATCH_LIMITS.gemini - 1, input[99].length])
      assert.deepEqual(vectors[EMBEDDING_BATCH_LIMITS.gemini], [2, 0, input[100].length])
    })
  })

  it("reorders an OpenAI batch by index and still respects the request cap", async () => {
    const previousProvider = process.env.EMBEDDING_PROVIDER
    const previousKey = process.env.OPENAI_API_KEY
    process.env.EMBEDDING_PROVIDER = "openai"
    process.env.OPENAI_API_KEY = "test-only"
    try {
      const input = ["alpha", "beta", "gamma"]
      const sizes = []
      const vectors = await embedTexts(input, {
        batchSize: EMBEDDING_BATCH_LIMITS.openai,
        fetchImpl: async (_url, options) => {
          const body = JSON.parse(options.body)
          sizes.push(body.input.length)
          assert.equal(body.input.join("|"), input.join("|"))
          return {
            ok: true,
            async text() {
              return JSON.stringify({
                data: [
                  { index: 2, embedding: [30] },
                  { index: 0, embedding: [10] },
                  { index: 1, embedding: [20] },
                ],
              })
            },
          }
        },
      })
      assert.deepEqual(sizes, [3])
      assert.deepEqual(vectors, [[10], [20], [30]])
      assert.equal(EMBEDDING_BATCH_LIMITS.openai, 2048)
    } finally {
      if (previousProvider === undefined) delete process.env.EMBEDDING_PROVIDER
      else process.env.EMBEDDING_PROVIDER = previousProvider
      if (previousKey === undefined) delete process.env.OPENAI_API_KEY
      else process.env.OPENAI_API_KEY = previousKey
    }
  })
})

import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { embedTexts, embeddingSetup } from "../services/knowledge/embeddings.js"
import { ingestGuide } from "../services/knowledge/guideKnowledge.js"
import { knowledgeRetrievalEnabled } from "../services/knowledge/guideQuestion.js"
import {
  collectionCreateEnabled,
  countPoints,
  ensureCollection,
  publicQdrantSettings,
  searchPoints,
} from "../services/knowledge/qdrantStore.js"

const KEYS = [
  "QDRANT_URL",
  "QDRANT_API_KEY",
  "QDRANT_COLLECTION",
  "QDRANT_CREATE_COLLECTION",
  "EMBEDDING_PROVIDER",
  "EMBEDDING_MODEL",
  "EMBEDDING_DIMENSIONS",
  "GEMINI_API_KEY",
  "OPENAI_API_KEY",
  "KNOWLEDGE_INGEST_ENABLED",
  "KNOWLEDGE_RETRIEVAL_ENABLED",
]

function snapshot() {
  return Object.fromEntries(KEYS.map((key) => [key, process.env[key]]))
}

function restore(saved) {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
}

function withEnv(values, fn) {
  const saved = snapshot()
  for (const key of KEYS) delete process.env[key]
  Object.assign(process.env, values)
  return Promise.resolve()
    .then(fn)
    .finally(() => restore(saved))
}

function ok(body) {
  return {
    ok: true,
    status: 200,
    async text() {
      return JSON.stringify(body)
    },
  }
}

describe("qdrant environment selection", () => {
  it("calls local Qdrant without an API key", async () => {
    await withEnv(
      {
        QDRANT_URL: "http://127.0.0.1:6333/",
        QDRANT_COLLECTION: "travel_knowledge_test",
      },
      async () => {
        const calls = []
        assert.deepEqual(publicQdrantSettings(), {
          url: "http://127.0.0.1:6333",
          collection: "travel_knowledge_test",
          hasApiKey: false,
        })
        const count = await countPoints({ must: [] }, {
          fetchImpl: async (url, options) => {
            calls.push({ url, headers: options.headers })
            return ok({ result: { count: 2 } })
          },
        })
        await searchPoints({ vector: [0.1], filter: { must: [] }, limit: 1 }, {
          fetchImpl: async (url, options) => {
            calls.push({ url, headers: options.headers })
            return ok({ result: [] })
          },
        })
        assert.equal(count, 2)
        assert.equal(calls[0].url, "http://127.0.0.1:6333/collections/travel_knowledge_test/points/count")
        assert.equal(calls[1].url, "http://127.0.0.1:6333/collections/travel_knowledge_test/points/search")
        assert.equal(Object.hasOwn(calls[0].headers, "api-key"), false)
        assert.equal(Object.hasOwn(calls[1].headers, "api-key"), false)
      },
    )
  })

  it("calls Qdrant Cloud with the API key header", async () => {
    const secret = "cloud-secret-value"
    await withEnv(
      {
        QDRANT_URL: "https://example.region.cloud.qdrant.io",
        QDRANT_API_KEY: secret,
        QDRANT_COLLECTION: "travel_knowledge",
      },
      async () => {
        assert.equal(JSON.stringify(publicQdrantSettings()).includes(secret), false)
        await countPoints({ must: [] }, {
          fetchImpl: async (url, options) => {
            assert.equal(url, "https://example.region.cloud.qdrant.io/collections/travel_knowledge/points/count")
            assert.equal(options.headers["api-key"], secret)
            const err = new Error(`socket closed for ${secret}`)
            throw err
          },
        }).then(
          () => assert.fail("expected the cloud request to fail"),
          (err) => {
            assert.equal(err.code, "QDRANT_UNAVAILABLE")
            assert.equal(err.message.includes(secret), false)
            assert.equal(err.message.includes("[redacted]"), true)
          },
        )
      },
    )
  })

  it("rejects a missing or invalid Qdrant URL before any request", async () => {
    await withEnv({}, async () => {
      let called = 0
      await assert.rejects(
        () => countPoints({}, { fetchImpl: async () => {
          called += 1
          return ok({})
        } }),
        (err) => err.code === "QDRANT_UNCONFIGURED",
      )
      assert.equal(called, 0)
    })
    await withEnv({ QDRANT_URL: "http://user:secret-pass@127.0.0.1:6333" }, async () => {
      await assert.rejects(
        () => searchPoints({ vector: [1], filter: {} }, { fetchImpl: async () => ok({ result: [] }) }),
        (err) => err.code === "QDRANT_CONFIG_INVALID" && !err.message.includes("secret-pass"),
      )
    })
  })

  it("does not create a missing collection unless creation is explicitly enabled", async () => {
    await withEnv({ QDRANT_URL: "https://example.region.cloud.qdrant.io", QDRANT_COLLECTION: "travel_knowledge" }, async () => {
      const methods = []
      await assert.rejects(
        () =>
          ensureCollection(768, {
            fetchImpl: async (_url, options) => {
              methods.push(options.method)
              return { ok: false, status: 404, async text() { return "" } }
            },
          }),
        (err) => err.code === "QDRANT_COLLECTION_MISSING",
      )
      assert.deepEqual(methods, ["GET"])
    })
  })

  it("creates a missing collection only on the configured endpoint when asked", async () => {
    await withEnv(
      {
        QDRANT_URL: "http://127.0.0.1:6333",
        QDRANT_COLLECTION: "travel_knowledge_test",
        QDRANT_CREATE_COLLECTION: "true",
      },
      async () => {
        const calls = []
        const created = await ensureCollection(768, {
          fetchImpl: async (url, options) => {
            calls.push({ url, method: options.method })
            if (options.method === "GET") return { ok: false, status: 404, async text() { return "" } }
            return ok({ result: true })
          },
        })
        assert.equal(created.created, true)
        assert.equal(calls[0].method, "GET")
        assert.equal(calls[1].method, "PUT")
        assert.equal(calls[1].url, "http://127.0.0.1:6333/collections/travel_knowledge_test")
      },
    )
  })

  it("keeps an existing collection when its vector size differs", async () => {
    await withEnv(
      { QDRANT_URL: "https://example.region.cloud.qdrant.io", QDRANT_CREATE_COLLECTION: "true" },
      async () => {
        const methods = []
        await assert.rejects(
          () =>
            ensureCollection(768, {
              fetchImpl: async (_url, options) => {
                methods.push(options.method)
                return ok({ result: { config: { params: { vectors: { size: 1536 } } } } })
              },
            }),
          (err) => err.code === "QDRANT_DIMENSION_MISMATCH",
        )
        assert.deepEqual(methods, ["GET"])
      },
    )
  })
})

describe("embedding environment validation", () => {
  it("rejects an unsupported provider and an invalid dimension without calling the provider", async () => {
    await withEnv({ EMBEDDING_PROVIDER: "voyage", GEMINI_API_KEY: "embedding-secret" }, async () => {
      let called = 0
      await assert.rejects(
        () => embedTexts(["notes"], { fetchImpl: async () => {
          called += 1
          return ok({})
        } }),
        (err) => err.code === "EMBEDDINGS_CONFIG_INVALID" && !err.message.includes("embedding-secret"),
      )
      assert.equal(called, 0)
    })
    await withEnv({ EMBEDDING_PROVIDER: "gemini", EMBEDDING_DIMENSIONS: "0", GEMINI_API_KEY: "embedding-secret" }, async () => {
      assert.equal(embeddingSetup().configError, "EMBEDDINGS_CONFIG_INVALID")
      await assert.rejects(() => embedTexts(["notes"], { fetchImpl: async () => ok({}) }), (err) => err.code === "EMBEDDINGS_CONFIG_INVALID")
    })
  })

  it("keeps the configured provider, model, and dimensions", async () => {
    await withEnv(
      {
        EMBEDDING_PROVIDER: "openai",
        EMBEDDING_MODEL: "text-embedding-3-small",
        EMBEDDING_DIMENSIONS: "1536",
        OPENAI_API_KEY: "embedding-secret",
      },
      () => {
        const setup = embeddingSetup()
        assert.equal(setup.provider, "openai")
        assert.equal(setup.model, "text-embedding-3-small")
        assert.equal(setup.dimensions, 1536)
        assert.equal(setup.configured, true)
        assert.equal(JSON.stringify(setup).includes("embedding-secret"), false)
      },
    )
  })
})

describe("local docker qdrant wiring", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
  const compose = readFileSync(path.join(root, "docker-compose.yml"), "utf8")
  const scale = readFileSync(path.join(root, "docker-compose.scale.yml"), "utf8")
  const example = readFileSync(path.join(root, ".env.docker.example"), "utf8")

  it("publishes Qdrant only on localhost and keeps a named volume", () => {
    assert.match(compose, /image: qdrant\/qdrant/)
    assert.match(compose, /qdrant_data:\/qdrant\/storage/)
    assert.match(compose, /127\.0\.0\.1:\$\{QDRANT_HOST_PORT:-6333\}:6333/)
    assert.equal(compose.includes("0.0.0.0:${QDRANT_HOST_PORT"), false)
    assert.match(compose, /^  qdrant_data:$/m)
  })

  it("points containers at the qdrant hostname and leaves retrieval disabled", () => {
    for (const file of [compose, scale]) {
      assert.equal(file.includes("QDRANT_URL: ${QDRANT_URL"), false)
      assert.match(file, /QDRANT_URL: http:\/\/qdrant:6333/)
      assert.match(file, /QDRANT_COLLECTION: \$\{QDRANT_COLLECTION:-travel_knowledge_test\}/)
      assert.match(file, /EMBEDDING_DIMENSIONS: \$\{EMBEDDING_DIMENSIONS:-768\}/)
      assert.match(file, /KNOWLEDGE_INGEST_ENABLED: \$\{KNOWLEDGE_INGEST_ENABLED:-false\}/)
      assert.match(file, /KNOWLEDGE_RETRIEVAL_ENABLED: \$\{KNOWLEDGE_RETRIEVAL_ENABLED:-false\}/)
      assert.match(file, /KNOWLEDGE_PUBLISH_ENABLED: \$\{KNOWLEDGE_PUBLISH_ENABLED:-false\}/)
      assert.match(file, /QDRANT_CREATE_COLLECTION: \$\{QDRANT_CREATE_COLLECTION:-false\}/)
    }
    assert.equal((scale.match(/QDRANT_URL: http:\/\/qdrant:6333/g) || []).length, 3)
  })

  it("keeps the example flags off and does not give containers the host URL", () => {
    assert.match(example, /^QDRANT_COLLECTION=travel_knowledge_test$/m)
    assert.match(example, /^QDRANT_CREATE_COLLECTION=false$/m)
    assert.match(example, /^EMBEDDING_DIMENSIONS=768$/m)
    assert.match(example, /^KNOWLEDGE_INGEST_ENABLED=false$/m)
    assert.match(example, /^KNOWLEDGE_RETRIEVAL_ENABLED=false$/m)
    assert.match(example, /^KNOWLEDGE_PUBLISH_ENABLED=false$/m)
    assert.equal(/^QDRANT_URL=/m.test(example), false)
  })
})

describe("knowledge flags stay disabled", () => {
  it("leaves ingest, retrieval, and collection creation off unless the value is exactly true", async () => {
    await withEnv({}, async () => {
      assert.equal(knowledgeRetrievalEnabled(), false)
      assert.equal(collectionCreateEnabled(), false)
      let called = 0
      await assert.rejects(
        () =>
          ingestGuide(
            {
              sourceUrl: "https://example.com/guides/sample",
              title: "Sample visitor notes",
              destination: "Sample City",
              language: "en",
              licenseNote: "Test fixture. Not a claim about a real tourism board.",
              verificationStatus: "verified",
              text: "The old quarter is best seen on foot.",
            },
            {
              qdrant: {
                async countPoints() {
                  called += 1
                  return 0
                },
              },
            },
          ),
        (err) => err.code === "KNOWLEDGE_INGEST_DISABLED",
      )
      assert.equal(called, 0)
    })
    await withEnv({ KNOWLEDGE_RETRIEVAL_ENABLED: "false", KNOWLEDGE_INGEST_ENABLED: "TRUE", QDRANT_CREATE_COLLECTION: "1" }, () => {
      assert.equal(knowledgeRetrievalEnabled(), false)
      assert.equal(process.env.KNOWLEDGE_INGEST_ENABLED === "true", false)
      assert.equal(collectionCreateEnabled(), false)
    })
  })
})

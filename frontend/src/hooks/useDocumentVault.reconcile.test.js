import { describe, expect, it } from "vitest"
import { reconcileDocumentList } from "./useDocumentVault"

describe("reconcileDocumentList", () => {
  it("keeps earlier session upload A when server page after B omits A", () => {
    const docA = {
      id: "a1",
      title: "Marksheet Sem-II.pdf",
      createdAt: "2026-09-13T10:00:00.000Z",
    }
    const docB = {
      id: "b2",
      title: "maneesh#Resume.pdf",
      createdAt: "2026-09-13T10:01:00.000Z",
    }
    const sessionUploads = new Map([
      ["a1", docA],
      ["b2", docB],
    ])

    const result = reconcileDocumentList({
      previous: [docA, docB],
      // Stale/incomplete GET after upload B — only returns B
      serverItems: [docB],
      sessionUploads,
      filters: { sort: "newest", page: 1 },
      sort: "newest",
    })

    const ids = result.map((d) => d.id)
    expect(ids).toContain("a1")
    expect(ids).toContain("b2")
    expect(ids.filter((id) => id === "a1").length).toBe(1)
  })

  it("does not dedupe by filename — two docs with same title stay", () => {
    const a = { id: "1", title: "resume.pdf", createdAt: "2026-09-13T10:00:00.000Z" }
    const b = { id: "2", title: "resume.pdf", createdAt: "2026-09-13T10:01:00.000Z" }
    const result = reconcileDocumentList({
      previous: [a],
      serverItems: [b, a],
      sessionUploads: new Map([
        ["1", a],
        ["2", b],
      ]),
      filters: { page: 1 },
      sort: "newest",
    })
    expect(result).toHaveLength(2)
  })

  it("prefers server document over session snapshot for the same id", () => {
    const local = { id: "a1", title: "old", isFavorite: false, createdAt: "2026-09-13T10:00:00.000Z" }
    const server = { id: "a1", title: "old", isFavorite: true, createdAt: "2026-09-13T10:00:00.000Z" }
    const result = reconcileDocumentList({
      previous: [local],
      serverItems: [server],
      sessionUploads: new Map([["a1", local]]),
      filters: { page: 1 },
      sort: "newest",
    })
    expect(result).toHaveLength(1)
    expect(result[0].isFavorite).toBe(true)
  })

  it("normalizes _id to id for identity", () => {
    const a = { _id: "mongo1", title: "A", createdAt: "2026-09-13T10:00:00.000Z" }
    const result = reconcileDocumentList({
      previous: [],
      serverItems: [a],
      sessionUploads: new Map(),
      filters: { page: 1 },
      sort: "newest",
    })
    expect(result[0].id).toBe("mongo1")
    expect(result[0]._id).toBe("mongo1")
  })
})

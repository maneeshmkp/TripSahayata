import { useCallback, useEffect, useRef, useState } from "react"
import { documentAPI } from "../services/api"
import { useAuth } from "../context/AuthContext"

/**
 * Normalize list payloads from Axios.
 * Supports response.data.data.items, response.data.items, and bare arrays.
 */
function extractDocumentsList(res) {
  const body = res?.data
  const nested = body?.data

  let items = []
  let pagination = { page: 1, pages: 1, total: 0 }

  if (Array.isArray(nested?.items)) {
    items = nested.items
    pagination = nested.pagination || pagination
  } else if (Array.isArray(body?.items)) {
    items = body.items
    pagination = body.pagination || pagination
  } else if (Array.isArray(nested)) {
    items = nested
    pagination = { page: 1, pages: 1, total: nested.length }
  } else if (Array.isArray(body)) {
    items = body
    pagination = { page: 1, pages: 1, total: body.length }
  }

  return {
    items: items.map(normalizeDocument),
    pagination: {
      page: Number(pagination.page) || 1,
      pages: Number(pagination.pages) || 1,
      total: Number(pagination.total) || items.length,
      limit: pagination.limit,
    },
  }
}

function extractDocument(res) {
  const body = res?.data
  const doc = body?.data ?? body
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return null
  if (Array.isArray(doc.items)) return null
  return normalizeDocument(doc)
}

function normalizeDocument(doc) {
  if (!doc || typeof doc !== "object") return doc
  const id = doc.id || doc._id
  return {
    ...doc,
    id: id != null ? String(id) : doc.id,
  }
}

function docKey(doc) {
  return String(doc?.id || doc?._id || "")
}

function toListParams(filters = {}) {
  const params = {}
  const keys = [
    "page",
    "limit",
    "sort",
    "documentType",
    "tripId",
    "favorites",
    "expired",
    "expiringSoon",
    "personal",
    "q",
    "search",
  ]
  for (const key of keys) {
    const value = filters[key]
    if (value !== undefined && value !== null && value !== "") {
      params[key] = value
    }
  }
  if (!params.sort) params.sort = "newest"
  return params
}

function matchesActiveFilters(doc, filters = {}, tripId) {
  if (!doc) return false
  if (tripId && String(doc.tripId || "") !== String(tripId)) return false
  if (filters.documentType && doc.documentType !== filters.documentType) return false
  if ((filters.favorites === "true" || filters.favorites === true) && !doc.isFavorite) return false
  if ((filters.personal === "true" || filters.personal === true) && !doc.isPersonal) return false
  if (filters.expired === "true" || filters.expired === true) {
    if (!doc.expiryDate || new Date(doc.expiryDate) >= new Date()) return false
  }
  if (filters.expiringSoon === "true" || filters.expiringSoon === true) {
    if (!doc.expiryDate) return false
    const now = Date.now()
    const exp = new Date(doc.expiryDate).getTime()
    const in30 = now + 30 * 24 * 60 * 60 * 1000
    if (!(exp >= now && exp <= in30)) return false
  }
  const q = String(filters.q || filters.search || "")
    .trim()
    .toLowerCase()
  if (q) {
    const hay = [doc.title, doc.description, doc.country, doc.ocrText, ...(doc.tags || [])]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
    if (!hay.includes(q)) return false
  }
  return true
}

function sortDocuments(list, sort = "newest") {
  const copy = [...list]
  if (sort === "oldest") {
    copy.sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0))
  } else if (sort === "expiry") {
    copy.sort((a, b) => new Date(a.expiryDate || 0) - new Date(b.expiryDate || 0))
  } else {
    copy.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
  }
  return copy
}

/**
 * Merge server page with session-uploaded docs so a later refetch cannot drop
 * an earlier upload (A) when reconciling after upload (B).
 * Dedupes by stable id only — never by title/filename.
 */
/** Exported for unit tests — merge server page + session uploads by stable id. */
export function reconcileDocumentList({
  previous = [],
  serverItems = [],
  sessionUploads,
  filters = {},
  tripId,
  sort = "newest",
}) {
  const byId = new Map()

  for (const doc of serverItems) {
    const key = docKey(doc)
    if (key) byId.set(key, normalizeDocument(doc))
  }

  // Retain prior visible docs that this session uploaded but the server page omitted.
  for (const doc of previous) {
    const key = docKey(doc)
    if (!key || byId.has(key)) continue
    if (!sessionUploads?.has(key)) continue
    if (!matchesActiveFilters(doc, filters, tripId)) continue
    if (filters.page && Number(filters.page) > 1) continue
    byId.set(key, normalizeDocument(doc))
  }

  // Also retain any session upload snapshots not in previous/server yet.
  if (sessionUploads) {
    for (const [key, doc] of sessionUploads.entries()) {
      if (!key || byId.has(key)) continue
      if (!matchesActiveFilters(doc, filters, tripId)) continue
      if (filters.page && Number(filters.page) > 1) continue
      byId.set(key, normalizeDocument(doc))
    }
  }

  return sortDocuments([...byId.values()], sort)
}

export function useDocumentVault({ tripId, enabled = true, autoLoad = true } = {}) {
  const { token, isAuthenticated } = useAuth()
  const [items, setItems] = useState([])
  const [stats, setStats] = useState(null)
  const [timeline, setTimeline] = useState([])
  const [trashItems, setTrashItems] = useState([])
  const [trashLoading, setTrashLoading] = useState(false)
  const [missing, setMissing] = useState(null)
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 })
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [filters, setFilters] = useState({ sort: "newest" })
  const [selected, setSelected] = useState(null)

  /** Monotonic generation so older in-flight GETs cannot overwrite newer state. */
  const fetchGenRef = useRef(0)
  const filtersRef = useRef(filters)
  filtersRef.current = filters

  /**
   * Documents successfully POSTed in this session (id → normalized doc).
   * Used so upload B's refetch cannot drop upload A if the GET is incomplete/stale.
   */
  const sessionUploadsRef = useRef(new Map())

  const rememberSessionUpload = useCallback((doc) => {
    const normalized = normalizeDocument(doc)
    const key = docKey(normalized)
    if (!key) return null
    sessionUploadsRef.current.set(key, normalized)
    return normalized
  }, [])

  const forgetSessionUpload = useCallback((id) => {
    if (id == null) return
    sessionUploadsRef.current.delete(String(id))
  }, [])

  const load = useCallback(
    async (params = {}, options = {}) => {
      if (!enabled) return []
      const { silent = false, retainSessionUploads = false } = options
      const gen = ++fetchGenRef.current
      if (!silent) {
        setLoading(true)
        setError(null)
      }
      try {
        const merged = { ...filtersRef.current, ...params }
        const query = toListParams(merged)
        const res = tripId
          ? await documentAPI.tripList(tripId, query)
          : await documentAPI.list(query)

        if (gen !== fetchGenRef.current) return []

        const { items: serverItems, pagination: nextPagination } = extractDocumentsList(res)
        const sort = merged.sort || "newest"

        if (retainSessionUploads) {
          setItems((previous) =>
            reconcileDocumentList({
              previous,
              serverItems,
              sessionUploads: sessionUploadsRef.current,
              filters: merged,
              tripId,
              sort,
            }),
          )
        } else {
          // Filter changes / initial load: trust server page, but still seed from session
          // only when server omitted a just-uploaded doc on page 1.
          setItems(
            reconcileDocumentList({
              previous: [],
              serverItems,
              sessionUploads: sessionUploadsRef.current,
              filters: merged,
              tripId,
              sort,
            }),
          )
        }

        setPagination(nextPagination)
        setFilters(merged)
        return serverItems
      } catch (err) {
        if (gen === fetchGenRef.current) {
          setError(err.message || "Could not load documents")
        }
        return []
      } finally {
        if (!silent && gen === fetchGenRef.current) {
          setLoading(false)
        }
      }
    },
    [enabled, tripId],
  )

  const loadStats = useCallback(async () => {
    if (!enabled || tripId) return
    try {
      const res = await documentAPI.stats()
      setStats(res.data?.data || null)
    } catch {
      setStats(null)
    }
  }, [enabled, tripId])

  const loadTimeline = useCallback(async () => {
    if (!enabled) return
    try {
      const res = await documentAPI.timeline()
      const { items: timelineItems } = extractDocumentsList(res)
      setTimeline(timelineItems)
    } catch {
      setTimeline([])
    }
  }, [enabled])

  const loadMissing = useCallback(async () => {
    if (!enabled || !tripId) return
    try {
      const res = await documentAPI.missing(tripId)
      setMissing(res.data?.data || null)
    } catch {
      setMissing(null)
    }
  }, [enabled, tripId])

  const loadTrash = useCallback(async () => {
    if (!enabled || tripId) {
      setTrashItems([])
      return []
    }
    setTrashLoading(true)
    try {
      const res = await documentAPI.trash({ page: 1, limit: 50 })
      const { items: next } = extractDocumentsList(res)
      setTrashItems(next)
      return next
    } catch {
      setTrashItems([])
      return []
    } finally {
      setTrashLoading(false)
    }
  }, [enabled, tripId])

  const ingestCreatedDocument = useCallback(
    async (created) => {
      const activeFilters = filtersRef.current
      const sort = activeFilters.sort || "newest"
      const onFirstPage = !activeFilters.page || Number(activeFilters.page) <= 1
      const shouldShow = created && matchesActiveFilters(created, activeFilters, tripId) && onFirstPage

      if (shouldShow) {
        setItems((previous) =>
          reconcileDocumentList({
            previous,
            serverItems: previous,
            sessionUploads: sessionUploadsRef.current,
            filters: { ...activeFilters, page: 1, sort },
            tripId,
            sort,
          }),
        )
        setPagination((prev) => ({
          ...prev,
          page: 1,
          total: Math.max((Number(prev.total) || 0) + 1, sessionUploadsRef.current.size),
        }))
      }

      await load({ sort, page: 1 }, { silent: true, retainSessionUploads: true })
      await Promise.all([loadStats(), loadMissing(), loadTimeline()])
      return created
    },
    [tripId, load, loadStats, loadMissing, loadTimeline],
  )

  const previewDocumentImport = useCallback(
    async (file, meta = {}) => {
      setError(null)
      const form = new FormData()
      form.append("file", file)
      Object.entries(meta).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== "") form.append(k, String(v))
      })
      if (tripId && !meta.tripId) form.append("tripId", tripId)
      const res = await documentAPI.previewImport(form)
      return res.data?.data || res.data
    },
    [tripId],
  )

  const confirmDocumentImport = useCallback(
    async (importId, payload = {}) => {
      setSaving(true)
      setError(null)
      try {
        const body = {
          title: payload.title,
          documentType: payload.documentType,
          country: payload.country,
          tripId: payload.tripId || tripId || null,
          ocrFields: payload.ocrFields || {},
          force: Boolean(payload.force || payload.confirmDuplicates),
          confirmDuplicates: Boolean(payload.force || payload.confirmDuplicates),
          isPersonal: payload.isPersonal,
        }
        const res = await documentAPI.confirmImport(importId, body)
        const created = rememberSessionUpload(extractDocument(res))
        await ingestCreatedDocument(created)
        return created
      } catch (err) {
        const axiosData = err.response?.data
        if (err.response?.status === 409 || axiosData?.code === "DOCUMENT_DUPLICATE") {
          const wrapped = new Error(axiosData?.message || err.message || "Possible duplicate")
          wrapped.code = "DOCUMENT_DUPLICATE"
          wrapped.duplicates = axiosData?.duplicates || []
          wrapped.preview = axiosData?.preview
          setError(wrapped.message)
          throw wrapped
        }
        setError(err.message || "Save failed")
        throw err
      } finally {
        setSaving(false)
      }
    },
    [tripId, rememberSessionUpload, ingestCreatedDocument],
  )

  const cancelDocumentImport = useCallback(async (importId) => {
    if (!importId) return null
    try {
      await documentAPI.cancelImport(importId)
    } catch {
      /* staging cleanup is best-effort */
    }
    return null
  }, [])

  /** Legacy direct upload — prefer preview + confirm for the Documents Library. */
  const uploadDocument = useCallback(
    async (file, meta = {}) => {
      setSaving(true)
      setError(null)
      try {
        const form = new FormData()
        form.append("file", file)
        Object.entries(meta).forEach(([k, v]) => {
          if (v !== undefined && v !== null && v !== "") form.append(k, String(v))
        })
        if (tripId && !meta.tripId) form.append("tripId", tripId)

        const res = await documentAPI.create(form)
        const created = rememberSessionUpload(extractDocument(res))
        await ingestCreatedDocument(created)
        return created
      } catch (err) {
        const axiosData = err.response?.data
        if (err.response?.status === 409 || axiosData?.code === "DOCUMENT_DUPLICATE") {
          const wrapped = new Error(axiosData?.message || err.message || "Possible duplicate")
          wrapped.code = "DOCUMENT_DUPLICATE"
          wrapped.duplicates = axiosData?.duplicates || []
          setError(wrapped.message)
          throw wrapped
        }
        setError(err.message || "Upload failed")
        throw err
      } finally {
        setSaving(false)
      }
    },
    [tripId, rememberSessionUpload, ingestCreatedDocument],
  )

  const updateDocument = useCallback(
    async (id, payload) => {
      setSaving(true)
      setError(null)
      try {
        const res = await documentAPI.update(id, payload)
        const updated = extractDocument(res)
        if (updated) rememberSessionUpload(updated)
        await load({}, { silent: false, retainSessionUploads: true })
        return updated
      } catch (err) {
        setError(err.message || "Update failed")
        throw err
      } finally {
        setSaving(false)
      }
    },
    [load, rememberSessionUpload],
  )

  const deleteDocument = useCallback(
    async (id) => {
      setSaving(true)
      try {
        await documentAPI.delete(id)
        forgetSessionUpload(id)
        if (selected?.id === id || selected?._id === id) setSelected(null)
        setItems((prev) => prev.filter((d) => docKey(d) !== String(id)))
        await Promise.all([load({}, { silent: true }), loadStats(), loadMissing(), loadTrash(), loadTimeline()])
      } catch (err) {
        setError(err.message || "Could not move document to trash")
        throw err
      } finally {
        setSaving(false)
      }
    },
    [load, loadStats, loadMissing, loadTrash, loadTimeline, selected, forgetSessionUpload],
  )

  const restoreDocument = useCallback(
    async (id) => {
      setSaving(true)
      try {
        const res = await documentAPI.restore(id)
        const restored = extractDocument(res)
        if (restored) rememberSessionUpload(restored)
        setTrashItems((prev) => prev.filter((d) => docKey(d) !== String(id)))
        await Promise.all([load({}, { silent: true, retainSessionUploads: true }), loadStats(), loadTrash(), loadTimeline()])
        return restored
      } catch (err) {
        setError(err.message || "Could not restore document")
        throw err
      } finally {
        setSaving(false)
      }
    },
    [load, loadStats, loadTrash, loadTimeline, rememberSessionUpload],
  )

  const permanentlyDeleteDocument = useCallback(
    async (id) => {
      setSaving(true)
      try {
        await documentAPI.permanentDelete(id)
        forgetSessionUpload(id)
        setTrashItems((prev) => prev.filter((d) => docKey(d) !== String(id)))
        await Promise.all([loadStats(), loadTrash()])
      } catch (err) {
        setError(err.message || "Could not permanently delete document")
        throw err
      } finally {
        setSaving(false)
      }
    },
    [loadStats, loadTrash, forgetSessionUpload],
  )

  const toggleFavorite = useCallback(
    async (id) => {
      try {
        const res = await documentAPI.favorite(id)
        const updated = extractDocument(res)
        if (updated?.id) {
          rememberSessionUpload(updated)
          setItems((prev) =>
            prev.map((d) => (docKey(d) === docKey(updated) ? { ...d, ...updated } : d)),
          )
        }
        await load({}, { silent: true, retainSessionUploads: true })
        return updated
      } catch (err) {
        setError(err.message || "Could not update favorite")
        throw err
      }
    },
    [load, rememberSessionUpload],
  )

  const downloadDocument = useCallback(async (id) => {
    const res = await documentAPI.download(id)
    const payload = res.data?.data || res.data || {}
    const { downloadUrl, fileName } = payload
    if (!downloadUrl) throw new Error("Download unavailable")
    const a = document.createElement("a")
    a.href = downloadUrl
    a.download = fileName || "document"
    a.target = "_blank"
    a.rel = "noopener"
    a.click()
  }, [])

  const searchDocuments = useCallback(
    async (q) => {
      const gen = ++fetchGenRef.current
      setLoading(true)
      try {
        const merged = { ...filtersRef.current, q, tripId }
        const query = toListParams(merged)
        const res = await documentAPI.search(query)
        if (gen !== fetchGenRef.current) return
        const { items: serverItems, pagination: nextPagination } = extractDocumentsList(res)
        setItems(
          reconcileDocumentList({
            previous: [],
            serverItems,
            sessionUploads: sessionUploadsRef.current,
            filters: merged,
            tripId,
            sort: merged.sort || "newest",
          }),
        )
        setPagination(nextPagination)
      } catch (err) {
        if (gen === fetchGenRef.current) {
          setError(err.message || "Search failed")
        }
      } finally {
        if (gen === fetchGenRef.current) setLoading(false)
      }
    },
    [tripId],
  )

  const askAi = useCallback(
    async (question) => {
      const res = await documentAPI.aiQuery({ question, tripId: tripId || undefined })
      return res.data?.data ?? res.data
    },
    [tripId],
  )

  const openDocument = useCallback(async (id) => {
    try {
      const res = await documentAPI.getById(id)
      const doc = extractDocument(res)
      setSelected(doc)
      return doc
    } catch (err) {
      setError(err.message || "Could not load document")
      throw err
    }
  }, [])

  useEffect(() => {
    if (autoLoad && enabled && isAuthenticated && token) {
      load({ sort: "newest", page: 1 })
      loadStats()
      loadTimeline()
      loadMissing()
      loadTrash()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoLoad, enabled, tripId, isAuthenticated, token])

  return {
    items,
    stats,
    timeline,
    trashItems,
    trashLoading,
    missing,
    pagination,
    loading,
    saving,
    error,
    filters,
    selected,
    load,
    loadStats,
    loadTimeline,
    loadMissing,
    loadTrash,
    uploadDocument,
    previewDocumentImport,
    confirmDocumentImport,
    cancelDocumentImport,
    updateDocument,
    deleteDocument,
    restoreDocument,
    permanentlyDeleteDocument,
    toggleFavorite,
    downloadDocument,
    searchDocuments,
    askAi,
    openDocument,
    setSelected,
    setFilters,
  }
}

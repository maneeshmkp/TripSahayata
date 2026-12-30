"use client"

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react"
import { Camera, Loader2, X } from "lucide-react"
import { itineraryAPI } from "../../../services/api"
import MemoryLightbox from "../MemoryLightbox"
import { subscribeDomainEvents } from "../../../services/notificationSocket"
import { MEMORY_ACCEPT, MEMORY_CONCURRENCY, groupMemoriesByDay, groupMemoriesByPlace, isAllowedMemoryFile, memoryCardSource, putDirect, uploadCounts, uploadStatusLabel } from "../../../utils/tripMemories"

function messageFrom(err, fallback) {
  const status = err?.response?.status
  if (status === 403) return "You don't have permission to add memories to this trip."
  if (!err?.response) return "Your photos are safe. Check your connection and try again."
  return err?.response?.data?.message || fallback
}

function dayOptions(days) {
  return [...(days || [])].sort((a, b) => a.dayNumber - b.dayNumber)
}

function placesFor(days, dayId) {
  const source = dayId ? (days || []).filter((day) => String(day._id) === String(dayId)) : days || []
  const places = []
  for (const day of source) {
    for (const activity of day.activities || []) {
      if (!activity?._id || !activity.name || activity.skipped) continue
      places.push({ id: String(activity._id), name: activity.name, dayId: String(day._id) })
    }
  }
  return places
}

export default function MemoriesTab({ ctx }) {
  const { id, itinerary, isAuthenticated } = ctx
  const days = useMemo(() => dayOptions(itinerary?.days), [itinerary])
  const inputId = useId()
  const fileRef = useRef(null)
  const refreshedUrls = useRef(new Set())
  const [items, setItems] = useState([])
  const [queue, setQueue] = useState([])
  const [cursor, setCursor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState("")
  const [filter, setFilter] = useState("all")
  const [activeId, setActiveId] = useState(null)
  const [draft, setDraft] = useState({ dayId: "", activityId: "", caption: "" })
  const [batch, setBatch] = useState({ dayId: "", activityId: "", caption: "" })
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    if (!id || !isAuthenticated) {
      setLoading(false)
      return
    }
    setError("")
    try {
      const res = await itineraryAPI.listMemories(id, { limit: 24 })
      const data = res.data?.data || {}
      setItems(data.items || [])
      setCursor(data.nextCursor || null)
    } catch (err) {
      setError(messageFrom(err, "Memories could not be loaded."))
    } finally {
      setLoading(false)
    }
  }, [id, isAuthenticated])

  useEffect(() => {
    setLoading(true)
    load()
  }, [load])

  useEffect(() => {
    return subscribeDomainEvents((message) => {
      const payload = message?.payload || {}
      if (String(payload.tripId || "") !== String(id)) return
      if (String(payload.change || "").startsWith("memory_")) load()
    })
  }, [id, load])

  const visible = useMemo(() => {
    if (filter === "all") return items
    if (filter === "unassigned") return items.filter((memory) => !memory.dayId && !memory.activityId)
    return items.filter((memory) => String(memory.dayId || "") === filter)
  }, [items, filter])
  const featured = visible[0] || null
  const groups = useMemo(() => groupMemoriesByDay(visible, days), [visible, days])
  const activeIndex = visible.findIndex((memory) => memory.id === activeId)
  const active = activeIndex >= 0 ? visible[activeIndex] : null
  const counts = uploadCounts(queue)

  useEffect(() => {
    if (!active) return undefined
    setDraft({
      dayId: active.dayId || "",
      activityId: active.activityId || "",
      caption: active.caption || "",
    })
  }, [active])

  function addFiles(fileList) {
    const next = []
    let rejected = false
    for (const file of fileList || []) {
      if (!isAllowedMemoryFile(file)) {
        rejected = true
        continue
      }
      next.push({
        key: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        preview: URL.createObjectURL(file),
        status: "queued",
        progress: 0,
        phase: "intent",
        clientRequestId: `mem${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`,
        dayId: batch.dayId,
        activityId: batch.activityId,
        caption: batch.caption,
      })
    }
    if (rejected) setError("Use a JPEG, PNG, or WebP photo up to 8 MB.")
    else setError("")
    if (next.length) setQueue((current) => [...current, ...next])
  }

  function removeQueued(key) {
    setQueue((current) => {
      const row = current.find((item) => item.key === key)
      if (row?.preview) URL.revokeObjectURL(row.preview)
      return current.filter((item) => item.key !== key)
    })
  }

  function remember(saved) {
    if (!saved) return
    setItems((current) => [saved, ...current.filter((item) => item.id !== saved.id)])
  }

  function markUpload(row, patch) {
    Object.assign(row, patch)
    setQueue((current) => current.map((item) => (item.key === row.key ? { ...item, ...patch } : item)))
  }

  async function uploadLegacy(row) {
    const form = new FormData()
    form.append("photo", row.file)
    form.append("clientToken", row.clientRequestId)
    if (row.caption) form.append("caption", row.caption)
    if (row.dayId) form.append("dayId", row.dayId)
    if (row.activityId) form.append("activityId", row.activityId)
    const res = await itineraryAPI.createMemory(id, form, {
      onUploadProgress: (event) => {
        if (!event.total) return
        markUpload(row, { progress: Math.min(99, Math.round((event.loaded / event.total) * 100)), status: "uploading" })
      },
    })
    remember(res.data?.data)
    markUpload(row, { status: "ready", progress: 100, phase: "done" })
  }

  async function uploadOne(row) {
    markUpload(row, { status: row.phase === "confirm" ? "retrying" : "uploading" })
    try {
      if (row.phase !== "confirm") {
        const intentRes = await itineraryAPI.createMemoryIntent(id, {
          filename: row.file.name || "photo.jpg",
          contentType: row.file.type,
          size: row.file.size,
          clientRequestId: row.clientRequestId,
          caption: row.caption,
          dayId: row.dayId,
          activityId: row.activityId,
        })
        const intent = intentRes.data?.data
        if (intent?.mode === "LEGACY_SERVER_UPLOAD") {
          await uploadLegacy(row)
          return
        }
        if (intent?.memory) {
          remember(intent.memory)
          markUpload(row, { status: intent.memory.processing ? "processing" : "ready", progress: 100, phase: "done" })
          return
        }
        markUpload(row, { uploadId: intent.uploadId, phase: "put", status: "uploading", progress: 0 })
        await putDirect(intent.uploadUrl, row.file, intent.headers, (progress) => markUpload(row, { progress, status: "uploading" }))
        markUpload(row, { status: "uploaded", phase: "confirm" })
      }
      const done = await itineraryAPI.completeMemoryUpload(id, { uploadId: row.uploadId })
      const saved = done.data?.data
      remember(saved)
      markUpload(row, { status: saved?.processing ? "processing" : "ready", progress: 100, phase: "done" })
    } catch (err) {
      markUpload(row, { status: "failed" })
      setError(messageFrom(err, "Some photos couldn't be uploaded."))
    }
  }

  async function runUploads(rows) {
    const pending = [...rows]
    const workers = Array.from({ length: Math.min(MEMORY_CONCURRENCY, pending.length) }, async () => {
      while (pending.length) {
        const row = pending.shift()
        if (row) await uploadOne(row)
      }
    })
    await Promise.all(workers)
  }

  async function saveActive() {
    if (!active) return
    setSaving(true)
    setError("")
    try {
      const res = await itineraryAPI.updateMemory(id, active.id, {
        dayId: draft.dayId || "",
        activityId: draft.activityId || "",
        caption: draft.caption,
      })
      const saved = res.data?.data
      if (saved) setItems((current) => current.map((item) => (item.id === saved.id ? saved : item)))
    } catch (err) {
      setError(messageFrom(err, "That memory could not be saved."))
    } finally {
      setSaving(false)
    }
  }

  async function hideFromStory() {
    if (!active) return
    setSaving(true)
    setError("")
    try {
      const res = await itineraryAPI.updateMemory(id, active.id, { includeInStory: active.includeInStory === false })
      const saved = res.data?.data
      if (saved) setItems((current) => current.map((item) => (item.id === saved.id ? saved : item)))
    } catch (err) {
      setError(messageFrom(err, "That memory could not be updated."))
    } finally {
      setSaving(false)
    }
  }

  async function deleteActive() {
    if (!active) return
    setSaving(true)
    setError("")
    try {
      await itineraryAPI.deleteMemory(id, active.id)
      setItems((current) => current.filter((item) => item.id !== active.id))
      setActiveId(null)
    } catch (err) {
      setError(messageFrom(err, "That memory could not be deleted."))
    } finally {
      setSaving(false)
    }
  }

  async function loadMore() {
    if (!cursor) return
    setLoadingMore(true)
    try {
      const res = await itineraryAPI.listMemories(id, { limit: 24, cursor })
      const data = res.data?.data || {}
      setItems((current) => {
        const known = new Set(current.map((item) => item.id))
        return [...current, ...(data.items || []).filter((item) => !known.has(item.id))]
      })
      setCursor(data.nextCursor || null)
    } catch (err) {
      setError(messageFrom(err, "More memories could not be loaded."))
    } finally {
      setLoadingMore(false)
    }
  }

  function refreshExpiredUrl(memoryId) {
    if (!memoryId || refreshedUrls.current.has(memoryId)) return
    refreshedUrls.current.add(memoryId)
    load()
  }

  const places = placesFor(days, draft.dayId)

  return (
    <div className="space-y-8">
      <div>
        <h2 className="tp-h2">Memories</h2>
        <p className="mt-1 max-w-xl text-[0.9375rem] text-muted-foreground">The photos that make this trip yours.</p>
      </div>

      {error ? (
        <p className="rounded-2xl border border-border bg-card px-4 py-3 text-sm text-foreground" role="alert">
          {error}
        </p>
      ) : null}

      <section
        className={`rounded-3xl border border-dashed border-border bg-card text-center ${items.length ? "px-4 py-4" : "px-5 py-8"}`}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault()
          addFiles(event.dataTransfer.files)
        }}
      >
        {items.length ? null : <Camera className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden />}
        <h3 className={`${items.length ? "" : "mt-3"} text-lg font-semibold text-foreground`}>{items.length ? `${items.length} memories` : "Add memories"}</h3>
        {items.length ? null : <p className="mt-1 text-sm text-muted-foreground">Drag & drop photos here</p>}
        <label htmlFor={inputId} className="mt-4 inline-flex min-h-11 cursor-pointer items-center rounded-xl bg-[color:var(--tp-blue)] px-5 text-sm font-semibold text-[#062810]">
          Choose photos
        </label>
        <input
          id={inputId}
          ref={fileRef}
          type="file"
          accept={MEMORY_ACCEPT}
          multiple
          className="sr-only"
          onChange={(event) => {
            addFiles(event.target.files)
            event.target.value = ""
          }}
        />
        <p className="mt-3 text-xs text-muted-foreground">JPEG, PNG, or WebP. Up to 8 MB each.</p>
      </section>

      {queue.length ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {counts.uploaded} uploaded · {counts.failed} failed · {counts.remaining} remaining
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="inline-flex min-h-11 items-center rounded-xl bg-[color:var(--tp-blue)] px-4 text-sm font-semibold text-[#062810] disabled:opacity-60"
                disabled={!counts.remaining}
                onClick={() => runUploads(queue.filter((item) => item.status === "queued"))}
              >
                Upload
              </button>
              {counts.failed ? (
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center rounded-xl border border-border bg-card px-4 text-sm font-semibold"
                  onClick={() => runUploads(queue.filter((item) => item.status === "failed"))}
                >
                  Retry failed
                </button>
              ) : null}
            </div>
          </div>
          <div className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:grid-cols-3">
            <p className="sm:col-span-3 text-sm font-semibold">{queue.length} photos selected</p>
            <label className="block text-sm font-medium">
              Day
              <select
                value={batch.dayId}
                onChange={(event) => setBatch((current) => ({ ...current, dayId: event.target.value, activityId: "" }))}
                className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
              >
                <option value="">No day</option>
                {days.map((day) => (
                  <option key={day._id} value={day._id}>
                    Day {day.dayNumber}
                    {day.dayLabel ? ` · ${day.dayLabel}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium">
              Place
              <select
                value={batch.activityId}
                onChange={(event) => {
                  const place = placesFor(days, batch.dayId).find((row) => row.id === event.target.value)
                  setBatch((current) => ({ ...current, activityId: event.target.value, dayId: place?.dayId || current.dayId }))
                }}
                className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
              >
                <option value="">No place</option>
                {placesFor(days, batch.dayId).map((place) => (
                  <option key={place.id} value={place.id}>
                    {place.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium">
              Caption
              <input
                value={batch.caption}
                maxLength={280}
                onChange={(event) => setBatch((current) => ({ ...current, caption: event.target.value }))}
                className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
              />
            </label>
            <button
              type="button"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold sm:col-span-3"
              onClick={() =>
                setQueue((current) =>
                  current.map((row) =>
                    row.status === "queued" || row.status === "failed"
                      ? { ...row, dayId: batch.dayId, activityId: batch.activityId, caption: batch.caption || row.caption }
                      : row,
                  ),
                )
              }
            >
              Assign {queue.length} photos
            </button>
          </div>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {queue.map((item) => (
              <li key={item.key} className="overflow-hidden rounded-2xl border border-border bg-card">
                <div className="relative aspect-[4/3] bg-muted">
                  <img src={item.preview} alt="" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    className="absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-full bg-card text-foreground"
                    aria-label="Remove photo"
                    onClick={() => removeQueued(item.key)}
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </div>
                <div className="space-y-2 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {uploadStatusLabel(item)}
                  </p>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <div className="h-full bg-primary" style={{ width: `${item.status === "ready" || item.status === "done" ? 100 : item.progress || 0}%` }} />
                  </div>
                  <label className="block text-xs text-muted-foreground">
                    Day
                    <select
                      value={item.dayId}
                      disabled={item.status !== "queued" && item.status !== "failed"}
                      onChange={(event) =>
                        setQueue((current) =>
                          current.map((row) => (row.key === item.key ? { ...row, dayId: event.target.value, activityId: "" } : row)),
                        )
                      }
                      className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-2 text-sm text-foreground"
                    >
                      <option value="">No day</option>
                      {days.map((day) => (
                        <option key={day._id} value={day._id}>
                          Day {day.dayNumber}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs text-muted-foreground">
                    Place
                    <select
                      value={item.activityId}
                      disabled={item.status !== "queued" && item.status !== "failed"}
                      onChange={(event) => {
                        const place = placesFor(days, item.dayId).find((row) => row.id === event.target.value)
                        setQueue((current) =>
                          current.map((row) =>
                            row.key === item.key ? { ...row, activityId: event.target.value, dayId: place?.dayId || row.dayId } : row,
                          ),
                        )
                      }}
                      className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-2 text-sm text-foreground"
                    >
                      <option value="">No place</option>
                      {placesFor(days, item.dayId).map((place) => (
                        <option key={place.id} value={place.id}>
                          {place.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs text-muted-foreground">
                    Caption
                    <input
                      value={item.caption}
                      maxLength={280}
                      disabled={item.status !== "queued" && item.status !== "failed"}
                      onChange={(event) =>
                        setQueue((current) => current.map((row) => (row.key === item.key ? { ...row, caption: event.target.value } : row)))
                      }
                      className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2 text-sm text-foreground"
                    />
                  </label>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {loading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading memories
        </p>
      ) : null}

      {!loading && !items.length && !queue.length ? (
        <section className="rounded-3xl border border-border bg-card px-6 py-14 text-center">
          <Camera className="mx-auto h-10 w-10 text-muted-foreground" aria-hidden />
          <h3 className="mt-4 text-2xl font-semibold text-foreground">Your story starts here.</h3>
          <p className="mx-auto mt-2 max-w-md text-muted-foreground">Save the moments that make this trip yours.</p>
          <button
            type="button"
            className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-[color:var(--tp-blue)] px-5 text-sm font-semibold text-[#062810]"
            onClick={() => fileRef.current?.click()}
          >
            Add your first memory
          </button>
        </section>
      ) : null}

      {items.length ? (
        <section className="space-y-6">
          <div className="flex gap-2 overflow-x-auto" role="tablist" aria-label="Memory days">
            <FilterButton id="all" selected={filter === "all"} onSelect={setFilter}>
              All
            </FilterButton>
            {days.map((day) => (
              <FilterButton key={day._id} id={String(day._id)} selected={filter === String(day._id)} onSelect={setFilter}>
                Day {day.dayNumber}
              </FilterButton>
            ))}
            <FilterButton id="unassigned" selected={filter === "unassigned"} onSelect={setFilter}>
              Unassigned
            </FilterButton>
          </div>

          {featured ? (
            <button type="button" className="block w-full overflow-hidden rounded-3xl border border-border bg-card text-left" onClick={() => setActiveId(featured.id)}>
              <MemoryPhoto memory={featured} className="aspect-[16/10] w-full object-cover" onExpire={refreshExpiredUrl} />
            </button>
          ) : (
            <p className="text-sm text-muted-foreground">No memories for this day yet.</p>
          )}

          {groups.map((group) => (
            <div key={group.id}>
              {group.dayNumber ? (
                <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">
                  Day {String(group.dayNumber).padStart(2, "0")}
                  {group.label ? ` · ${group.label}` : ""}
                </h3>
              ) : null}
              <PlaceGroups
                items={group.items}
                activities={days.find((day) => String(day._id) === group.id)?.activities}
                itinerary={itinerary}
                onOpen={setActiveId}
                onExpire={refreshExpiredUrl}
              />
            </div>
          ))}

          {cursor ? (
            <button type="button" className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold" disabled={loadingMore} onClick={loadMore}>
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          ) : null}
        </section>
      ) : null}

      <MemoryLightbox
        memory={active}
        destination={itinerary?.destination || ""}
        onClose={() => setActiveId(null)}
        onPrevious={() => visible.length && setActiveId(visible[(activeIndex - 1 + visible.length) % visible.length].id)}
        onNext={() => visible.length && setActiveId(visible[(activeIndex + 1) % visible.length].id)}
        onImageError={refreshExpiredUrl}
      >
        {active ? (
            <form
              className="space-y-3 px-4 pb-6"
              onSubmit={(event) => {
                event.preventDefault()
                saveActive()
              }}
            >
              {active.dayNumber ? <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">Day {String(active.dayNumber).padStart(2, "0")}</p> : null}
              <label className="block text-sm font-medium">
                Day
                <select
                  value={draft.dayId}
                  onChange={(event) => setDraft((current) => ({ ...current, dayId: event.target.value, activityId: "" }))}
                  className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
                >
                  <option value="">No day</option>
                  {days.map((day) => (
                    <option key={day._id} value={day._id}>
                      Day {day.dayNumber}
                      {day.dayLabel ? ` — ${day.dayLabel}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium">
                Place
                <select
                  value={draft.activityId}
                  onChange={(event) => {
                    const place = places.find((item) => item.id === event.target.value)
                    setDraft((current) => ({ ...current, activityId: event.target.value, dayId: place?.dayId || current.dayId }))
                  }}
                  className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
                >
                  <option value="">No place</option>
                  {places.map((place) => (
                    <option key={place.id} value={place.id}>
                      {place.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium">
                Caption
                <textarea
                  value={draft.caption}
                  maxLength={280}
                  rows={3}
                  onChange={(event) => setDraft((current) => ({ ...current, caption: event.target.value }))}
                  className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={saving} className="inline-flex min-h-11 items-center rounded-xl bg-[color:var(--tp-blue)] px-4 text-sm font-semibold text-[#062810] disabled:opacity-60">
                  {saving ? "Saving…" : "Save"}
                </button>
                <button type="button" disabled={saving} className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold" onClick={hideFromStory}>
                  {active.includeInStory === false ? "Show in story" : "Hide from story"}
                </button>
                <button type="button" disabled={saving} className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold" onClick={deleteActive}>
                  Delete memory
                </button>
              </div>
            </form>
        ) : null}
      </MemoryLightbox>
    </div>
  )
}

function PlaceGroups({ items, activities, itinerary, onOpen, onExpire }) {
  const grouped = groupMemoriesByPlace(items, activities)
  return (
    <>
      {grouped.places.map((place) => (
        <div key={place.id} className="mt-4">
          <h4 className="text-base font-semibold text-foreground">
            {place.name}
            <span className="ml-2 text-sm font-medium text-muted-foreground">
              {place.visitStatus === "visited" ? "Visited" : place.visitStatus === "skipped" ? "Not visited" : "Planned"}
              {` · ${place.items.length} ${place.items.length === 1 ? "memory" : "memories"}`}
            </span>
          </h4>
          <ul className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3">
            {place.items.map((memory) => (
              <MemoryTile key={memory.id} memory={memory} itinerary={itinerary} onOpen={onOpen} onExpire={onExpire} />
            ))}
          </ul>
        </div>
      ))}
      {grouped.unassigned.length ? (
        <div className="mt-4">
          <h4 className="text-base font-semibold text-foreground">Unassigned</h4>
          <ul className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3">
            {grouped.unassigned.map((memory) => (
              <MemoryTile key={memory.id} memory={memory} itinerary={itinerary} onOpen={onOpen} onExpire={onExpire} />
            ))}
          </ul>
        </div>
      ) : null}
    </>
  )
}

function MemoryTile({ memory, itinerary, onOpen, onExpire }) {
  return (
    <li>
      <button type="button" className="w-full overflow-hidden rounded-2xl border border-border bg-card text-left" onClick={() => onOpen(memory.id)}>
        <MemoryPhoto memory={memory} className="aspect-[4/3] w-full object-cover" onExpire={onExpire} />
        <div className="space-y-1 p-3">
          <p className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">
            {memory.dayNumber ? `Day ${String(memory.dayNumber).padStart(2, "0")}` : "Unassigned"}
            {itinerary?.destination ? ` · ${String(itinerary.destination).split(",")[0]}` : ""}
          </p>
          {memory.placeName ? <p className="truncate text-sm font-semibold text-foreground">{memory.placeName}</p> : null}
          {memory.caption ? <p className="line-clamp-2 text-sm text-muted-foreground">{memory.caption}</p> : null}
        </div>
      </button>
    </li>
  )
}

function MemoryPhoto({ memory, className, onExpire }) {
  const source = memoryCardSource(memory)
  if (source.kind !== "image") {
    return (
      <div className={`${className} flex items-center justify-center bg-muted text-xs font-semibold text-muted-foreground`}>
        Processing
      </div>
    )
  }
  return (
    <img
      src={source.url}
      alt={memory.caption || memory.placeName || "Trip memory"}
      className={className}
      onError={() => onExpire?.(memory.id)}
    />
  )
}

function FilterButton({ id, selected, onSelect, children }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      className={`inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-semibold ${
        selected ? "border-primary bg-primary/10 text-foreground" : "border-border bg-card text-muted-foreground"
      }`}
      onClick={() => onSelect(id)}
    >
      {children}
    </button>
  )
}

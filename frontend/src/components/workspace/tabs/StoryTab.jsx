import { useCallback, useEffect, useMemo, useState } from "react"
import { itineraryAPI } from "../../../services/api"
import { useI18n } from "../../../context/I18nContext"
import { fill } from "../../../i18n/translate"
import MemoryLightbox from "../MemoryLightbox"
import { photoLayout, storyMemoriesFlat, travelerPhotoAlt } from "../../../utils/tripStory"
import { memoryViewSource } from "../../../utils/tripMemories"

function formatIso(iso) {
  if (!iso) return ""
  const date = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return ""
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
}

function StoryPhoto({ memory, destination, className, onOpen }) {
  const source = memoryViewSource(memory)
  if (source.kind !== "image") return null
  const alt = memory.alt || travelerPhotoAlt(memory, destination)
  return (
    <button
      type="button"
      className="block w-full overflow-hidden rounded-3xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => onOpen(memory.id)}
    >
      <img src={source.url} alt={alt} loading="lazy" decoding="async" className={className} />
    </button>
  )
}

function PhotoGroup({ memories, destination, onOpen }) {
  const layout = photoLayout(memories.length)
  if (!memories.length) return null
  if (layout === "single") {
    return <StoryPhoto memory={memories[0]} destination={destination} className="aspect-[16/10] w-full object-cover" onOpen={onOpen} />
  }
  if (layout === "pair") {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <StoryPhoto memory={memories[0]} destination={destination} className="aspect-[16/10] w-full object-cover sm:aspect-[4/5]" onOpen={onOpen} />
        <StoryPhoto memory={memories[1]} destination={destination} className="aspect-[16/10] w-full object-cover sm:aspect-[4/5]" onOpen={onOpen} />
      </div>
    )
  }
  return (
    <ul className="flex gap-3 overflow-x-auto pb-1">
      {memories.map((memory) => (
        <li key={memory.id} className="w-[72%] shrink-0 sm:w-[42%]">
          <StoryPhoto memory={memory} destination={destination} className="aspect-[4/3] w-full object-cover" onOpen={onOpen} />
        </li>
      ))}
    </ul>
  )
}

export default function StoryTab({ ctx }) {
  const { t } = useI18n()
  const { id, setActiveTab, showSuccess, showError } = ctx
  const [payload, setPayload] = useState(null)
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState("")
  const [subtitle, setSubtitle] = useState("")
  const [activeId, setActiveId] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setFailed(false)
    try {
      const res = await itineraryAPI.getStory(id)
      const data = res.data?.data
      setPayload(data)
      setTitle(data?.story?.title || "")
      setSubtitle(data?.story?.subtitle || "")
    } catch (err) {
      setFailed(true)
      showError?.(err?.response?.data?.message || t("story.failure"))
    } finally {
      setLoading(false)
    }
  }, [id, showError, t])

  useEffect(() => {
    load()
  }, [load])

  const story = payload?.story
  const photos = useMemo(() => storyMemoriesFlat(story), [story])
  const activeIndex = photos.findIndex((memory) => memory.id === activeId)
  const active = activeIndex >= 0 ? photos[activeIndex] : null

  async function generate() {
    setWorking(true)
    setFailed(false)
    try {
      const res = await itineraryAPI.generateStory(id)
      const data = res.data?.data
      setPayload(data)
      setTitle(data?.story?.title || "")
      setSubtitle(data?.story?.subtitle || "")
    } catch (err) {
      setFailed(true)
      showError?.(err?.response?.data?.message || t("story.failure"))
    } finally {
      setWorking(false)
    }
  }

  async function saveEdits(event) {
    event.preventDefault()
    setWorking(true)
    try {
      const res = await itineraryAPI.updateStory(id, { title, subtitle })
      setPayload(res.data?.data)
      setEditing(false)
    } catch (err) {
      showError?.(err?.response?.data?.message || t("story.failure"))
    } finally {
      setWorking(false)
    }
  }

  async function omitDay(dayNumber) {
    setWorking(true)
    try {
      const res = await itineraryAPI.updateStory(id, { omitDay: dayNumber })
      setPayload(res.data?.data)
    } catch (err) {
      showError?.(err?.response?.data?.message || t("story.failure"))
    } finally {
      setWorking(false)
    }
  }

  async function hideMemory(memory) {
    setWorking(true)
    try {
      await itineraryAPI.updateMemory(id, memory.id, { includeInStory: false })
      setActiveId(null)
      await load()
    } catch (err) {
      showError?.(err?.response?.data?.message || t("story.failure"))
    } finally {
      setWorking(false)
    }
  }

  async function share() {
    const url = `${window.location.origin}/itineraries/${id}#story`
    const shareTitle = story?.title || t("story.back")
    try {
      if (navigator.share) {
        await navigator.share({ title: shareTitle, url })
        return
      }
    } catch (err) {
      if (err?.name === "AbortError") return
    }
    try {
      await navigator.clipboard.writeText(url)
      showSuccess?.(t("story.copied"))
    } catch {
      showError?.(t("story.failure"))
    }
  }

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-live="polite">
        <div className="aspect-[16/10] animate-pulse rounded-3xl bg-[color:var(--tp-mint)]" />
        <p className="text-sm text-muted-foreground">{t("story.loading")}</p>
      </div>
    )
  }

  if (failed && !story) {
    return (
      <section className="rounded-3xl bg-card px-6 py-12" role="alert">
        <h2 className="font-heading text-3xl">{t("story.failure")}</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="inline-flex min-h-11 items-center rounded-xl bg-[color:var(--tp-blue)] px-4 text-sm font-semibold text-[#062810]" onClick={load}>
            {t("story.retry")}
          </button>
          <button type="button" className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold" onClick={() => setActiveTab("memories")}>
            {t("story.viewMemories")}
          </button>
        </div>
      </section>
    )
  }

  if (payload?.status === "empty" || !story) {
    return (
      <section className="rounded-3xl bg-[color:var(--tp-cream)] px-6 py-16 text-center dark:bg-card">
        <h2 className="font-heading text-4xl text-[color:var(--tp-forest)] dark:text-foreground">{t("story.emptyTitle")}</h2>
        <p className="mx-auto mt-3 max-w-md text-muted-foreground">{t("story.emptyBody")}</p>
        <button
          type="button"
          className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-[color:var(--tp-blue)] px-5 text-sm font-semibold text-[#062810] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setActiveTab("memories")}
        >
          {t("story.emptyCta")}
        </button>
      </section>
    )
  }

  const counts = ["memories", "days", "places"]
    .map((key) => {
      const n = Number(story.counts?.[key] || 0)
      const one = { memories: "story.oneMemory", days: "story.oneDay", places: "story.onePlace" }[key]
      const many = { memories: "story.manyMemories", days: "story.manyDays", places: "story.manyPlaces" }[key]
      return `${n} ${t(n === 1 ? one : many)}`
    })
    .join(" · ")

  return (
    <article className="space-y-10 text-[color:var(--tp-forest)] dark:text-foreground">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="inline-flex min-h-11 items-center rounded-xl border border-border bg-card px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setActiveTab("overview")}>
          {t("story.back")}
        </button>
        <button type="button" className="inline-flex min-h-11 items-center rounded-xl border border-border bg-card px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={share}>
          {t("story.share")}
        </button>
        <button type="button" className="inline-flex min-h-11 items-center rounded-xl border border-border bg-card px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setEditing((value) => !value)}>
          {t("story.edit")}
        </button>
        <button type="button" disabled={working} className="inline-flex min-h-11 items-center rounded-xl bg-[color:var(--tp-blue)] px-4 text-sm font-semibold text-[#062810] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={generate}>
          {working ? t("story.working") : story.generated ? t("story.regenerate") : t("story.create")}
        </button>
      </div>

      {payload.stale ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-[color:var(--tp-mint)] px-4 py-3 dark:bg-card" role="status">
          <p className="text-sm font-medium">{t("story.stale")}</p>
          <button type="button" className="inline-flex min-h-11 items-center rounded-xl bg-[color:var(--tp-blue)] px-4 text-sm font-semibold text-[#062810]" onClick={generate} disabled={working}>
            {t("story.refresh")}
          </button>
        </div>
      ) : null}

      {failed ? (
        <div className="rounded-2xl border border-border bg-card px-4 py-4" role="alert">
          <p className="font-medium">{t("story.failure")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="inline-flex min-h-11 items-center rounded-xl bg-[color:var(--tp-blue)] px-4 text-sm font-semibold text-[#062810]" onClick={generate}>
              {t("story.retry")}
            </button>
            <button type="button" className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold" onClick={() => setActiveTab("memories")}>
              {t("story.viewMemories")}
            </button>
          </div>
        </div>
      ) : null}

      <header className="space-y-4">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-[color:var(--tp-emerald)]">{story.label}</p>
        {editing ? (
          <form className="space-y-3" onSubmit={saveEdits}>
            <label className="block text-sm font-medium">
              {t("story.titleLabel")}
              <input value={title} maxLength={80} onChange={(event) => setTitle(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-border bg-card px-3 text-base" />
            </label>
            <label className="block text-sm font-medium">
              {t("story.subtitleLabel")}
              <input value={subtitle} maxLength={180} onChange={(event) => setSubtitle(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-border bg-card px-3 text-base" />
            </label>
            <button type="submit" disabled={working} className="inline-flex min-h-11 items-center rounded-xl bg-[color:var(--tp-blue)] px-4 text-sm font-semibold text-[#062810] disabled:opacity-60">
              {t("story.save")}
            </button>
          </form>
        ) : (
          <>
            <h2 className="font-heading text-4xl leading-tight sm:text-5xl">{story.title}</h2>
            {story.subtitle ? <p className="max-w-2xl font-heading text-2xl leading-snug text-[color:var(--tp-forest)]/80 dark:text-foreground/80">{story.subtitle}</p> : null}
          </>
        )}
        <p className="text-sm font-medium text-muted-foreground">
          {[story.destination, story.dateLabel, counts].filter(Boolean).join(" · ")}
        </p>
        {story.disclosure ? <p className="text-sm text-muted-foreground">{story.disclosure}</p> : null}
        {story.tripNote ? (
          <p className="max-w-2xl text-base">
            <span className="font-semibold">{t("story.tripNote")} </span>
            {story.tripNote}
          </p>
        ) : null}
      </header>

      {story.hero?.thumbnailUrl || story.hero?.imageUrl ? (
        <StoryPhoto memory={story.hero} destination={story.destination} className="aspect-[16/9] w-full object-cover" onOpen={setActiveId} />
      ) : null}

      {story.days.map((day) => (
        <section key={day.dayNumber} className={`space-y-4 rounded-3xl px-4 py-6 sm:px-6 ${day.subtle ? "bg-[color:var(--tp-mint)] dark:bg-card" : ""}`}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-[color:var(--tp-emerald)]">
                {fill(t("story.day"), { day: String(day.dayNumber).padStart(2, "0") })}
              </p>
              <h3 className="mt-1 font-heading text-3xl">{day.title}</h3>
              {day.date ? <p className="mt-1 text-sm text-muted-foreground">{formatIso(day.date)}</p> : null}
            </div>
            <button type="button" className="inline-flex min-h-11 items-center text-sm font-semibold underline-offset-4 hover:underline" onClick={() => omitDay(day.dayNumber)} disabled={working}>
              {t("story.removeDay")}
            </button>
          </div>
          {story.kind === "ai" && day.summary && day.summary !== day.factual ? <p className="max-w-2xl text-lg leading-relaxed">{day.summary}</p> : null}
          <PhotoGroup memories={day.memories.filter((memory) => memory.id !== story.hero?.id)} destination={story.destination} onOpen={setActiveId} />
          {day.activities?.length || day.hotel || day.transfers?.length ? (
            <div>
              <h4 className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">{t("story.activities")}</h4>
              <ul className="mt-2 space-y-1 text-base">
                {day.hotel ? <li>{day.hotel}</li> : null}
                {day.activities.map((activity) => (
                  <li key={activity.id}>
                    {activity.name}
                    <span className="ml-2 text-sm text-muted-foreground">{activity.visit === "visited" ? "Visited" : "Planned"}</span>
                  </li>
                ))}
                {day.transfers.map((transfer) => (
                  <li key={transfer}>{transfer}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {day.notes?.map((note) => (
            <p key={note} className="max-w-2xl text-base">
              <span className="font-semibold">{t("story.travelerNote")} </span>“{note}”
            </p>
          ))}
        </section>
      ))}

      {story.loose?.some((memory) => memory.id !== story.hero?.id) ? (
        <section className="space-y-4">
          <h3 className="font-heading text-3xl">{t("story.moreMemories")}</h3>
          <PhotoGroup memories={story.loose.filter((memory) => memory.id !== story.hero?.id)} destination={story.destination} onOpen={setActiveId} />
        </section>
      ) : null}

      {story.omittedDayNumbers?.length ? (
        <div className="flex flex-wrap gap-2">
          {story.omittedDayNumbers.map((dayNumber) => (
            <button
              key={dayNumber}
              type="button"
              className="inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-semibold"
              onClick={async () => {
                setWorking(true)
                try {
                  const res = await itineraryAPI.updateStory(id, { restoreDay: dayNumber })
                  setPayload(res.data?.data)
                } catch (err) {
                  showError?.(err?.response?.data?.message || t("story.failure"))
                } finally {
                  setWorking(false)
                }
              }}
            >
              {fill(t("story.restoreDay"), { day: dayNumber })}
            </button>
          ))}
        </div>
      ) : null}

      <footer className="rounded-3xl bg-[color:var(--tp-mint)] px-6 py-8 dark:bg-card">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-[color:var(--tp-emerald)]">{t("story.end")}</p>
        <p className="mt-2 font-heading text-3xl">{counts}</p>
        {story.closing ? <p className="mt-3 max-w-2xl text-lg">{story.closing}</p> : null}
      </footer>

      <MemoryLightbox
        memory={active}
        destination={story.destination}
        onClose={() => setActiveId(null)}
        onPrevious={() => photos.length && setActiveId(photos[(activeIndex - 1 + photos.length) % photos.length].id)}
        onNext={() => photos.length && setActiveId(photos[(activeIndex + 1) % photos.length].id)}
      >
        {active ? (
          <div className="px-4 pb-6">
            <button type="button" className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold" onClick={() => hideMemory(active)}>
              {t("story.hide")}
            </button>
          </div>
        ) : null}
      </MemoryLightbox>
    </article>
  )
}

"use client"

import { useState } from "react"
import { useNavigate } from "react-router-dom"
import AppPage from "../components/ui/AppPage"
import PageHeader from "../components/ui/PageHeader"
import { DiscoveryResultCard } from "../components/discovery/DiscoveryResultCard"
import { DiscoveryEmpty, DiscoveryError, DiscoverySkeleton } from "../components/discovery/DiscoveryStates"
import { AddToTripSheet, CompareBar } from "../components/discovery/DiscoverySheets"
import { discoveryAPI } from "../services/api"
import { useDiscoveryLibrary } from "../hooks/useDiscoveryLibrary"
import { useDisplayPreferences } from "../context/DisplayPreferencesContext"
import { placePath } from "../utils/placeSlug"
import { tpButtonClass } from "../components/ui/buttonStyles"

export default function Attractions() {
  const navigate = useNavigate()
  const library = useDiscoveryLibrary()
  const { preferences } = useDisplayPreferences()
  const [draft, setDraft] = useState("")
  const [items, setItems] = useState([])
  const [warning, setWarning] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)

  async function search(event) {
    event?.preventDefault()
    const q = draft.trim()
    if (q.length < 2) return
    setLoading(true)
    setError("")
    setSearched(true)
    try {
      const hl = preferences.language === "es" || preferences.language === "pt" ? preferences.language : "en"
      const res = await discoveryAPI.places(q, "attractions", { page: 1, limit: 12, hl })
      const data = res.data?.data || {}
      setItems(data.items || [])
      setWarning(data.warning || "")
    } catch (err) {
      setItems([])
      setError(err?.response?.data?.message || "Attractions could not be loaded.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <AppPage>
      <PageHeader
        eyebrow="Discover"
        title="Attractions"
        description="Find a place, then open it. Photos, hours, and prices appear only when a provider sends them."
      />
      <form onSubmit={search} className="mt-4 flex flex-col gap-2 sm:flex-row">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Search attractions</span>
          <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Agra, Rome, Kyoto…" className="form-input w-full" />
        </label>
        <button type="submit" className={tpButtonClass()} disabled={loading}>{loading ? "Searching…" : "Search"}</button>
      </form>
      <div className="mt-6 space-y-4">
        {loading ? <DiscoverySkeleton /> : null}
        {error ? <DiscoveryError message={error} onRetry={search} /> : null}
        {!loading && searched && !error && items.length === 0 ? <DiscoveryEmpty message={warning || "No attractions found."} /> : null}
        {!loading && items.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {items.map((item) => (
              <DiscoveryResultCard
                key={item.id || item.name}
                item={{ ...item, type: item.type || "attraction" }}
                saved={library.savedIds.has(item.sourceId || item.id)}
                onOpen={() => navigate(placePath(item, draft.trim()))}
                onSave={library.toggleSave}
                onCompare={library.onCompare}
                onAdd={library.setAdding}
              />
            ))}
          </div>
        ) : null}
        <CompareBar items={library.compare} onRemove={library.removeCompare} onChoose={library.setAdding} />
        {library.adding ? <AddToTripSheet item={library.adding} onClose={() => library.setAdding(null)} /> : null}
      </div>
    </AppPage>
  )
}

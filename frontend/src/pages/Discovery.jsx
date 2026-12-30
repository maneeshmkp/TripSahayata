"use client"

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import AppPage from "../components/ui/AppPage"
import PageHeader from "../components/ui/PageHeader"
import { discoveryAPI } from "../services/api"
import { useDisplayPreferences } from "../context/DisplayPreferencesContext"
import { useI18n } from "../context/I18nContext"
import { fill } from "../i18n/translate"
import { stashCreatePrefill } from "../utils/tripPlanning"
import {
  DiscoveryKindBar,
  DiscoveryPagination,
  DiscoverySearchBar,
  DiscoverySort,
  DiscoveryViewSwitch,
} from "../components/discovery/DiscoveryControls"
import { DiscoveryResultCard } from "../components/discovery/DiscoveryResultCard"
import { DiscoveryEmpty, DiscoveryError, DiscoverySkeleton } from "../components/discovery/DiscoveryStates"
import ErrorState from "../components/ui/ErrorState"
import { AddToTripSheet, CompareBar, DiscoveryDetail } from "../components/discovery/DiscoverySheets"
import DiscoveryHome from "../components/discovery/DiscoveryHome"
import TravelDiscoverySections from "../components/discovery/TravelDiscoverySections"
import { useDiscoveryLibrary } from "../hooks/useDiscoveryLibrary"
import { availableSorts, discoveryErrorMessage, sortDiscoveryItems } from "../utils/discoveryHome"
import { catalogCoverForDestination, discoveryStateFromSearch } from "../utils/discoveryCatalog"
import { applyDiscoveryResponse, itemsForKind } from "../utils/discoveryCategory"
import { discoveryCacheKey, readDiscoveryCache, writeDiscoveryCache } from "../utils/discoveryResultCache"
import { placePath } from "../utils/placeSlug"

const MapWrapper = lazy(() => import("../components/maps/MapWrapper"))

export default function Discovery() {
  const navigate = useNavigate()
  const { preferences } = useDisplayPreferences()
  const { t } = useI18n()
  const library = useDiscoveryLibrary()
  const [searchParams, setSearchParams] = useSearchParams()
  const fromUrl = discoveryStateFromSearch(searchParams)
  const query = fromUrl.query
  const kind = fromUrl.kind
  const [draft, setDraft] = useState(query)
  const [page, setPage] = useState(1)
  const [pageScope, setPageScope] = useState(`${query}|${kind}`)
  const scope = `${query}|${kind}`
  if (pageScope !== scope) {
    setPageScope(scope)
    setPage(1)
  }
  const [sort, setSort] = useState("default")
  const [view, setView] = useState("list")
  const [panels, setPanels] = useState({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [retryToken, setRetryToken] = useState(0)
  const resultCache = useMemo(() => new Map(), [])
  const activeKeyRef = useRef("")

  const language = preferences.language === "es" || preferences.language === "pt" ? preferences.language : "en"
  const requestKey = discoveryCacheKey({ query, kind, page, language })
  activeKeyRef.current = requestKey

  useEffect(() => {
    if (query.trim().length < 2) {
      setLoading(false)
      return undefined
    }
    const cached = readDiscoveryCache(resultCache, requestKey)
    if (cached) {
      setPanels((prev) => ({ ...prev, [requestKey]: cached }))
      setLoading(false)
      setError("")
      return undefined
    }
    const controller = new AbortController()
    const key = requestKey
    setError("")
    setLoading(true)
    const timer = setTimeout(async () => {
      if (activeKeyRef.current !== key) return
      try {
        const params = { page, limit: 10, hl: language }
        const config = { signal: controller.signal }
        let response
        if (kind === "destinations") response = await discoveryAPI.destinations({ q: query, ...params }, config)
        else if (kind === "hotels") response = await discoveryAPI.hotels(query, params, config)
        else if (kind === "activities") response = await discoveryAPI.activities(query, params, config)
        else if (kind === "restaurants") response = await discoveryAPI.places(query, "restaurants", params, config)
        else if (kind === "flights") response = await discoveryAPI.flights(query, params, config)
        else response = await discoveryAPI.places(query, "attractions", params, config)
        if (controller.signal.aborted || activeKeyRef.current !== key) return
        const data = response.data?.data || null
        writeDiscoveryCache(resultCache, key, data)
        setPanels((prev) => {
          const prefix = `${String(query).trim().toLowerCase()}|`
          const kept = {}
          for (const [panelKey, value] of Object.entries(prev)) {
            if (panelKey.startsWith(prefix)) kept[panelKey] = value
          }
          return applyDiscoveryResponse(kept, { responseKey: key, activeKey: activeKeyRef.current, data })
        })
      } catch (err) {
        if (controller.signal.aborted || err?.code === "ERR_CANCELED" || activeKeyRef.current !== key) return
        setError(discoveryErrorMessage(err))
      } finally {
        if (!controller.signal.aborted && activeKeyRef.current === key) setLoading(false)
      }
    }, 350)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [query, kind, page, retryToken, language, requestKey, resultCache])

  useEffect(() => {
    setDraft(discoveryStateFromSearch(searchParams).query)
  }, [searchParams])

  const searching = query.trim().length >= 2
  const payload = panels[requestKey] || null
  const waiting = searching && !error && !payload
  function withCovers(data, panelKind) {
    const sorted = itemsForKind(sortDiscoveryItems(data?.items || [], sort), panelKind)
    if (panelKind !== "destinations") return sorted
    return sorted.map((item) => {
      const cover = catalogCoverForDestination(item.name)
      if (!cover) return item
      return { ...item, images: [cover.url], imageAlt: cover.alt, imageCredit: cover.credit }
    })
  }
  const items = withCovers(payload, kind)
  const queryPrefix = `${query.trim().toLowerCase()}|`
  const retainedPanels = Object.entries(panels).filter(([key]) => key.startsWith(queryPrefix))
  const sorts = useMemo(() => availableSorts(payload?.items || []), [payload])
  const markers = useMemo(
    () =>
      items
        .filter((item) => item.location?.lat != null && item.location?.lng != null)
        .slice(0, 20)
        .map((item) => ({ lat: item.location.lat, lng: item.location.lng, title: item.name })),
    [items],
  )

  function addToTrip(item) {
    import("../utils/productAnalytics.js")
      .then(({ trackProductEvent }) => {
        trackProductEvent("destination_discovered", {
          kind: item?.kind || kind || "destinations",
        })
        trackProductEvent("itinerary_planning_started", { source: "discover" })
      })
      .catch(() => {})
    stashCreatePrefill({ destination: item.name || query, days: [] })
    navigate("/create")
  }

  function clearSearch() {
    const params = {}
    if (kind !== "destinations") params.kind = kind
    const stay = searchParams.get("stay")
    if (stay && kind === "hotels") params.stay = stay
    setSearchParams(params)
  }

  function exploreDestination(name) {
    setSearchParams({ destination: name, kind: "destinations" })
  }

  function searchWithDraft() {
    const params = { kind }
    const next = draft.trim()
    if (next) params.q = next
    const stay = searchParams.get("stay")
    if (stay && kind === "hotels") params.stay = stay
    setSearchParams(params)
  }

  return (
    <AppPage>
      <PageHeader
        className="mb-4 sm:mb-5"
        eyebrow={t("discovery.pageEyebrow")}
        title={t("discovery.pageTitle")}
        description={t("discovery.pageDescription")}
      />
      <div className="min-w-0 space-y-5 overflow-x-hidden">
        <DiscoverySearchBar
          value={draft}
          pending={loading || waiting}
          onChange={setDraft}
          onClear={clearSearch}
          onSubmit={searchWithDraft}
        />
        {fromUrl.stay && kind === "hotels" ? (
          <p className="text-sm text-muted-foreground">
            {fromUrl.stay === "houseboats"
              ? "Houseboat search. A price or vacancy appears only when the stay provider returns one."
              : fromUrl.stay === "hostels"
                ? "Hostel search. Look through the live stay results for hostel-style properties. This is not a vacancy list."
                : fromUrl.stay === "resorts"
                  ? "Resort search. Availability is not confirmed until the stay provider returns it."
                  : "Hotel search. A price or vacancy appears only when the stay provider returns one."}
          </p>
        ) : null}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <DiscoveryKindBar
            kind={kind}
            onChange={(next) => {
              const params = { kind: next }
              const q = searchParams.get("q")
              const destination = searchParams.get("destination")
              const stay = searchParams.get("stay")
              if (q) params.q = q
              else if (destination) params.destination = destination
              if (stay && next === "hotels") params.stay = stay
              setSearchParams(params)
            }}
          />
          {searching ? (
            <div className="flex items-center gap-3">
              <DiscoverySort value={sort} options={sorts} onChange={setSort} />
              <DiscoveryViewSwitch view={view} onChange={setView} />
            </div>
          ) : null}
        </div>
        {!searching && kind === "flights" ? (
          <p className="text-[0.9375rem] text-muted-foreground">
            {t("discovery.flightHint")}
          </p>
        ) : null}
        {searching && !waiting && !error ? (
          <div>
            <h2 className="text-lg font-semibold text-foreground" aria-live="polite">
              {items.length
                ? fill(t("discovery.resultsFor"), { count: payload?.total ?? items.length, query })
                : fill(t("discovery.results"), { query })}
            </h2>
            <p className="text-sm text-muted-foreground">{t("discovery.providerNote")}</p>
          </div>
        ) : null}
        {payload?.warning && items.length ? <ErrorState partial title={t("discovery.partial")} message={payload.warning} /> : null}
        {payload?.demo ? (
          <p className="rounded-lg bg-info-soft px-3 py-2 text-sm text-foreground">{t("discovery.demo")}</p>
        ) : null}
        {waiting ? <DiscoverySkeleton /> : null}
        {error ? (
          <DiscoveryError
            message={error}
            onRetry={() => {
              resultCache.delete(requestKey)
              setPanels((prev) => {
                const next = { ...prev }
                delete next[requestKey]
                return next
              })
              setRetryToken((n) => n + 1)
            }}
          />
        ) : null}
        {!waiting && !error && searching && items.length === 0 ? (
          <DiscoveryEmpty
            message={payload?.warning || t("discovery.empty")}
            onClear={clearSearch}
            onBrowse={clearSearch}
          />
        ) : null}
        {!searching && !loading ? (
          <>
            <TravelDiscoverySections onDestination={exploreDestination} />
            <DiscoveryHome onExplore={exploreDestination} />
          </>
        ) : null}
        {searching && view === "list" && !error
          ? retainedPanels.map(([key, data]) => {
              const panelKind = key.split("|")[1]
              const panelItems = withCovers(data, panelKind)
              const active = key === requestKey
              if (!panelItems.length) return null
              return (
                <div key={key} className={active ? "grid grid-cols-1 gap-4 xl:grid-cols-2" : "hidden"} aria-hidden={active ? undefined : true}>
                  {panelItems.map((item) => (
                    <DiscoveryResultCard
                      key={item.id || item.name}
                      item={item}
                      saved={library.savedIds.has(item.sourceId || item.id)}
                      onOpen={(row) => {
                        if (row.type === "attraction") {
                          navigate(placePath(row, query))
                          return
                        }
                        library.setDetail(row)
                      }}
                      onSave={library.toggleSave}
                      onCompare={library.onCompare}
                      onAdd={(row) => (row.type === "destination" ? addToTrip(row) : library.setAdding(row))}
                    />
                  ))}
                </div>
              )
            })
          : null}
        {!waiting && !error && searching && view === "map" && markers.length > 0 ? (
          <Suspense fallback={<DiscoverySkeleton />}>
            <MapWrapper markers={markers} fitToMarkers className="h-[28rem] overflow-hidden rounded-2xl border border-border" />
          </Suspense>
        ) : null}
        {!waiting && !error && view === "map" && searching && markers.length === 0 && items.length > 0 ? (
          <DiscoveryEmpty message={t("discovery.noMap")} />
        ) : null}
        {payload && (payload.total > payload.limit || page > 1) ? (
          <DiscoveryPagination page={payload.page || page} hasMore={Boolean(payload.hasMore)} onPage={setPage} />
        ) : null}
        {library.notice ? (
          <p className="rounded-lg bg-success-soft px-3 py-2 text-sm text-foreground" role="status">
            {library.notice}
          </p>
        ) : null}
        <CompareBar items={library.compare} onRemove={library.removeCompare} onChoose={library.setAdding} />
        <DiscoveryDetail
          item={library.detail}
          saved={library.detail ? library.savedIds.has(library.detail.sourceId || library.detail.id) : false}
          onClose={() => library.setDetail(null)}
          onSave={library.toggleSave}
          onAdd={(row) => {
            library.setDetail(null)
            if (row.type === "destination") addToTrip(row)
            else library.setAdding(row)
          }}
        />
        {library.adding ? <AddToTripSheet item={library.adding} onClose={() => library.setAdding(null)} /> : null}
      </div>
    </AppPage>
  )
}
